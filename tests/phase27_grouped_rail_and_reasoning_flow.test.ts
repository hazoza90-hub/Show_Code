import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { buildReasoningTurnFlows } from '../src/renderer/src/lib/reasoningFlow.ts';

describe('Phase 27: Grouped Turn Timeline Rail & Live Agent Reasoning Flow GUI', () => {
  it('defaults reasoningFlowPosition to fullscreen and toolbar button to true', () => {
    assert.equal(DEFAULT_SETTINGS.reasoningFlowPosition, 'fullscreen');
    assert.equal(DEFAULT_SETTINGS.reasoningFlowToolbarButton, true);
  });

  it('builds chronological ReasoningTurnFlows strictly from real events and marks live tail', () => {
    // Store events arrive newest-first
    const eventsNewestFirst: ShowCodeEvent[] = [
      { id: '6', timestamp: 1006, agent: 'antigravity', type: 'agent:status', status: 'idle', message: 'Done!', fullText: 'All fixed cleanly.' },
      { id: '5', timestamp: 1005, agent: 'antigravity', type: 'terminal:output', chunk: '140/140 passed', stream: 'stdout', exitCode: 0 },
      { id: '4', timestamp: 1004, agent: 'antigravity', type: 'terminal:run', command: 'npm test' },
      { id: '3', timestamp: 1003, agent: 'antigravity', type: 'file:edit:apply', filePath: 'src/a.ts', oldContent: 'a', newContent: 'b', linesAdded: 4, linesRemoved: 1 },
      { id: '2', timestamp: 1002, agent: 'antigravity', type: 'file:read', filePath: 'src/a.ts', lineStart: 1, lineEnd: 40 },
      { id: '1', timestamp: 1001, agent: 'antigravity', type: 'agent:status', status: 'thinking', message: 'Planning fix', fullText: 'Need to inspect src/a.ts first.' },
      { id: '0', timestamp: 1000, agent: 'antigravity', type: 'turn:start', promptSummary: 'Fix bug', fullText: 'Fix bug in src/a.ts' },
    ];

    const flows = buildReasoningTurnFlows(eventsNewestFirst, {
      agent: 'antigravity',
      status: 'editing',
      message: 'Working',
    });

    assert.equal(flows.length, 1);
    const turn = flows[0]!;
    assert.deepEqual(
      turn.nodes.map((n) => n.kind),
      ['prompt', 'thinking', 'inspect', 'edit', 'command', 'result']
    );
    assert.equal(turn.stats.thoughts, 1);
    assert.equal(turn.stats.reads, 1);
    assert.equal(turn.stats.edits, 1);
    assert.equal(turn.stats.commands, 1);
    assert.equal(turn.nodes[1]?.fullText, 'Need to inspect src/a.ts first.');
    assert.equal(turn.nodes[3]?.files?.[0]?.linesAdded, 4);
    assert.equal(turn.nodes[4]?.commands?.[0]?.exitCode, 0);
    assert.equal(turn.nodes[turn.nodes.length - 1]?.isLive, true);
  });

  it('wires TurnEventsRail in grouped mode and clickable Status Card in ActivitySidebar while keeping perf guards', () => {
    const src = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'panels', 'ActivitySidebar.tsx'),
      'utf-8'
    );
    assert.ok(src.includes('const TurnEventsRail = memo('));
    const railUses = src.match(/<TurnEventsRail/g)?.length ?? 0;
    assert.equal(railUses, 2, 'TurnEventsRail must be used in both session turns and fallback turn buckets');
    assert.ok(src.includes('toggleReasoningFlow'));
    assert.ok(src.includes('const FlatEventRow = memo('));
    assert.equal(src.includes('useAppStore((s) => s.tabs)'), false);
    assert.equal(src.includes('useAppStore((s) => s.fileChanges)'), false);

    const earlyReturnIdx = src.indexOf('if (!showStatusCard && !showTimeline)');
    assert.ok(earlyReturnIdx > 0);
    const afterEarlyReturn = src.slice(earlyReturnIdx);
    const hookMatch = afterEarlyReturn.match(/\buse(?:Memo|Callback|Effect|State|Ref|AppStore)\s*\(/);
    assert.equal(hookMatch, null);
  });
});
