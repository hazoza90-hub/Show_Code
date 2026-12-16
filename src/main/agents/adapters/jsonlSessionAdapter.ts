import { statSync } from 'node:fs';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  extractLastTurnJsonlLines,
  JsonlTailer,
} from '../jsonlTailer.ts';

export interface SessionAdapterConfig {
  scanIntervalMs?: number;
  findNewestFile: () => string | null;
  parseLine: (entry: unknown) => ShowCodeEventInput[];
  isTurnStart?: (entry: unknown) => boolean;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onStatusChange?: (state: AdapterState) => void;
}

const LIVE_SESSION_WINDOW_MS = 10 * 60_000;

/**
 * Shared live session adapter that locates the most recently active JSONL file
 * (or pins to a user-selected session file), hydrates the active last turn when
 * attaching mid-session, tails incrementally, and switches when a new session starts.
 */
export class JsonlSessionAdapter {
  private readonly config: SessionAdapterConfig;
  private scanTimer: NodeJS.Timeout | null = null;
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
    if (this.scanTimer) {
      this.scanNow();
    }
  }

  start(): void {
    if (this.scanTimer) return;
    this.firstAttach = true;
    this.setState('listening');
    this.scanNow();
    this.scanTimer = setInterval(() => {
      this.scanNow();
    }, this.config.scanIntervalMs ?? 1500);
  }

  stop(): void {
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

      let startAtEnd = this.firstAttach || this.pinnedFile !== null;
      let isRecentlyActive = false;
      let fileSize = 0;

      try {
        const st = statSync(target);
        fileSize = st.size;
        isRecentlyActive = Date.now() - st.mtimeMs < LIVE_SESSION_WINDOW_MS;
      } catch {
        // Ignore stat failures
      }

      if (!this.firstAttach && this.pinnedFile === null && fileSize < 16_384) {
        startAtEnd = false;
      }

      const shouldHydrate =
        Boolean(this.config.isTurnStart) &&
        (this.forceHydrateNext ||
          (startAtEnd && isRecentlyActive && (this.firstAttach || this.pinnedFile !== null)));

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
