import { useEffect, useMemo, useState } from 'react';
import type { CodeGuardIssue } from '../../../../../shared/types/ipc';
import {
  buildAllStreamFiles,
  type ChangeLike,
  type TabLike,
} from '../../../lib/cinemaWorldMap';
import {
  computeLiveCinemaSteps,
  computePlaybackTotalDurationMs,
} from '../../../lib/cinemaLivePlayback';

const COOLDOWN_MS = 3500;

/**
 * Shared clock keeping Cinema Stream pinned & smoothly animated (`~16fps`) ONLY while at least
 * one file is actively playing typing/deleting/reading animation (then dropping back to `1s` tick
 * for zero wasted CPU when idle!).
 */
export function useCinemaLiveClock(
  tabs: readonly TabLike[],
  fileChanges: Record<string, ChangeLike | undefined>,
  codeGuardFileIssues: Record<string, CodeGuardIssue[] | undefined>,
  agentSpeed: number
) {
  const [nowTick, setNowTick] = useState(() => Date.now());

  const { activeOverrideIds, hasRunningPlayback } = useMemo(() => {
    const override = new Set<string>();
    let running = false;
    const candidates = tabs.filter(
      (tb) => tb.lastActivityAt > 0 && Math.max(0, nowTick - tb.lastActivityAt) <= 32_000
    );
    if (candidates.length === 0) {
      return { activeOverrideIds: override, hasRunningPlayback: false };
    }
    const built = buildAllStreamFiles(
      candidates,
      fileChanges,
      codeGuardFileIssues,
      12,
      nowTick,
      32_000
    );
    for (const file of built) {
      if (!file.isActiveNow) continue;
      const change = fileChanges[file.filePath];
      const steps = computeLiveCinemaSteps(file, change);
      const total = computePlaybackTotalDurationMs(steps, agentSpeed);
      const elapsed = Math.max(0, nowTick - file.lastActivityAt);
      if (elapsed <= total + COOLDOWN_MS) {
        override.add(file.tabId);
      }
      if (elapsed < total) {
        running = true;
      }
    }
    return { activeOverrideIds: override, hasRunningPlayback: running };
  }, [tabs, fileChanges, codeGuardFileIssues, nowTick, agentSpeed]);

  useEffect(() => {
    const intervalMs = hasRunningPlayback ? 60 : 1000;
    const id = window.setInterval(() => setNowTick(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [hasRunningPlayback]);

  return { nowTick, activeOverrideIds, hasRunningPlayback };
}
