import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { ShowCodeEventInput } from '../../shared/types/events.ts';
import type { DiscoveredSession } from '../../shared/types/ipc.ts';
import type { LocalSessionRecorderSettings } from '../../shared/types/settings.ts';
import { isUnsafeWorkspaceRoot, normalizePathKey } from './fileSnapshotCache.ts';
import { countLineDiff } from './parsers/parserContext.ts';

const MAX_LOCAL_SESSION_BYTES = 12 * 1024 * 1024;
const MAX_SNAPSHOT_CHARS = 350_000;
const LIVE_THRESHOLD_MS = 90_000;

interface ActiveLocalSessionState {
  sessionId: string;
  filePath: string;
  agent: 'vscode' | 'universal-fs';
  workspacePath: string;
  lastEventAt: number;
  byteSize: number;
  hasTurnStart: boolean;
}

interface LocalMetaCacheEntry {
  mtimeMs: number;
  sessionId: string;
  agent: 'vscode' | 'universal-fs';
  workspacePath: string | null;
  title?: string;
}

const localMetaCache = new Map<string, LocalMetaCacheEntry>();

export function resolveLocalSessionsRoot(overrideRoot?: string): string {
  if (overrideRoot) return overrideRoot;
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    return join(local, 'ShowCode', 'sessions');
  }
  return join(homedir(), '.showcode', 'sessions');
}

function readHeadAndTail(filePath: string, size: number): { head: string; tail: string } {
  const headLen = Math.min(size, 8_192);
  const tailLen = Math.min(size, 32_768);
  const tailStart = Math.max(0, size - tailLen);
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    const headBuf = Buffer.allocUnsafe(headLen);
    const hRead = readSync(fd, headBuf, 0, headLen, 0);
    const head = headBuf.subarray(0, hRead).toString('utf-8');

    let tail = head;
    if (tailStart > 0 || tailLen > headLen) {
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const tRead = readSync(fd, tailBuf, 0, tailLen, tailStart);
      tail = tailBuf.subarray(0, tRead).toString('utf-8');
    }
    return { head, tail };
  } catch {
    return { head: '', tail: '' };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore
      }
    }
  }
}

function parseMetaFromFile(filePath: string, size: number, mtimeMs: number): LocalMetaCacheEntry | null {
  const cached = localMetaCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) return cached;

  const { head, tail } = readHeadAndTail(filePath, size);
  if (!head) return null;

  let sessionId = basename(filePath, '.jsonl');
  let agent: 'vscode' | 'universal-fs' = 'vscode';
  let workspacePath: string | null = null;
  let title: string | undefined;

  for (const raw of head.split('\n')) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj.type === 'session_meta') {
        if (typeof obj.sessionId === 'string' && obj.sessionId) sessionId = obj.sessionId;
        if (obj.agent === 'vscode' || obj.agent === 'universal-fs') agent = obj.agent;
        if (typeof obj.workspacePath === 'string' && obj.workspacePath) {
          workspacePath = resolve(obj.workspacePath);
        }
        if (typeof obj.title === 'string' && obj.title) title = obj.title;
      } else if (!title && obj.type === 'turn:start' && typeof obj.promptSummary === 'string') {
        title = obj.promptSummary;
      }
    } catch {
      // Ignore partial line
    }
  }

  if (!title) {
    for (const raw of tail.split('\n').reverse()) {
      const trimmed = raw.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        if (typeof obj.filePath === 'string' && obj.filePath) {
          title = `Edited ${basename(obj.filePath)}`;
          break;
        }
        if (obj.type === 'turn:start' && typeof obj.promptSummary === 'string') {
          title = obj.promptSummary;
          break;
        }
      } catch {
        // Ignore
      }
    }
  }

  if (localMetaCache.size > 400) localMetaCache.clear();
  const entry: LocalMetaCacheEntry = { mtimeMs, sessionId, agent, workspacePath, title };
  localMetaCache.set(filePath, entry);
  return entry;
}

