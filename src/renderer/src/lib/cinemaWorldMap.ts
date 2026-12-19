import type { CodeGuardIssue } from '../../../shared/types/ipc.ts';

/**
 * Stylized 64x24 world continent bitmap rendered as glowing crimson `01` cells in World Grid mode.
 * Each '#' marks land; '.' marks ocean. Zero external assets required.
 */
export const WORLD_MAP_BITMAP: readonly string[] = [
  '................................................................',
  '....................######......................................',
  '......########.....#######.......###.....############...........',
  '....############...######.....#######..#################........',
  '...##############..#####.....############################.......',
  '...###############..........##############################......',
  '....##############.........###############################......',
  '.....############..........######.#######################..#....',
  '......##########...........#####..######################..##....',
  '.......#######.............####..######################..##.....',
  '........####...#...........###..######################...#......',
  '.........##..###..........###..####.#################...........',
  '............#####........#####.####..###############............',
  '...........#######.......##########..#####.########.............',
  '...........########......###########..###...######.#............',
  '............#######.......##########...#....###.#.##............',
  '............######.........########..........#..####............',
  '............#####..........#######.............#...#............',
  '.............####...........#####................######.........',
  '.............###............####................########........',
  '.............##..............##.................########........',
  '.............#..................................######.#........',
  '.....................................................#..........',
  '................................................................',
];

export type CinemaLineTone = 'add' | 'remove' | 'danger' | 'read' | 'default';

export interface CinemaSnippetLine {
  lineNum: number;
  text: string;
  tone: CinemaLineTone;
}

export const ACTIVE_PRIORITY_COOLDOWN_MS = 3500;

export type CinemaActiveKind = 'edit' | 'read' | 'security' | 'none';

export interface CinemaSnippetBand {
  tabId: string;
  filePath: string;
  fileName: string;
  linesAdded: number;
  linesRemoved: number;
  guardCount: number;
  hasSecurityError: boolean;
  hasChange: boolean;
  tone: CinemaLineTone;
  lines: CinemaSnippetLine[];
  isActiveNow: boolean;
  activeKind: CinemaActiveKind;
  priorityRank: number;
  lastActivityAt: number;
}

export interface PriorityStreamPartition {
  hasActiveActivity: boolean;
  pinned: CinemaSnippetBand[];
  flowing: CinemaSnippetBand[];
}

export interface CinemaPalette {
  bg: string;
  baseText: string;
  dimText: string;
  glow: string;
  accent: string;
  danger: string;
  read: string;
  add: string;
  remove: string;
}

export function resolveWorldGridPalette(): CinemaPalette {
  return {
    bg: '#060203',
    baseText: '#ff3b3b',
    dimText: '#5e1419',
    glow: 'rgba(239, 68, 68, 0.45)',
    accent: '#ff3b3b',
    danger: '#ff4d4f',
    read: '#ff7a7a',
    add: '#ff9a9a',
    remove: '#ff2424',
  };
}

export interface TabLike {
  id: string;
  filePath: string;
  fileName: string;
  content: string;
  renderedContent: string;
  mode: 'read' | 'edit';
  lastActivityAt: number;
  linesAdded: number;
  linesRemoved: number;
  readRange?: { start: number; end: number };
  animationQueue: unknown[];
}

export interface ChangeLike {
  linesAdded: number;
  linesRemoved: number;
  currentContent: string;
  lastEditBeforeContent: string;
}

function normKey(fp: string): string {
  return fp.replace(/\\/g, '/').toLowerCase();
}

/**
 * Selects real live code bands from ALL active/touched files (up to `maxFiles`)
 * so multiple simultaneous agent edits/reads/security alerts weave seamlessly through
 * the binary `01` wall instead of collapsing to a single line.
 */
