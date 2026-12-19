import type {
  GridActivePaneFocus,
  GridColumns,
  TerminalGridSettings,
} from '../../../shared/types/settings';

/**
 * Calculates how many grid columns fit cleanly inside the actual middle container width
 * so sidebars or narrow splits never cram 2+ file headers on top of each other.
 */
export function computeAdaptiveGridCols(
  tileCount: number,
  requested: GridColumns = 'auto',
  containerWidth = 0
): number {
  const baseCols =
    requested === 'auto'
      ? tileCount <= 1
        ? 1
        : tileCount <= 4
          ? 2
          : tileCount <= 6
            ? 3
            : 4
      : Math.min(requested, Math.max(1, tileCount));

  if (containerWidth <= 0) {
    return baseCols;
  }

  const maxReadableCols =
    requested === 'auto'
      ? Math.max(1, Math.floor(containerWidth / 300))
      : Math.max(1, Math.floor(containerWidth / 230));

  return Math.max(1, Math.min(baseCols, maxReadableCols));
}

export interface GridPaneCandidate {
  id: string;
  lastActivityAt: number;
  hasPendingJobs: boolean;
}

/**
 * Selects which file pane IDs should appear in the Terminal Grid, respecting
 * overflowMode ('replace-oldest' vs 'scrollable'), maxPanes, activePaneFocus
 * ('auto-scroll' vs 'bring-to-top'), and whether the Live Shell tile occupies one slot.
 */
export function computeGridPanes(
  paneOrder: string[],
  candidates: GridPaneCandidate[],
  gridSettings: Pick<
    TerminalGridSettings,
    'overflowMode' | 'includeTerminalPane'
  > & { maxPanes: number; activePaneFocus?: GridActivePaneFocus },
  incomingId?: string
): string[] {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  let ordered = paneOrder.filter((id) => byId.has(id));

  if (incomingId && byId.has(incomingId) && !ordered.includes(incomingId)) {
    ordered = [...ordered, incomingId];
  }

  if (gridSettings.overflowMode !== 'scrollable') {
    const maxCodeSlots = gridSettings.includeTerminalPane
      ? Math.max(1, gridSettings.maxPanes - 1)
      : gridSettings.maxPanes;

    while (ordered.length > maxCodeSlots) {
      // Replace the oldest inactive pane by lastActivityAt (never kick out active/incoming if avoidable)
      let victimIdx = -1;
      let oldestActivity = Infinity;

      for (let i = 0; i < ordered.length; i += 1) {
        const id = ordered[i];
        if (id === incomingId) continue;
        const item = byId.get(id);
        if (!item || !item.hasPendingJobs) {
          const ts = item?.lastActivityAt ?? 0;
          if (ts < oldestActivity) {
            oldestActivity = ts;
            victimIdx = i;
          }
        }
      }

      if (victimIdx === -1) {
        victimIdx = ordered.findIndex((id) => id !== incomingId);
      }
      if (victimIdx === -1) {
        victimIdx = 0;
      }

      ordered.splice(victimIdx, 1);
    }
  }

  if (gridSettings.activePaneFocus === 'bring-to-top') {
    const indexById = new Map(ordered.map((id, idx) => [id, idx]));
    ordered = [...ordered].sort((a, b) => {
      const aBusy = Boolean(byId.get(a)?.hasPendingJobs);
      const bBusy = Boolean(byId.get(b)?.hasPendingJobs);
      if (aBusy !== bBusy) return aBusy ? -1 : 1;
      if (a === incomingId && b !== incomingId) return -1;
      if (b === incomingId && a !== incomingId) return 1;
      const diff =
        (byId.get(b)?.lastActivityAt ?? 0) - (byId.get(a)?.lastActivityAt ?? 0);
      if (diff !== 0) return diff;
      return (indexById.get(b) ?? 0) - (indexById.get(a) ?? 0);
    });
  }

  return ordered;
}

export const DEFAULT_SMOOTH_ANIMATION_SLOTS = 6;

export interface AnimatedPaneCandidate {
  id: string;
  lastActivityAt: number;
  hasPendingJobs: boolean;
  isInViewport: boolean;
}

/**
 * Selects which visible busy grid panes receive live typing animations simultaneously.
 * In 'smooth-6' mode, up to 6 visible panes animate at once in a dynamic pool — as soon as
 * one finishes, its slot passes immediately to the next busy visible pane.
 */
export function computeAnimatedPaneIds(
  candidates: AnimatedPaneCandidate[],
  options: {
    typingConcurrency: 'parallel' | 'sequential';
    animationBudget?: 'smooth-6' | 'unlimited';
    lastActivePaneId?: string | null;
    maxSlots?: number;
  }
): Set<string> {
  const busy = candidates.filter((c) => c.hasPendingJobs);
  if (busy.length === 0) return new Set();

  if (options.typingConcurrency === 'sequential') {
    const visibleFirst = busy.find((c) => c.isInViewport);
    return new Set([(visibleFirst ?? busy[0]!).id]);
  }

  const visibleBusy = busy.filter((c) => c.isInViewport);
  if ((options.animationBudget ?? 'smooth-6') === 'unlimited') {
    return new Set(visibleBusy.map((c) => c.id));
  }

  const limit = Math.max(1, options.maxSlots ?? DEFAULT_SMOOTH_ANIMATION_SLOTS);
  const sorted = [...visibleBusy].sort((a, b) => {
    if (options.lastActivePaneId) {
      if (a.id === options.lastActivePaneId && b.id !== options.lastActivePaneId) return -1;
      if (b.id === options.lastActivePaneId && a.id !== options.lastActivePaneId) return 1;
    }
    return b.lastActivityAt - a.lastActivityAt;
  });

  return new Set(sorted.slice(0, limit).map((c) => c.id));
}
