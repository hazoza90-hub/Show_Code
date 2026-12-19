import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  buildAllStreamFiles,
  buildBinaryRow,
  partitionFilesIntoColumns,
  pickStreamSnippetBands,
  resolveWorldGridPalette,
  WORLD_MAP_BITMAP,
} from '../src/renderer/src/lib/cinemaWorldMap.ts';

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

describe('Phase 36: Cinema Stream Hacker Mode (World Grid)', () => {
  it('defaults safely to orbital swarm, 1x scroll speed, and columns flow mode', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.layoutMode, 'orbital');
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaScrollSpeed, 1);
    assert.equal(DEFAULT_SETTINGS.hackerMode.cinemaFlowMode, 'columns');
    assert.equal('cinemaStyle' in DEFAULT_SETTINGS.hackerMode, false);
  });

  it('defines a valid 64x24 world continent bitmap and deterministic 01 rows', () => {
    assert.equal(WORLD_MAP_BITMAP.length, 24);
    let land = 0;
    let ocean = 0;
    for (const row of WORLD_MAP_BITMAP) {
      assert.equal(row.length, 64);
      for (const ch of row) {
        if (ch === '#') land += 1;
        else if (ch === '.') ocean += 1;
        else assert.fail(`Unexpected bitmap char: ${ch}`);
      }
    }
    assert.ok(land > 200 && ocean > 800);

    const r1 = buildBinaryRow(48, 7);
    const r2 = buildBinaryRow(48, 7);
    assert.equal(r1, r2);
    assert.match(r1, /^[01]{48}$/);
  });

  it('uses crimson-red palette for World Grid', () => {
    const wgPalette = resolveWorldGridPalette();
    assert.equal(wgPalette.accent, '#ff3b3b');
    assert.equal(wgPalette.baseText, '#ff3b3b');
  });

  it('weaves multiple active files simultaneously and prioritizes security errors first', () => {
    const now = Date.now();
    const tabs = [
      {
        id: 't1',
        filePath: 'C:/p/readOnly.ts',
        fileName: 'readOnly.ts',
        content: 'export const ok = 1;\n',
        renderedContent: 'export const ok = 1;\n',
        mode: 'read' as const,
        lastActivityAt: now - 500,
        linesAdded: 0,
        linesRemoved: 0,
        animationQueue: [],
      },
      {
        id: 't2',
        filePath: 'C:/p/edited.ts',
        fileName: 'edited.ts',
        content: 'export const v = 2;\n',
        renderedContent: 'export const v = 2;\n',
        mode: 'edit' as const,
        lastActivityAt: now - 200,
        linesAdded: 4,
        linesRemoved: 1,
        animationQueue: [],
      },
      {
        id: 't3',
        filePath: 'C:/p/auth.ts',
        fileName: 'auth.ts',
        content: 'const key = "demo";\n',
        renderedContent: 'const key = "demo";\n',
        mode: 'edit' as const,
        lastActivityAt: now - 800,
        linesAdded: 1,
        linesRemoved: 0,
        animationQueue: [],
      },
    ];

    const bands = pickStreamSnippetBands(
      tabs,
      {
        'C:/p/edited.ts': {
          linesAdded: 4,
          linesRemoved: 1,
          lastEditBeforeContent: 'export const v = 1;\n',
          currentContent: 'export const v = 2;\n',
        },
      },
      {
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
      },
      6,
      3
    );

    assert.equal(bands.length, 3);
    assert.equal(bands[0]?.fileName, 'auth.ts');
    assert.equal(bands[0]?.tone, 'danger');
    assert.equal(bands[1]?.fileName, 'edited.ts');
    assert.equal(bands[1]?.hasChange, true);
    assert.equal(bands[1]?.linesAdded, 4);
    assert.equal(bands[2]?.fileName, 'readOnly.ts');
    assert.equal(bands[2]?.tone, 'read');
    assert.equal(bands[2]?.linesAdded, 0);
  });

  it('shows ALL project files without 6-file cap and balances them across scrolling columns', () => {
    const manyTabs = Array.from({ length: 14 }, (_, i) => ({
      id: `t_${i}`,
      filePath: `C:/p/file${i}.ts`,
      fileName: `file${i}.ts`,
      content: `export const n${i} = ${i};\nexport function fn${i}() { return n${i}; }\n`,
      renderedContent: `export const n${i} = ${i};\nexport function fn${i}() { return n${i}; }\n`,
      mode: (i % 2 === 0 ? 'edit' : 'read') as 'edit' | 'read',
      lastActivityAt: Date.now() - i * 100,
      linesAdded: i % 2 === 0 ? 2 : 0,
      linesRemoved: 0,
      animationQueue: [],
    }));

    const allFiles = buildAllStreamFiles(manyTabs, {}, {}, 18);
    assert.equal(allFiles.length, 14);
    const cols = partitionFilesIntoColumns(allFiles, 3);
    assert.equal(cols.length, 3);
    assert.equal(cols.reduce((acc, c) => acc + c.length, 0), 14);
    assert.ok(cols.every((c) => c.length >= 4));
  });

  it('wires CinemaStreamView, top Hacker dropdown scroll-speed slider, dedicated Hacker settings tab, and World Grid red theme cleanly with zero Binary Breach leftovers', () => {
    const appShellSrc = read('src/renderer/src/components/layout/AppShell.tsx');
    assert.match(appShellSrc, /CinemaStreamView/);
    assert.match(appShellSrc, /layoutMode === 'cinema-stream'/);

    const titleBarSrc = read('src/renderer/src/components/layout/TitleBar.tsx');
    assert.match(titleBarSrc, /hackerMenuRef/);
    assert.match(titleBarSrc, /hackerLayoutOrbital/);
    assert.match(titleBarSrc, /hackerLayoutCinema/);
    assert.match(titleBarSrc, /cinemaStyleWorldGrid/);
    assert.match(titleBarSrc, /cinemaScrollSpeedLabel/);
    assert.match(titleBarSrc, /type="range"/);
    assert.match(titleBarSrc, /cinemaScrollSpeed/);
    assert.match(titleBarSrc, /cinemaFlowColumns/);
    assert.match(titleBarSrc, /cinemaFlowHorizontal/);
    assert.match(titleBarSrc, /startCinemaDemoTour/);
    assert.match(titleBarSrc, /setSettingsOpen\(true, 'hacker'\)/);
    assert.doesNotMatch(titleBarSrc, /binary-breach|cinemaStyleBinaryBreach/);

    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    assert.match(settingsSrc, /activeTab === 'hacker'/);
    assert.match(settingsSrc, /settingCinemaFlowLabel/);
    assert.match(settingsSrc, /cinemaScrollSpeedLabel/);
    assert.match(settingsSrc, /type="range"/);
    assert.match(settingsSrc, /sectionId="appearance-hacker"/);
    assert.match(settingsSrc, /tabHackerMode/);
    assert.doesNotMatch(settingsSrc, /binary-breach|cinemaStyleBinaryBreach|CinemaStreamStyle/);

    const themesSrc = read('src/renderer/src/styles/themes.ts');
    assert.match(themesSrc, /WORLD_GRID_RED_VARS/);
    assert.match(themesSrc, /forceWorldGridRed/);

    const cinemaSrc = read('src/renderer/src/components/layout/CinemaStreamView.tsx');
    assert.match(cinemaSrc, /WorldGridCanvas/);
    assert.match(cinemaSrc, /buildAllStreamFiles/);
    assert.match(cinemaSrc, /partitionFilesIntoColumns/);
    assert.match(cinemaSrc, /cinema-stream-track/);
    assert.match(cinemaSrc, /cinemaScrollSpeed/);
    assert.doesNotMatch(cinemaSrc, /ThemeBinaryMatrixCanvas|binary-breach|setCinemaTourStyle/);
    assert.doesNotMatch(cinemaSrc, /cinemaDemoTourRunning/);
    assert.doesNotMatch(cinemaSrc, /codeGuardLiveAlert\.issue\.titleEn/);

    const storeSettingsSrc = read('src/main/store/settingsStore.ts');
    assert.match(storeSettingsSrc, /layoutMode:/);
    assert.match(storeSettingsSrc, /cinemaScrollSpeed:/);
    assert.match(storeSettingsSrc, /cinemaFlowMode:/);
    assert.doesNotMatch(storeSettingsSrc, /cinemaStyle|binary-breach/);
  });
});
