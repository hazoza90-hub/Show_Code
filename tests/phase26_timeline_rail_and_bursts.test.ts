import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import {
  classifyTimelineEvent,
  collapseTimelineBursts,
  getTimelineCategoryAccent,
} from '../src/renderer/src/lib/timelineBurst.ts';

describe('Phase 26: Live Activity Timeline Rail, Filters & Burst Collapsing', () => {
  it('classifies events into edits, reads, thinking, and shell accurately', () => {
    const mk = (partial: Record<string, unknown>, id: string) =>
      ({ id, timestamp: 1000, agent: 'antigravity', ...partial }) as ShowCodeEvent;

    assert.equal(classifyTimelineEvent(mk({ type: 'file:edit:apply', filePath: 'a.ts', oldContent: '', newContent: '', linesAdded: 1, linesRemoved: 0 }, '1')), 'edits');
    assert.equal(classifyTimelineEvent(mk({ type: 'file:create', filePath: 'b.ts', content: '', language: 'typescript' }, '2')), 'edits');
    assert.equal(classifyTimelineEvent(mk({ type: 'file:read', filePath: 'a.ts', lineStart: 1, lineEnd: 5 }, '3')), 'reads');
    assert.equal(classifyTimelineEvent(mk({ type: 'agent:status', status: 'thinking', message: 'plan' }, '4')), 'thinking');
    assert.equal(classifyTimelineEvent(mk({ type: 'turn:start', promptSummary: 'hi' }, '5')), 'thinking');
    assert.equal(classifyTimelineEvent(mk({ type: 'terminal:run', command: 'npm test' }, '6')), 'shell');
    assert.equal(classifyTimelineEvent(mk({ type: 'terminal:output', chunk: 'ok', stream: 'stdout' }, '7')), 'shell');

    assert.ok(getTimelineCategoryAccent('edits').length > 0);
    assert.ok(getTimelineCategoryAccent('reads').startsWith('#'));
    assert.ok(getTimelineCategoryAccent('thinking').startsWith('#'));
    assert.ok(getTimelineCategoryAccent('shell').startsWith('#'));
  });

  it('collapses consecutive terminal output and repeated same-file reads without hiding edits', () => {
    const events: ShowCodeEvent[] = [
      { id: 'e1', timestamp: 101, agent: 'antigravity', type: 'terminal:output', chunk: 'line1', stream: 'stdout' },
      { id: 'e2', timestamp: 102, agent: 'antigravity', type: 'terminal:output', chunk: 'line2', stream: 'stdout' },
      { id: 'e3', timestamp: 103, agent: 'antigravity', type: 'terminal:output', chunk: 'line3', stream: 'stdout' },
      { id: 'e4', timestamp: 104, agent: 'antigravity', type: 'file:read', filePath: 'src/a.ts', lineStart: 1, lineEnd: 10 },
      { id: 'e5', timestamp: 105, agent: 'antigravity', type: 'file:read', filePath: 'src/a.ts', lineStart: 11, lineEnd: 20 },
      { id: 'e6', timestamp: 106, agent: 'antigravity', type: 'file:edit:apply', filePath: 'src/a.ts', oldContent: 'x', newContent: 'y', linesAdded: 1, linesRemoved: 1 },
      { id: 'e7', timestamp: 107, agent: 'antigravity', type: 'file:edit:apply', filePath: 'src/a.ts', oldContent: 'y', newContent: 'z', linesAdded: 1, linesRemoved: 1 },
    ];

    const bursts = collapseTimelineBursts(events);
    assert.equal(bursts.length, 4);
    assert.equal(bursts[0]?.items.length, 3); // 3 terminal outputs merged
    assert.equal(bursts[1]?.items.length, 2); // 2 reads of src/a.ts merged
    assert.equal(bursts[2]?.items.length, 1); // edit never merged
    assert.equal(bursts[3]?.items.length, 1); // edit never merged
  });

  it('preserves Phase 22 performance and hook-order invariants in ActivitySidebar.tsx', () => {
    const src = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'panels', 'ActivitySidebar.tsx'),
      'utf-8'
    );
    assert.ok(src.includes('const FlatEventRow = memo('));
    assert.ok(src.includes('const INITIAL_VISIBLE_EVENTS = 60;'));
    assert.ok(src.includes('collapseTimelineBursts'));
    assert.equal(src.includes('useAppStore((s) => s.tabs)'), false);
    assert.equal(src.includes('useAppStore((s) => s.fileChanges)'), false);

    const earlyReturnIdx = src.indexOf('if (!showStatusCard && !showTimeline)');
    assert.ok(earlyReturnIdx > 0);
    const afterEarlyReturn = src.slice(earlyReturnIdx);
    const hookMatch = afterEarlyReturn.match(/\buse(?:Memo|Callback|Effect|State|Ref|AppStore)\s*\(/);
    assert.equal(hookMatch, null, `Unexpected hook after early return: ${hookMatch?.[0] ?? ''}`);
  });
});
