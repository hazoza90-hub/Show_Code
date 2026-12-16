import { computeLineEdits } from './diffEngine.ts';

export interface UnifiedDiffRow {
  kind: 'context' | 'removed' | 'added';
  oldLineNum: number | null;
  newLineNum: number | null;
  text: string;
}

export interface SideBySideDiffPair {
  left: UnifiedDiffRow | null;
  right: UnifiedDiffRow | null;
}

function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n/g, '\n') : text;
}

/**
 * Builds an ordered list of context, removed, and added rows between `oldText` and `newText`
 * with accurate 1-based line numbers for fast inline diff rendering.
 */
export function buildUnifiedDiffRows(
  oldText: string,
  newText: string
): UnifiedDiffRow[] {
  const normOld = normalizeNewlines(oldText);
  const normNew = normalizeNewlines(newText);

  if (normOld === normNew) {
    if (normNew.length === 0) return [];
    return normNew.split('\n').map((text, idx) => ({
      kind: 'context',
      oldLineNum: idx + 1,
      newLineNum: idx + 1,
      text,
    }));
  }

  if (normOld.length === 0) {
    return normNew.split('\n').map((text, idx) => ({
      kind: 'added',
      oldLineNum: null,
      newLineNum: idx + 1,
      text,
    }));
  }

  if (normNew.length === 0) {
    return normOld.split('\n').map((text, idx) => ({
      kind: 'removed',
      oldLineNum: idx + 1,
      newLineNum: null,
      text,
    }));
  }

  const oldLines = normOld.split('\n');
  const ops = computeLineEdits(normOld, normNew);
  const rows: UnifiedDiffRow[] = [];

  let oldCursor = 1;
  let newCursor = 1;

  for (const op of ops) {
    while (oldCursor < op.startLine && oldCursor <= oldLines.length) {
      rows.push({
        kind: 'context',
        oldLineNum: oldCursor,
        newLineNum: newCursor,
        text: oldLines[oldCursor - 1],
      });
      oldCursor += 1;
      newCursor += 1;
    }

    for (const rem of op.removedLines) {
      rows.push({
        kind: 'removed',
        oldLineNum: oldCursor,
        newLineNum: null,
        text: rem,
      });
      oldCursor += 1;
    }

    for (const add of op.addedLines) {
      rows.push({
        kind: 'added',
        oldLineNum: null,
        newLineNum: newCursor,
        text: add,
      });
      newCursor += 1;
    }
  }

  while (oldCursor <= oldLines.length) {
    rows.push({
      kind: 'context',
      oldLineNum: oldCursor,
      newLineNum: newCursor,
      text: oldLines[oldCursor - 1],
    });
    oldCursor += 1;
    newCursor += 1;
  }

  return rows;
}

/**
 * Aligns unified diff rows into paired Left (Original) and Right (Modified) cells
 * for Side-by-Side comparison inside Terminal Grid tiles.
 */
export function buildSideBySideRows(
  oldText: string,
  newText: string
): SideBySideDiffPair[] {
  const unified = buildUnifiedDiffRows(oldText, newText);
  const pairs: SideBySideDiffPair[] = [];

  let i = 0;
  while (i < unified.length) {
    const row = unified[i];
    if (row.kind === 'context') {
      pairs.push({ left: row, right: row });
      i += 1;
      continue;
    }

    const removedBatch: UnifiedDiffRow[] = [];
    while (i < unified.length && unified[i].kind === 'removed') {
      removedBatch.push(unified[i]);
      i += 1;
    }

    const addedBatch: UnifiedDiffRow[] = [];
    while (i < unified.length && unified[i].kind === 'added') {
      addedBatch.push(unified[i]);
      i += 1;
    }

    const maxCount = Math.max(removedBatch.length, addedBatch.length);
    for (let k = 0; k < maxCount; k += 1) {
      pairs.push({
        left: removedBatch[k] ?? null,
        right: addedBatch[k] ?? null,
      });
    }
  }

  return pairs;
}
