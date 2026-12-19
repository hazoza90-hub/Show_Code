import type { ShowCodeEvent } from '../../../shared/types/events';
import type { HackerIntensity, ThemeId } from '../../../shared/types/settings';

export type HackerStatusTag = 'IDLE' | 'READ' | 'WRITE' | 'EXEC' | 'ALERT';

export interface HackerIntensityPreset {
  showTopHud: boolean;
  showOpsDeck: boolean;
  showCompilerStream: boolean;
  showSparkline: boolean;
  sparklineBars: number;
  rainEnabled: boolean;
  rainOpacity: number;
  rainColumnStep: number;
  rainBaseSpeed: number;
  scanlinesOpacity: number;
  vignetteOpacity: number;
  glitchOnAlert: boolean;
  pulseOnEdit: boolean;
  compactHud: boolean;
}

export interface LiveHackerMetrics {
  opsPerSec: number;
  linesPerSec: number;
  recentEventsCount: number;
  activeTabsCount: number;
  activityHeat: number;
  statusTag: HackerStatusTag;
}

export interface HackerSessionTotals {
  totalOps: number;
  totalLinesAdded: number;
  totalLinesRemoved: number;
  totalFiles: number;
}

export interface HackerProcessRow {
  id: string;
  label: string;
  kind: 'EDIT' | 'READ' | 'EXEC';
  status: 'ACTIVE' | 'DONE';
  added: number;
  removed: number;
  progressPct: number | null;
}

export interface HackerDirectoryItem {
  path: string;
  name: string;
  folder: string;
  isActive: boolean;
}

export interface HackerStreamLine {
  id: string;
  hex: string;
  agent: string;
  eventType: string;
  detail: string;
}

function getFileBaseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function getParentFolderHint(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  if (parts.length < 2) return '';
  return parts[parts.length - 2] || '';
}

export function getHackerIntensityPreset(intensity: HackerIntensity): HackerIntensityPreset {
  switch (intensity) {
    case 'light':
      return {
        showTopHud: true,
        showOpsDeck: false,
        showCompilerStream: false,
        showSparkline: true,
        sparklineBars: 18,
        rainEnabled: false,
        rainOpacity: 0,
        rainColumnStep: 32,
        rainBaseSpeed: 0.4,
        scanlinesOpacity: 0.1,
        vignetteOpacity: 0.14,
        glitchOnAlert: false,
        pulseOnEdit: true,
        compactHud: true,
      };
    case 'cinema':
      return {
        showTopHud: true,
        showOpsDeck: true,
        showCompilerStream: true,
        showSparkline: true,
        sparklineBars: 28,
        rainEnabled: true,
        rainOpacity: 0.22,
        rainColumnStep: 22,
        rainBaseSpeed: 0.7,
        scanlinesOpacity: 0.22,
        vignetteOpacity: 0.36,
        glitchOnAlert: true,
        pulseOnEdit: true,
        compactHud: false,
      };
    case 'medium':
    default:
      return {
        showTopHud: true,
        showOpsDeck: true,
        showCompilerStream: true,
        showSparkline: true,
        sparklineBars: 24,
        rainEnabled: true,
        rainOpacity: 0.16,
        rainColumnStep: 28,
        rainBaseSpeed: 0.45,
        scanlinesOpacity: 0.16,
        vignetteOpacity: 0.24,
        glitchOnAlert: true,
        pulseOnEdit: true,
        compactHud: false,
      };
  }
}

