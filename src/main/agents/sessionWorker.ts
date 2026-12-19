import { parentPort } from 'node:worker_threads';
import type { DiscoveredSession, SessionLoadMode } from '../../shared/types/ipc.ts';
import { discoverAllSessions, discoverSessionsForWorkspace } from './sessionDiscovery.ts';
import { parseSessionHistoryEvents } from './sessionHistoryParser.ts';

type SessionWorkerRequest =
  | {
      id: number;
      kind: 'discover-all-sessions';
    }
  | {
      id: number;
      kind: 'discover-workspace-sessions';
      workspacePath: string;
    }
  | {
      id: number;
      kind: 'parse-session-history';
      session: DiscoveredSession;
      workspacePath: string | null;
      mode: SessionLoadMode;
      turnIndex?: number;
    };

if (parentPort) {
  const port = parentPort;
  port.on('message', (msg: SessionWorkerRequest) => {
    try {
      if (msg.kind === 'discover-all-sessions') {
        const sessions = discoverAllSessions();
        port.postMessage({
          id: msg.id,
          ok: true,
          sessions,
        });
        return;
      }

      if (msg.kind === 'discover-workspace-sessions') {
        const sessions = discoverSessionsForWorkspace(msg.workspacePath);
        port.postMessage({
          id: msg.id,
          ok: true,
          sessions,
        });
        return;
      }

      if (msg.kind === 'parse-session-history') {
        const parsed = parseSessionHistoryEvents(
          msg.session,
          msg.workspacePath,
          msg.mode,
          msg.turnIndex
        );
        port.postMessage({
          id: msg.id,
          ok: true,
          parsed,
        });
      }
    } catch (err) {
      port.postMessage({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