export function pickStreamSnippetBands(
  tabs: readonly TabLike[],
  fileChanges: Record<string, ChangeLike | undefined>,
  codeGuardFileIssues: Record<string, CodeGuardIssue[] | undefined>,
  maxFiles = 6,
  linesPerFile = 3
): CinemaSnippetBand[] {
  if (tabs.length === 0) return [];

  const scored = tabs.map((tab) => {
    const key = normKey(tab.filePath);
    const guardIssues = codeGuardFileIssues[key] ?? [];
    const hasSecurityError = guardIssues.some(
      (i) => i.severity === 'error' && (i.category === 'security' || i.ruleId === 'hardcoded-secret')
    );
    const hasAnyError = guardIssues.some((i) => i.severity === 'error');
    const change = fileChanges[tab.filePath];
    const isBusy = tab.animationQueue.length > 0;
    const isEdit = tab.mode === 'edit' || Boolean(change);
    const added = change ? Math.max(tab.linesAdded, change.linesAdded) : tab.linesAdded;
    const removed = change ? Math.max(tab.linesRemoved, change.linesRemoved) : tab.linesRemoved;

    let priority = 0;
    let activeKind: CinemaActiveKind = 'none';
    const isActiveNow = isBusy;
    if (isBusy && isEdit) {
      priority = 4000;
      activeKind = 'edit';
    } else if (hasSecurityError) {
      priority = 3000;
      activeKind = 'security';
    } else if (isBusy) {
      priority = 2000;
      activeKind = 'read';
    } else if (hasAnyError) {
      priority = 500;
    } else if (isEdit && (added > 0 || removed > 0)) {
      priority = 200;
    }

    return {
      tab,
      guardIssues,
      hasSecurityError,
      hasAnyError,
      change,
      added,
      removed,
      priority,
      isActiveNow,
      activeKind,
    };
  });

  scored.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.tab.lastActivityAt - a.tab.lastActivityAt;
  });

  return scored.slice(0, Math.max(1, maxFiles)).map((entry) => buildBandFromEntry(entry, linesPerFile));
}

function buildBandFromEntry(
  entry: {
    tab: TabLike;
    guardIssues: CodeGuardIssue[];
    hasSecurityError: boolean;
    hasAnyError: boolean;
    change: ChangeLike | undefined;
    added: number;
    removed: number;
    priority?: number;
    isActiveNow?: boolean;
    activeKind?: CinemaActiveKind;
  },
  linesPerFile: number
): CinemaSnippetBand {
  const { tab, guardIssues, hasSecurityError, hasAnyError, change, added, removed } = entry;
  // Prefer `tab.content` so Cinema Stream shows live edits even when Monaco is unmounted
  const rawText = (tab.content || tab.renderedContent || '').replace(/\r\n/g, '\n');
  const allLines = rawText.length > 0 ? rawText.split('\n') : [''];
  const errorLineSet = new Set<number>();
  for (const iss of guardIssues) {
    if (iss.severity === 'error') errorLineSet.add(iss.line);
  }
  const oldSet =
    change && change.lastEditBeforeContent !== change.currentContent
      ? new Set(change.lastEditBeforeContent.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()))
      : null;

  const lines: CinemaSnippetLine[] = [];
  const addedNums = new Set<number>();
  // Guarantee error/security lines appear first when linesPerFile is capped
  for (const lineNum of errorLineSet) {
    if (lines.length >= linesPerFile) break;
    const raw = allLines[Math.max(0, Math.min(allLines.length - 1, lineNum - 1))] ?? '';
    if (!raw.trim()) continue;
    addedNums.add(lineNum);
    lines.push({ lineNum, text: raw.slice(0, 120), tone: 'danger' });
  }
  for (let i = 0; i < allLines.length && lines.length < linesPerFile; i += 1) {
    const raw = allLines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;
    if (addedNums.has(lineNum)) continue;
    let tone: CinemaLineTone = tab.mode === 'read' ? 'read' : 'default';
    if (oldSet && !oldSet.has(trimmed)) {
      tone = 'add';
    } else if (tab.readRange && lineNum >= tab.readRange.start && lineNum <= tab.readRange.end) {
      tone = 'read';
    }
    addedNums.add(lineNum);
    lines.push({ lineNum, text: raw.slice(0, 120), tone });
  }

  if (lines.length === 0) {
    lines.push({
      lineNum: 1,
      text: tab.fileName,
      tone: hasSecurityError ? 'danger' : 'default',
    });
  }

  const dominantTone: CinemaLineTone =
    hasSecurityError || hasAnyError
      ? 'danger'
      : added > 0 && removed > added
        ? 'remove'
        : added > 0 || tab.mode === 'edit'
          ? 'add'
          : 'read';

  return {
    tabId: tab.id,
    filePath: tab.filePath,
    fileName: tab.fileName,
    linesAdded: added,
    linesRemoved: removed,
    guardCount: guardIssues.length,
    hasSecurityError,
    hasChange: Boolean(change),
    tone: dominantTone,
    lines,
    isActiveNow: Boolean(entry.isActiveNow),
    activeKind: entry.activeKind ?? (hasSecurityError ? 'security' : 'none'),
    priorityRank: entry.priority ?? 0,
    lastActivityAt: tab.lastActivityAt,
  };
}