export function computeLiveHackerMetrics(
  events: ShowCodeEvent[],
  activeTabsCount: number,
  securityErrorCount: number,
  nowMs = Date.now()
): LiveHackerMetrics {
  const windowSec = 5;
  const cutoff = nowMs - windowSec * 1000;
  let recentEventsCount = 0;
  let recentLines = 0;
  let newestEvent: ShowCodeEvent | null = null;

  for (const evt of events) {
    if (evt.timestamp < cutoff) continue;
    recentEventsCount += 1;
    if (!newestEvent || evt.timestamp >= newestEvent.timestamp) {
      newestEvent = evt;
    }
    if (evt.type === 'file:edit:apply') {
      recentLines += Math.max(0, evt.linesAdded) + Math.max(0, evt.linesRemoved);
    } else if (evt.type === 'file:create') {
      recentLines += evt.content.length > 0 ? evt.content.split('\n').length : 0;
    }
  }

  const opsPerSec = Number((recentEventsCount / windowSec).toFixed(1));
  const linesPerSec = Number((recentLines / windowSec).toFixed(1));
  const safeActive = Math.max(0, activeTabsCount);
  const activityHeat = Math.min(
    1,
    Number((opsPerSec / 6 + linesPerSec / 45 + (safeActive > 0 ? 0.22 : 0)).toFixed(3))
  );

  let statusTag: HackerStatusTag = 'IDLE';
  if (securityErrorCount > 0) {
    statusTag = 'ALERT';
  } else if (newestEvent) {
    if (newestEvent.type === 'terminal:run' || newestEvent.type === 'terminal:output') {
      statusTag = 'EXEC';
    } else if (
      newestEvent.type === 'file:edit:apply' ||
      newestEvent.type === 'file:edit:start' ||
      newestEvent.type === 'file:create' ||
      newestEvent.type === 'file:delete'
    ) {
      statusTag = 'WRITE';
    } else if (newestEvent.type === 'file:read' || newestEvent.type === 'file:open') {
      statusTag = 'READ';
    }
  }

  return {
    opsPerSec,
    linesPerSec,
    recentEventsCount,
    activeTabsCount: safeActive,
    activityHeat,
    statusTag,
  };
}

export function computeSessionTotals(
  events: ShowCodeEvent[],
  touchedFilesCount: number
): HackerSessionTotals {
  let totalLinesAdded = 0;
  let totalLinesRemoved = 0;
  const seenFiles = new Set<string>();

  for (const evt of events) {
    if (evt.type === 'file:edit:apply') {
      totalLinesAdded += Math.max(0, evt.linesAdded);
      totalLinesRemoved += Math.max(0, evt.linesRemoved);
      seenFiles.add(evt.filePath.toLowerCase());
    } else if (evt.type === 'file:create') {
      totalLinesAdded += evt.content.length > 0 ? evt.content.split('\n').length : 0;
      seenFiles.add(evt.filePath.toLowerCase());
    } else if (evt.type === 'file:read' || evt.type === 'file:open' || evt.type === 'file:delete') {
      seenFiles.add(evt.filePath.toLowerCase());
    }
  }

  return {
    totalOps: events.length,
    totalLinesAdded,
    totalLinesRemoved,
    totalFiles: Math.max(touchedFilesCount, seenFiles.size),
  };
}

export function pushSparklineSample(
  history: number[],
  value: number,
  maxBars: number
): number[] {
  const safeVal = Number.isFinite(value) && value > 0 ? Number(value.toFixed(2)) : 0;
  const next = [...history, safeVal];
  return next.length > maxBars ? next.slice(next.length - maxBars) : next;
}

export function buildHackerProcessRows(
  tabs: Array<{
    id: string;
    fileName: string;
    mode: 'read' | 'edit';
    animationQueue: unknown[];
    linesAdded: number;
    linesRemoved: number;
    lastActivityAt: number;
  }>,
  terminalLines: Array<{
    id: string;
    text: string;
    stream: 'cmd' | 'stdout' | 'stderr';
    timestamp: number;
  }>,
  maxRows = 6
): HackerProcessRow[] {
  const tabRows: Array<HackerProcessRow & { ts: number }> = tabs.map((tab) => {
    const busy = tab.animationQueue.length > 0;
    return {
      id: `tab:${tab.id}`,
      label: tab.fileName,
      kind: tab.mode === 'edit' ? 'EDIT' : 'READ',
      status: busy ? 'ACTIVE' : 'DONE',
      added: Math.max(0, tab.linesAdded),
      removed: Math.max(0, tab.linesRemoved),
      progressPct: busy ? null : 100,
      ts: tab.lastActivityAt,
    };
  });

  const cmdRows: Array<HackerProcessRow & { ts: number }> = [];
  for (let i = terminalLines.length - 1; i >= 0 && cmdRows.length < 3; i -= 1) {
    const line = terminalLines[i]!;
    if (line.stream !== 'cmd') continue;
    const clean = line.text.replace(/^\$\s*/, '').trim();
    if (!clean) continue;
    cmdRows.push({
      id: `cmd:${line.id}`,
      label: clean.length > 34 ? `${clean.slice(0, 33).trimEnd()}…` : clean,
      kind: 'EXEC',
      status: 'DONE',
      added: 0,
      removed: 0,
      progressPct: 100,
      ts: line.timestamp,
    });
  }

  return [...tabRows, ...cmdRows]
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
      return b.ts - a.ts;
    })
    .slice(0, maxRows)
    .map(({ ts: _ts, ...row }) => row);
}

