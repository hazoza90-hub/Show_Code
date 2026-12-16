import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyLineEdits, computeLineEdits } from '../src/renderer/src/lib/diffEngine.ts';
import { calculateTypingRate } from '../src/renderer/src/lib/typingRate.ts';
import { maskCodeSecrets, maskPath } from '../src/renderer/src/lib/privacyMask.ts';

describe('Phase 1.5: Line Diff Engine', () => {
  it('handles empty-to-new, insertions, deletions, replacements, and multi-hunk edits accurately', () => {
    const emptyOps = computeLineEdits('', 'line 1\nline 2');
    assert.equal(applyLineEdits('', emptyOps), 'line 1\nline 2');

    const oldDoc = [
      'const a = 1;',
      'const b = 2;',
      'const c = 3;',
      'const d = 4;',
      'const e = 5;',
      'const f = 6;',
    ].join('\n');

    const newDoc = [
      'const a = 1;',
      'const b = 20;',
      'const b2 = 25;',
      'const c = 3;',
      'const e = 5;',
      'const f = 60;',
      'const g = 7;',
    ].join('\n');

    const ops = computeLineEdits(oldDoc, newDoc);
    assert.ok(ops.length >= 2);
    assert.equal(applyLineEdits(oldDoc, ops), newDoc);
  });

  it('handles localized edits inside a 4,000-line file in <50ms with exact reconstruction', () => {
    const lines = Array.from({ length: 4000 }, (_, i) => `export const item_${i} = ${i};`);
    const oldBig = lines.join('\n');

    const modified = [...lines];
    modified.splice(
      2000,
      15,
      ...Array.from({ length: 18 }, (_, i) => `export const patched_${i} = ${i * 10};`)
    );
    const newBig = modified.join('\n');

    const t0 = performance.now();
    const ops = computeLineEdits(oldBig, newBig);
    const elapsedMs = performance.now() - t0;

    assert.ok(elapsedMs < 50, `Expected <50ms, got ${elapsedMs}ms`);
    assert.equal(ops.length, 1);
    assert.equal(ops[0].startLine, 2001);
    assert.equal(ops[0].removedLines.length, 15);
    assert.equal(ops[0].addedLines.length, 18);
    assert.equal(applyLineEdits(oldBig, ops), newBig);
  });

  it('handles a full 4,000-line rewrite in <50ms without matrix OOM', () => {
    const oldBig = Array.from({ length: 4000 }, (_, i) => `old_line_${i}`).join('\n');
    const newBig = Array.from({ length: 4000 }, (_, i) => `new_line_${i}`).join('\n');

    const t0 = performance.now();
    const ops = computeLineEdits(oldBig, newBig);
    const elapsedMs = performance.now() - t0;

    assert.ok(elapsedMs < 50, `Expected <50ms, got ${elapsedMs}ms`);
    assert.equal(applyLineEdits(oldBig, ops), newBig);
  });
});

describe('Phase 1.5: Adaptive & Hacker Typing Rate', () => {
  it('accelerates 4,000-line files under Adaptive mode to stay within budget', () => {
    const hugeChars = 120_000; // ~4,000 lines
    const adaptive = calculateTypingRate({
      totalChars: hugeChars,
      queuedJobs: 0,
      animationSpeed: 1,
      speedStrategy: 'adaptive',
      hackerEnabled: false,
    });
    assert.equal(adaptive.instant, false);
    assert.ok(adaptive.charsPerSecond > 15_000);

    const fixed = calculateTypingRate({
      totalChars: hugeChars,
      queuedJobs: 0,
      animationSpeed: 1,
      speedStrategy: 'fixed',
      hackerEnabled: false,
    });
    assert.equal(fixed.charsPerSecond, 75);
  });

  it('boosts speed in Hacker Mode and respects Instant (0) speed', () => {
    const normal = calculateTypingRate({
      totalChars: 200,
      queuedJobs: 0,
      animationSpeed: 1,
      speedStrategy: 'fixed',
      hackerEnabled: false,
    });
    const hacker = calculateTypingRate({
      totalChars: 200,
      queuedJobs: 0,
      animationSpeed: 1,
      speedStrategy: 'fixed',
      hackerEnabled: true,
    });
    assert.ok(hacker.charsPerSecond > normal.charsPerSecond * 2.5);

    const instant = calculateTypingRate({
      totalChars: 200,
      queuedJobs: 0,
      animationSpeed: 0,
      speedStrategy: 'adaptive',
      hackerEnabled: true,
    });
    assert.equal(instant.instant, true);
  });
});

describe('Phase 1.5: Privacy Masking', () => {
  it('masks Windows and POSIX home user paths only when enabled', () => {
    const winPath = 'C:\\Users\\hazoz\\Projects\\app\\index.ts';
    const macPath = '/Users/dev/Projects/app/index.ts';
    const linuxPath = '/home/dev/Projects/app/index.ts';

    assert.equal(maskPath(winPath, false), winPath);
    assert.equal(maskPath(winPath, true), '~\\Projects\\app\\index.ts');
    assert.equal(maskPath(macPath, true), '~/Projects/app/index.ts');
    assert.equal(maskPath(linuxPath, true), '~/Projects/app/index.ts');
  });

  it('redacts API tokens and env/JSON secrets while preserving normal code', () => {
    const raw = [
      'const port = 3000;',
      'const key = "sk-live-9842a7f91c0e4b2d";',
      'OPENAI_API_KEY=sk-proj-abcdef123456',
      '"apiKey": "my-super-secret-value"',
    ].join('\n');

    assert.equal(maskCodeSecrets(raw, false), raw);
    const masked = maskCodeSecrets(raw, true);
    assert.ok(masked.includes('const port = 3000;'));
    assert.ok(!masked.includes('9842a7f91c0e4b2d'));
    assert.ok(!masked.includes('abcdef123456'));
    assert.ok(!masked.includes('my-super-secret-value'));
  });
});
