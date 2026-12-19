import type { ShowCodeEventInput } from '../../shared/types/events.ts';
import type { DiscoveredSession, SessionLoadMode } from '../../shared/types/ipc.ts';
import { FileSnapshotCache } from './fileSnapshotCache.ts';
import {
  createDefaultParserHelpers,
  parseSqliteSessionLocator,
} from './parsers/parserContext.ts';
import {
  isAntigravityTurnStart,
  parseAntigravityLine,
} from './parsers/antigravityParser.ts';
import {
  isClaudeTurnStart,
  parseClaudeJsonlLine,
} from './parsers/claudeCodeParser.ts';
import {
  isCodexTurnStart,
  parseCodexJsonlLine,
} from './parsers/codexParser.ts';
import { loadOpenCodeSessionEvents } from './parsers/opencodeSqliteParser.ts';
import { loadHermesSessionEvents } from './parsers/hermesParser.ts';
import { loadZadLoopSessionEvents } from './parsers/zadloopParser.ts';
import {
  extractRecentTurnsJsonlLines,
  extractSingleTurnJsonlLines,
} from './jsonlTailer.ts';
import {
  isLocalRecordedTurnStart,
  parseLocalRecordedLine,
} from './localSessionRecorder.ts';

export interface ParsedSessionHistory {
  events: ShowCodeEventInput[];
  totalTurns: number;
  loadedTurns: number;
  hasMoreTurns: boolean;
  loadedTurnIndex?: number;
}

/**
 * Pure session history parser shared between orchestrator (sync test/fallback path)
 * and sessionWorker (non-blocking background Worker thread in Electron).
 */
export function parseSessionHistoryEvents(
  session: DiscoveredSession,
  workspacePath: string | null,
  mode: SessionLoadMode = 'last-3-turns',
  turnIndex?: number,
  cache?: FileSnapshotCache
): ParsedSessionHistory {
  const helpers = createDefaultParserHelpers(cache ?? new FileSnapshotCache(), workspacePath);
  let events: ShowCodeEventInput[] = [];
  let totalTurns = 0;
  let loadedTurns = 0;
  let hasMoreTurns = false;
  let loadedTurnIndex: number | undefined = mode === 'single-turn' ? turnIndex : undefined;

  if (session.agent === 'opencode' || session.agent === 'zcode') {
    const loc = parseSqliteSessionLocator(session.sessionFilePath);
    if (loc) {
      const res = loadOpenCodeSessionEvents(
        session.agent,
        loc.dbPath,
        loc.sessionId,
        mode,
        helpers,
        turnIndex
      );
      events = res.events;
      totalTurns = res.totalTurns;
      loadedTurns = res.loadedTurns;
      hasMoreTurns = totalTurns > loadedTurns;
    }
  } else if (session.agent === 'hermes') {
    const loc = parseSqliteSessionLocator(session.sessionFilePath);
    if (loc) {
      const res = loadHermesSessionEvents(loc.dbPath, loc.sessionId, mode, helpers, turnIndex);
      events = res.events;
      totalTurns = res.totalTurns;
      loadedTurns = res.loadedTurns;
      hasMoreTurns = totalTurns > loadedTurns;
    }
  } else if (session.agent === 'zadloop') {
    const res = loadZadLoopSessionEvents(session.sessionFilePath, mode, helpers, turnIndex);
    events = res.events;
    totalTurns = res.totalTurns;
    loadedTurns = res.loadedTurns;
    hasMoreTurns = totalTurns > loadedTurns;
  } else {
    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : session.agent === 'vscode' || session.agent === 'universal-fs'
            ? isLocalRecordedTurnStart
            : isCodexTurnStart;
    const parseEntry =
      session.agent === 'antigravity'
        ? (entry: unknown) => parseAntigravityLine(entry, helpers)
        : session.agent === 'claude-code'
          ? (entry: unknown) => parseClaudeJsonlLine(entry, helpers)
          : session.agent === 'vscode' || session.agent === 'universal-fs'
            ? (entry: unknown) => parseLocalRecordedLine(entry)
            : (entry: unknown) => parseCodexJsonlLine(entry, helpers);

    let extractedEntries: unknown[];
    if (mode === 'single-turn' && typeof turnIndex === 'number' && turnIndex >= 1) {
      const single = extractSingleTurnJsonlLines(
        session.sessionFilePath,
        isTurnStart,
        turnIndex
      );
      extractedEntries = single.entries;
      totalTurns = single.totalTurns;
      loadedTurns = single.entries.length > 0 ? 1 : 0;
      hasMoreTurns = single.totalTurns > 1;
      loadedTurnIndex = turnIndex;
    } else {
      const extracted = extractRecentTurnsJsonlLines(
        session.sessionFilePath,
        isTurnStart,
        mode === 'full' ? 'all' : 3
      );
      extractedEntries = extracted.entries;
      totalTurns = extracted.totalTurns;
      loadedTurns = extracted.loadedTurns;
      hasMoreTurns = extracted.hasMoreTurns;
    }

    for (const entry of extractedEntries) {
      const evts = parseEntry(entry);
      for (const evt of evts) {
        events.push(evt);
      }
    }
  }

  return {
    events,
    totalTurns,
    loadedTurns,
    hasMoreTurns,
    loadedTurnIndex,
  };
}
