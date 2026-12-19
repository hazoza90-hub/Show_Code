import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  isCodexTurnStart,
  parseCodexJsonlLine,
} from '../parsers/codexParser.ts';
import type { ParserHelpers } from '../parsers/parserContext.ts';
import { JsonlSessionAdapter } from './jsonlSessionAdapter.ts';

export function findNewestCodexSession(
  sessionsRoot = join(homedir(), '.codex', 'sessions')
): string | null {
  if (!existsSync(sessionsRoot)) return null;

  let bestPath: string | null = null;
  let bestMtime = 0;

  const walk = (dir: string, depth: number): void => {
    if (depth > 4) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    // Sort descending by name so latest year/month/day folders are checked quickly
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try {
          const st = statSync(full);
          if (st.mtimeMs > bestMtime) {
            bestMtime = st.mtimeMs;
            bestPath = full;
          }
        } catch {
          // Ignore
        }
      }
    }
  };

  walk(sessionsRoot, 0);
  return bestPath;
}

export function createCodexAdapter(
  getHelpers: () => ParserHelpers,
  onEvents: (events: ShowCodeEventInput[]) => void,
  onStatusChange?: (state: AdapterState) => void,
  onDirectoryActivity?: () => void,
  sessionsRoot = join(homedir(), '.codex', 'sessions')
): JsonlSessionAdapter {
  return new JsonlSessionAdapter({
    scanIntervalMs: 2000,
    watchRoots: [sessionsRoot],
    onDirectoryActivity,
    findNewestFile: () => findNewestCodexSession(sessionsRoot),
    parseLine: (entry) => parseCodexJsonlLine(entry, getHelpers()),
    isTurnStart: isCodexTurnStart,
    onEvents,
    onStatusChange,
  });
}
