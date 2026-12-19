import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShowCodeEvent, ShowCodeEventInput } from '../src/shared/types/events.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { UnifiedEventBus } from '../src/main/bus/eventBus.ts';
import { splitHydratedRevealChunks } from '../src/renderer/src/lib/sessionBatchPacer.ts';

function makeFileReadEvent(id: number, filePath: string): ShowCodeEvent {
  return {
    id: `evt_test_${id}`,
    timestamp: 1000 + id,
    type: 'file:read',
    agent: 'antigravity',
    filePath,
    lineStart: 1,
    lineEnd: 50,
    hydrated: true,
  };
}

describe('Phase 22: Smooth Session Load Delivery, Batch IPC & ActivitySidebar Windowing', () => {
  it('defaults sessionLoadRevealMode to progressive', () => {
    assert.equal(DEFAULT_SETTINGS.sessionLoadRevealMode, 'progressive');
  });

  it('UnifiedEventBus.emitEventsBatch assigns sequential IDs, caps history, and invokes batchForwarder once', () => {
    const bus = new UnifiedEventBus();
    const batches: ShowCodeEvent[][] = [];
    let singleForwardCalls = 0;
    bus.setForwarder(() => {
      singleForwardCalls += 1;
    });
    bus.setBatchForwarder((batch) => {
      batches.push(batch);
    });

    const inputs: ShowCodeEventInput[] = Array.from({ length: 150 }, (_, i) => ({
      type: 'file:read',
      agent: 'antigravity',
      filePath: `src/file_${i}.ts`,
      lineStart: 1,
      lineEnd: 20,
      hydrated: true,
    }));

    const emitted = bus.emitEventsBatch(inputs);
    assert.equal(emitted.length, 150);
    assert.equal(batches.length, 1);
    assert.equal(batches[0]?.length, 150);
    assert.equal(singleForwardCalls, 0);
    assert.equal(bus.getHistory().length, 150);

    const uniqueIds = new Set(emitted.map((e) => e.id));
    assert.equal(uniqueIds.size, 150);
  });

  it('splitHydratedRevealChunks keeps small batches intact and splits large batches losslessly', () => {
    const small: ShowCodeEvent[] = Array.from({ length: 10 }, (_, i) =>
      makeFileReadEvent(i, `a_${i}.ts`)
    );
    const smallChunks = splitHydratedRevealChunks(small, 6);
    assert.equal(smallChunks.length, 1);
    assert.equal(smallChunks[0]?.length, 10);

    // 180 events across 30 files (6 contiguous events per file) + trailing idle status
    const large: ShowCodeEvent[] = [];
    for (let f = 0; f < 30; f += 1) {
      for (let j = 0; j < 6; j += 1) {
        large.push(makeFileReadEvent(f * 6 + j, `src/mod_${f}.ts`));
      }
    }
    large.push({
      id: 'evt_idle',
      timestamp: 9999,
      type: 'agent:status',
      agent: 'antigravity',
      status: 'idle',
      message: '',
      hydrated: true,
    });

    const chunks = splitHydratedRevealChunks(large, 6);
    assert.ok(chunks.length >= 2 && chunks.length <= 6, `Expected 2..6 chunks, got ${chunks.length}`);

    // Flattening must preserve every event in exact order
    const flattened = chunks.flat();
    assert.equal(flattened.length, large.length);
    for (let i = 0; i < large.length; i += 1) {
      assert.equal(flattened[i]?.id, large[i]?.id);
    }

    // Trailing idle status must land in the final chunk
    const lastChunk = chunks[chunks.length - 1]!;
    assert.equal(lastChunk[lastChunk.length - 1]?.id, 'evt_idle');

    // Contiguous events for any single file must never be split across two chunks
    for (let c = 0; c < chunks.length - 1; c += 1) {
      const prevTail = chunks[c]![chunks[c]!.length - 1]!;
      const nextHead = chunks[c + 1]![0]!;
      if ('filePath' in prevTail && 'filePath' in nextHead) {
        assert.notEqual(prevTail.filePath, nextHead.filePath);
      }
    }
  });

  it('guards orchestrator async seeding/batching and ActivitySidebar hooks/windowing/subscriptions', () => {
    const orchSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'agents', 'orchestrator.ts'),
      'utf-8'
    );
    const loadFnStart = orchSrc.indexOf('  private finalizeLoadedSessionHistory(');
    const selectWsStart = orchSrc.indexOf('\n  selectWorkspace(');
    assert.ok(loadFnStart > 0 && selectWsStart > loadFnStart);
    const sessionMethodsSlice = orchSrc.slice(loadFnStart, selectWsStart);
    assert.equal(
      sessionMethodsSlice.includes('this.cache.seedWorkspace('),
      false,
      'loadSessionHistory/selectSession must use seedWorkspaceAsync instead of blocking seedWorkspace'
    );
    assert.ok(sessionMethodsSlice.includes('emitAsBatch: !replayAnimated'));

    const sidebarSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'panels', 'ActivitySidebar.tsx'),
      'utf-8'
    );
    assert.ok(sidebarSrc.includes('const FlatEventRow = memo('));
    assert.ok(sidebarSrc.includes('const INITIAL_VISIBLE_EVENTS = 60;'));
    assert.equal(sidebarSrc.includes('useAppStore((s) => s.tabs)'), false);
    assert.equal(sidebarSrc.includes('useAppStore((s) => s.fileChanges)'), false);

    const earlyReturnIdx = sidebarSrc.indexOf('if (!showStatusCard && !showTimeline)');
    assert.ok(earlyReturnIdx > 0, 'Expected early return in ActivitySidebar');
    const afterEarlyReturn = sidebarSrc.slice(earlyReturnIdx);
    const hookMatch = afterEarlyReturn.match(/\buse(?:Memo|Callback|Effect|State|Ref|AppStore)\s*\(/);
    assert.equal(
      hookMatch,
      null,
      `Found React hook call after early return in ActivitySidebar.tsx: ${hookMatch?.[0] ?? ''}`
    );
  });
});
