import { buildUnifiedDiffRows } from './unifiedDiff.ts';
import type { ChangeLike, CinemaSnippetBand } from './cinemaWorldMap.ts';

export type CinemaPlaybackAction = 'typing' | 'deleting' | 'reading' | 'done';

export interface CinemaLiveStep {
  lineNum: number;
  fullText: string;
  action: 'typing' | 'deleting' | 'reading';
}

export interface CinemaPlaybackFrame {
  activeStepIndex: number;
  action: CinemaPlaybackAction;
  renderedSteps: Array<{
    lineNum: number;
    text: string;
    fullText: string;
    action: 'typing' | 'deleting' | 'reading';
    state: 'done' | 'active' | 'pending';
  }>;
  totalDurationMs: number;
  isDone: boolean;
}

const MAX_LIVE_STEPS = 8;
const COOLDOWN_AFTER_PLAYBACK_MS = 3500;

/**
 * Builds deterministic playback steps for an active Cinema file:
 *   - Active edit with diff -> removed lines (`deleting`, red strikethrough) + added lines (`typing`, green char-by-char)
 *   - Active edit without diff (new file) -> `typing` green char-by-char
 *   - Active read -> `reading` line-by-line lens scan
 */
export function computeLiveCinemaSteps(
  file: CinemaSnippetBand,
  change: ChangeLike | undefined
): CinemaLiveStep[] {
  if (!file.isActiveNow) return [];

  if (file.activeKind === 'edit') {
    if (change && change.lastEditBeforeContent !== change.currentContent) {
      const diffRows = buildUnifiedDiffRows(change.lastEditBeforeContent, change.currentContent);
      const changedRows = diffRows.filter((r) => r.kind === 'removed' || r.kind === 'added');
      if (changedRows.length > 0) {
        return changedRows.slice(0, MAX_LIVE_STEPS).map((row) => ({
          lineNum: row.newLineNum ?? row.oldLineNum ?? 1,
          fullText: row.text.slice(0, 120),
          action: row.kind === 'removed' ? 'deleting' : 'typing',
        }));
      }
    }
    return file.lines.slice(0, Math.min(5, MAX_LIVE_STEPS)).map((ln) => ({
      lineNum: ln.lineNum,
      fullText: ln.text.slice(0, 120),
      action: 'typing',
    }));
  }

  if (file.activeKind === 'read') {
    return file.lines.slice(0, MAX_LIVE_STEPS).map((ln) => ({
      lineNum: ln.lineNum,
      fullText: ln.text.slice(0, 120),
      action: 'reading',
    }));
  }

  return [];
}

function stepDurationMs(step: CinemaLiveStep, agentSpeed: number): number {
  const speed = Math.max(0.2, Math.min(4, agentSpeed));
  const len = Math.max(6, step.fullText.length);
  if (step.action === 'deleting') {
    const charsPerSec = 42 * speed;
    return Math.max(140, Math.round((len / charsPerSec) * 1000));
  }
  if (step.action === 'typing') {
    const charsPerSec = 34 * speed;
    return Math.max(160, Math.round((len / charsPerSec) * 1000));
  }
  // Keep reading lens scans comfortably visible even at higher speeds
  return Math.max(260, Math.round(920 / speed));
}

export function computePlaybackTotalDurationMs(
  steps: readonly CinemaLiveStep[],
  agentSpeed: number
): number {
  let total = 0;
  for (const s of steps) {
    total += stepDurationMs(s, agentSpeed);
  }
  return total;
}

/**
 * Returns the exact live playback window (`animation duration + 3.5s cooldown`)
 * so active files stay pinned while typing/deleting/reading finishes, then drop smoothly.
 */
export function isFileInLiveWindow(
  file: CinemaSnippetBand,
  change: ChangeLike | undefined,
  nowMs: number,
  agentSpeed: number
): boolean {
  if (file.lastActivityAt <= 0) return false;
  const elapsed = Math.max(0, nowMs - file.lastActivityAt);
  // Fast reject when clearly older than any possible live animation + cooldown
  if (elapsed > 14_000) return false;
  const steps = computeLiveCinemaSteps(
    { ...file, isActiveNow: true, activeKind: file.tone === 'read' ? 'read' : file.hasSecurityError ? 'security' : 'edit' },
    change
  );
  if (steps.length === 0) return elapsed <= COOLDOWN_AFTER_PLAYBACK_MS;
  const total = computePlaybackTotalDurationMs(steps, agentSpeed);
  return elapsed <= total + COOLDOWN_AFTER_PLAYBACK_MS;
}

/**
 * Computes exact character-level frame state at `elapsedMs` for live Cinema rendering.
 */
export function computePlaybackFrame(
  steps: readonly CinemaLiveStep[],
  elapsedMs: number,
  agentSpeed: number
): CinemaPlaybackFrame {
  if (steps.length === 0) {
    return {
      activeStepIndex: -1,
      action: 'done',
      renderedSteps: [],
      totalDurationMs: 0,
      isDone: true,
    };
  }

  const durations = steps.map((s) => stepDurationMs(s, agentSpeed));
  const totalDurationMs = durations.reduce((acc, d) => acc + d, 0);
  const clampedElapsed = Math.max(0, elapsedMs);

  if (clampedElapsed >= totalDurationMs) {
    return {
      activeStepIndex: steps.length - 1,
      action: 'done',
      renderedSteps: steps.map((s) => ({
        lineNum: s.lineNum,
        text: s.action === 'deleting' ? '' : s.fullText,
        fullText: s.fullText,
        action: s.action,
        state: 'done',
      })),
      totalDurationMs,
      isDone: true,
    };
  }

  let cursorMs = 0;
  let activeIdx = 0;
  let localProgress = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const d = durations[i]!;
    if (clampedElapsed < cursorMs + d) {
      activeIdx = i;
      localProgress = Math.max(0, Math.min(1, (clampedElapsed - cursorMs) / d));
      break;
    }
    cursorMs += d;
  }

  const activeStep = steps[activeIdx]!;
  const renderedSteps = steps.map((s, idx) => {
    if (idx < activeIdx) {
      return {
        lineNum: s.lineNum,
        text: s.action === 'deleting' ? '' : s.fullText,
        fullText: s.fullText,
        action: s.action,
        state: 'done' as const,
      };
    }
    if (idx > activeIdx) {
      return {
        lineNum: s.lineNum,
        text: s.action === 'typing' ? '' : s.fullText,
        fullText: s.fullText,
        action: s.action,
        state: 'pending' as const,
      };
    }
    let text = s.fullText;
    if (s.action === 'typing') {
      const len = Math.max(1, Math.ceil(s.fullText.length * localProgress));
      text = s.fullText.slice(0, len);
    } else if (s.action === 'deleting') {
      const remaining = Math.max(0, Math.floor(s.fullText.length * (1 - localProgress)));
      text = s.fullText.slice(0, remaining);
    }
    return {
      lineNum: s.lineNum,
      text,
      fullText: s.fullText,
      action: s.action,
      state: 'active' as const,
    };
  });

  return {
    activeStepIndex: activeIdx,
    action: activeStep.action,
    renderedSteps,
    totalDurationMs,
    isDone: false,
  };
}
