import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { parseVscodeBridgePayload } from '../src/main/agents/parsers/vscodeBridgeParser.ts';
import { buildVscodeExtensionSource } from '../src/main/agents/vscodeBridgeInstaller.ts';
import {
  computeFocusRange,
  computeInstantLiveDiff,
  detectEnclosingBlockRange,
} from '../src/renderer/src/lib/liveSpotlight.ts';

describe('Phase 16: VS Code Live Spotlight, Inline Green/Red Diff & First-Click Split Z-Order', () => {
  it('defaults vscodeBridge spotlightDimming=true and spotlightScope=function', () => {
    assert.equal(DEFAULT_SETTINGS.vscodeBridge.typingMode, 'live');
    assert.equal(DEFAULT_SETTINGS.vscodeBridge.spotlightDimming, true);
    assert.equal(DEFAULT_SETTINGS.vscodeBridge.spotlightScope, 'function');
  });

  it('computes inline green added ranges and red deleted ghosts accurately', () => {
    const oldText = [
      'def search_fatawa(file):',
      '    return 1',
      '',
      'def scholars_analysis(file):',
      '    count = 0',
      '    return count',
    ].join('\n');

    // Inline character addition + inline character deletion
    const modifiedText = [
      'def search_fatawa(file):',
      '    return 1',
      '',
      'def scholars_analysis_differences(file):',
      '    total = 0',
      '    return total',
    ].join('\n');

    const diff = computeInstantLiveDiff(oldText, modifiedText, 4);
    assert.equal(diff.focusLine, 4);
    assert.equal(diff.deletedLineGhosts.length, 0);
    assert.ok(diff.lineChanges.length >= 1);

    const defChange = diff.lineChanges.find((c) => c.lineNumber === 4);
    assert.ok(defChange);
    assert.equal(defChange.kind, 'modified');
    assert.equal(defChange.addedRanges.length, 1);
    const addedSlice = 'def scholars_analysis_differences(file):'.slice(
      defChange.addedRanges[0]!.startCol - 1,
      defChange.addedRanges[0]!.endCol - 1
    );
    assert.equal(addedSlice, '_differences');

    // Character deletion inline ghost
    const afterDelete = [
      'def search_fatawa(file):',
      '    return 1',
      '',
      'def scholars_analysis(file):',
      '    total = 0',
      '    return total',
    ].join('\n');
    const delDiff = computeInstantLiveDiff(modifiedText, afterDelete, 4);
    const delChange = delDiff.lineChanges.find((c) => c.lineNumber === 4);
    assert.ok(delChange?.deletedGhost);
    assert.equal(delChange.deletedGhost.text, '_differences');
  });

  it('captures full deleted lines as temporary ghosts when lines are removed', () => {
    const oldText = ['line1', 'removedA', 'removedB', 'line4'].join('\n');
    const newText = ['line1', 'line4'].join('\n');

    const diff = computeInstantLiveDiff(oldText, newText, 1);
    assert.equal(diff.deletedLineGhosts.length, 2);
    assert.equal(diff.deletedLineGhosts[0]?.text, 'removedA');
    assert.equal(diff.deletedLineGhosts[1]?.text, 'removedB');
  });

  it('detects enclosing Python def/class and TS brace blocks and supports line-only scope', () => {
    const pyLines = [
      'import json',
      '',
      'def helper_a():',
      '    x = 1',
      '    return x',
      '',
      'def helper_b():',
      '    y = 2',
      '    return y',
    ];

    const pyRange = detectEnclosingBlockRange(pyLines, 8, 'python');
    assert.deepEqual(pyRange, { startLine: 7, endLine: 9 });

    const tsLines = [
      'const a = 1;',
      '',
      'function runDemo() {',
      '  const x = 10;',
      '  return x * 2;',
      '}',
      '',
      'const b = 2;',
    ];
    const tsRange = detectEnclosingBlockRange(tsLines, 4, 'typescript');
    assert.deepEqual(tsRange, { startLine: 3, endLine: 6 });

    const outsideRange = computeFocusRange(tsLines, 8, 'function', 'typescript');
    assert.deepEqual(outsideRange, { startLine: 6, endLine: 8 });

    const lineOnlyRange = computeFocusRange(pyLines, 8, 'line', 'python');
    assert.deepEqual(lineOnlyRange, { startLine: 6, endLine: 9 });
  });

  it('parses VS Code cursor events and preserves lineStart on edit events', () => {
    const helpers = createDefaultParserHelpers(new FileSnapshotCache(), 'C:\\demo');
    const cursorEvts = parseVscodeBridgePayload(
      {
        event: 'cursor',
        filePath: 'C:\\demo\\main.py',
        workspacePath: 'C:\\demo',
        lineStart: 42,
        lineEnd: 42,
        column: 9,
      },
      helpers
    );
    assert.equal(cursorEvts.length, 1);
    assert.equal(cursorEvts[0]?.type, 'file:cursor');
    if (cursorEvts[0]?.type === 'file:cursor') {
      assert.equal(cursorEvts[0].line, 42);
      assert.equal(cursorEvts[0].column, 9);
    }

    const editEvts = parseVscodeBridgePayload(
      {
        event: 'edit',
        filePath: 'C:\\demo\\main.py',
        workspacePath: 'C:\\demo',
        oldContent: 'a = 1\n',
        newContent: 'a = 2\n',
        lineStart: 1,
        lineEnd: 1,
      },
      helpers
    );
    assert.equal(editEvts[0]?.type, 'file:edit:apply');
    if (editEvts[0]?.type === 'file:edit:apply') {
      assert.equal(editEvts[0].lineStart, 1);
    }
  });

  it('embeds selection tracking in VS Code extension and HWND_TOPMOST/HWND_NOTOPMOST Z-order bump in WindowDocker', () => {
    const extSrc = buildVscodeExtensionSource(47821);
    assert.ok(extSrc.includes('onDidChangeTextEditorSelection'));
    assert.ok(extSrc.includes("event: 'cursor'"));

    const dockerSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'agents', 'windowDocker.ts'),
      'utf-8'
    );
    assert.ok(dockerSrc.includes('HWND_TOPMOST'));
    assert.ok(dockerSrc.includes('HWND_NOTOPMOST'));
    assert.ok(dockerSrc.includes('mainWindow.moveTop()'));
  });
});