/**
 * Returns ALL open/active project files (no 6-file cap!) ordered with exact user priority:
 *   1. Actively editing right now (animationQueue or within `cooldownMs`)
 *   2. Critical security errors (outranks active reading!)
 *   3. Actively reading right now (animationQueue or within `cooldownMs`)
 *   4. Other errors
 *   5. Edited files with diff
 *   6. Idle read-only files
 */
export function buildAllStreamFiles(
  tabs: readonly TabLike[],
  fileChanges: Record<string, ChangeLike | undefined>,
  codeGuardFileIssues: Record<string, CodeGuardIssue[] | undefined>,
  maxLinesPerFile = 18,
  nowMs = Date.now(),
  cooldownMs = ACTIVE_PRIORITY_COOLDOWN_MS,
  activeOverrideTabIds?: ReadonlySet<string>
): CinemaSnippetBand[] {
  if (tabs.length === 0) return [];

  const scored = tabs.map((tab) => {
    const key = normKey(tab.filePath);
    const guardIssues = codeGuardFileIssues[key] ?? [];
    const hasSecurityError = guardIssues.some(
      (i) => i.severity === 'error' && (i.category === 'security' || i.ruleId === 'hardcoded-secret')
    );
    const hasAnyError = guardIssues.some((i) => i.severity === 'error');
    const change = fileChanges[tab.filePath];
    // Use real timestamp freshness (or live playback override) instead of un-drained `animationQueue`
    const isRecent = tab.lastActivityAt > 0 && Math.max(0, nowMs - tab.lastActivityAt) <= cooldownMs;
    const isActivelyTouching = isRecent || Boolean(activeOverrideTabIds?.has(tab.id));
    const isEdit = tab.mode === 'edit';
    const added = change ? Math.max(tab.linesAdded, change.linesAdded) : tab.linesAdded;
    const removed = change ? Math.max(tab.linesRemoved, change.linesRemoved) : tab.linesRemoved;

    let priority = 0;
    let activeKind: CinemaActiveKind = 'none';
    let isActiveNow = false;

    if (isActivelyTouching && isEdit) {
      priority = 4000;
      activeKind = 'edit';
      isActiveNow = true;
    } else if (hasSecurityError) {
      priority = 3000;
      activeKind = 'security';
      isActiveNow = false;
    } else if (isActivelyTouching) {
      priority = 2000;
      activeKind = 'read';
      isActiveNow = true;
    } else if (hasAnyError) {
      priority = 500;
    } else if ((isEdit || Boolean(change)) && (added > 0 || removed > 0)) {
      priority = 200;
    }

    return {
      tab,
      guardIssues,
      hasSecurityError,
      hasAnyError,
      change,
      added,
      removed,
      priority,
      isActiveNow,
      activeKind,
    };
  });

  scored.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.tab.lastActivityAt - a.tab.lastActivityAt;
  });

  return scored.map((entry) => buildBandFromEntry(entry, maxLinesPerFile));
}

