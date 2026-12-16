import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeGridPanes } from '../src/renderer/src/lib/gridSlots.ts';
import { tokenizeLine } from '../src/renderer/src/lib/codeHighlighter.ts';

describe('Terminal Grid: computeGridPanes', () => {
  it('caps at maxPanes (reserving 1 slot when includeTerminalPane=true) and replaces oldest inactive pane', () => {
    const candidates = [
      { id: 'a.ts', lastActivityAt: 100, hasPendingJobs: true },
      { id: 'b.ts', lastActivityAt: 200, hasPendingJobs: false },
      { id: 'c.ts', lastActivityAt: 300, hasPendingJobs: true },
      { id: 'd.ts', lastActivityAt: 400, hasPendingJobs: true },
    ];

    // maxPanes = 4 with includeTerminalPane = true -> 3 code slots max
    const next = computeGridPanes(
      ['a.ts', 'b.ts', 'c.ts'],
      candidates,
      { overflowMode: 'replace-oldest', maxPanes: 4, includeTerminalPane: true },
      'd.ts'
    );

    // 'b.ts' was inactive so it gets replaced while active 'a.ts', 'c.ts', 'd.ts' stay open
    assert.deepEqual(next, ['a.ts', 'c.ts', 'd.ts']);
  });

  it('keeps all panes in scrollable mode without dropping any', () => {
    const ids = ['1.ts', '2.ts', '3.ts', '4.ts', '5.ts', '6.ts'];
    const candidates = ids.map((id, idx) => ({
      id,
      lastActivityAt: idx * 100,
      hasPendingJobs: false,
    }));

    const next = computeGridPanes(
      ids.slice(0, 5),
      candidates,
      { overflowMode: 'scrollable', maxPanes: 4, includeTerminalPane: true },
      '6.ts'
    );

    assert.deepEqual(next, ids);
  });

  it('preserves 65+ panes without truncation in scrollable mode', () => {
    const ids = Array.from({ length: 65 }, (_, i) => `file_${i + 1}.ts`);
    const candidates = ids.map((id, idx) => ({
      id,
      lastActivityAt: idx * 100,
      hasPendingJobs: false,
    }));

    const next = computeGridPanes(
      ids.slice(0, 64),
      candidates,
      { overflowMode: 'scrollable', maxPanes: 4, includeTerminalPane: true },
      'file_65.ts'
    );

    assert.equal(next.length, 65);
    assert.deepEqual(next, ids);
  });
});

describe('Terminal Grid: lossless codeHighlighter', () => {
  it('tokenizes code lines without dropping or altering a single character', () => {
    const samples = [
      'export async function dispatch(id: number = 42): Promise<void> {',
      '  const msg = "hello \\"world\\""; // inline comment',
      '  return await client.send(`item_${id}`);',
      '}',
    ];

    for (const line of samples) {
      const tokens = tokenizeLine(line);
      assert.equal(tokens.map((t) => t.text).join(''), line);
    }
  });
});
