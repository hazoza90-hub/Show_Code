import { statSync } from 'node:fs';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import type { ParserHelpers } from '../parsers/parserContext.ts';
import { pollOpenCodeIncrementalParts } from '../parsers/opencodeSqliteParser.ts';
import { pollHermesIncrementalMessages } from '../parsers/hermesParser.ts';

const LIVE_WINDOW_MS = 10 * 60_000;

export interface SqliteSessionAdapterConfig {
  agent: 'opencode' | 'zcode' | 'hermes';
  resolveDbPaths: () => string[];
  getHelpers: () => ParserHelpers;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onStatusChange?: (state: AdapterState) => void;
  pollIntervalMs?: number;
}

/**
 * Live non-blocking read-only SQLite polling adapter for OpenCode, ZCode, and Hermes Agent.
 */
export class SqliteSessionAdapter {
  private readonly config: SqliteSessionAdapterConfig;
  private timer: NodeJS.Timeout | null = null;
  private state: AdapterState = 'off';
  private activeSessionId: string | null = null;
  private pinnedRawSessionId: string | null = null;
  private pinnedDbPath: string | null = null;
  private cursorId = 0;
  private lastStatKey = '';

  constructor(config: SqliteSessionAdapterConfig) {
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

  pinSession(dbPath: string | null, rawSessionId: string | null): void {
    this.pinnedDbPath = dbPath;
    this.pinnedRawSessionId = rawSessionId;
    this.activeSessionId = null;
    this.cursorId = 0;
    this.lastStatKey = '';
    if (this.timer) this.pollNow();
  }

  start(): void {
    if (this.timer) return;
    this.setState('listening');
    this.pollNow();
    this.timer = setInterval(() => this.pollNow(), this.config.pollIntervalMs ?? 1500);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.activeSessionId = null;
    this.cursorId = 0;
    this.lastStatKey = '';
    this.setState('off');
  }

  private getDbStatKey(dbPath: string): string {
    const parts: string[] = [dbPath];
    for (const suffix of ['', '-wal']) {
      try {
        const st = statSync(dbPath + suffix);
        parts.push(`${st.size}:${Math.floor(st.mtimeMs)}`);
      } catch {
        parts.push('0');
      }
    }
    return parts.join('|');
  }

  private pollNow(): void {
    const dbPath = this.pinnedDbPath ?? this.config.resolveDbPaths()[0] ?? null;
    if (!dbPath) {
      this.setState('listening');
      return;
    }

    const statKey = this.getDbStatKey(dbPath);
    if (this.activeSessionId && statKey === this.lastStatKey) {
      return;
    }
    this.lastStatKey = statKey;

    const helpers = this.config.getHelpers();
    if (this.config.agent === 'hermes') {
      const res = pollHermesIncrementalMessages({
        dbPath,
        pinnedRawSessionId: this.pinnedRawSessionId,
        sinceMessageId: this.cursorId,
        activeSessionId: this.activeSessionId,
        helpers,
      });
      this.activeSessionId = res.activeSessionId;
      this.cursorId = res.nextSinceMessageId;
      if (res.maxActivityTs && Date.now() - res.maxActivityTs < LIVE_WINDOW_MS) {
        this.setState('connected');
      } else {
        this.setState('listening');
      }
      if (res.events.length > 0) {
        this.setState('connected');
        this.config.onEvents(res.events);
      }
      return;
    }

    const res = pollOpenCodeIncrementalParts({
      agent: this.config.agent,
      dbPath,
      pinnedRawSessionId: this.pinnedRawSessionId,
      sinceRowId: this.cursorId,
      activeSessionId: this.activeSessionId,
      helpers,
    });
    this.activeSessionId = res.activeSessionId;
    this.cursorId = res.nextSinceRowId;
    if (res.maxActivityTs && Date.now() - res.maxActivityTs < LIVE_WINDOW_MS) {
      this.setState('connected');
    } else {
      this.setState('listening');
    }
    if (res.events.length > 0) {
      this.setState('connected');
      this.config.onEvents(res.events);
    }
  }
}
