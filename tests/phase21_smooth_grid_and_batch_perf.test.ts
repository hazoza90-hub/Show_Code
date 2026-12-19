import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  computeAnimatedPaneIds,
  type AnimatedPaneCandidate,
} from '../src/renderer/src/lib/gridSlots.ts';

describe('Phase 21: Smooth 60 FPS Grid Animation Pool, React.memo & Single-Pass Batch Updates', () => {
  it('defaults terminalGrid.animationBudget to smooth-6', () => {
    assert.equal(DEFAULT_SETTINGS.terminalGrid.animationBudget, 'smooth-6');
  });

  it('caps simultaneous visible animations at 6 in smooth-6 mode and rotates freed slots dynamically', () => {
    const candidates: AnimatedPaneCandidate[] = [];
    for (let i = 0; i < 20; i += 1) {
      candidates.push({
        id: `file_${i}`,
        lastActivityAt: 1000 + i * 10,
        hasPendingJobs: true,
        isInViewport: i < 12,
      });
    }

    const active = computeAnimatedPaneIds(candidates, {
      typingConcurrency: 'parallel',
      animationBudget: 'smooth-6',
      lastActivePaneId: 'file_2',
    });

    assert.equal(active.size, 6);
    assert.equal(active.has('file_2'), true); // prioritized active pane
    assert.equal(active.has('file_11'), true); // newest visible
    assert.equal(active.has('file_10'), true);
    assert.equal(active.has('file_9'), true);
    assert.equal(active.has('file_8'), true);
    assert.equal(active.has('file_7'), true);
    assert.equal(active.has('file_19'), false); // offscreen never wastes an animation slot

    // Once file_11 finishes, its freed slot passes immediately to file_6
    const afterFinish = candidates.map((c) =>
      c.id === 'file_11' ? { ...c, hasPendingJobs: false } : c
    );
    const nextActive = computeAnimatedPaneIds(afterFinish, {
      typingConcurrency: 'parallel',
      animationBudget: 'smooth-6',
      lastActivePaneId: 'file_2',
    });
    assert.equal(nextActive.size, 6);
    assert.equal(nextActive.has('file_11'), false);
    assert.equal(nextActive.has('file_6'), true);
  });

  it('animates all visible busy panes in unlimited mode and exactly 1 in sequential mode', () => {
    const candidates: AnimatedPaneCandidate[] = Array.from({ length: 16 }, (_, i) => ({
      id: `p_${i}`,
      lastActivityAt: 1000 + i,
      hasPendingJobs: true,
      isInViewport: i < 12,
    }));

    const unlimited = computeAnimatedPaneIds(candidates, {
      typingConcurrency: 'parallel',
      animationBudget: 'unlimited',
    });
    assert.equal(unlimited.size, 12);
    assert.equal(unlimited.has('p_0'), true);
    assert.equal(unlimited.has('p_11'), true);
    assert.equal(unlimited.has('p_12'), false); // offscreen excluded

    const sequential = computeAnimatedPaneIds(candidates, {
      typingConcurrency: 'sequential',
      animationBudget: 'unlimited',
    });
    assert.equal(sequential.size, 1);
  });

  it('wires React.memo, narrow AppShell selectors, once-per-batch projections, and throttled audit queue', () => {
    const paneSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'editor', 'TerminalGridPane.tsx'),
      'utf-8'
    );
    assert.ok(paneSrc.includes('export const TerminalGridPane = memo('));

    const sidebarSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'panels', 'Sidebar.tsx'),
      'utf-8'
    );
    assert.ok(sidebarSrc.includes('const TreeItem = memo('));

    const appShellSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'layout', 'AppShell.tsx'),
      'utf-8'
    );
    assert.equal(appShellSrc.includes('useAppStore((s) => s.tabs)'), false);
    assert.equal(appShellSrc.includes('useAppStore((s) => s.stats)'), false);
    assert.ok(appShellSrc.includes('busySplitIdsKey'));
    assert.ok(appShellSrc.includes('s.stats.filesTouched'));

    const storeSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'store', 'useAppStore.ts'),
      'utf-8'
    );
    assert.ok(storeSrc.includes('applyTreeStatusUpdates'));
    assert.ok(storeSrc.includes('liveGuardAuditQueue'));
    assert.ok(storeSrc.includes('if (countsDirty)'));
    assert.ok(storeSrc.includes('if (treeStatusUpdates.size > 0)'));
  });

  it('calls zero React hooks after early returns in TerminalGridView and guards App with ErrorBoundary', () => {
    const gridViewSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'editor', 'TerminalGridView.tsx'),
      'utf-8'
    );
    const earlyReturnIdx = gridViewSrc.indexOf('if (visibleTabs.length === 0)');
    assert.ok(earlyReturnIdx > 0, 'Expected early return for empty visibleTabs');
    const afterEarlyReturn = gridViewSrc.slice(earlyReturnIdx);
    const hookMatch = afterEarlyReturn.match(/\buse(?:Memo|Callback|Effect|State|Ref|AppStore)\s*\(/);
    assert.equal(
      hookMatch,
      null,
      `Found React hook call after early return in TerminalGridView.tsx: ${hookMatch?.[0] ?? ''}`
    );

    const appSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'App.tsx'),
      'utf-8'
    );
    assert.ok(appSrc.includes('getDerivedStateFromError'));
    assert.ok(appSrc.includes('<AppErrorBoundary>'));
  });
});
