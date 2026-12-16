import type { VscodeSpotlightScope } from '../../../shared/types/settings';

export interface LiveInlineChange {
  /** 1-based line number in newContent */
  lineNumber: number;
  kind: 'modified' | 'added';
  /** 1-based inclusive startCol, exclusive endCol */
  addedRanges: Array<{ startCol: number; endCol: number }>;
  deletedGhost?: {
    /** 1-based column in new line where removed text belonged */
    col: number;
    text: string;
  };
}

export interface LiveDeletedLineGhost {
  /** 0 = before line 1, N = right after line N in newContent */
  afterLineNumber: number;
  text: string;
}

export interface LiveSpotlightState {
  tick: number;
  kind: 'edit' | 'cursor';
  focusLine: number;
  focusStartLine: number;
  focusEndLine: number;
  lineChanges: LiveInlineChange[];
  deletedLineGhosts: LiveDeletedLineGhost[];
  updatedAt: number;
}

function getIndentWidth(line: string): number {
  let indent = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === ' ') indent += 1;
    else if (ch === '\t') indent += 4;
    else break;
  }
  return indent;
}

function findPythonEnclosingBlock(
  lines: string[],
  targetIdx: number
): { startLine: number; endLine: number } | null {
  const candidates: Array<{ startLine: number; endLine: number }> = [];

  for (let i = 0; i <= targetIdx; i += 1) {
    const line = lines[i] ?? '';
    if (!/^\s*(?:async\s+def|def|class)\b/.test(line)) continue;
    const baseIndent = getIndentWidth(line);
    let endIdx = i;
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j] ?? '';
      const trimmed = next.trim();
      if (trimmed.length === 0 || trimmed.startsWith('#')) {
        continue;
      }
      if (getIndentWidth(next) <= baseIndent) {
        break;
      }
      endIdx = j;
    }
    if (targetIdx >= i && targetIdx <= endIdx) {
      candidates.push({ startLine: i + 1, endLine: endIdx + 1 });
    }
  }

  if (candidates.length === 0) return null;
  // Pick the innermost enclosing function/class block
  candidates.sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine));
  return candidates[0];
}

