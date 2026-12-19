import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { DiscoveredSession, SessionLoadMode } from '../../shared/types/ipc.ts';
import { discoverAllSessions, discoverSessionsForWorkspace } from './sessionDiscovery.ts';
import {
  parseSessionHistoryEvents,
  type ParsedSessionHistory,
} from './sessionHistoryParser.ts';

interface PendingCall {
  kind: 'discover-all-sessions' | 'discover-workspace-sessions' | 'parse-session-history';
  resolve: (value: unknown) => void;
}

const EMPTY_PARSED: ParsedSessionHistory = {
  events: [],
  totalTurns: 0,
  loadedTurns: 0,
  hasMoreTurns: false,
};

class SessionWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private readonly pending = new Map<number, PendingCall>();

  private getWorkerPath(): string | null {
    if (typeof __dirname === 'undefined') return null;
    const candidate = join(__dirname, 'sessionWorker.js');
    return existsSync(candidate) ? candidate : null;
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    const workerPath = this.getWorkerPath();
    if (!workerPath) return null;

    try {
      const worker = new Worker(workerPath);
      worker.on(
        'message',
        (msg: {
          id: number;
          ok: boolean;
          sessions?: DiscoveredSession[];
          parsed?: ParsedSessionHistory;
        }) => {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (!msg.ok) {
            entry.resolve(entry.kind === 'parse-session-history' ? EMPTY_PARSED : []);
            return;
          }
          if (entry.kind === 'discover-all-sessions' || entry.kind === 'discover-workspace-sessions') {
            entry.resolve(msg.sessions ?? []);
          } else {
            entry.resolve(msg.parsed ?? EMPTY_PARSED);
          }
        }
      );

      worker.on('error', () => {
        this.dispose();
      });

      worker.on('exit', () => {
        if (this.worker === worker) {
          this.worker = null;
          this.resolveAllEmpty();
        }
      });

      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  private resolveAllEmpty(): void {
    for (const entry of this.pending.values()) {
      entry.resolve(entry.kind === 'parse-session-history' ? EMPTY_PARSED : []);
    }
    this.pending.clear();
  }

  async discoverAllSessions(): Promise<DiscoveredSession[]> {
    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      return await new Promise<DiscoveredSession[]>((resolve) => {
        this.pending.set(id, {
          kind: 'discover-all-sessions',
          resolve: (val) => resolve(val as DiscoveredSession[]),
        });
        worker.postMessage({
          id,
          kind: 'discover-all-sessions',
        });
      });
    }
    return discoverAllSessions();
  }

  async discoverWorkspaceSessions(workspacePath: string): Promise<DiscoveredSession[]> {
    if (!workspacePath) return [];
    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      return await new Promise<DiscoveredSession[]>((resolve) => {
        this.pending.set(id, {
          kind: 'discover-workspace-sessions',
          resolve: (val) => resolve(val as DiscoveredSession[]),
        });
        worker.postMessage({
          id,
          kind: 'discover-workspace-sessions',
          workspacePath,
        });
      });
    }
    return discoverSessionsForWorkspace(workspacePath);
  }

  async parseSessionHistory(
    session: DiscoveredSession,
    workspacePath: string | null,
    mode: SessionLoadMode = 'last-3-turns',
    turnIndex?: number
  ): Promise<ParsedSessionHistory> {
    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      return await new Promise<ParsedSessionHistory>((resolve) => {
        this.pending.set(id, {
          kind: 'parse-session-history',
          resolve: (val) => resolve(val as ParsedSessionHistory),
        });
        worker.postMessage({
          id,
          kind: 'parse-session-history',
          session,
          workspacePath,
          mode,
          turnIndex,
        });
      });
    }
    return parseSessionHistoryEvents(session, workspacePath, mode, turnIndex);
  }

  dispose(): void {
    const old = this.worker;
    this.worker = null;
    this.resolveAllEmpty();
    if (old) {
      void old.terminate();
    }
  }
}

export const sessionWorkerClient = new SessionWorkerClient();
