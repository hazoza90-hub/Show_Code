import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { analyzeWorkspaceProject } from '../src/main/agents/projectAnalyzer.ts';
import {
  auditWorkspaceCodeGuard,
  auditWorkspaceCodeGuardFromAnalysis,
} from '../src/main/agents/codeGuardAnalyzer.ts';

describe('Phase 20: Analysis Worker Thread, Instant Workspace Switch & Code Guard Indicator', () => {
  it('single-pass auditWorkspaceCodeGuardFromAnalysis matches full auditWorkspaceCodeGuard exactly', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-single-pass-'));
    try {
      mkdirSync(join(ws, 'src'), { recursive: true });
      writeFileSync(join(ws, '.gitignore'), 'dist/\n', 'utf-8');
      writeFileSync(join(ws, 'README.md'), '# Demo\n', 'utf-8');
      writeFileSync(
        join(ws, 'src', 'index.ts'),
        'export function run() { try { return 1; } catch (e) {} }\n',
        'utf-8'
      );

      const contentMap = new Map<string, string>();
      const analysis = analyzeWorkspaceProject(ws, 5000, 2500, {
        respectGitignore: true,
        contentOutMap: contentMap,
      });
      assert.ok(analysis);

      const fromAnalysis = auditWorkspaceCodeGuardFromAnalysis(
        ws,
        analysis!,
        contentMap,
        DEFAULT_SETTINGS.codeGuard
      );
      const standalone = auditWorkspaceCodeGuard(ws, DEFAULT_SETTINGS.codeGuard);
      assert.ok(fromAnalysis);
      assert.ok(standalone);
      assert.equal(fromAnalysis!.scannedFiles, standalone!.scannedFiles);
      assert.equal(fromAnalysis!.healthScore, standalone!.healthScore);
      assert.deepEqual(fromAnalysis!.counts, standalone!.counts);
      assert.deepEqual(
        fromAnalysis!.issues.map((i) => i.id),
        standalone!.issues.map((i) => i.id)
      );
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('FileSnapshotCache.seedWorkspaceAsync populates cache and stops immediately when cancelled', async () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-seed-async-'));
    try {
      mkdirSync(join(ws, 'src'), { recursive: true });
      for (let i = 0; i < 12; i += 1) {
        writeFileSync(join(ws, 'src', `file${i}.ts`), `export const n = ${i};\n`, 'utf-8');
      }

      const cache = new FileSnapshotCache();
      await cache.seedWorkspaceAsync(ws, 100, { respectGitignore: true });
      assert.equal(cache.has(join(ws, 'src', 'file0.ts')), true);
      assert.equal(cache.has(join(ws, 'src', 'file11.ts')), true);

      const cancelledCache = new FileSnapshotCache();
      await cancelledCache.seedWorkspaceAsync(ws, 100, {
        respectGitignore: true,
        shouldCancel: () => true,
      });
      assert.equal(cancelledCache.has(join(ws, 'src', 'file0.ts')), false);
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('configures analysisWorker build input and single-pass UI state guards without restarting active scans', () => {
    const viteCfg = readFileSync(join(process.cwd(), 'electron.vite.config.ts'), 'utf-8');
    assert.ok(viteCfg.includes('analysisWorker'));

    const storeSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'store', 'useAppStore.ts'),
      'utf-8'
    );
    assert.ok(storeSrc.includes('refreshWorkspaceBundle: async () =>'));
    assert.ok(
      storeSrc.includes(
        'if (state.workspacePath && !state.codeGuardLoading && !state.codeGuardReport)'
      )
    );

    const titleBarSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'layout', 'TitleBar.tsx'),
      'utf-8'
    );
    assert.ok(titleBarSrc.includes('const isClean = !codeGuardLoading && codeGuardReport !== null && totalIssues === 0;'));
    assert.ok(titleBarSrc.includes("t('codeGuardScanningTooltip')"));
    assert.ok(titleBarSrc.includes("t('codeGuardCleanTooltip')"));
    assert.ok(titleBarSrc.includes('animate-spin'));
  });
});
