import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  computeLiveCinemaSteps,
  computePlaybackFrame,
  computePlaybackTotalDurationMs,
} from '../src/renderer/src/lib/cinemaLivePlayback.ts';
import {
  buildAllStreamFiles,
  buildCyclePriorityStream,
  partitionPriorityStreamFiles,
  type CinemaSnippetBand,
} from '../src/renderer/src/lib/cinemaWorldMap.ts';

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

describe('Phase 38: Cinema Live Typing/Delete/Lens Cursor, In-Place Overlay & Multi-Wall Center Fix', () => {
  it('defaults agentPresence.style to robot-swarm', () => {
    assert.equal(DEFAULT_SETTINGS.agentPresence.style, 'robot-swarm');
  });

  it('animates removed lines shrinking (deleting) and added lines growing (typing) scaled by cinemaScrollSpeed', () => {
    const file: CinemaSnippetBand = {
      tabId: 't1',
      filePath: 'C:/p/app.ts',
      fileName: 'app.ts',
      linesAdded: 1,
      linesRemoved: 1,
      guardCount: 0,
      hasSecurityError: false,
      hasChange: true,
      tone: 'add',
      lines: [{ lineNum: 1, text: 'const nextValue = 42;', tone: 'add' }],
      isActiveNow: true,
      activeKind: 'edit',
      priorityRank: 4000,
      lastActivityAt: 1000,
    };
    const change = {
      linesAdded: 1,
      linesRemoved: 1,
      lastEditBeforeContent: 'const oldValue = 1;',
      currentContent: 'const nextValue = 42;',
    };

    const steps = computeLiveCinemaSteps(file, change);
    assert.equal(steps.length, 2);
    assert.equal(steps[0]?.action, 'deleting');
    assert.equal(steps[1]?.action, 'typing');

    const totalNormal = computePlaybackTotalDurationMs(steps, 1);
    const total2x = computePlaybackTotalDurationMs(steps, 2);
    const total4x = computePlaybackTotalDurationMs(steps, 4);
    assert.ok(total2x < totalNormal, '2x agent speed must finish faster than 1x');
    assert.ok(total4x < total2x, '4x agent speed must finish strictly faster than 2x');

    // Mid-delete: removed line shrinks partially
    const delFrame = computePlaybackFrame(steps, 180, 1);
    assert.equal(delFrame.action, 'deleting');
    assert.ok(delFrame.renderedSteps[0]!.text.length < steps[0]!.fullText.length);
    assert.equal(delFrame.renderedSteps[0]!.state, 'active');

    // Mid-type: removed line empty/done, added line grows partially
    const delDuration = computePlaybackTotalDurationMs([steps[0]!], 1);
    const typeFrame = computePlaybackFrame(steps, delDuration + 200, 1);
    assert.equal(typeFrame.action, 'typing');
    assert.equal(typeFrame.renderedSteps[0]!.text, '');
    assert.ok(typeFrame.renderedSteps[1]!.text.length > 0);
    assert.ok(typeFrame.renderedSteps[1]!.text.length < steps[1]!.fullText.length);

    // Completed frame
    const doneFrame = computePlaybackFrame(steps, totalNormal + 50, 1);
    assert.equal(doneFrame.isDone, true);
    assert.equal(doneFrame.action, 'done');
  });

  it('builds reading lens steps for active read files', () => {
    const readFile: CinemaSnippetBand = {
      tabId: 'r1',
      filePath: 'C:/p/read.ts',
      fileName: 'read.ts',
      linesAdded: 0,
      linesRemoved: 0,
      guardCount: 0,
      hasSecurityError: false,
      hasChange: false,
      tone: 'read',
      lines: [
        { lineNum: 1, text: 'export const a = 1;', tone: 'read' },
        { lineNum: 2, text: 'export const b = 2;', tone: 'read' },
      ],
      isActiveNow: true,
      activeKind: 'read',
      priorityRank: 2000,
      lastActivityAt: 1000,
    };

    const steps = computeLiveCinemaSteps(readFile, undefined);
    assert.equal(steps.length, 2);
    assert.equal(steps[0]?.action, 'reading');
    const frame = computePlaybackFrame(steps, 100, 1);
    assert.equal(frame.action, 'reading');
    assert.equal(frame.renderedSteps[0]!.state, 'active');
  });

  it('fixes Multi-Wall 3D center hit-test bug and wires live cursor + in-place overlay in all 4 modes', () => {
    const multiSrc = read('src/renderer/src/components/layout/cinema/MultiWallView.tsx');
    assert.doesNotMatch(multiSrc, /transformStyle:\s*['"]preserve-3d['"]/);
    assert.doesNotMatch(multiSrc, /translateZ\(-18px\)/);
    assert.match(multiSrc, /perspective\(1200px\)/);
    assert.match(multiSrc, /id === 'center' \? 20 : 10/);

    for (const rel of [
      'src/renderer/src/components/layout/CinemaStreamView.tsx',
      'src/renderer/src/components/layout/cinema/PathFloodView.tsx',
      'src/renderer/src/components/layout/cinema/MultiWallView.tsx',
      'src/renderer/src/components/layout/cinema/VulnMatrixView.tsx',
    ]) {
      const src = read(rel);
      assert.match(src, /CinemaLiveLines/);
      assert.match(src, /useCinemaLiveClock/);
      assert.match(src, /onOpenOverlay/);
    }

    // Individual views must NOT disable hackerMode when opening files/diffs
    for (const rel of [
      'src/renderer/src/components/layout/cinema/PathFloodView.tsx',
      'src/renderer/src/components/layout/cinema/MultiWallView.tsx',
      'src/renderer/src/components/layout/cinema/VulnMatrixView.tsx',
    ]) {
      assert.doesNotMatch(read(rel), /enabled:\s*false/);
    }

    const indicatorSrc = read('src/renderer/src/components/layout/cinema/CinemaLiveIndicator.tsx');
    assert.match(indicatorSrc, /AgentRobotAvatar/);
    assert.match(indicatorSrc, /AgentLogo/);
    assert.match(indicatorSrc, /line-through/);
    assert.match(indicatorSrc, /#4ade80/);
    assert.match(indicatorSrc, /#f87171/);

    const overlaySrc = read('src/renderer/src/components/layout/cinema/CinemaFileOverlay.tsx');
    assert.match(overlaySrc, /data-cinema-file-overlay="open"/);
    assert.match(overlaySrc, /buildUnifiedDiffRows/);
    assert.match(overlaySrc, /cinemaOverlayOpenEditorBtn/);
    assert.match(overlaySrc, /Escape/);
  });

  it('supports cycle-priority active flow mode and matches reading lens highlight to active Cinema theme (no hardcoded blue)', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaActiveMode, 'pin-top');

    const now = 20_000;
    const files = buildAllStreamFiles(
      [
        {
          id: 'idle1',
          filePath: 'C:/p/idle.ts',
          fileName: 'idle.ts',
          content: 'export const i = 0;\n',
          renderedContent: 'export const i = 0;\n',
          mode: 'read',
          lastActivityAt: now - 15_000,
          linesAdded: 0,
          linesRemoved: 0,
          animationQueue: [],
        },
        {
          id: 'act1',
          filePath: 'C:/p/active.ts',
          fileName: 'active.ts',
          content: 'export const a = 1;\n',
          renderedContent: 'export const a = 1;\n',
          mode: 'edit',
          lastActivityAt: now - 300,
          linesAdded: 1,
          linesRemoved: 0,
          animationQueue: [],
        },
      ],
      {},
      {},
      10,
      now
    );

    const cycleSplit = partitionPriorityStreamFiles(files, 'cycle-priority');
    assert.equal(cycleSplit.hasActiveActivity, true);
    assert.equal(cycleSplit.pinned.length, 0);
    assert.deepEqual(
      cycleSplit.flowing.map((f) => f.fileName),
      ['active.ts', 'idle.ts']
    );

    const pinSplit = partitionPriorityStreamFiles(files, 'pin-top');
    assert.equal(pinSplit.pinned.length, 1);
    assert.equal(pinSplit.pinned[0]?.fileName, 'active.ts');

    const indicatorSrc = read('src/renderer/src/components/layout/cinema/CinemaLiveIndicator.tsx');
    assert.doesNotMatch(indicatorSrc, /#38bdf8|#7dd3fc|rgba\(56,\s*189,\s*248/);
    assert.match(indicatorSrc, /colors\.primary/);
    assert.match(indicatorSrc, /colors\.secondary/);

    assert.match(read('src/main/store/settingsStore.ts'), /cinemaActiveMode:/);
    assert.match(read('src/main/store/settingsStore.ts'), /cinemaAgentSpeed:/);
    assert.match(read('src/renderer/src/components/settings/SettingsModal.tsx'), /cinemaActiveModeLabel/);
    assert.match(read('src/renderer/src/components/settings/SettingsModal.tsx'), /cinemaAgentSpeedLabel/);
    assert.match(read('src/renderer/src/components/layout/TitleBar.tsx'), /cinemaActiveModeCycle/);
    assert.match(read('src/renderer/src/components/layout/TitleBar.tsx'), /cinemaAgentSpeedLabel/);
  });

  it('keeps reading scans clearly visible and re-injects active files at top of each cycle-priority segment', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaAgentSpeed, 1);

    const readSteps = computeLiveCinemaSteps(
      {
        tabId: 'r_vis',
        filePath: 'C:/p/r.ts',
        fileName: 'r.ts',
        linesAdded: 0,
        linesRemoved: 0,
        guardCount: 0,
        hasSecurityError: false,
        hasChange: false,
        tone: 'read',
        lines: [
          { lineNum: 1, text: 'export const x = 1;', tone: 'read' },
          { lineNum: 2, text: 'export const y = 2;', tone: 'read' },
        ],
        isActiveNow: true,
        activeKind: 'read',
        priorityRank: 2000,
        lastActivityAt: 1000,
      },
      undefined
    );
    assert.ok(computePlaybackTotalDurationMs(readSteps, 1) >= 1800);
    assert.ok(computePlaybackTotalDurationMs(readSteps, 4) >= 520);

    const makeBand = (name: string, active: boolean): CinemaSnippetBand => ({
      tabId: name,
      filePath: `C:/p/${name}`,
      fileName: name,
      linesAdded: 0,
      linesRemoved: 0,
      guardCount: 0,
      hasSecurityError: false,
      hasChange: false,
      tone: active ? 'add' : 'read',
      lines: [{ lineNum: 1, text: name, tone: active ? 'add' : 'read' }],
      isActiveNow: active,
      activeKind: active ? 'edit' : 'none',
      priorityRank: active ? 4000 : 0,
      lastActivityAt: 1000,
    });

    const cycled = buildCyclePriorityStream(
      [
        makeBand('act.ts', true),
        makeBand('i0.ts', false),
        makeBand('i1.ts', false),
        makeBand('i2.ts', false),
        makeBand('i3.ts', false),
        makeBand('i4.ts', false),
        makeBand('i5.ts', false),
      ],
      4
    );
    assert.deepEqual(
      cycled.map((f) => f.fileName),
      ['act.ts', 'i0.ts', 'i1.ts', 'i2.ts', 'i3.ts', 'act.ts', 'i4.ts', 'i5.ts']
    );

    const allIdle = buildCyclePriorityStream(
      [makeBand('a.ts', false), makeBand('b.ts', false), makeBand('c.ts', false)],
      4
    );
    assert.deepEqual(
      allIdle.map((f) => f.fileName),
      ['a.ts', 'b.ts', 'c.ts']
    );
  });
});
