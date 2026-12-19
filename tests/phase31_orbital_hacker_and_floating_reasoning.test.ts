import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectAnalysis } from '../src/shared/types/ipc.ts';
import {
  arrangeOrbitalItems,
  buildActiveFileRelations,
  computeExpandedOrbitalPositions,
  computeOrbitalEllipseRadii,
  computeOrbitalPositions,
  getMaxOrbitalTiles,
  getOrbitalInnerCap,
} from '../src/renderer/src/lib/orbitalLayout.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

describe('Phase 31: Ultra-Dense Borderless Orbital Hacker Core (18 Tiles + Binary Rain + Skull)', () => {
  it('computes bounded, non-overlapping orbital slots for 0..18 tiles on wide screens, 12 medium, 8 compact, and 6 narrow', () => {
    assert.equal(getMaxOrbitalTiles(1280), 18);
    assert.equal(getMaxOrbitalTiles(1060), 18);
    assert.equal(getMaxOrbitalTiles(960), 12);
    assert.equal(getMaxOrbitalTiles(820), 8);
    assert.equal(getMaxOrbitalTiles(620), 6);
    assert.deepEqual(computeOrbitalPositions(0, 1120, 640), []);

    const radii = computeOrbitalEllipseRadii(1280, 720);
    assert.ok(radii.rx > radii.ry && radii.ry >= 90);

    for (const [W, H, maxN] of [
      [1440, 820, 18],
      [1280, 720, 18],
      [1120, 780, 18],
      [960, 560, 12],
      [840, 560, 8],
      [620, 560, 6],
    ] as const) {
      const midX = W / 2;
      const midY = H / 2;
      for (let n = 1; n <= maxN; n += 1) {
        const slots = computeOrbitalPositions(n, W, H);
        assert.equal(slots.length, n);
        for (const s of slots) {
          assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y));
          assert.ok(s.w >= 116 && s.h >= 96);
          assert.ok(s.x >= 8 && s.x + s.w <= W - 8);
          assert.ok(s.y >= 8 && s.y + s.h <= H - 8);
          // Keep wide central sanctuary unobstructed for Mother Robot + Relations Tree Wings
          const nx = Math.max(s.x, Math.min(midX, s.x + s.w));
          const ny = Math.max(s.y, Math.min(midY, s.y + s.h));
          assert.ok(Math.hypot(midX - nx, midY - ny) >= 50, `Slot overlaps center core for n=${n} on ${W}x${H}`);
        }
        // Verify zero pairwise overlap
        for (let i = 0; i < slots.length; i += 1) {
          for (let j = i + 1; j < slots.length; j += 1) {
            const a = slots[i]!;
            const b = slots[j]!;
            const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
            const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
            assert.ok(
              overlapX <= 0 || overlapY <= 0,
              `Slots ${i} and ${j} overlap for n=${n} on ${W}x${H}`
            );
          }
        }
      }
    }
  });

  it('maps Grid Layout columns to orbital inner ring ([3,2,3] default) and overflows extra files cleanly to outer rings', () => {
    assert.equal(DEFAULT_SETTINGS.terminalGrid.columns, 3);
    assert.equal(getOrbitalInnerCap(1280, 'auto'), 8);
    assert.equal(getOrbitalInnerCap(1280, 3), 8);
    assert.equal(getOrbitalInnerCap(1280, 2), 6);
    assert.equal(getOrbitalInnerCap(1280, 4), 10);
    assert.equal(getOrbitalInnerCap(920, 'auto'), 8);

    // Default [3, 2, 3] => 3 top + 2 middle flanks + 3 bottom
    const slots8 = computeOrbitalPositions(8, 1280, 720);
    assert.equal(slots8.length, 8);
    const minY = Math.min(...slots8.map((s) => s.y));
    const maxY = Math.max(...slots8.map((s) => s.y));
    const topRow = slots8.filter((s) => Math.abs(s.y - minY) <= 24);
    const botRow = slots8.filter((s) => Math.abs(s.y - maxY) <= 24);
    const midRow = slots8.filter((s) => !topRow.includes(s) && !botRow.includes(s));
    assert.equal(topRow.length, 3);
    assert.equal(midRow.length, 2);
    assert.equal(botRow.length, 3);

    // 15 files with default innerCap=8 -> 8 inner + 7 outer with zero overlap
    const world15 = computeExpandedOrbitalPositions(15, 1080, 680, 8);
    assert.equal(world15.innerCount, 8);
    assert.equal(world15.slots.length, 15);
    for (let i = 0; i < world15.slots.length; i += 1) {
      for (let j = i + 1; j < world15.slots.length; j += 1) {
        const a = world15.slots[i]!;
        const b = world15.slots[j]!;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(overlapX <= 0 || overlapY <= 0, `Slots ${i} and ${j} overlap for 15 files`);
      }
    }
  });

  it('computes non-overlapping multi-ring Zoom Canvas worlds for 20..48 files around the center core', () => {
    assert.equal(DEFAULT_SETTINGS.hackerMode.orbitalOverflowMode, 'replace-oldest');

    for (const n of [19, 24, 30, 40, 48]) {
      const world = computeExpandedOrbitalPositions(n, 1280, 720);
      assert.equal(world.slots.length, n);
      assert.ok(world.fitScale >= 0.24 && world.fitScale <= 1);
      assert.ok(world.worldW >= 1280 && world.worldH >= 720);

      for (const s of world.slots) {
        assert.ok(s.x >= 0 && s.x + s.w <= world.worldW);
        assert.ok(s.y >= 0 && s.y + s.h <= world.worldH);
      }

      for (let i = 0; i < world.slots.length; i += 1) {
        for (let j = i + 1; j < world.slots.length; j += 1) {
          const a = world.slots[i]!;
          const b = world.slots[j]!;
          const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          assert.ok(
            overlapX <= 0 || overlapY <= 0,
            `Multi-ring slots ${i} and ${j} overlap for n=${n}`
          );
        }
      }
    }

    // Verify narrow split-pane (680x720) with 17 files puts 8 in inner ring + 9 in outer ring with ZERO overlap!
    const narrow = computeExpandedOrbitalPositions(17, 680, 720);
    assert.equal(narrow.slots.length, 17);
    assert.equal(narrow.innerCount, 8);
    for (let i = 0; i < narrow.slots.length; i += 1) {
      for (let j = i + 1; j < narrow.slots.length; j += 1) {
        const a = narrow.slots[i]!;
        const b = narrow.slots[j]!;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(overlapX <= 0 || overlapY <= 0, `Narrow multi-ring overlap ${i}/${j}`);
      }
    }

    const orbitalSrc = read('src/renderer/src/components/layout/OrbitalHackerView.tsx');
    assert.match(orbitalSrc, /computeExpandedOrbitalPositions/);
    assert.match(orbitalSrc, /orbitalOverflowMode/);
    assert.match(orbitalSrc, /orbitalZoomFitAll/);
    assert.match(orbitalSrc, /handleStageWheel/);
    assert.match(orbitalSrc, /handleStagePointerDown/);

    const settingsSrc = read('src/renderer/src/components/settings/SettingsModal.tsx');
    assert.match(settingsSrc, /orbitalOverflowMode/);
    assert.match(settingsSrc, /orbitalOverflowZoomCanvas/);
    assert.match(settingsSrc, /orbitalOverflowReplaceOldest/);
  });

  it('positions Terminal dynamically beside the active file when running and balanced otherwise', () => {
    type Item = { id: string; kind: 'code' | 'terminal' | 'graph' };
    const code: Item[] = Array.from({ length: 15 }, (_, i) => ({ id: `f${i}`, kind: 'code' }));
    const term: Item = { id: '__terminal__', kind: 'terminal' };

    const running = arrangeOrbitalItems(code, 'f3', true, term, 16);
    assert.equal(running.length, 16);
    const tIdxRun = running.findIndex((x) => x.id === '__terminal__');
    assert.equal(running[tIdxRun - 1]?.id, 'f3');

    const idle = arrangeOrbitalItems(code, 'f3', false, term, 16);
    assert.equal(idle.length, 16);
    assert.notEqual(idle.findIndex((x) => x.id === '__terminal__'), tIdxRun);
  });

  it('builds real-time active file import/dependent relations with touched-file fallback', () => {
    const analysis: ProjectAnalysis = {
      workspacePath: '/proj',
      totalFiles: 3,
      totalLines: 120,
      languages: [],
      nodes: [
        { id: 'n1', filePath: '/proj/src/a.ts', name: 'a.ts', dir: 'src', language: 'ts', lines: 40, imports: ['n2'], importedBy: ['n3'], externalImports: [] },
        { id: 'n2', filePath: '/proj/src/b.ts', name: 'b.ts', dir: 'src', language: 'ts', lines: 40, imports: [], importedBy: ['n1'], externalImports: [] },
        { id: 'n3', filePath: '/proj/src/c.ts', name: 'c.ts', dir: 'src', language: 'ts', lines: 40, imports: ['n1'], importedBy: [], externalImports: [] },
      ],
      edges: [
        { from: 'n1', to: 'n2' },
        { from: 'n3', to: 'n1' },
      ],
      generatedAt: 1000,
    };

    const links = buildActiveFileRelations(analysis, '/proj/src/a.ts', ['/proj/src/d.ts'], 6);
    assert.deepEqual(
      links.map((l) => [l.name, l.direction]),
      [
        ['a.ts', 'active'],
        ['b.ts', 'imports'],
        ['c.ts', 'imported-by'],
        ['d.ts', 'touched'],
      ]
    );
  });

  it('hides bottom TerminalDrawer in Hacker Mode, enables borderless 12-tile ellipse & dual-intensity rain, and keeps theme reactivity', () => {
    const appShellSrc = read('src/renderer/src/components/layout/AppShell.tsx');
    assert.match(appShellSrc, /settings\.hackerMode\.enabled \?/);
    assert.match(appShellSrc, /<OrbitalHackerView \/>/);
    assert.match(appShellSrc, /!settings\.hackerMode\.enabled &&/);
    assert.match(appShellSrc, /reasoningWidth/);
    assert.match(appShellSrc, /reasoningHeight/);
    assert.match(appShellSrc, /layout="floating"/);

    const reasoningSrc = read('src/renderer/src/components/review/ReasoningFlowView.tsx');
    assert.match(reasoningSrc, /startFloatDrag/);
    assert.match(reasoningSrc, /startFloatResize/);
    assert.match(reasoningSrc, /reasoningFlowPosFloating/);
    assert.match(reasoningSrc, /reasoningFlowFocusTick/);
    assert.match(reasoningSrc, /data-reasoning-node-id=/);

    const orbitalSrc = read('src/renderer/src/components/layout/OrbitalHackerView.tsx');
    assert.match(orbitalSrc, /data-mother-robot-anchor="true"/);
    assert.match(orbitalSrc, /currentStepText/);
    assert.match(orbitalSrc, /REASONING_STAGE_STYLE/);
    assert.match(orbitalSrc, /<CurrentStepIcon/);
    assert.match(orbitalSrc, /computeOrbitalCoreGap/);
    assert.match(orbitalSrc, /cy - 72/);
    assert.match(orbitalSrc, /cy - 134/);
    assert.match(orbitalSrc, /toggleReasoningFlow/);
    assert.match(orbitalSrc, /OrbitalMatrixRainCanvas/);
    assert.match(orbitalSrc, /ORBITAL_RAIN_GLYPHS = '01'/);
    assert.match(orbitalSrc, /<OrbitalCyberWatermarks/);
    assert.match(orbitalSrc, /isMaximizedViewActive/);
    assert.match(orbitalSrc, /!tabMap\.has\(maximizedPaneId\)/);
    assert.match(orbitalSrc, /RAIN_ALPHA_OPEN = 0\.24/);
    assert.match(orbitalSrc, /RAIN_ALPHA_UNDER_CODE = 0\.08/);
    assert.match(orbitalSrc, /getOrbitalInnerCap/);
    assert.match(orbitalSrc, /gridSettings\.columns/);
    assert.match(orbitalSrc, /arrangeOrbitalItems/);
    assert.match(orbitalSrc, /<ellipse/);
    assert.match(orbitalSrc, /<TerminalGridPane/);
    assert.match(orbitalSrc, /<LiveShellTile/);
    assert.match(orbitalSrc, /<CenterCoreRelations/);
    assert.match(orbitalSrc, /<ProjectGraphView \/>/);
    assert.match(orbitalSrc, /var\(--accent\)/);

    const paneSrc = read('src/renderer/src/components/editor/TerminalGridPane.tsx');
    const lightweightStart = paneSrc.indexOf('function LightweightOffscreenBody');
    const lightweightSlice = paneSrc.slice(lightweightStart, lightweightStart + 2600);
    assert.match(lightweightSlice, /tokenizeLine\(line\)/);
    assert.match(lightweightSlice, /getTokenColor\(tok\.kind\)/);
    assert.doesNotMatch(lightweightSlice, /opacity-85/);
    assert.doesNotMatch(lightweightSlice, /var\(--text-secondary\)/);
    assert.match(paneSrc, /const addedCount = change \? Math\.max\(tab\.linesAdded, change\.linesAdded\) : tab\.linesAdded;/);
    assert.match(paneSrc, /t\('readOnlyTab'\)/);

    const watermarksSrc = read('src/renderer/src/components/layout/OrbitalCyberWatermarks.tsx');
    assert.match(watermarksSrc, /PIXEL_SKULL_ROWS/);
    assert.match(watermarksSrc, /PIXEL_LOCK_ROWS/);
    assert.match(watermarksSrc, /PIXEL_TERMINAL_ROWS/);
    assert.match(watermarksSrc, /PIXEL_MASK_ROWS/);
    assert.match(watermarksSrc, /orbital-wave-bar/);

    const cssSrc = read('src/renderer/src/styles/globals.css');
    assert.match(cssSrc, /\.orbital-wave-bar/);
    assert.match(cssSrc, /\.orbital-tile-shell \.hacker-pane-frame/);
    assert.match(cssSrc, /border-width:\s*0 !important/);
    assert.match(cssSrc, /\.orbital-tile-shell \.orbital-pane-header/);
    assert.match(cssSrc, /position:\s*absolute/);
    assert.match(cssSrc, /\.orbital-tile-shell \.orbital-line-num/);
    assert.match(cssSrc, /display:\s*none/);
    assert.match(cssSrc, /\.orbital-tile-shell:hover \.orbital-line-num/);

    const swarmSrc = read('src/renderer/src/components/editor/RobotSwarmLayer.tsx');
    assert.match(swarmSrc, /activeBotsRef/);
    assert.match(swarmSrc, /terminalActiveRef/);

    const activitySrc = read('src/renderer/src/components/panels/ActivitySidebar.tsx');
    assert.match(activitySrc, /!hackerModeEnabled/);
    assert.match(activitySrc, /reasoningFlowHideHint/);
    assert.match(activitySrc, /toggleReasoningFlow/);
    assert.doesNotMatch(activitySrc, /#a855f7/);
  });
});
