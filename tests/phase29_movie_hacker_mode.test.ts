import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import {
  buildHackerDirectoryItems,
  buildHackerProcessRows,
  buildRealStreamLines,
  computeLiveHackerMetrics,
  computeSessionTotals,
  getHackerIntensityPreset,
  pushSparklineSample,
  resolveHackerRainColor,
} from '../src/renderer/src/lib/hackerTelemetry.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

describe('Phase 29: Cyber Operations Deck Hacker Mode (100% Real Data)', () => {
  it('defaults intensity=medium, rainMode=side-panel, autoSwitchTheme=false and normalizes in settingsStore', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.intensity, 'medium');
    assert.equal(DEFAULT_SETTINGS.hackerMode.rainMode, 'side-panel');
    assert.equal(DEFAULT_SETTINGS.hackerMode.autoSwitchTheme, false);

    const settingsStoreSrc = read('src/main/store/settingsStore.ts');
    assert.match(
      settingsStoreSrc,
      /merged\.intensity === 'light' \|\| merged\.intensity === 'cinema'/
    );
    assert.match(
      settingsStoreSrc,
      /rainMode:\s*merged\.rainMode === 'background' \? 'background' : 'side-panel'/
    );
  });

  it('defines progressive Operations Deck presets across light, medium, and cinema', () => {
    const light = getHackerIntensityPreset('light');
    const medium = getHackerIntensityPreset('medium');
    const cinema = getHackerIntensityPreset('cinema');

    assert.equal(light.showTopHud, true);
    assert.equal(light.showOpsDeck, false);
    assert.equal(light.showCompilerStream, false);
    assert.equal(light.rainEnabled, false);
    assert.equal(light.glitchOnAlert, false);

    assert.equal(medium.showOpsDeck, true);
    assert.equal(medium.showCompilerStream, true);
    assert.equal(cinema.showOpsDeck, true);
    assert.equal(cinema.showCompilerStream, true);
    assert.ok(light.scanlinesOpacity < medium.scanlinesOpacity);
    assert.ok(medium.scanlinesOpacity < cinema.scanlinesOpacity);
    assert.ok(light.vignetteOpacity < medium.vignetteOpacity);
    assert.ok(medium.vignetteOpacity < cinema.vignetteOpacity);
    assert.ok(medium.rainOpacity < cinema.rainOpacity);
    assert.ok(medium.sparklineBars < cinema.sparklineBars);
  });

  it('computes real metrics, session totals, sparkline ring, directory, processes, and stream lines', () => {
    const now = 100_000;
    const events: ShowCodeEvent[] = [
      {
        id: 'e-3',
        timestamp: now - 500,
        agent: 'antigravity',
        type: 'terminal:run',
        command: 'npm test',
        sessionId: 's1',
      },
      {
        id: 'e-2',
        timestamp: now - 1_500,
        agent: 'antigravity',
        type: 'file:create',
        filePath: '/proj/src/b.ts',
        content: 'line1\nline2\nline3\nline4\nline5',
        language: 'typescript',
      },
      {
        id: 'e-1',
        timestamp: now - 2_000,
        agent: 'antigravity',
        type: 'file:edit:apply',
        filePath: '/proj/src/a.ts',
        oldContent: 'a',
        newContent: 'b\nc',
        linesAdded: 12,
        linesRemoved: 3,
      },
      {
        id: 'old-1',
        timestamp: now - 9_000,
        agent: 'antigravity',
        type: 'file:read',
        filePath: '/proj/src/c.ts',
        lineStart: 1,
        lineEnd: 20,
      },
    ];

    const execMetrics = computeLiveHackerMetrics(events, 2, 0, now);
    assert.equal(execMetrics.recentEventsCount, 3);
    assert.equal(execMetrics.opsPerSec, 0.6);
    assert.equal(execMetrics.linesPerSec, 4);
    assert.equal(execMetrics.statusTag, 'EXEC');

    const totals = computeSessionTotals(events, 2);
    assert.equal(totals.totalOps, 4);
    assert.equal(totals.totalLinesAdded, 17);
    assert.equal(totals.totalLinesRemoved, 3);
    assert.equal(totals.totalFiles, 3);

    const spark = pushSparklineSample([1, 2, 3], 4.5, 3);
    assert.deepEqual(spark, [2, 3, 4.5]);

    const dirItems = buildHackerDirectoryItems(
      ['/proj/src/a.ts', '/proj/src/b.ts'],
      '/proj/src/a.ts',
      5
    );
    assert.equal(dirItems[0]?.name, 'a.ts');
    assert.equal(dirItems[0]?.isActive, true);
    assert.equal(dirItems[0]?.folder, 'src');

    const procRows = buildHackerProcessRows(
      [
        {
          id: 't1',
          fileName: 'a.ts',
          mode: 'edit',
          animationQueue: [{}],
          linesAdded: 12,
          linesRemoved: 3,
          lastActivityAt: now - 100,
        },
        {
          id: 't2',
          fileName: 'c.ts',
          mode: 'read',
          animationQueue: [],
          linesAdded: 0,
          linesRemoved: 0,
          lastActivityAt: now - 50,
        },
      ],
      [{ id: 'cmd1', text: '$ npm test', stream: 'cmd', timestamp: now - 200 }],
      6
    );
    assert.equal(procRows[0]?.label, 'a.ts');
    assert.equal(procRows[0]?.status, 'ACTIVE');
    assert.equal(procRows[0]?.progressPct, null);
    assert.equal(procRows[1]?.label, 'c.ts');
    assert.equal(procRows[1]?.status, 'DONE');
    assert.equal(procRows[1]?.progressPct, 100);
    assert.equal(procRows[2]?.kind, 'EXEC');

    const stream = buildRealStreamLines(events, 4);
    assert.equal(stream[0]?.eventType, 'TERMINAL:RUN');
    assert.equal(stream[0]?.detail, 'npm test');
    assert.equal(stream[2]?.detail, 'a.ts +12/-3');

    assert.equal(resolveHackerRainColor('hacker-green', 'ALERT'), '#EF4444');
    assert.equal(resolveHackerRainColor('hacker-green', 'WRITE'), '#34D37A');
    assert.equal(resolveHackerRainColor('hacker-amber', 'WRITE'), '#F59E0B');
  });

  it('removes Japanese random rain, keeps ActivitySidebar in all modes, adds Replay Live & TitleBar green toggle', () => {
    const overlaySrc = read('src/renderer/src/components/layout/HackerOverlay.tsx');
    assert.doesNotMatch(overlaySrc, /アイウエオ/);
    assert.match(overlaySrc, /HackerBackgroundStream/);
    assert.match(overlaySrc, /HackerCascadeBar/);
    assert.match(overlaySrc, /showcode-hacker-edit-pulse/);
    assert.match(overlaySrc, /showcode-hacker-alert-glitch/);

    const deckSrc = read('src/renderer/src/components/layout/HackerOperationsDeck.tsx');
    assert.match(deckSrc, /HackerTransferHud/);
    assert.match(deckSrc, /HackerOpsDeck/);
    assert.match(deckSrc, /SteppedMatrixSparkline/);
    assert.match(deckSrc, /hackerPanelDirectory/);
    assert.match(deckSrc, /hackerPanelProcesses/);
    assert.match(deckSrc, /hackerPanelStream/);

    const appShellSrc = read('src/renderer/src/components/layout/AppShell.tsx');
    assert.match(
      appShellSrc,
      /const showActivitySidebar = settings\.panels\.timeline \|\| settings\.panels\.statusCard;/
    );
    assert.match(appShellSrc, /<HackerTransferHud \/>/);
    assert.match(appShellSrc, /<HackerOpsDeck \/>/);
    assert.match(appShellSrc, /<HackerBackgroundStream \/>/);

    const activitySrc = read('src/renderer/src/components/panels/ActivitySidebar.tsx');
    assert.match(activitySrc, /sessionReplayLiveBtn/);
    assert.match(activitySrc, /replayCurrentSession/);

    const titleBarSrc = read('src/renderer/src/components/layout/TitleBar.tsx');
    assert.match(titleBarSrc, /hackerGreenThemeToggle/);
    assert.doesNotMatch(titleBarSrc, /className="lg:hidden flex w-full items-center justify-between rounded-lg border px-2\.5 py-1\.5 text-xs font-medium hover:opacity-90"\s+style=\{\{\s+backgroundColor: settings\.hackerMode\.enabled/);

    const themesSrc = read('src/renderer/src/styles/themes.ts');
    assert.doesNotMatch(themesSrc, /#00ff41/i);
    assert.match(themesSrc, /data-hacker-rain/);
  });
});