/**
 * Splits Cinema files into a pinned Top Priority Zone + continuous flowing river below:
 *   - While ANY file is actively editing or reading (within cooldown), pin:
 *     [active edits -> critical security errors -> active reads] at the top so they never scroll away.
 *   - When NO file is actively editing or reading, return `pinned: []` and ALL files in `flowing`
 *     so everything scrolls together seamlessly top-to-bottom.
 */
export function partitionPriorityStreamFiles(
  files: readonly CinemaSnippetBand[],
  activeMode: 'pin-top' | 'cycle-priority' = 'pin-top'
): PriorityStreamPartition {
  const hasActiveActivity = files.some((f) => f.isActiveNow);
  if (!hasActiveActivity) {
    return {
      hasActiveActivity: false,
      pinned: [],
      flowing: [...files],
    };
  }
  if (activeMode === 'cycle-priority') {
    return {
      hasActiveActivity: true,
      pinned: [],
      flowing: buildCyclePriorityStream(files),
    };
  }
  const pinned: CinemaSnippetBand[] = [];
  const flowing: CinemaSnippetBand[] = [];
  for (const f of files) {
    if (f.isActiveNow || f.hasSecurityError) {
      pinned.push(f);
    } else {
      flowing.push(f);
    }
  }
  return { hasActiveActivity: true, pinned, flowing };
}

/**
 * Orders a scrolling `cycle-priority` stream so actively edited/read files
 * (and critical security alerts) re-enter from the top promptly after leaving the bottom,
 * instead of waiting behind all idle files in a long single loop.
 * When no file is active, returns the untouched single-pass list.
 */
export function buildCyclePriorityStream(
  files: readonly CinemaSnippetBand[],
  idlePerCycle = 4
): CinemaSnippetBand[] {
  const active = files.filter((f) => f.isActiveNow || f.hasSecurityError);
  if (active.length === 0) return [...files];
  const idle = files.filter((f) => !f.isActiveNow && !f.hasSecurityError);
  if (idle.length === 0) return [...active];

  const chunkSize = Math.max(2, idlePerCycle);
  const out: CinemaSnippetBand[] = [];
  for (let i = 0; i < idle.length; i += chunkSize) {
    out.push(...active);
    out.push(...idle.slice(i, i + chunkSize));
  }
  return out;
}

/**
 * Distributes ALL files evenly across `columnCount` continuous vertical scrolling columns
 * using greedy height balancing so no column is sparse or empty.
 */
export function partitionFilesIntoColumns(
  files: readonly CinemaSnippetBand[],
  columnCount: number
): CinemaSnippetBand[][] {
  const cols = Math.max(1, Math.min(6, Math.floor(columnCount)));
  const buckets: CinemaSnippetBand[][] = Array.from({ length: cols }, () => []);
  const heights = new Array<number>(cols).fill(0);

  for (const file of files) {
    let minIdx = 0;
    for (let i = 1; i < cols; i += 1) {
      if (heights[i]! < heights[minIdx]!) minIdx = i;
    }
    buckets[minIdx]!.push(file);
    heights[minIdx]! += file.lines.length + 1;
  }
  return buckets;
}

/**
 * Generates a deterministic pseudo-random `0`/`1` row string for silky, non-flickering binary walls.
 */
export function buildBinaryRow(length: number, seed: number): string {
  let out = '';
  let s = (seed * 1664525 + 1013904223) >>> 0;
  for (let i = 0; i < length; i += 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out += (s & 1) === 0 ? '0' : '1';
  }
  return out;
}