export function discoverLocalRecordedSessions(
  overrideRoot?: string,
  workspaceFilter?: string,
  now = Date.now(),
  limit = 40
): DiscoveredSession[] {
  const root = resolveLocalSessionsRoot(overrideRoot);
  if (!existsSync(root)) return [];

  const files: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
  try {
    for (const ent of readdirSync(root, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.jsonl')) continue;
      const full = join(root, ent.name);
      try {
        const st = statSync(full);
        if (st.size > 0) {
          files.push({ filePath: full, size: st.size, mtimeMs: st.mtimeMs });
        }
      } catch {
        // Ignore transient errors
      }
    }
  } catch {
    return [];
  }

  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const filterKey = workspaceFilter ? normalizePathKey(resolve(workspaceFilter)) : null;
  const results: DiscoveredSession[] = [];

  for (const f of files.slice(0, limit * 3)) {
    const meta = parseMetaFromFile(f.filePath, f.size, f.mtimeMs);
    if (!meta) continue;
    if (
      filterKey &&
      (!meta.workspacePath || normalizePathKey(meta.workspacePath) !== filterKey)
    ) {
      continue;
    }
    results.push({
      id: `local:${meta.sessionId}`,
      agent: meta.agent,
      sessionFilePath: f.filePath,
      workspacePath: meta.workspacePath,
      workspaceName: meta.workspacePath
        ? basename(meta.workspacePath)
        : meta.agent === 'vscode'
          ? 'VS Code Live'
          : 'Local Editor',
      title: meta.title,
      lastActiveAt: f.mtimeMs,
      isLive: now - f.mtimeMs <= LIVE_THRESHOLD_MS,
    });
    if (results.length >= limit) break;
  }

  return results;
}

export function isLocalRecordedTurnStart(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  return (obj as Record<string, unknown>).type === 'turn:start';
}

const RECORDABLE_EVENT_TYPES = new Set<string>([
  'turn:start',
  'file:open',
  'file:read',
  'file:edit:start',
  'file:edit:apply',
  'file:create',
  'file:delete',
  'agent:status',
  'terminal:output',
]);

export function parseLocalRecordedLine(obj: unknown): ShowCodeEventInput[] {
  if (!obj || typeof obj !== 'object') return [];
  const rec = obj as Record<string, unknown>;
  if (typeof rec.type !== 'string' || !RECORDABLE_EVENT_TYPES.has(rec.type)) {
    return [];
  }
  return [rec as unknown as ShowCodeEventInput];
}

function sanitizeEventForStorage(
  evt: ShowCodeEventInput,
  ts: number
): ShowCodeEventInput | null {
  if (!RECORDABLE_EVENT_TYPES.has(evt.type)) return null;
  const copy = { ...evt, timestamp: evt.timestamp ?? ts } as Record<string, unknown>;
  delete copy.hydrated;

  for (const key of ['content', 'oldContent', 'newContent'] as const) {
    const val = copy[key];
    if (typeof val === 'string' && val.length > MAX_SNAPSHOT_CHARS) {
      copy[key] = val.slice(0, MAX_SNAPSHOT_CHARS);
    }
  }
  return copy as unknown as ShowCodeEventInput;
}

interface PendingVscodeEdit {
  wsKey: string;
  agent: 'vscode';
  workspacePath: string;
  filePath: string;
  firstOldContent: string;
  latestEvent: Extract<ShowCodeEventInput, { type: 'file:edit:apply' }>;
  timestamp: number;
  timer: ReturnType<typeof setTimeout>;
}

export class LocalSessionRecorder {
  private readonly sessionsRootOverride?: string;
  private readonly coalesceMs: number;
  private readonly activeByKey = new Map<string, ActiveLocalSessionState>();
  private readonly pendingEdits = new Map<string, PendingVscodeEdit>();
  private readonly forceNewWorkspaceKeys = new Set<string>();
  private settings: LocalSessionRecorderSettings = {
    enabled: true,
    splitMode: 'idle-or-reopen',
    idleMinutes: 30,
  };

  constructor(sessionsRootOverride?: string, options?: { coalesceMs?: number }) {
    this.sessionsRootOverride = sessionsRootOverride;
    this.coalesceMs = options?.coalesceMs ?? 1000;
  }

  configure(settings: LocalSessionRecorderSettings): void {
    const mins = Number(settings.idleMinutes);
    this.settings = {
      enabled: Boolean(settings.enabled),
      splitMode: settings.splitMode === 'never' ? 'never' : 'idle-or-reopen',
      idleMinutes: Number.isFinite(mins) ? Math.max(1, Math.min(1440, Math.round(mins))) : 30,
    };
  }

  private writeSanitizedEventNow(
    evt: ShowCodeEventInput,
    ts: number
  ): void {
    if (evt.hydrated) return;
    if (evt.agent !== 'vscode' && evt.agent !== 'universal-fs') return;
    if (!evt.workspacePath || isUnsafeWorkspaceRoot(evt.workspacePath)) return;

    const sanitized = sanitizeEventForStorage(evt, ts);
    if (!sanitized) return;

    const fileLabel =
      'filePath' in sanitized && sanitized.filePath
        ? `${basename(sanitized.filePath)}`
        : undefined;
    const state = this.ensureSessionForEvent(
      evt.agent,
      evt.workspacePath,
      ts,
      fileLabel ? `${evt.agent === 'vscode' ? 'VS Code' : 'Local'}: ${fileLabel}` : undefined
    );

    const line = JSON.stringify(sanitized) + '\n';
    try {
      appendFileSync(state.filePath, line, 'utf-8');
      state.lastEventAt = ts;
      state.byteSize += Buffer.byteLength(line, 'utf-8');
    } catch {
      // Ignore transient write failures
    }
  }

  private flushPendingKey(editKey: string): void {
    const pending = this.pendingEdits.get(editKey);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingEdits.delete(editKey);
    this.writeSanitizedEventNow(pending.latestEvent, pending.timestamp);
  }

  private flushOtherPendingForWorkspace(
    wsKey: string,
    keepEditKey?: string
  ): void {
    for (const [key, entry] of [...this.pendingEdits.entries()]) {
      if (entry.wsKey === wsKey && key !== keepEditKey) {
        this.flushPendingKey(key);
      }
    }
  }

  flushAll(workspacePath?: string | null): void {
    const wsKey =
      workspacePath && !isUnsafeWorkspaceRoot(workspacePath)
        ? normalizePathKey(resolve(workspacePath))
        : null;
    for (const [key, entry] of [...this.pendingEdits.entries()]) {
      if (!wsKey || entry.wsKey === wsKey) {
        this.flushPendingKey(key);
      }
    }
  }

  startNewSession(workspacePath?: string | null): string {
    this.flushAll(workspacePath);
    const sessionId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (workspacePath && !isUnsafeWorkspaceRoot(workspacePath)) {
      const wsKey = normalizePathKey(resolve(workspacePath));
      for (const k of [...this.activeByKey.keys()]) {
        if (k.startsWith(`${wsKey}|`)) {
          this.activeByKey.delete(k);
        }
      }
      this.forceNewWorkspaceKeys.add(`${wsKey}|vscode`);
      this.forceNewWorkspaceKeys.add(`${wsKey}|universal-fs`);
    } else {
      this.activeByKey.clear();
      this.forceNewWorkspaceKeys.add('__all__');
    }
    return sessionId;
  }

  private findLatestDiskSession(
    wsKey: string,
    agent: 'vscode' | 'universal-fs'
  ): ActiveLocalSessionState | null {
    const found = discoverLocalRecordedSessions(this.sessionsRootOverride, undefined, Date.now(), 50);
    for (const item of found) {
      if (item.agent !== agent || !item.workspacePath) continue;
      if (normalizePathKey(item.workspacePath) !== wsKey) continue;
      try {
        const st = statSync(item.sessionFilePath);
        if (st.size >= MAX_LOCAL_SESSION_BYTES) continue;
        return {
          sessionId: item.id.replace(/^local:/, ''),
          filePath: item.sessionFilePath,
          agent,
          workspacePath: item.workspacePath,
          lastEventAt: item.lastActiveAt,
          byteSize: st.size,
          hasTurnStart: true,
        };
      } catch {
        continue;
      }
    }
    return null;
  }

  private ensureSessionForEvent(
    agent: 'vscode' | 'universal-fs',
    workspacePath: string,
    now: number,
    initialLabel?: string
  ): ActiveLocalSessionState {
    const resolvedWs = resolve(workspacePath);
    const wsKey = normalizePathKey(resolvedWs);
    const stateKey = `${wsKey}|${agent}`;
    const forceNew =
      this.forceNewWorkspaceKeys.delete(stateKey) ||
      this.forceNewWorkspaceKeys.delete('__all__');

    let cur = !forceNew ? this.activeByKey.get(stateKey) : undefined;
    if (cur) {
      const idleMs = Math.max(1, this.settings.idleMinutes) * 60_000;
      const idleExceeded =
        this.settings.splitMode === 'idle-or-reopen' && now - cur.lastEventAt > idleMs;
      if (idleExceeded || cur.byteSize >= MAX_LOCAL_SESSION_BYTES) {
        cur = undefined;
      }
    }

    if (!cur && !forceNew && this.settings.splitMode === 'never') {
      cur = this.findLatestDiskSession(wsKey, agent) ?? undefined;
    }

    if (!cur) {
      const root = resolveLocalSessionsRoot(this.sessionsRootOverride);
      mkdirSync(root, { recursive: true });
      const sessionId = `rec_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const filePath = join(root, `${agent}_${now}_${sessionId.slice(-5)}.jsonl`);
      const metaLine =
        JSON.stringify({
          type: 'session_meta',
          sessionId,
          agent,
          workspacePath: resolvedWs,
          startedAt: now,
        }) + '\n';
      const turnSummary =
        initialLabel || (agent === 'vscode' ? 'VS Code Live Session' : 'Local Editor Session');
      const turnLine =
        JSON.stringify({
          type: 'turn:start',
          agent,
          timestamp: now,
          workspacePath: resolvedWs,
          promptSummary: turnSummary,
        }) + '\n';

      appendFileSync(filePath, metaLine + turnLine, 'utf-8');
      cur = {
        sessionId,
        filePath,
        agent,
        workspacePath: resolvedWs,
        lastEventAt: now,
        byteSize: Buffer.byteLength(metaLine + turnLine, 'utf-8'),
        hasTurnStart: true,
      };
    }

    this.activeByKey.set(stateKey, cur);
    return cur;
  }

  recordEvents(events: ShowCodeEventInput[], now = Date.now()): void {
    if (!this.settings.enabled || events.length === 0) return;

    for (const evt of events) {
      if (evt.hydrated) continue;
      if (evt.agent !== 'vscode' && evt.agent !== 'universal-fs') continue;
      if (!evt.workspacePath || isUnsafeWorkspaceRoot(evt.workspacePath)) continue;

      const ts = evt.timestamp ?? now;
      const wsKey = normalizePathKey(resolve(evt.workspacePath));

      if (evt.agent === 'vscode' && evt.type === 'file:edit:apply' && this.coalesceMs > 0) {
        const editKey = `${wsKey}|${normalizePathKey(resolve(evt.filePath))}`;
        this.flushOtherPendingForWorkspace(wsKey, editKey);

        let existing = this.pendingEdits.get(editKey);
        if (existing && Math.abs(ts - existing.timestamp) > this.coalesceMs) {
          this.flushPendingKey(editKey);
          existing = undefined;
        }
        const firstOldContent = existing ? existing.firstOldContent : evt.oldContent;
        const diff = countLineDiff(firstOldContent, evt.newContent);
        const mergedEvent: Extract<ShowCodeEventInput, { type: 'file:edit:apply' }> = {
          ...evt,
          timestamp: ts,
          oldContent: firstOldContent,
          linesAdded: diff.linesAdded,
          linesRemoved: diff.linesRemoved,
        };

        if (existing) {
          clearTimeout(existing.timer);
        }
        const timer = setTimeout(() => {
          this.flushPendingKey(editKey);
        }, this.coalesceMs);
        timer.unref?.();

        this.pendingEdits.set(editKey, {
          wsKey,
          agent: 'vscode',
          workspacePath: evt.workspacePath,
          filePath: evt.filePath,
          firstOldContent,
          latestEvent: mergedEvent,
          timestamp: ts,
          timer,
        });
        continue;
      }

      if (evt.agent === 'vscode') {
        this.flushOtherPendingForWorkspace(wsKey);
      }
      this.writeSanitizedEventNow(evt, ts);
    }
  }
}
