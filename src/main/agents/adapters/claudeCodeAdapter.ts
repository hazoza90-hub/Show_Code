import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  isClaudeTurnStart,
  parseClaudeJsonlLine,
} from '../parsers/claudeCodeParser.ts';
import type { ParserHelpers } from '../parsers/parserContext.ts';
import { JsonlSessionAdapter } from './jsonlSessionAdapter.ts';

export function findNewestClaudeSession(
  projectsRoot = join(homedir(), '.claude', 'projects')
): string | null {
  if (!existsSync(projectsRoot)) return null;
  let projDirs;
  try {
    projDirs = readdirSync(projectsRoot, { withFileTypes: true });
  } catch {
    return null;
  }

  let bestPath: string | null = null;
  let bestMtime = 0;

  for (const proj of projDirs) {
    if (!proj.isDirectory()) continue;
    const dirPath = join(projectsRoot, proj.name);
    let files;
    try {
      files = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const f of files) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
      const full = join(dirPath, f.name);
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

  return bestPath;
}

export function createClaudeCodeAdapter(
  getHelpers: () => ParserHelpers,
  onEvents: (events: ShowCodeEventInput[]) => void,
  onStatusChange?: (state: AdapterState) => void,
  onDirectoryActivity?: () => void,
  projectsRoot = join(homedir(), '.claude', 'projects')
): JsonlSessionAdapter {
  return new JsonlSessionAdapter({
    scanIntervalMs: 1500,
    watchRoots: [projectsRoot],
    onDirectoryActivity,
    findNewestFile: () => findNewestClaudeSession(projectsRoot),
    parseLine: (entry) => parseClaudeJsonlLine(entry, getHelpers()),
    isTurnStart: isClaudeTurnStart,
    onEvents,
    onStatusChange,
  });
}
