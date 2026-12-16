import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { extractLastTurnJsonlLines } from '../src/main/agents/jsonlTailer.ts';
import {
  isAntigravityTurnStart,
  parseAntigravityLine,
} from '../src/main/agents/parsers/antigravityParser.ts';
import {
  isClaudeTurnStart,
  parseClaudeJsonlLine,
} from '../src/main/agents/parsers/claudeCodeParser.ts';
import {
  isCodexTurnStart,
  parseCodexJsonlLine,
} from '../src/main/agents/parsers/codexParser.ts';
import { computeNetLineDiff } from '../src/shared/lib/diffEngine.ts';

describe('Phase 5.5: Turn Boundary Detection Across Agents', () => {
  it('emits turn:start for Antigravity USER_INPUT, Claude user prompt, and Codex user_message', () => {
    const cache = new FileSnapshotCache();
    const helpers = {
      activeWorkspace: 'C:\\proj\\demo',
      cache,
      readFile: () => null,
    };

    const agEntry = {
      type: 'USER_INPUT',
      content: '<USER_REQUEST>\nFix discover diff counters\n</USER_REQUEST>',
    };
    assert.equal(isAntigravityTurnStart(agEntry), true);
    const agEvents = parseAntigravityLine(agEntry, helpers);
    assert.equal(agEvents[0]?.type, 'turn:start');
    if (agEvents[0]?.type === 'turn:start') {
      assert.equal(agEvents[0].promptSummary, 'Fix discover diff counters');
    }

    const ccEntry = {
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'text', text: 'Update header buttons' }],
      },
    };
    assert.equal(isClaudeTurnStart(ccEntry), true);
    const ccEvents = parseClaudeJsonlLine(ccEntry, helpers);
    assert.equal(ccEvents[0]?.type, 'turn:start');

    const ccToolResult = {
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', content: 'ok' }],
      },
    };
    assert.equal(isClaudeTurnStart(ccToolResult), false);

    const cxEntry = {
      type: 'event_msg',
      payload: { type: 'user_message', message: 'Refactor layout tree' },
    };
    assert.equal(isCodexTurnStart(cxEntry), true);
    const cxEvents = parseCodexJsonlLine(cxEntry, helpers);
    assert.equal(cxEvents[0]?.type, 'turn:start');
  });
});

describe('Phase 5.5: Last-Turn JSONL Hydration & Reverse Edit Recovery', () => {
  it('extracts only the latest turn slice from JSONL logs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-turn-'));
    try {
      const logPath = join(dir, 'transcript_full.jsonl');
      const lines = [
        JSON.stringify({ type: 'USER_INPUT', content: 'First old prompt' }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Old response' }),
        JSON.stringify({ type: 'USER_INPUT', content: 'Current active prompt' }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Working on active task' }),
      ];
      writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf-8');

      const slice = extractLastTurnJsonlLines(logPath, isAntigravityTurnStart);
      assert.equal(slice.length, 2);
      assert.equal(
        (slice[0] as Record<string, unknown>).content,
        'Current active prompt'
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reconstructs oldContent via reverse-apply when disk already has Replacement during hydration', () => {
    const cache = new FileSnapshotCache();
    const postEditDisk = [
      'const a = 1;',
      'const b = 200;',
      'const c = 300;',
      'const d = 4;',
    ].join('\n');

    const events = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'edit_file',
            args: {
              Path: JSON.stringify('C:\\proj\\demo\\file.ts'),
              Target: JSON.stringify('const b = 2;'),
              Replacement: JSON.stringify('const b = 200;\nconst c = 300;'),
            },
          },
        ],
      },
      {
        activeWorkspace: 'C:\\proj\\demo',
        cache,
        readFile: () => postEditDisk,
      }
    );

    const applyEvt = events.find((e) => e.type === 'file:edit:apply');
    assert.ok(applyEvt && applyEvt.type === 'file:edit:apply');
    assert.equal(applyEvt.oldContent, 'const a = 1;\nconst b = 2;\nconst d = 4;');
    assert.equal(applyEvt.newContent, postEditDisk);
    assert.equal(applyEvt.linesAdded, 2);
    assert.equal(applyEvt.linesRemoved, 1);
  });

  it('keeps per-turn net line diff independent from earlier turns in the session', () => {
    const turn1Before = ['a', 'b', 'c'].join('\n');
    const turn1After = ['a', 'b1', 'b2', 'c'].join('\n');
    const turn2After = ['a', 'b1', 'b2', 'c_fixed'].join('\n');

    const turn1Net = computeNetLineDiff(turn1Before, turn1After);
    const turn2OnlyNet = computeNetLineDiff(turn1After, turn2After);
    const fullSessionNet = computeNetLineDiff(turn1Before, turn2After);

    assert.deepEqual(turn1Net, { linesAdded: 2, linesRemoved: 1 });
    assert.deepEqual(turn2OnlyNet, { linesAdded: 1, linesRemoved: 1 });
    assert.deepEqual(fullSessionNet, { linesAdded: 3, linesRemoved: 2 });
  });
});
