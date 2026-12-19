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
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { eventBus } from '../src/main/bus/eventBus.ts';
import { createGitignoreMatcher } from '../src/main/agents/gitignoreMatcher.ts';
import { scanWorkspaceTree } from '../src/main/agents/fileSnapshotCache.ts';
import {
  auditSingleFileContent,
  auditWorkspaceCodeGuardAsync,
  isExcludedMetaOrGeneratedFile,
} from '../src/main/agents/codeGuardAnalyzer.ts';
import { AgentOrchestrator } from '../src/main/agents/orchestrator.ts';

describe('Phase 19: .gitignore Awareness, Non-Blocking Async Audits & Hydrated Session Idle Status', () => {
  it('defaults respectGitignore=true and autoScanOnOpen=true', () => {
    assert.equal(DEFAULT_SETTINGS.codeGuard.respectGitignore, true);
    assert.equal(DEFAULT_SETTINGS.codeGuard.autoScanOnOpen, true);
  });

  it('matches .gitignore rules including negation and protects Flutter lib/ when not ignored', () => {
    const nodeWs = mkdtempSync(join(tmpdir(), 'showcode-gi-node-'));
    const flutterWs = mkdtempSync(join(tmpdir(), 'showcode-gi-flutter-'));
    try {
      writeFileSync(
        join(nodeWs, '.gitignore'),
        [
          '# Build outputs',
          'lib/',
          '.pnpm-store/',
          '/dist/',
          '*.tsbuildinfo',
          '!lib/keep.js',
        ].join('\n'),
        'utf-8'
      );
      const nodeMatcher = createGitignoreMatcher(nodeWs);
      assert.equal(nodeMatcher.hasRules, true);
      assert.equal(nodeMatcher.isIgnored('packages/a/lib', true), true);
      assert.equal(nodeMatcher.isIgnored('packages/a/lib/main.js', false), true);
      assert.equal(nodeMatcher.isIgnored('lib/keep.js', false), false);
      assert.equal(nodeMatcher.isIgnored('.pnpm-store', true), true);
      assert.equal(nodeMatcher.isIgnored('dist', true), true);
      assert.equal(nodeMatcher.isIgnored('packages/a/dist', true), false);
      assert.equal(nodeMatcher.isIgnored('tsconfig.tsbuildinfo', false), true);
      assert.equal(nodeMatcher.isIgnored('src/index.ts', false), false);

      // Flutter project without lib/ in .gitignore keeps lib/ fully visible
      writeFileSync(join(flutterWs, '.gitignore'), '.dart_tool/\nbuild/\n', 'utf-8');
      mkdirSync(join(flutterWs, 'lib'), { recursive: true });
      writeFileSync(join(flutterWs, 'lib', 'main.dart'), 'void main() {}\n', 'utf-8');
      const flMatcher = createGitignoreMatcher(flutterWs);
      assert.equal(flMatcher.isIgnored('lib', true), false);
      assert.equal(flMatcher.isIgnored('lib/main.dart', false), false);

      const tree = scanWorkspaceTree(flutterWs, 6, 500, { respectGitignore: true });
      assert.equal(tree.some((n) => n.name === 'lib'), true);
    } finally {
      rmSync(nodeWs, { recursive: true, force: true });
      rmSync(flutterWs, { recursive: true, force: true });
    }
  });

  it('excludes benchmarks/ and evidence/ when excludeMetaAndGenerated=true and includes them when false', () => {
    assert.equal(isExcludedMetaOrGeneratedFile('benchmarks/perf/main.bench.ts'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('packages/x/benchmarks/a.ts'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('evidence/diag/scenario.mjs'), true);
    assert.equal(isExcludedMetaOrGeneratedFile('src/core/engine.ts'), false);

    const sample = Array.from({ length: 450 }, (_, i) => `const x${i} = ${i};`).join('\n');
    const excluded = auditSingleFileContent(
      'C:\\proj\\benchmarks\\run.ts',
      'benchmarks/run.ts',
      sample,
      { ...DEFAULT_SETTINGS.codeGuard, excludeMetaAndGenerated: true }
    );
    const included = auditSingleFileContent(
      'C:\\proj\\benchmarks\\run.ts',
      'benchmarks/run.ts',
      sample,
      { ...DEFAULT_SETTINGS.codeGuard, excludeMetaAndGenerated: false }
    );
    assert.equal(excluded.length, 0);
    assert.ok(included.length > 0);
  });

  it('auditWorkspaceCodeGuardAsync yields to the event loop, respects respectGitignore, and supports AbortController', async () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-async-guard-'));
    try {
      mkdirSync(join(ws, 'src'), { recursive: true });
      mkdirSync(join(ws, 'lib'), { recursive: true });
      writeFileSync(join(ws, '.gitignore'), 'lib/\n', 'utf-8');
      writeFileSync(
        join(ws, 'lib', 'compiled.js'),
        'try { x(); } catch (e) {}\n',
        'utf-8'
      );
      for (let i = 0; i < 40; i += 1) {
        writeFileSync(
          join(ws, 'src', `mod${i}.ts`),
          `export function fn${i}() { return ${i}; }\n`,
          'utf-8'
        );
      }

      const respected = await auditWorkspaceCodeGuardAsync(ws, {
        ...DEFAULT_SETTINGS.codeGuard,
        respectGitignore: true,
      });
      assert.ok(respected);
      assert.equal(
        respected!.issues.some((i) => i.relativePath.includes('compiled.js')),
        false
      );

      const unignored = await auditWorkspaceCodeGuardAsync(ws, {
        ...DEFAULT_SETTINGS.codeGuard,
        respectGitignore: false,
      });
      assert.ok(unignored);
      assert.equal(
        unignored!.issues.some((i) => i.relativePath.includes('compiled.js')),
        true
      );

      const abortedCtrl = new AbortController();
      abortedCtrl.abort();
      const cancelled = await auditWorkspaceCodeGuardAsync(
        ws,
        DEFAULT_SETTINGS.codeGuard,
        abortedCtrl.signal
      );
      assert.equal(cancelled, null);
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('appends trailing hydrated idle status when historical session ended on thinking/running', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-hist-idle-'));
    const jsonl = join(ws, 'history.jsonl');
    try {
      writeFileSync(
        jsonl,
        [
          JSON.stringify({ type: 'USER_INPUT', content: 'Build feature' }),
          JSON.stringify({
            type: 'PLANNER_RESPONSE',
            model: 'gemini-test',
            thinking: 'Analyzing files...',
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      const emitted: ShowCodeEvent[] = [];
      const onBusEvent = (e: ShowCodeEvent) => emitted.push(e);
      eventBus.on('event', onBusEvent);

      const orch = new AgentOrchestrator();
      try {
        (orch as unknown as {
          sessionRegistry: Map<string, unknown>;
        }).sessionRegistry.set('hist_1', {
          id: 'hist_1',
          agent: 'antigravity',
          workspacePath: ws,
          workspaceName: 'hist-ws',
          title: 'Build feature',
          sessionFilePath: jsonl,
          updatedAt: Date.now(),
          isActive: false,
        });

        const res = orch.loadSessionHistory('hist_1', 'last-3-turns', false);
        assert.equal(res.ok, true);
        const statuses = emitted.filter((e) => e.type === 'agent:status');
        assert.ok(statuses.length >= 1);
        const lastStatus = statuses[statuses.length - 1]!;
        assert.equal(lastStatus.type, 'agent:status');
        if (lastStatus.type === 'agent:status') {
          assert.equal(lastStatus.status, 'idle');
          assert.equal(lastStatus.hydrated, true);
        }
      } finally {
        eventBus.off('event', onBusEvent);
        orch.stopAll();
      }
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('wires non-blocking async handlers, autoScanOnOpen gate, and hydrated idle guard', () => {
    const ipcSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'ipc', 'registerIpc.ts'),
      'utf-8'
    );
    assert.ok(ipcSrc.includes('analysisWorkerClient.analyzeOnly'));
    assert.ok(ipcSrc.includes('analysisWorkerClient.scanBundle'));

    const workerClientSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'agents', 'analysisWorkerClient.ts'),
      'utf-8'
    );
    assert.ok(workerClientSrc.includes('analyzeWorkspaceProjectAsync'));
    assert.ok(workerClientSrc.includes('AbortController'));

    const storeSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'store', 'useAppStore.ts'),
      'utf-8'
    );
    const appSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'App.tsx'),
      'utf-8'
    );
    assert.ok(storeSrc.includes('codeGuardScanSeq'));
    assert.ok(appSrc.includes('autoScanOnOpen'));
    assert.ok(storeSrc.includes("status: isHydrated ? 'idle' : event.status"));
  });
});
