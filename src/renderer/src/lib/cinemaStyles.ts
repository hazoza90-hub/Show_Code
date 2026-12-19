import type { CodeGuardIssue } from '../../../shared/types/ipc.ts';
import type { ChangeLike, TabLike } from './cinemaWorldMap.ts';

export type VulnSpotlightSeverity = 'error' | 'warning' | 'active' | 'idle';

export interface VulnSpotlightItem {
  severity: VulnSpotlightSeverity;
  filePath: string;
  fileName: string;
  relativePath: string;
  lineNum: number;
  codeText: string;
  reason: string | null;
  hasChange: boolean;
}

function normKey(fp: string): string {
  return fp.replace(/\\/g, '/').toLowerCase();
}

/**
 * Formats a file path as a dense Unix-like relative path for Path Flood mode
 * without exposing the user's home directory when privacy masking is enabled.
 */
export function resolveRelativeDisplayPath(
  filePath: string,
  workspacePath: string | null,
  privacy: boolean
): string {
  const normFile = filePath.replace(/\\/g, '/');
  if (workspacePath) {
    const normWs = workspacePath.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normFile.toLowerCase().startsWith(normWs.toLowerCase() + '/')) {
      return `/${normFile.slice(normWs.length + 1)}`;
    }
  }
  const parts = normFile.split('/').filter(Boolean);
  if (privacy && parts.length > 2) {
    return `/…/${parts.slice(-2).join('/')}`;
  }
  return parts.length > 4 ? `/${parts.slice(-4).join('/')}` : `/${parts.join('/')}`;
}

/**
 * Selects the single glowing center line for Vuln Matrix mode (per user choice 5-A):
 *   1. Critical/Security Code Guard error -> red glow
 *   2. Active/latest edited real code line -> accent/green glow (or red if warning)
 *   3. Highest-severity Code Guard warning -> warning glow
 *   4. Clean idle standby -> null
 */
export function selectVulnSpotlight(
  tabs: readonly TabLike[],
  fileChanges: Record<string, ChangeLike | undefined>,
  codeGuardFileIssues: Record<string, CodeGuardIssue[] | undefined>,
  language: 'en' | 'ar' = 'en'
): VulnSpotlightItem | null {
  const tabByNorm = new Map<string, TabLike>();
  for (const t of tabs) {
    tabByNorm.set(normKey(t.filePath), t);
  }

  const allIssues: CodeGuardIssue[] = [];
  for (const list of Object.values(codeGuardFileIssues)) {
    if (list) allIssues.push(...list);
  }

  const pickIssueLine = (issue: CodeGuardIssue, severity: 'error' | 'warning'): VulnSpotlightItem => {
    const tab = tabByNorm.get(normKey(issue.filePath));
    const lines = (tab?.renderedContent || tab?.content || '').split(/\r?\n/);
    const lineNum = Math.max(1, issue.line || 1);
    const rawLine = lines[lineNum - 1]?.trim() || issue.detailEn || issue.titleEn;
    const baseName = issue.filePath.split(/[\\/]/).pop() || issue.filePath;
    return {
      severity,
      filePath: issue.filePath,
      fileName: baseName,
      relativePath: issue.relativePath || baseName,
      lineNum,
      codeText: rawLine.slice(0, 140),
      reason: language === 'ar' ? issue.titleAr : issue.titleEn,
      hasChange: Boolean(tab && fileChanges[tab.filePath]),
    };
  };

  // 1) Security error first, then any error
  const securityError = allIssues.find(
    (i) => i.severity === 'error' && (i.category === 'security' || i.ruleId === 'hardcoded-secret')
  );
  if (securityError) return pickIssueLine(securityError, 'error');

  const anyError = allIssues.find((i) => i.severity === 'error');
  if (anyError) return pickIssueLine(anyError, 'error');

  // 2) Active / latest edited real line
  const editedTabs = [...tabs]
    .filter((t) => t.mode === 'edit' || Boolean(fileChanges[t.filePath]) || t.animationQueue.length > 0)
    .sort((a, b) => {
      const busyDiff = Number(b.animationQueue.length > 0) - Number(a.animationQueue.length > 0);
      if (busyDiff !== 0) return busyDiff;
      return b.lastActivityAt - a.lastActivityAt;
    });

  if (editedTabs.length > 0) {
    const top = editedTabs[0]!;
    const lines = (top.renderedContent || top.content || '').split(/\r?\n/);
    const firstNonEmptyIdx = lines.findIndex((l) => l.trim().length > 0);
    const chosenIdx = Math.max(0, firstNonEmptyIdx);
    const text = (lines[chosenIdx] ?? '').trim() || `// ${top.fileName}`;
    return {
      severity: 'active',
      filePath: top.filePath,
      fileName: top.fileName,
      relativePath: top.fileName,
      lineNum: chosenIdx + 1,
      codeText: text.slice(0, 140),
      reason: null,
      hasChange: Boolean(fileChanges[top.filePath]),
    };
  }

  // 3) Highest-severity Code Guard warning
  const firstWarning = allIssues.find((i) => i.severity === 'warning');
  if (firstWarning) return pickIssueLine(firstWarning, 'warning');

  // 4) Fallback to most recent tab if present
  if (tabs.length > 0) {
    const recent = [...tabs].sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0]!;
    const lines = (recent.renderedContent || recent.content || '').split(/\r?\n/);
    const firstNonEmptyIdx = Math.max(0, lines.findIndex((l) => l.trim().length > 0));
    return {
      severity: 'idle',
      filePath: recent.filePath,
      fileName: recent.fileName,
      relativePath: recent.fileName,
      lineNum: firstNonEmptyIdx + 1,
      codeText: (lines[firstNonEmptyIdx] ?? recent.fileName).trim().slice(0, 140),
      reason: null,
      hasChange: false,
    };
  }

  return null;
}

/**
 * Computes real 24-bucket event activity counts across the latest session window
 * so Multi-Wall's telemetry waveform reflects real agent traffic only.
 */
export function buildRealActivityWaveform(
  timestamps: readonly number[],
  buckets = 24,
  windowMs = 60_000,
  now = Date.now()
): number[] {
  const out = new Array<number>(buckets).fill(0);
  if (timestamps.length === 0) return out;
  const start = now - windowMs;
  const step = windowMs / buckets;
  for (const ts of timestamps) {
    if (ts < start || ts > now) continue;
    const idx = Math.min(buckets - 1, Math.max(0, Math.floor((ts - start) / step)));
    out[idx] = (out[idx] ?? 0) + 1;
  }
  // If all events are older than 60s (e.g. loaded session), spread real events across their own span
  let hasRecent = false;
  for (const v of out) {
    if (v > 0) {
      hasRecent = true;
      break;
    }
  }
  if (!hasRecent) {
    let minTs = timestamps[0]!;
    let maxTs = timestamps[0]!;
    for (const ts of timestamps) {
      if (ts < minTs) minTs = ts;
      if (ts > maxTs) maxTs = ts;
    }
    const span = Math.max(1, maxTs - minTs);
    for (const ts of timestamps) {
      const idx = Math.min(buckets - 1, Math.max(0, Math.floor(((ts - minTs) / span) * buckets)));
      out[idx] = (out[idx] ?? 0) + 1;
    }
  }
  return out;
}
