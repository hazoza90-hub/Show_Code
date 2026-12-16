import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSideBySideRows,
  buildUnifiedDiffRows,
} from '../src/renderer/src/lib/unifiedDiff.ts';

describe('Diff View: buildUnifiedDiffRows', () => {
  it('marks newly created files as all added lines with 1-based newLineNum', () => {
    const rows = buildUnifiedDiffRows('', 'const a = 1;\nconst b = 2;');
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      kind: 'added',
      oldLineNum: null,
      newLineNum: 1,
      text: 'const a = 1;',
    });
    assert.deepEqual(rows[1], {
      kind: 'added',
      oldLineNum: null,
      newLineNum: 2,
      text: 'const b = 2;',
    });
  });

  it('marks deleted files as all removed lines with 1-based oldLineNum', () => {
    const rows = buildUnifiedDiffRows('line1\nline2', '');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].kind, 'removed');
    assert.equal(rows[0].oldLineNum, 1);
    assert.equal(rows[0].newLineNum, null);
    assert.equal(rows[1].kind, 'removed');
    assert.equal(rows[1].oldLineNum, 2);
  });

  it('produces accurate context, removed, and added rows for modified files', () => {
    const oldText = ['line 1', 'old line 2', 'line 3'].join('\n');
    const newText = ['line 1', 'new line 2a', 'new line 2b', 'line 3'].join('\n');
    const rows = buildUnifiedDiffRows(oldText, newText);

    assert.deepEqual(
      rows.map((r) => ({ kind: r.kind, text: r.text })),
      [
        { kind: 'context', text: 'line 1' },
        { kind: 'removed', text: 'old line 2' },
        { kind: 'added', text: 'new line 2a' },
        { kind: 'added', text: 'new line 2b' },
        { kind: 'context', text: 'line 3' },
      ]
    );
    assert.equal(rows[4].oldLineNum, 3);
    assert.equal(rows[4].newLineNum, 4);
  });
});

describe('Diff View: buildSideBySideRows', () => {
  it('aligns removed left lines with added right lines cleanly', () => {
    const oldText = ['a', 'old1', 'c'].join('\n');
    const newText = ['a', 'new1', 'new2', 'c'].join('\n');
    const pairs = buildSideBySideRows(oldText, newText);

    assert.equal(pairs.length, 4);
    assert.equal(pairs[0].left?.kind, 'context');
    assert.equal(pairs[0].right?.kind, 'context');
    assert.equal(pairs[1].left?.text, 'old1');
    assert.equal(pairs[1].right?.text, 'new1');
    assert.equal(pairs[2].left, null);
    assert.equal(pairs[2].right?.text, 'new2');
    assert.equal(pairs[3].left?.text, 'c');
    assert.equal(pairs[3].right?.text, 'c');
  });
});
