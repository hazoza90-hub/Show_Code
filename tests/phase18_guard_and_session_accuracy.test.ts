import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { eventBus } from '../src/main/bus/eventBus.ts';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import { parseAntigravityLine } from '../src/main/agents/parsers/antigravityParser.ts';
import { JsonlSessionAdapter } from '../src/main/agents/adapters/jsonlSessionAdapter.ts';
import { AgentOrchestrator } from '../src/main/agents/orchestrator.ts';
import {
  auditSingleFileContent,
  auditWorkspaceCodeGuard,
  isExcludedMetaOrGeneratedFile,
} from '../src/main/agents/codeGuardAnalyzer.ts';

describe('Phase 18: Code Guard Flutter/Kotlin Refinements, Phantom Session Fix & Cross-Project Status Isolation', () => {
  it('excludes .log files, GeneratedPluginRegistrant, and localization folders/files', () => {
    assert.equal(isExcludedMetaOrGeneratedFile('android/replay_pid34444.log'), true);
    assert.equal(
      isExcludedMetaOrGeneratedFile(
        'android/app/src/main/java/io/flutter/plugins/GeneratedPluginRegistrant.java'
      ),
      true
    );
    assert.equal(
      isExcludedMetaOrGeneratedFile('lib/languages/app_localizations.dart'),
      true
    );
    assert.equal(isExcludedMetaOrGeneratedFile('lib/main.dart'), false);
  });

  it('ignores Kotlin "when" control blocks as function names and excludes .gradle.kts from orphan-file', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-kt-gradle-'));
    try {
      mkdirSync(join(ws, 'app', 'src'), { recursive: true });
      writeFileSync(join(ws, 'build.gradle.kts'), 'plugins { kotlin("android") }\n', 'utf-8');
      const ktCode = [
        'fun classify(x: Int): String {',
        '  when (x) {',
        '    1 -> return "one"',
        '    2 -> return "two"',
        '    else -> return "other"',
        '  }',
        '}',
      ].join('\n');
      for (let i = 0; i < 6; i += 1) {
        writeFileSync(join(ws, 'app', 'src', `Helper${i}.kt`), ktCode, 'utf-8');
      }

      const fileIssues = auditSingleFileContent(
        join(ws, 'app', 'src', 'Helper0.kt'),
        'app/src/Helper0.kt',
        ktCode,
        { ...DEFAULT_SETTINGS.codeGuard, maxFunctionLines: 2 }
      );
      const longFns = fileIssues.filter((i) => i.ruleId === 'max-function-lines');
      assert.equal(longFns.some((i) => i.titleEn.includes('"when"')), false);
      assert.equal(longFns.some((i) => i.titleEn.includes('"classify"')), true);

      const report = auditWorkspaceCodeGuard(ws, DEFAULT_SETTINGS.codeGuard);
      assert.ok(report);
      const gradleOrphan = report!.issues.find(
        (i) => i.ruleId === 'orphan-file' && i.relativePath.endsWith('build.gradle.kts')
      );
      assert.equal(gradleOrphan, undefined);
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('downgrades catch (_) / catch (_: Exception) to info while keeping catch (e) {} as error', () => {
    const ktSample = [
      'fun demo() {',
      '  try { risky() } catch (_: Exception) {}',
      '  try { risky() } catch (e: Exception) {}',
      '}',
    ].join('\n');

    const issues = auditSingleFileContent(
      'C:\\proj\\android\\Demo.kt',
      'android/Demo.kt',
      ktSample,
      DEFAULT_SETTINGS.codeGuard
    ).filter((i) => i.ruleId === 'empty-catch');

    assert.equal(issues.length, 2);
    assert.equal(issues[0]?.severity, 'info');
    assert.equal(issues[1]?.severity, 'error');
  });

  it('downgrades Google API key in firebase_options.dart to info while keeping error in normal source files', () => {
    const fakeGoogleKey = 'AIza' + 'Sy' + 'A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q';
    const firebaseDart = `const apiKey = '${fakeGoogleKey}';\n`;
    const tsFile = `const apiKey = '${fakeGoogleKey}';\n`;

    const fbIssues = auditSingleFileContent(
      'C:\\proj\\lib\\firebase_options.dart',
      'lib/firebase_options.dart',
      firebaseDart,
      DEFAULT_SETTINGS.codeGuard
    ).filter((i) => i.ruleId === 'hardcoded-secret');

    const tsIssues = auditSingleFileContent(
      'C:\\proj\\src\\api.ts',
      'src/api.ts',
      tsFile,
      DEFAULT_SETTINGS.codeGuard
    ).filter((i) => i.ruleId === 'hardcoded-secret');

    assert.equal(fbIssues.length, 1);
    assert.equal(fbIssues[0]?.severity, 'info');
    assert.equal(tsIssues.length, 1);
    assert.equal(tsIssues[0]?.severity, 'error');
  });

  it('applies 2x length limit to Dart build() methods while keeping normal limit for other Dart methods', () => {
    const body95 = Array.from({ length: 95 }, (_, idx) => `  final v${idx} = ${idx};`).join('\n');
    const dartSample = [
      'class MyWidget {',
      '  Widget build(BuildContext context) {',
      body95,
      '    return const SizedBox();',
      '  }',
      '  void helperMethod() {',
      body95,
      '  }',
      '}',
    ].join('\n');

    const issues = auditSingleFileContent(
      'C:\\proj\\lib\\my_widget.dart',
      'lib/my_widget.dart',
      dartSample,
      DEFAULT_SETTINGS.codeGuard
    ).filter((i) => i.ruleId === 'max-function-lines');

    assert.equal(issues.some((i) => i.titleEn.includes('"build"')), false);
    assert.equal(issues.some((i) => i.titleEn.includes('"helperMethod"')), true);

    const body150 = Array.from({ length: 150 }, (_, idx) => `  final x${idx} = ${idx};`).join('\n');
    const hugeBuild = [
      'class BigWidget {',
      '  Widget build(BuildContext context) {',
      body150,
      '    return const SizedBox();',
      '  }',
      '}',
    ].join('\n');
    const hugeIssues = auditSingleFileContent(
      'C:\\proj\\lib\\big_widget.dart',
      'lib/big_widget.dart',
      hugeBuild,
      DEFAULT_SETTINGS.codeGuard
    ).filter((i) => i.ruleId === 'max-function-lines');
    assert.equal(hugeIssues.length, 1);
    assert.equal(hugeIssues[0]?.metricLimit, 140);
  });

  it('never replays an old historical JSONL file from byte 0 after unpinning in JsonlSessionAdapter', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-jsonl-old-'));
    const oldSession = join(dir, 'old_codex.jsonl');
    const pinnedSession = join(dir, 'pinned.jsonl');
    writeFileSync(
      oldSession,
      `${JSON.stringify({ id: 1, msg: '<environment_context>' })}\n`,
      'utf-8'
    );
    writeFileSync(
      pinnedSession,
      `${JSON.stringify({ id: 2, msg: 'pinned' })}\n`,
      'utf-8'
    );
    // Make oldSession 2 minutes old (outside FRESH_FILE_WINDOW_MS = 10s)
    const oldDate = new Date(Date.now() - 120_000);
    utimesSync(oldSession, oldDate, oldDate);

    const received: unknown[] = [];
    const adapter = new JsonlSessionAdapter({
      scanIntervalMs: 5000,
      findNewestFile: () => oldSession,
      parseLine: (entry) => [
        {
          type: 'agent:status',
          agent: 'codex',
          status: 'thinking',
          message: String((entry as { msg?: string }).msg ?? ''),
        },
      ],
      onEvents: (evts) => {
        received.push(...evts);
      },
    });

    try {
      adapter.start();
      // First attach should start at end (nothing received)
      adapter.pinFile(pinnedSession, false);
      // Unpinning back to an old (>10s) file must NOT replay byte 0
      adapter.pinFile(null, false);
      await new Promise((r) => setTimeout(r, 180));
      assert.equal(received.length, 0);
    } finally {
      adapter.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('attaches workspacePath on antigravityParser file-status events and clears stuck status on cross-project idle', () => {
    const projA = mkdtempSync(join(tmpdir(), 'showcode-projA-'));
    const projB = mkdtempSync(join(tmpdir(), 'showcode-projB-'));
    try {
      writeFileSync(join(projA, 'package.json'), '{"name":"projA"}\n', 'utf-8');
      writeFileSync(join(projB, 'package.json'), '{"name":"projB"}\n', 'utf-8');
      const fileA = join(projA, 'src', 'a.ts');
      const fileB = join(projB, 'src', 'b.ts');
      mkdirSync(join(projA, 'src'), { recursive: true });
      mkdirSync(join(projB, 'src'), { recursive: true });
      writeFileSync(fileA, 'export const a = 1;\n', 'utf-8');
      writeFileSync(fileB, 'export const b = 2;\n', 'utf-8');

      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), projA);
      const parsedB = parseAntigravityLine(
        {
          type: 'PLANNER_RESPONSE',
          tool_calls: [
            {
              name: 'read_file',
              args: { Path: JSON.stringify(fileB) },
            },
          ],
        },
        helpers
      );
      const statusB = parsedB.find((e) => e.type === 'agent:status');
      assert.ok(statusB);
      assert.equal(statusB?.workspacePath?.toLowerCase(), projB.toLowerCase());

      // Verify orchestrator does not leak Reading b.ts into projA and clears active busy status when projB emits idle
      const emitted: ShowCodeEvent[] = [];
      const onBusEvent = (e: ShowCodeEvent) => emitted.push(e);
      eventBus.on('event', onBusEvent);
      const orch = new AgentOrchestrator();
      try {
        orch.selectWorkspace(projA, 'antigravity', { skipSeed: true, autoLoadSession: false });
        emitted.length = 0;

        // Antigravity is busy reading fileA in projA
        (orch as unknown as {
          handleIncomingEvents: (evts: ShowCodeEvent[], src: string) => void;
        }).handleIncomingEvents(
          [
            {
              id: '1',
              timestamp: Date.now(),
              type: 'agent:status',
              agent: 'antigravity',
              status: 'reading',
              message: 'Reading a.ts',
              workspacePath: projA,
            },
          ],
          'antigravity'
        );
        assert.equal(
          emitted.some((e) => e.type === 'agent:status' && e.status === 'reading'),
          true
        );

        // Now Antigravity reads b.ts in projB -> status 'reading b.ts' must NOT enter projA,
        // and idle on projB must emit a clean idle reset without foreign text into projA!
        emitted.length = 0;
        (orch as unknown as {
          handleIncomingEvents: (evts: ShowCodeEvent[], src: string) => void;
        }).handleIncomingEvents(
          [
            {
              id: '2',
              timestamp: Date.now(),
              type: 'agent:status',
              agent: 'antigravity',
              status: 'reading',
              message: 'Reading b.ts',
              workspacePath: projB,
            },
            {
              id: '3',
              timestamp: Date.now(),
              type: 'agent:status',
              agent: 'antigravity',
              status: 'idle',
              message: 'Finished projB response',
              workspacePath: projB,
            },
          ],
          'antigravity'
        );

        const leakedReading = emitted.find(
          (e) => e.type === 'agent:status' && e.status === 'reading'
        );
        assert.equal(leakedReading, undefined);

        const cleanIdle = emitted.find(
          (e) => e.type === 'agent:status' && e.status === 'idle'
        );
        assert.ok(cleanIdle);
        assert.equal(cleanIdle?.workspacePath?.toLowerCase(), projA.toLowerCase());
        assert.equal((cleanIdle as { message?: string })?.message, '');

        const idlePrompt = emitted.find((e) => e.type === 'workspace:activity-prompt');
        assert.equal(idlePrompt, undefined);
      } finally {
        eventBus.off('event', onBusEvent);
        orch.stopAll();
      }
    } finally {
      rmSync(projA, { recursive: true, force: true });
      rmSync(projB, { recursive: true, force: true });
    }
  });

  it('reads brand-new (<10s, <16KB) JSONL files from byte 0 after initial attach without skipping real first turns', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-jsonl-new-'));
    const s1 = join(dir, 's1.jsonl');
    const s2 = join(dir, 's2.jsonl');
    writeFileSync(s1, `${JSON.stringify({ id: 1, msg: 'first' })}\n`, 'utf-8');
    let newest = s1;

    const received: unknown[] = [];
    const adapter = new JsonlSessionAdapter({
      scanIntervalMs: 5000,
      findNewestFile: () => newest,
      parseLine: (entry) => [
        {
          type: 'agent:status',
          agent: 'codex',
          status: 'thinking',
          message: String((entry as { msg?: string }).msg ?? ''),
        },
      ],
      onEvents: (evts) => {
        received.push(...evts);
      },
    });

    try {
      adapter.start();
      // First attach should start at end
      assert.equal(received.length, 0);

      // Brand-new small file created after startup
      writeFileSync(s2, `${JSON.stringify({ id: 2, msg: 'live-new-turn' })}\n`, 'utf-8');
      newest = s2;
      adapter.pinFile(null, false);
      await new Promise((r) => setTimeout(r, 180));
      assert.equal(received.length, 1);
      assert.equal((received[0] as { message?: string }).message, 'live-new-turn');
    } finally {
      adapter.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires workspace-switch Code Guard reset & auto-rescan in useAppStore and responsive TitleBar thresholds', () => {
    const storeSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'store', 'useAppStore.ts'),
      'utf-8'
    );
    assert.ok(storeSrc.includes('nextCodeGuardReport = null;'));
    assert.ok(storeSrc.includes('nextCodeGuardFileIssues = {};'));
    assert.ok(storeSrc.includes('nextCodeGuardLiveAlert = null;'));
    assert.ok(storeSrc.includes('refreshWorkspaceBundle: async () =>'));

    const appSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'App.tsx'),
      'utf-8'
    );
    assert.ok(appSrc.includes('refreshWorkspaceBundle()'));

    const titleBarSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'layout', 'TitleBar.tsx'),
      'utf-8'
    );
    assert.ok(titleBarSrc.includes('min-[1720px]:inline'));
    assert.ok(titleBarSrc.includes('min-[1440px]:inline'));
  });
});
