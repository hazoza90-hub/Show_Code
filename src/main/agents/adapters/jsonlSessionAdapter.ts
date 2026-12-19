import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  extractLastTurnJsonlLines,
  JsonlTailer,
} from '../jsonlTailer.ts';

export interface SessionAdapterConfig {
  scanIntervalMs?: number;
  watchRoots?: string[];
  onDirectoryActivity?: () => void;
  findNewestFile: () => string | null;
  parseLine: (entry: unknown) => ShowCodeEventInput[];
  isTurnStart?: (entry: unknown) => boolean;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onStatusChange?: (state: AdapterState) => void;
}

const LIVE_SESSION_WINDOW_MS = 10 * 60_000;
const FRESH_FILE_WINDOW_MS = 10_000;
const BRAND_NEW_SMALL_LIMIT = 16_384;
const BRAND_NEW_LARGE_HYDRATE_LIMIT = 512 * 1024;
const ROOT_WATCH_DEBOUNCE_MS = 60;
const WATCHER_FALLBACK_POLL_MS = 6000;

/**
 * Shared live session adapter that locates the most recently active JSONL file
 * (or pins to a user-selected session file), watches root directories natively via
 * fs.watch for near-instant discovery with ~0% idle CPU, hydrates active turns,
 * and tails incrementally.
 */
export class JsonlSessionAdapter {
  private readonly config: SessionAdapterConfig;
  private scanTimer: NodeJS.Timeout | null = null;
  private rootWatchers: FSWatcher[] = [];
  private watchDebounceTimer: NodeJS.Timeout | null = null;
  private tailer: JsonlTailer | null = null;
  private currentFile: string | null = null;
  private pinnedFile: string | null = null;
  private forceHydrateNext = false;
  private state: AdapterState = 'off';
  private firstAttach = true;

  constructor(config: SessionAdapterConfig) {
    this.config = config;
  }

  getState(): AdapterState {
    return this.state;
  }

  hasActiveRootWatchers(): boolean {
    return this.rootWatchers.length > 0;
  }

  private setState(next: AdapterState): void {
    if (this.state !== next) {
      this.state = next;
      this.config.onStatusChange?.(next);
    }
  }

  pinFile(filePath: string | null, hydrate = false): void {
    this.pinnedFile = filePath;
    this.forceHydrateNext = Boolean(filePath && hydrate);
    if (hydrate) {
      this.currentFile = null;
    }
    if (this.scanTimer || this.rootWatchers.length > 0) {
      this.scanNow();
    }
  }

  private startRootWatchers(): number {
    const roots = this.config.watchRoots ?? [];
    let attached = 0;

    for (const root of roots) {
      if (!root || !existsSync(root)) continue;
      try {
        const watcher = watch(root, { recursive: true }, (_eventType, filename) => {
          const name = filename ? filename.toString() : '';
          if (name && !name.toLowerCase().endsWith('.jsonl')) return;
          this.scheduleWatchScan();
        });
        watcher.on('error', () => {
          // Fallback timer remains active if OS watch fails
        });
        this.rootWatchers.push(watcher);
        attached += 1;
      } catch {
        // Ignore unsupported recursive watch roots and rely on fallback timer
      }
    }

    return attached;
  }

  private scheduleWatchScan(): void {
    if (this.watchDebounceTimer) clearTimeout(this.watchDebounceTimer);
    this.watchDebounceTimer = setTimeout(() => {
      this.watchDebounceTimer = null;
      this.scanNow();
      this.config.onDirectoryActivity?.();
    }, ROOT_WATCH_DEBOUNCE_MS);
  }

  start(): void {
    if (this.scanTimer || this.rootWatchers.length > 0) return;
    this.firstAttach = true;
    this.setState('listening');
    this.scanNow();
    const watcherCount = this.startRootWatchers();
    const requestedPoll = this.config.scanIntervalMs ?? 600;
    const effectivePoll =
      watcherCount > 0 ? Math.max(requestedPoll, WATCHER_FALLBACK_POLL_MS) : requestedPoll;
    this.scanTimer = setInterval(() => {
      this.scanNow();
    }, effectivePoll);
  }

  stop(): void {
    if (this.watchDebounceTimer) {
      clearTimeout(this.watchDebounceTimer);
      this.watchDebounceTimer = null;
    }
    for (const watcher of this.rootWatchers) {
      try {
        watcher.close();
      } catch {
        // Ignore
      }
    }
    this.rootWatchers = [];
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.tailer) {
      this.tailer.stop();
      this.tailer = null;
    }
    this.currentFile = null;
    this.setState('off');
  }

  private hydrateLastTurn(target: string): void {
    if (!this.config.isTurnStart) return;
    const entries = extractLastTurnJsonlLines(target, this.config.isTurnStart);
    if (entries.length === 0) return;

    const batch: ShowCodeEventInput[] = [];
    for (const entry of entries) {
      const parsed = this.config.parseLine(entry);
      for (const evt of parsed) {
        batch.push({ ...evt, hydrated: true });
      }
    }

    if (batch.length > 0) {
      this.setState('connected');
      this.config.onEvents(batch);
    }
  }

  private scanNow(): void {
    const target = this.pinnedFile ?? this.config.findNewestFile();
    if (!target) return;

    if (target !== this.currentFile) {
      if (this.tailer) {
        this.tailer.stop();
        this.tailer = null;
      }
      this.currentFile = target;

      let startAtEnd = true;
      let isRecentlyActive = false;
      let isBrandNewSmallFile = false;
      let isBrandNewLargeFile = false;

      try {
        const st = statSync(target);
        const ageMs = Date.now() - st.mtimeMs;
        isRecentlyActive = ageMs < LIVE_SESSION_WINDOW_MS;
        const isFresh = ageMs > -5000 && ageMs < FRESH_FILE_WINDOW_MS;
        isBrandNewSmallFile = isFresh && st.size < BRAND_NEW_SMALL_LIMIT;
        isBrandNewLargeFile =
          isFresh && st.size >= BRAND_NEW_SMALL_LIMIT && st.size <= BRAND_NEW_LARGE_HYDRATE_LIMIT;
      } catch {
        // Ignore stat failures
      }

      if (!this.firstAttach && this.pinnedFile === null && isBrandNewSmallFile) {
        startAtEnd = false;
      }

      // Catch large (>16KB) fresh sessions immediately via last-turn hydration instead of missing them
      const shouldHydrate =
        Boolean(this.config.isTurnStart) &&
        (this.forceHydrateNext ||
          (startAtEnd && isRecentlyActive && (this.firstAttach || this.pinnedFile !== null)) ||
          (isBrandNewLargeFile && !this.firstAttach && this.pinnedFile === null));

      this.forceHydrateNext = false;
      this.firstAttach = false;

      if (shouldHydrate) {
        this.hydrateLastTurn(target);
        startAtEnd = true;
      }

      this.tailer = new JsonlTailer(
        target,
        (obj) => {
          this.setState('connected');
          const events = this.config.parseLine(obj);
          if (events.length > 0) {
            this.config.onEvents(events);
          }
        },
        { startAtEnd, pollIntervalMs: 120 }
      );
      this.tailer.start();
    }
  }
}
