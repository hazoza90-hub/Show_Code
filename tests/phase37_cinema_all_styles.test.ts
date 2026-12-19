import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  buildRealActivityWaveform,
  resolveRelativeDisplayPath,
  selectVulnSpotlight,
} from '../src/renderer/src/lib/cinemaStyles.ts';
import {
  ACTIVE_PRIORITY_COOLDOWN_MS,
  buildAllStreamFiles,
  partitionPriorityStreamFiles,
} from '../src/renderer/src/lib/cinemaWorldMap.ts';

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

describe('Phase 37: Cinema Stream Full Suite (Path Flood, Multi-Wall, Vuln Matrix & Theme Sync)', () => {
  it('defaults safely to world-grid, theme sync ON, Path Flood tilted, Multi-Wall 3D perspective', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaViewStyle, 'world-grid');
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaSyncTheme, true);
    assert.equal(DEFAULT_SETTINGS.hackerMode.pathFloodTilt, true);
    assert.equal(DEFAULT_SETTINGS.hackerMode.multiWallPerspective, true);
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaScrollSpeed, 1);
  });

  it('formats workspace-relative display paths cleanly and masks private dirs when privacy is ON', () => {
    const rel = resolveRelativeDisplayPath(
      'C:/projects/demo/src/core/engine.ts',
      'C:/projects/demo',
      true
    );
    assert.equal(rel, '/src/core/engine.ts');

    const masked = resolveRelativeDisplayPath(
      'C:/Users/alice/secret/app/auth.ts',
      null,
      true
    );
    assert.equal(masked, '/…/app/auth.ts');
    assert.equal(masked.includes('alice'), false);
  });

  it('prioritizes security/critical errors first, then active edits, then warnings in Vuln Matrix', () => {
    const now = Date.now();
    const tabs = [
      {
        id: 't_edit',
        filePath: 'C:/p/src/index.ts',
        fileName: 'index.ts',
        content: 'export const live = true;\n',
        renderedContent: 'export const live = true;\n',
        mode: 'edit' as const,
        lastActivityAt: now,
        linesAdded: 1,
        linesRemoved: 0,
        animationQueue: [],
      },
      {
        id: 't_sec',
        filePath: 'C:/p/src/auth.ts',
        fileName: 'auth.ts',
        content: 'const token = "demo-secret";\n',
        renderedContent: 'const token = "demo-secret";\n',
        mode: 'edit' as const,
        lastActivityAt: now - 1000,
        linesAdded: 1,
        linesRemoved: 0,
        animationQueue: [],
      },
    ];

    const withSecurityError = selectVulnSpotlight(
      tabs,
      {},
      {
        'c:/p/src/auth.ts': [
          {
            id: 'sec1',
            ruleId: 'hardcoded-secret',
            category: 'security',
            severity: 'error',
            filePath: 'C:/p/src/auth.ts',
            relativePath: 'src/auth.ts',
            line: 1,
            titleEn: 'Hardcoded secret',
            titleAr: 'مفتاح سري مكتوب مباشرة',
            detailEn: 'Move to env',
            detailAr: 'انقله لمتغير بيئة',
          },
        ],
      },
      'ar'
    );
    assert.equal(withSecurityError?.severity, 'error');
    assert.equal(withSecurityError?.relativePath, 'src/auth.ts');
    assert.equal(withSecurityError?.reason, 'مفتاح سري مكتوب مباشرة');

    const activeEditOnly = selectVulnSpotlight(tabs, {}, {}, 'en');
    assert.equal(activeEditOnly?.severity, 'active');
    assert.equal(activeEditOnly?.fileName, 'index.ts');

    const warnOnly = selectVulnSpotlight(
      [
        {
          ...tabs[0]!,
          mode: 'read' as const,
        },
      ],
      {},
      {
        'c:/p/src/index.ts': [
          {
            id: 'w1',
            ruleId: 'file-length',
            category: 'architecture',
            severity: 'warning',
            filePath: 'C:/p/src/index.ts',
            relativePath: 'src/index.ts',
            line: 1,
            titleEn: 'Large file',
            titleAr: 'ملف كبير',
            detailEn: 'Split module',
            detailAr: 'قسّم الملف',
          },
        ],
      },
      'en'
    );
    assert.equal(warnOnly?.severity, 'warning');
    assert.equal(selectVulnSpotlight([], {}, {}), null);
  });

  it('builds real 24-bucket activity waveforms for both recent and loaded historical sessions', () => {
    const now = 1_000_000;
    const recent = buildRealActivityWaveform([now - 5000, now - 4000, now - 30000], 24, 60_000, now);
    assert.equal(recent.length, 24);
    assert.equal(recent.reduce((a, b) => a + b, 0), 3);

    const historical = buildRealActivityWaveform([now - 300_000, now - 250_000, now - 200_000], 24, 60_000, now);
    assert.equal(historical.length, 24);
    assert.equal(historical.reduce((a, b) => a + b, 0), 3);

    const empty = buildRealActivityWaveform([], 24, 60_000, now);
    assert.equal(empty.every((v) => v === 0), true);
  });

  it('wires all 4 styles, soft green/red theme sync, shared speed slider, single-style demo, and settings cleanly', () => {
    const themesSrc = read('src/renderer/src/styles/themes.ts');
    assert.match(themesSrc, /WORLD_GRID_RED_VARS/);
    assert.match(themesSrc, /CINEMA_SOFT_GREEN_VARS/);
    assert.match(themesSrc, /data-hacker-cinema-theme/);

    const storeSrc = read('src/renderer/src/store/useAppStore.ts');
    assert.match(storeSrc, /resolveCinemaThemeOverride/);
    assert.match(storeSrc, /cinemaSyncTheme/);

    const settingsStoreSrc = read('src/main/store/settingsStore.ts');
    assert.match(settingsStoreSrc, /cinemaViewStyle:/);
    assert.match(settingsStoreSrc, /cinemaSyncTheme:/);
    assert.match(settingsStoreSrc, /pathFloodTilt:/);
    assert.match(settingsStoreSrc, /multiWallPerspective:/);

    const cinemaRouterSrc = read('src/renderer/src/components/layout/CinemaStreamView.tsx');
    assert.match(cinemaRouterSrc, /PathFloodView/);
    assert.match(cinemaRouterSrc, /MultiWallView/);
    assert.match(cinemaRouterSrc, /VulnMatrixView/);
    assert.match(cinemaRouterSrc, /cinemaViewStyle/);

    const pathFloodSrc = read('src/renderer/src/components/layout/cinema/PathFloodView.tsx');
    assert.match(pathFloodSrc, /resolveRelativeDisplayPath/);
    assert.match(pathFloodSrc, /pathFloodTilt/);
    assert.match(pathFloodSrc, /cinemaScrollSpeed/);
    assert.doesNotMatch(pathFloodSrc, /onMouseMove|magnifier|zoomLens/i);

    const multiWallSrc = read('src/renderer/src/components/layout/cinema/MultiWallView.tsx');
    assert.match(multiWallSrc, /PIXEL_SKULL_ROWS/);
    assert.match(multiWallSrc, /computeLiveHackerMetrics/);
    assert.match(multiWallSrc, /buildRealActivityWaveform/);
    assert.match(multiWallSrc, /multiWallPerspective/);
    assert.match(multiWallSrc, /focusedMonitor/);
    assert.match(multiWallSrc, /Escape/);
    assert.match(multiWallSrc, /cinemaScrollSpeed/);

    const vulnMatrixSrc = read('src/renderer/src/components/layout/cinema/VulnMatrixView.tsx');
    assert.match(vulnMatrixSrc, /BinaryMatrixRainCanvas/);
    assert.match(vulnMatrixSrc, /selectVulnSpotlight/);
    assert.match(vulnMatrixSrc, /cinemaScrollSpeed/);

    const titleBarSrc = read('src/renderer/src/components/layout/TitleBar.tsx');
    assert.match(titleBarSrc, /cinemaStyleWorldGrid/);
    assert.match(titleBarSrc, /cinemaStylePathFlood/);
    assert.match(titleBarSrc, /cinemaStyleMultiWall/);
    assert.match(titleBarSrc, /cinemaStyleVulnMatrix/);
    assert.match(titleBarSrc, /cinemaSyncThemeLabel/);
    assert.match(titleBarSrc, /cinemaScrollSpeedLabel/);

    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    assert.match(settingsSrc, /cinemaViewStyle/);
    assert.match(settingsSrc, /cinemaSyncThemeLabel/);
    assert.match(settingsSrc, /cinemaPathFloodTiltLabel/);
    assert.match(settingsSrc, /cinemaMultiWallViewLabel/);
    assert.match(settingsSrc, /cinemaScrollSpeedLabel/);
  });

  it('orders active edits > critical security > active reads > idle files, and flows all together when idle', () => {
    const now = 50_000;
    const tabs = [
      {
        id: 'idle_read',
        filePath: 'C:/p/readme.md',
        fileName: 'readme.md',
        content: '# idle\n',
        renderedContent: '# idle\n',
        mode: 'read' as const,
        lastActivityAt: now - 15_000,
        linesAdded: 0,
        linesRemoved: 0,
        animationQueue: [],
      },
      {
        id: 'active_read',
        filePath: 'C:/p/reader.ts',
        fileName: 'reader.ts',
        content: 'export const r = 1;\n',
        renderedContent: 'export const r = 1;\n',
        mode: 'read' as const,
        lastActivityAt: now - 500,
        linesAdded: 0,
        linesRemoved: 0,
        animationQueue: [],
      },
      {
        id: 'sec_file',
        filePath: 'C:/p/auth.ts',
        fileName: 'auth.ts',
        content: 'const secret = "demo";\n',
        renderedContent: 'const secret = "demo";\n',
        mode: 'edit' as const,
        lastActivityAt: now - 20_000,
        linesAdded: 1,
        linesRemoved: 0,
        animationQueue: [],
      },
      {
        id: 'active_edit',
        filePath: 'C:/p/engine.ts',
        fileName: 'engine.ts',
        content: 'export const e = 2;\n',
        renderedContent: 'export const e = 2;\n',
        mode: 'edit' as const,
        lastActivityAt: now - 200,
        linesAdded: 3,
        linesRemoved: 1,
        animationQueue: [],
      },
    ];
    const guardIssues = {
      'c:/p/auth.ts': [
        {
          id: 'sec1',
          ruleId: 'hardcoded-secret',
          category: 'security',
          severity: 'error',
          filePath: 'C:/p/auth.ts',
          relativePath: 'auth.ts',
          line: 1,
          titleEn: 'Hardcoded secret',
          titleAr: 'مفتاح سري',
          detailEn: 'Move to env',
          detailAr: 'انقله للبيئة',
        },
      ],
    };

    const ordered = buildAllStreamFiles(tabs, {}, guardIssues, 10, now, ACTIVE_PRIORITY_COOLDOWN_MS);
    assert.deepEqual(
      ordered.map((f) => f.fileName),
      ['engine.ts', 'auth.ts', 'reader.ts', 'readme.md']
    );

    const activeSplit = partitionPriorityStreamFiles(ordered);
    assert.equal(activeSplit.hasActiveActivity, true);
    assert.deepEqual(
      activeSplit.pinned.map((f) => f.fileName),
      ['engine.ts', 'auth.ts', 'reader.ts']
    );
    assert.deepEqual(
      activeSplit.flowing.map((f) => f.fileName),
      ['readme.md']
    );

    // Stale un-drained animationQueue jobs with old lastActivityAt MUST NEVER freeze Cinema Stream!
    const staleTabsWithQueuedJobs = tabs.map((t) => ({
      ...t,
      lastActivityAt: now - 25_000,
      animationQueue: [{ id: `stale_${t.id}` }],
    }));
    const staleResult = buildAllStreamFiles(
      staleTabsWithQueuedJobs,
      {},
      guardIssues,
      10,
      now,
      ACTIVE_PRIORITY_COOLDOWN_MS
    );
    const staleSplit = partitionPriorityStreamFiles(staleResult);
    assert.equal(staleSplit.hasActiveActivity, false);
    assert.equal(staleSplit.pinned.length, 0);
    assert.equal(staleSplit.flowing.length, 4);

    // Multiple simultaneously active files (even >4) all remain visible stacked in pinned until finished
    const manyActive = Array.from({ length: 6 }, (_, i) => ({
      id: `act_${i}`,
      filePath: `C:/p/active_${i}.ts`,
      fileName: `active_${i}.ts`,
      content: `export const a${i} = ${i};\n`,
      renderedContent: `export const a${i} = ${i};\n`,
      mode: 'edit' as const,
      lastActivityAt: now - i * 100,
      linesAdded: 1,
      linesRemoved: 0,
      animationQueue: [],
    }));
    const manySplit = partitionPriorityStreamFiles(
      buildAllStreamFiles(manyActive, {}, {}, 10, now, ACTIVE_PRIORITY_COOLDOWN_MS)
    );
    assert.equal(manySplit.pinned.length, 6);
    assert.equal(manySplit.flowing.length, 0);

    // After cooldown expires with zero queued animations, ALL files flow together!
    const afterCooldown = buildAllStreamFiles(
      tabs,
      {},
      guardIssues,
      10,
      now + ACTIVE_PRIORITY_COOLDOWN_MS + 1000,
      ACTIVE_PRIORITY_COOLDOWN_MS
    );
    const idleSplit = partitionPriorityStreamFiles(afterCooldown);
    assert.equal(idleSplit.hasActiveActivity, false);
    assert.equal(idleSplit.pinned.length, 0);
    assert.equal(idleSplit.flowing.length, 4);
  });

  it('renders pinned active files natively inside all 4 modes with zero separate header box, thin glowing strip in Vuln Matrix, and enriched clickable Multi-Wall center', () => {
    for (const rel of [
      'src/renderer/src/components/layout/CinemaStreamView.tsx',
      'src/renderer/src/components/layout/cinema/PathFloodView.tsx',
      'src/renderer/src/components/layout/cinema/MultiWallView.tsx',
      'src/renderer/src/components/layout/cinema/VulnMatrixView.tsx',
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /CinemaPriorityZone|cinemaActivePriorityLabel/);
      assert.match(src, /partitionPriorityStreamFiles/);
    }

    const vulnSrc = read('src/renderer/src/components/layout/cinema/VulnMatrixView.tsx');
    assert.match(vulnSrc, /data-vuln-strip="thin-band"/);
    assert.match(vulnSrc, /stripHovered/);
    assert.doesNotMatch(vulnSrc, /max-w-4xl/);

    const multiSrc = read('src/renderer/src/components/layout/cinema/MultiWallView.tsx');
    assert.match(multiSrc, /data-monitor-id="left"/);
    assert.match(multiSrc, /data-monitor-id="center"/);
    assert.match(multiSrc, /data-monitor-id="right"/);
    assert.match(multiSrc, /cinemaGuardIssuesTitle/);
    assert.match(multiSrc, /cinemaMultiWallEventsTitle/);
    assert.match(multiSrc, /eventFileById/);
  });
});