function findBraceEnclosingBlock(
  lines: string[],
  targetIdx: number
): { startLine: number; endLine: number } | null {
  const stack: number[] = [];
  const candidates: Array<{ startLine: number; endLine: number }> = [];
  let inBlockComment = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx] ?? '';
    let inString: string | null = null;

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const next = line[i + 1];

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i += 1;
        }
        continue;
      }
      if (inString) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === inString) {
          inString = null;
        }
        continue;
      }
      if (ch === '/' && next === '/') {
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inString = ch;
        continue;
      }
      if (ch === '{') {
        stack.push(lineIdx);
      } else if (ch === '}' && stack.length > 0) {
        const openIdx = stack.pop()!;
        if (openIdx <= targetIdx && targetIdx <= lineIdx) {
          // Include preceding signature line if '{' sits alone on its line
          const openLineTrimmed = (lines[openIdx] ?? '').trim();
          const headerStartIdx =
            openLineTrimmed === '{' && openIdx > 0 ? openIdx - 1 : openIdx;
          candidates.push({
            startLine: headerStartIdx + 1,
            endLine: lineIdx + 1,
          });
        }
      }
    }
  }

  // Handle unclosed brace blocks while typing a new function
  for (const openIdx of stack) {
    if (openIdx <= targetIdx) {
      const openLineTrimmed = (lines[openIdx] ?? '').trim();
      const headerStartIdx =
        openLineTrimmed === '{' && openIdx > 0 ? openIdx - 1 : openIdx;
      candidates.push({
        startLine: headerStartIdx + 1,
        endLine: Math.min(lines.length, Math.max(targetIdx + 6, openIdx + 20)),
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine));
  return candidates[0];
}

export function detectEnclosingBlockRange(
  lines: string[],
  targetLine1Based: number,
  language: string
): { startLine: number; endLine: number } {
  const total = Math.max(1, lines.length);
  const clampedLine = Math.max(1, Math.min(total, Math.floor(targetLine1Based || 1)));
  const idx = clampedLine - 1;
  const lang = (language || '').toLowerCase();

  const isPythonLike =
    lang === 'python' || lang === 'yaml' || lang === 'nim' || lang === 'coffeescript';

  const block = isPythonLike
    ? findPythonEnclosingBlock(lines, idx)
    : findBraceEnclosingBlock(lines, idx);

  if (!block) {
    return {
      startLine: Math.max(1, clampedLine - 2),
      endLine: Math.min(total, clampedLine + 2),
    };
  }

  // Cap overly huge outer blocks (>120 lines) to keep dimming effective
  if (block.endLine - block.startLine > 120) {
    return {
      startLine: Math.max(1, clampedLine - 12),
      endLine: Math.min(total, clampedLine + 12),
    };
  }

  return {
    startLine: Math.max(1, block.startLine),
    endLine: Math.min(total, block.endLine),
  };
}

export function computeFocusRange(
  lines: string[],
  focusLine: number,
  scope: VscodeSpotlightScope,
  language: string
): { startLine: number; endLine: number } {
  const total = Math.max(1, lines.length);
  const clamped = Math.max(1, Math.min(total, Math.floor(focusLine || 1)));
  if (scope === 'line') {
    return {
      startLine: Math.max(1, clamped - 2),
      endLine: Math.min(total, clamped + 2),
    };
  }
  return detectEnclosingBlockRange(lines, clamped, language);
}

export function computeInstantLiveDiff(
  oldContent: string,
  newContent: string,
  hintLine?: number
): {
  focusLine: number;
  lineChanges: LiveInlineChange[];
  deletedLineGhosts: LiveDeletedLineGhost[];
} {
  const oldLines = oldContent.replace(/\r\n/g, '\n').split('\n');
  const newLines = newContent.replace(/\r\n/g, '\n').split('\n');

  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const oldMidStart = prefix;
  const oldMidEnd = oldLines.length - suffix;
  const newMidStart = prefix;
  const newMidEnd = newLines.length - suffix;
  const oldMidCount = oldMidEnd - oldMidStart;
  const newMidCount = newMidEnd - newMidStart;

  const fallbackFocus = Math.max(
    1,
    Math.min(newLines.length, Math.floor(hintLine || newMidStart + 1))
  );

  if (oldMidCount === 0 && newMidCount === 0) {
    return { focusLine: fallbackFocus, lineChanges: [], deletedLineGhosts: [] };
  }

  const lineChanges: LiveInlineChange[] = [];
  const deletedLineGhosts: LiveDeletedLineGhost[] = [];
  const paired = Math.min(oldMidCount, newMidCount);

  for (let k = 0; k < paired; k += 1) {
    const oLine = oldLines[oldMidStart + k] ?? '';
    const nLine = newLines[newMidStart + k] ?? '';
    if (oLine === nLine) continue;

    let cPre = 0;
    while (
      cPre < oLine.length &&
      cPre < nLine.length &&
      oLine[cPre] === nLine[cPre]
    ) {
      cPre += 1;
    }

    let cSuf = 0;
    while (
      cSuf < oLine.length - cPre &&
      cSuf < nLine.length - cPre &&
      oLine[oLine.length - 1 - cSuf] === nLine[nLine.length - 1 - cSuf]
    ) {
      cSuf += 1;
    }

    const addedText = nLine.slice(cPre, nLine.length - cSuf);
    const removedText = oLine.slice(cPre, oLine.length - cSuf);

    lineChanges.push({
      lineNumber: newMidStart + k + 1,
      kind: 'modified',
      addedRanges:
        addedText.length > 0
          ? [{ startCol: cPre + 1, endCol: cPre + 1 + addedText.length }]
          : [],
      ...(removedText.length > 0
        ? {
            deletedGhost: {
              col: cPre + 1,
              text: removedText.slice(0, 80),
            },
          }
        : {}),
    });
  }

  for (let k = paired; k < newMidCount; k += 1) {
    const nLine = newLines[newMidStart + k] ?? '';
    lineChanges.push({
      lineNumber: newMidStart + k + 1,
      kind: 'added',
      addedRanges:
        nLine.length > 0 ? [{ startCol: 1, endCol: nLine.length + 1 }] : [],
    });
  }

  for (let k = paired; k < oldMidCount && deletedLineGhosts.length < 4; k += 1) {
    const oLine = oldLines[oldMidStart + k] ?? '';
    deletedLineGhosts.push({
      afterLineNumber: Math.max(0, Math.min(newLines.length, newMidStart + paired)),
      text: oLine.slice(0, 120),
    });
  }

  const hintInChangedRange =
    typeof hintLine === 'number' &&
    hintLine >= newMidStart + 1 &&
    hintLine <= Math.max(newMidStart + 1, newMidEnd);

  const focusLine = hintInChangedRange
    ? hintLine!
    : lineChanges.length > 0
      ? lineChanges[lineChanges.length - 1]!.lineNumber
      : fallbackFocus;

  return {
    focusLine: Math.max(1, Math.min(newLines.length, focusLine)),
    lineChanges,
    deletedLineGhosts,
  };
}