export function buildHackerDirectoryItems(
  touchedFiles: string[],
  activeFilePath: string | null,
  maxItems = 8
): HackerDirectoryItem[] {
  const normActive = activeFilePath ? activeFilePath.replace(/\\/g, '/').toLowerCase() : '';
  const unique = new Map<string, HackerDirectoryItem>();

  for (let i = touchedFiles.length - 1; i >= 0; i -= 1) {
    const fp = touchedFiles[i]!;
    const norm = fp.replace(/\\/g, '/').toLowerCase();
    if (unique.has(norm)) continue;
    unique.set(norm, {
      path: fp,
      name: getFileBaseName(fp),
      folder: getParentFolderHint(fp),
      isActive: Boolean(normActive && norm === normActive),
    });
    if (unique.size >= maxItems) break;
  }

  return [...unique.values()].sort((a, b) => Number(b.isActive) - Number(a.isActive));
}

export function buildRealStreamLines(
  events: ShowCodeEvent[],
  maxLines = 18
): HackerStreamLine[] {
  if (events.length === 0) {
    return [
      { id: 'sys-1', hex: '0x0000', agent: 'SYS', eventType: 'HOOK', detail: 'LISTENING' },
      { id: 'sys-2', hex: '0x0001', agent: 'BUS', eventType: 'STREAM', detail: 'READY' },
      { id: 'sys-3', hex: '0x0002', agent: 'FS', eventType: 'WATCH', detail: 'ARMED' },
    ];
  }

  const out: HackerStreamLine[] = [];
  for (let i = 0; i < events.length && out.length < maxLines; i += 1) {
    const evt = events[i]!;
    const hex = `0x${evt.timestamp.toString(16).toUpperCase().slice(-5)}`;
    let detail = '';
    if (evt.type === 'file:edit:apply') {
      detail = `${getFileBaseName(evt.filePath)} +${evt.linesAdded}/-${evt.linesRemoved}`;
    } else if (evt.type === 'file:read') {
      detail = `${getFileBaseName(evt.filePath)} L${evt.lineStart}-${evt.lineEnd}`;
    } else if (
      evt.type === 'file:open' ||
      evt.type === 'file:create' ||
      evt.type === 'file:delete' ||
      evt.type === 'file:edit:start'
    ) {
      detail = getFileBaseName(evt.filePath);
    } else if (evt.type === 'terminal:run') {
      detail = evt.command.slice(0, 28);
    } else if (evt.type === 'agent:status') {
      detail = evt.status.toUpperCase();
    } else if (evt.type === 'agent:search') {
      detail = evt.query.slice(0, 24);
    } else if (evt.type === 'turn:start') {
      detail = (evt.promptSummary ?? 'TURN').slice(0, 24);
    }
    out.push({
      id: evt.id,
      hex,
      agent: evt.agent.toUpperCase(),
      eventType: evt.type.toUpperCase(),
      detail,
    });
  }
  return out;
}

export function resolveHackerRainColor(themeId: ThemeId, statusTag: HackerStatusTag): string {
  if (statusTag === 'ALERT') {
    return '#EF4444';
  }
  switch (themeId) {
    case 'hacker-amber':
      return '#F59E0B';
    case 'synthwave-84':
      return '#F472B6';
    case 'tokyo-night':
    case 'obsidian-dark':
      return '#38BDF8';
    case 'hacker-green':
      return '#34D37A';
    default:
      return '#34D37A';
  }
}
