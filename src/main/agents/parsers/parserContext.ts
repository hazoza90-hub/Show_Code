import { resolve } from 'node:path';
import { computeLineEdits } from '../../../shared/lib/diffEngine.ts';
import type { FileSnapshotCache } from '../fileSnapshotCache.ts';
import {
  guessLanguageFromPath,
  isInternalAgentPath,
  safeReadTextFile,
} from '../fileSnapshotCache.ts';

export interface ParserHelpers {
  cache: FileSnapshotCache;
  readFile: (filePath: string) => string | null;
  activeWorkspace?: string | null;
}

export function createDefaultParserHelpers(
  cache: FileSnapshotCache,
  activeWorkspace?: string | null
): ParserHelpers {
  return {
    cache,
    readFile: safeReadTextFile,
    activeWorkspace,
  };
}

export function shouldIgnoreToolFile(
  filePath: string,
  activeWorkspace?: string | null
): boolean {
  if (!filePath) return true;
  if (!isInternalAgentPath(filePath)) return false;
  if (!activeWorkspace) return true;
  const normFile = resolve(filePath).toLowerCase();
  const normWs = resolve(activeWorkspace).toLowerCase();
  return !normFile.startsWith(normWs);
}

export function resolveToolPath(
  rawPath: string,
  cwd?: string | null
): string {
  if (!rawPath) return '';
  if (/^[A-Za-z]:[/\\]/.test(rawPath) || rawPath.startsWith('/')) {
    return resolve(rawPath);
  }
  return cwd ? resolve(cwd, rawPath) : resolve(rawPath);
}

export function countLineDiff(
  oldText: string,
  newText: string
): { linesAdded: number; linesRemoved: number } {
  const ops = computeLineEdits(oldText, newText);
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const op of ops) {
    linesAdded += op.addedLines.length;
    linesRemoved += op.removedLines.length;
  }
  return { linesAdded, linesRemoved };
}

export function languageFor(filePath: string): string {
  return guessLanguageFromPath(filePath);
}
