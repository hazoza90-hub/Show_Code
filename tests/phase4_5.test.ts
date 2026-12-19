import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isBuildArtifactPath,
  shouldAcceptFsEvent,
} from '../src/main/agents/fileSnapshotCache.ts';
import { computeGridPanes } from '../src/renderer/src/lib/gridSlots.ts';

describe('Phase 4.5: Build Artifact & Universal FS Gating', () => {
  it('identifies build/compiler/cache artifacts while keeping normal source files', () => {
    assert.equal(isBuildArtifactPath('C:\\proj\\tsconfig.tsbuildinfo'), true);
    assert.equal(isBuildArtifactPath('C:\\proj\\public\\sw.js'), true);
    assert.equal(isBuildArtifactPath('C:\\proj\\dist\\_headers'), true);
    assert.equal(isBuildArtifactPath('C:\\proj\\workbox-abc123.js'), true);
    assert.equal(isBuildArtifactPath('C:\\proj\\assets\\bundle.js.map'), true);
    assert.equal(isBuildArtifactPath('C:\\proj\\coverage\\lcov.info'), true);

    assert.equal(isBuildArtifactPath('C:\\proj\\src\\lib\\recommender.ts'), false);
    assert.equal(isBuildArtifactPath('C:\\proj\\src\\lib\\tools.ts'), false);
    assert.equal(isBuildArtifactPath('C:\\proj\\src\\hooks\\useMounted.ts'), false);
  });

  it('enforces agent-only-when-connected, ignore-build-artifacts, and show-all policies', () => {
    const srcFile = 'C:\\proj\\src\\lib\\recommender.ts';
    const buildFile = 'C:\\proj\\tsconfig.tsbuildinfo';

    // Default mode: suppress FS when a dedicated agent is live, and always reject build artifacts
    assert.equal(
      shouldAcceptFsEvent(srcFile, 'agent-only-when-connected', true, false),
      false
    );
    assert.equal(
      shouldAcceptFsEvent(srcFile, 'agent-only-when-connected', false, false),
      true
    );
    assert.equal(
      shouldAcceptFsEvent(srcFile, 'agent-only-when-connected', true, true),
      true
    );
    assert.equal(
      shouldAcceptFsEvent(buildFile, 'agent-only-when-connected', false, true),
      false
    );

    // Ignore build artifacts only: keeps source files active alongside agents, rejects artifacts
    assert.equal(
      shouldAcceptFsEvent(srcFile, 'ignore-build-artifacts', true, false),
      true
    );
    assert.equal(
      shouldAcceptFsEvent(buildFile, 'ignore-build-artifacts', false, false),
      false
    );

    // Show all: raw visibility including build artifacts
    assert.equal(shouldAcceptFsEvent(srcFile, 'show-all', true, false), true);
    assert.equal(shouldAcceptFsEvent(buildFile, 'show-all', true, false), true);
  });
});

describe('Phase 4.5: Terminal Grid activePaneFocus ordering', () => {
  it('moves active pane to index 0 in bring-to-top while preserving stable slots in auto-scroll', () => {
    const order = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];
    const candidates = [
      { id: 'a.ts', lastActivityAt: 100, hasPendingJobs: false },
      { id: 'b.ts', lastActivityAt: 500, hasPendingJobs: true },
      { id: 'c.ts', lastActivityAt: 200, hasPendingJobs: false },
      { id: 'd.ts', lastActivityAt: 300, hasPendingJobs: false },
    ];

    const autoScrollOrder = computeGridPanes(
      order,
      candidates,
      {
        overflowMode: 'scrollable',
        maxPanes: 4,
        includeTerminalPane: true,
        activePaneFocus: 'auto-scroll',
      },
      'b.ts'
    );
    assert.deepEqual(autoScrollOrder, ['a.ts', 'b.ts', 'c.ts', 'd.ts']);

    const bringToTopOrder = computeGridPanes(
      order,
      candidates,
      {
        overflowMode: 'scrollable',
        maxPanes: 4,
        includeTerminalPane: true,
        activePaneFocus: 'bring-to-top',
      },
      'b.ts'
    );
    assert.equal(bringToTopOrder[0], 'b.ts');
    assert.deepEqual(bringToTopOrder, ['b.ts', 'd.ts', 'c.ts', 'a.ts']);

    const bringToTopCapped = computeGridPanes(
      order,
      candidates,
      {
        overflowMode: 'replace-oldest',
        maxPanes: 4,
        includeTerminalPane: true,
        activePaneFocus: 'bring-to-top',
      },
      'b.ts'
    );
    // Max 3 code slots (4 - 1 shell tile): oldest inactive 'a.ts' evicted, active 'b.ts' moved to index 0
    assert.deepEqual(bringToTopCapped, ['b.ts', 'd.ts', 'c.ts']);
  });

  it('keeps busy animating panes above newer finished panes in bring-to-top', () => {
    const order = ['editing.ts', 'quick-read.ts', 'idle.ts'];
    const candidates = [
      { id: 'editing.ts', lastActivityAt: 100, hasPendingJobs: true },
      { id: 'quick-read.ts', lastActivityAt: 900, hasPendingJobs: false },
      { id: 'idle.ts', lastActivityAt: 200, hasPendingJobs: false },
    ];
    const sorted = computeGridPanes(
      order,
      candidates,
      {
        overflowMode: 'scrollable',
        maxPanes: 4,
        includeTerminalPane: true,
        activePaneFocus: 'bring-to-top',
      },
      'quick-read.ts'
    );
    assert.deepEqual(sorted, ['editing.ts', 'quick-read.ts', 'idle.ts']);
  });
});
