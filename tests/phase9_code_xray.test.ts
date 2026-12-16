import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  clearXrayWorkspaceCache,
  inspectFileXray,
} from '../src/main/agents/codeXrayAnalyzer.ts';

describe('Phase 9: Code X-Ray static analyzer (zero-AI, zero-hallucination)', () => {
  it('extracts TS symbols, resolves same-file callees, finds real cross-file callers, and excludes unrelated files', () => {
    clearXrayWorkspaceCache();
    const root = mkdtempSync(join(tmpdir(), 'showcode-xray-ts-'));
    try {
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'xray-test', version: '1.0.0' }),
        'utf-8'
      );

      const mathPath = join(root, 'src', 'math.ts');
      const mathCode = [
        '/** Clamps numeric input cleanly to max threshold */',
        'function clampValue(val: number, max: number): number {',
        '  if (val > max) {',
        '    return max;',
        '  }',
        '  return val;',
        '}',
        '',
        'export function computeTotal(price: number, qty: number): number {',
        '  const raw = price * qty;',
        '  return clampValue(raw, 1000);',
        '}',
      ].join('\n');
      writeFileSync(mathPath, mathCode, 'utf-8');

      const checkoutPath = join(root, 'src', 'checkout.ts');
      const checkoutCode = [
        "import { computeTotal } from './math';",
        '',
        'export function runCheckout() {',
        '  const total = computeTotal(50, 3);',
        '  return total;',
        '}',
      ].join('\n');
      writeFileSync(checkoutPath, checkoutCode, 'utf-8');

      const unrelatedPath = join(root, 'src', 'unrelated.ts');
      const unrelatedCode = [
        '// Does NOT import math.ts even though a function shares a string',
        'export function fake() {',
        '  return "computeTotal";',
        '}',
      ].join('\n');
      writeFileSync(unrelatedPath, unrelatedCode, 'utf-8');

      const analysis = inspectFileXray(root, mathPath, mathCode);
      assert.equal(analysis.language, 'typescript');

      const clampSym = analysis.symbols.find((s) => s.name === 'clampValue');
      const computeSym = analysis.symbols.find((s) => s.name === 'computeTotal');
      assert.ok(clampSym, 'Expected clampValue symbol');
      assert.ok(computeSym, 'Expected computeTotal symbol');

      assert.equal(computeSym.startLine, 9);
      assert.equal(computeSym.endLine, 12);
      assert.equal(computeSym.isExported, true);
      assert.deepEqual(
        computeSym.params.map((p) => p.name),
        ['price', 'qty']
      );
      assert.equal(computeSym.returnType, 'number');
      assert.ok(computeSym.returnExpressions.includes('clampValue(raw, 1000)'));

      // Leading docComment, decisionPaths, executionSteps, and variable data flow
      assert.equal(clampSym.docComment, 'Clamps numeric input cleanly to max threshold');
      assert.equal(clampSym.startLine, 2);
      assert.equal(clampSym.decisionPaths.length, 1);
      assert.equal(clampSym.decisionPaths[0].line, 3);
      assert.equal(clampSym.decisionPaths[0].condition, 'val > max');
      assert.ok(clampSym.decisionPaths[0].outcomeEn.includes('Returns max'));

      assert.equal(computeSym.executionSteps.length, 2);
      assert.equal(computeSym.variables.length, 1);
      assert.equal(computeSym.variables[0].name, 'raw');
      assert.equal(computeSym.variables[0].declaredLine, 10);
      assert.equal(computeSym.variables[0].initExpr, 'price * qty');
      assert.deepEqual(computeSym.variables[0].usedLines, [11]);
      assert.equal(computeSym.variables[0].returned, true);

      // Callee resolution to same-file function with exact line
      const clampCallee = computeSym.callees.find((c) => c.name === 'clampValue');
      assert.ok(clampCallee);
      assert.equal(clampCallee.origin, 'same-file');
      assert.equal(clampCallee.targetFilePath, mathPath);
      assert.equal(clampCallee.targetLine, 2);

      // Callers come ONLY from checkout.ts line 4, never from unrelated.ts
      assert.equal(computeSym.callers.length, 1);
      assert.equal(computeSym.callers[0].filePath, checkoutPath);
      assert.equal(computeSym.callers[0].line, 4);
      assert.ok(
        computeSym.doesNotListEn.some((txt) => txt.toLowerCase().includes('http'))
      );

      // Line insight check on `const raw = price * qty;` (line 10)
      const line10 = analysis.lines[10];
      assert.ok(line10);
      assert.equal(line10.role, 'assignment');
      assert.equal(line10.valueExpr, 'price * qty');
      assert.equal(line10.symbolId, computeSym.id);
    } finally {
      clearXrayWorkspaceCache();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('detects React hooks, components, state updates, and network I/O accurately', () => {
    const code = [
      "import { useState } from 'react';",
      '',
      'export const useUserProfile = (userId: string) => {',
      '  const [data, setData] = useState(null);',
      '  const load = async () => {',
      '    const res = await fetch(`/api/users/${userId}`);',
      '    setData(await res.json());',
      '  };',
      '  return { data, load };',
      '};',
      '',
      'export function ProfileCard({ name }: { name: string }) {',
      '  return <div>{name}</div>;',
      '}',
    ].join('\n');

    const analysis = inspectFileXray(null, 'src/ProfileCard.tsx', code);
    const hookSym = analysis.symbols.find((s) => s.name === 'useUserProfile');
    const compSym = analysis.symbols.find((s) => s.name === 'ProfileCard');
    assert.ok(hookSym);
    assert.ok(compSym);
    assert.equal(hookSym.kind, 'hook');
    assert.equal(compSym.kind, 'component');
    assert.ok(hookSym.doesListEn.some((d) => d.includes('state')));
    assert.ok(hookSym.doesListEn.some((d) => d.includes('HTTP')));
    assert.equal(analysis.lines[6].role, 'io');
    assert.equal(analysis.lines[7].role, 'state');
    assert.ok(
      hookSym.sideEffects.some(
        (e) => e.line === 6 && e.kind === 'network' && e.target === 'fetch'
      )
    );
    assert.ok(
      hookSym.sideEffects.some(
        (e) => e.line === 7 && e.kind === 'state' && e.target === 'setData'
      )
    );
    assert.equal(DEFAULT_SETTINGS.xrayHoverEnabled, false);
  });

  it('supports Dart / Flutter widgets and async setState methods', () => {
    const dartCode = [
      "import 'package:flutter/widgets.dart';",
      '',
      'class AudioPlayerWidget extends StatefulWidget {',
      '  Widget build(BuildContext context) {',
      '    return Container();',
      '  }',
      '',
      '  Future<void> loadTrack(String id) async {',
      '    final res = await fetchMeta(id);',
      '    setState(() {});',
      '  }',
      '}',
    ].join('\n');

    const analysis = inspectFileXray(null, 'lib/audio_player.dart', dartCode);
    assert.equal(analysis.language, 'dart');
    const buildSym = analysis.symbols.find((s) => s.name === 'build');
    const loadSym = analysis.symbols.find((s) => s.name === 'loadTrack');
    assert.ok(buildSym);
    assert.equal(buildSym.kind, 'component');
    assert.ok(loadSym);
    assert.equal(loadSym.isAsync, true);
    assert.ok(loadSym.doesListEn.some((d) => d.includes('state')));
  });

  it('supports Python indentation-scoped blocks and Rust async/struct parsing', () => {
    const pyCode = [
      'class Pipeline:',
      '    async def run_job(self, items: list[str]) -> int:',
      '        if not items:',
      '            raise ValueError("empty")',
      '        count = len(items)',
      '        return count',
      '',
      'def helper():',
      '    return 1',
    ].join('\n');

    const pyAnalysis = inspectFileXray(null, 'worker/pipeline.py', pyCode);
    const runJob = pyAnalysis.symbols.find((s) => s.name === 'run_job');
    assert.ok(runJob);
    assert.equal(runJob.startLine, 2);
    assert.equal(runJob.endLine, 6);
    assert.equal(runJob.isAsync, true);
    assert.equal(runJob.returnType, 'int');
    assert.deepEqual(
      runJob.params.map((p) => p.name),
      ['items']
    );
    assert.equal(pyAnalysis.lines[4].role, 'error');
    assert.equal(pyAnalysis.lines[6].role, 'return');

    const rsCode = [
      'pub struct Config {',
      '    pub port: u16,',
      '}',
      '',
      'pub async fn load_config(path: &str) -> Result<Config, Error> {',
      '    if path.is_empty() {',
      '        return Err(Error::Invalid);',
      '    }',
      '    Ok(Config { port: 8080 })',
      '}',
    ].join('\n');

    const rsAnalysis = inspectFileXray(null, 'src/config.rs', rsCode);
    const rsStruct = rsAnalysis.symbols.find((s) => s.name === 'Config');
    const rsFn = rsAnalysis.symbols.find((s) => s.name === 'load_config');
    assert.ok(rsStruct);
    assert.equal(rsStruct.kind, 'struct');
    assert.ok(rsFn);
    assert.equal(rsFn.isAsync, true);
    assert.equal(rsFn.isExported, true);
    assert.equal(rsFn.metrics.branches, 1);
  });
});
