import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  isAntigravityTurnStart,
  parseAntigravityLine,
} from '../parsers/antigravityParser.ts';
import type { ParserHelpers } from '../parsers/parserContext.ts';
import { JsonlSessionAdapter } from './jsonlSessionAdapter.ts';

export function resolveAntigravityLogFile(convDir: string): string | null {
  const fullPath = join(convDir, '.system_generated', 'logs', 'transcript_full.jsonl');
  if (existsSync(fullPath)) return fullPath;
  const compactPath = join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
  if (existsSync(compactPath)) return compactPath;
  return null;
}

export function findNewestAntigravityTranscript(
  brainRoot = join(homedir(), '.gemini', 'antigravity', 'brain')
): string | null {
  if (!existsSync(brainRoot)) return null;
  let dirs;
  try {
    dirs = readdirSync(brainRoot, { withFileTypes: true });
  } catch {
    return null;
  }

  let bestPath: string | null = null;
  let bestMtime = 0;

  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const candidate = resolveAntigravityLogFile(join(brainRoot, d.name));
    if (!candidate) continue;
    try {
      const st = statSync(candidate);
      if (st.isFile() && st.mtimeMs > bestMtime) {
        bestMtime = st.mtimeMs;
        bestPath = candidate;
      }
    } catch {
      // Ignore missing transcript
    }
  }

  return bestPath;
}

export function createAntigravityAdapter(
  getHelpers: () => ParserHelpers,
  onEvents: (events: ShowCodeEventInput[]) => void,
  onStatusChange?: (state: AdapterState) => void,
  onDirectoryActivity?: () => void,
  brainRoot = join(homedir(), '.gemini', 'antigravity', 'brain')
): JsonlSessionAdapter {
  return new JsonlSessionAdapter({
    scanIntervalMs: 1500,
    watchRoots: [brainRoot],
    onDirectoryActivity,
    findNewestFile: () => findNewestAntigravityTranscript(brainRoot),
    parseLine: (entry) => parseAntigravityLine(entry, getHelpers()),
    isTurnStart: isAntigravityTurnStart,
    onEvents,
    onStatusChange,
  });
}
