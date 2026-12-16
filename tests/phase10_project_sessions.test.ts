import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import {
  extractRecentTurnsJsonlLines,
  extractSessionTurnSummaries,
  extractSingleTurnJsonlLines,
} from '../src/main/agents/jsonlTailer.ts';
import { discoverSessionsForWorkspace } from '../src/main/agents/sessionDiscovery.ts';
import { parseClaudeStreamJsonLine } from '../src/main/agents/cliChatRunner.ts';

describe('Phase 10: Project Session Discovery & Multi-Turn History Loader', () => {
  it('defaults folderOpenSessionBehavior, sessionPickerShowTurns, and cliChatPosition cleanly', () => {
    assert.equal(DEFAULT_SETTINGS.folderOpenSessionBehavior, 'auto-load-latest');
    assert.equal(DEFAULT_SETTINGS.sessionPickerShowTurns, true);
    assert.equal(DEFAULT_SETTINGS.cliChatPosition, 'right');
  });

  it('extractRecentTurnsJsonlLines slices exact last 3 turns vs full session', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-turns-'));
    try {
      const logPath = join(root, 'session.jsonl');
      const lines: string[] = [];
      for (let t = 1; t <= 5; t += 1) {
        lines.push(JSON.stringify({ type: 'USER_INPUT', content: `Turn ${t}` }));
        lines.push(JSON.stringify({ type: 'PLANNER_RESPONSE', content: `Reply ${t}` }));
      }
      writeFileSync(logPath, lines.join('\n') + '\n', 'utf-8');

      const isTurn = (obj: unknown) =>
        Boolean(obj && typeof obj === 'object' && (obj as Record<string, unknown>).type === 'USER_INPUT');

      const partial = extractRecentTurnsJsonlLines(logPath, isTurn, 3);
      assert.equal(partial.totalTurns, 5);
      assert.equal(partial.loadedTurns, 3);
      assert.equal(partial.hasMoreTurns, true);
      assert.equal(partial.entries.length, 6);
      assert.equal((partial.entries[0] as { content: string }).content, 'Turn 3');

      const full = extractRecentTurnsJsonlLines(logPath, isTurn, 'all');
      assert.equal(full.totalTurns, 5);
      assert.equal(full.loadedTurns, 5);
      assert.equal(full.hasMoreTurns, false);
      assert.equal(full.entries.length, 10);
      assert.equal((full.entries[0] as { content: string }).content, 'Turn 1');

      const summaries = extractSessionTurnSummaries(
        logPath,
        isTurn,
        (obj) => String((obj as { content?: string }).content ?? '')
      );
      assert.equal(summaries.length, 5);
      assert.equal(summaries[1].turnIndex, 2);
      assert.equal(summaries[1].promptSummary, 'Turn 2');

      const single = extractSingleTurnJsonlLines(logPath, isTurn, 2);
      assert.equal(single.totalTurns, 5);
      assert.equal(single.entries.length, 2);
      assert.equal((single.entries[0] as { content: string }).content, 'Turn 2');
      assert.equal((single.entries[1] as { content: string }).content, 'Reply 2');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('discovers only sessions matching the selected project across Antigravity, Claude Code, and Codex', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-ws-sessions-'));
    try {
      const wsA = join(root, 'proj-alpha');
      const wsB = join(root, 'proj-beta');
      mkdirSync(wsA, { recursive: true });
      mkdirSync(wsB, { recursive: true });
      writeFileSync(join(wsA, 'package.json'), '{}', 'utf-8');
      writeFileSync(join(wsB, 'package.json'), '{}', 'utf-8');

      const agRoot = join(root, 'ag_brain');
      const ccRoot = join(root, 'claude_projects');
      const cxRoot = join(root, 'codex_sessions');

      // Antigravity session for proj-alpha
      const agAlphaLog = join(agRoot, 'conv-alpha', '.system_generated', 'logs');
      mkdirSync(agAlphaLog, { recursive: true });
      writeFileSync(
        join(agAlphaLog, 'transcript_full.jsonl'),
        [
          JSON.stringify({ type: 'USER_INPUT', content: 'Fix auth bug in alpha' }),
          JSON.stringify({
            type: 'PLANNER_RESPONSE',
            tool_calls: [{ name: 'view_file', args: { AbsolutePath: join(wsA, 'package.json') } }],
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      // Antigravity session for proj-beta (must NOT appear in alpha)
      const agBetaLog = join(agRoot, 'conv-beta', '.system_generated', 'logs');
      mkdirSync(agBetaLog, { recursive: true });
      writeFileSync(
        join(agBetaLog, 'transcript_full.jsonl'),
        [
          JSON.stringify({ type: 'USER_INPUT', content: 'Beta task' }),
          JSON.stringify({
            type: 'PLANNER_RESPONSE',
            tool_calls: [{ name: 'view_file', args: { AbsolutePath: join(wsB, 'package.json') } }],
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      // Claude Code session for proj-alpha
      const ccDir = join(ccRoot, 'alpha-proj');
      mkdirSync(ccDir, { recursive: true });
      writeFileSync(
        join(ccDir, 'sess1.jsonl'),
        [
          JSON.stringify({ type: 'user', cwd: wsA, message: { content: 'Add tests in alpha' } }),
        ].join('\n') + '\n',
        'utf-8'
      );

      // Codex session for proj-alpha
      const cxDir = join(cxRoot, '2026', '12', '15');
      mkdirSync(cxDir, { recursive: true });
      writeFileSync(
        join(cxDir, 'rollout-1.jsonl'),
        [
          JSON.stringify({ type: 'session_meta', payload: { cwd: wsA } }),
          JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Refactor alpha store' } }),
        ].join('\n') + '\n',
        'utf-8'
      );

      const alphaSessions = discoverSessionsForWorkspace(wsA, Date.now(), {
        antigravityRoot: agRoot,
        claudeRoot: ccRoot,
        codexRoot: cxRoot,
      });

      assert.equal(alphaSessions.length, 3);
      const agents = new Set(alphaSessions.map((s) => s.agent));
      assert.deepEqual(agents, new Set(['antigravity', 'claude-code', 'codex']));
      assert.ok(alphaSessions.every((s) => !s.title?.includes('Beta task')));
      assert.ok(alphaSessions.some((s) => s.title?.includes('Fix auth bug in alpha')));
      assert.ok(alphaSessions.some((s) => s.title?.includes('Add tests in alpha')));
      assert.ok(alphaSessions.some((s) => s.title?.includes('Refactor alpha store')));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('finds workspace in head of >150KB Antigravity logs and parses Claude stream-json events', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-head-ws-'));
    try {
      const ws = join(root, 'big-proj');
      mkdirSync(ws, { recursive: true });
      writeFileSync(join(ws, 'package.json'), '{}', 'utf-8');

      const agRoot = join(root, 'ag_brain');
      const convLog = join(agRoot, 'conv-big', '.system_generated', 'logs');
      mkdirSync(convLog, { recursive: true });

      const headLines = [
        JSON.stringify({ type: 'USER_INPUT', content: 'Initial prompt in big proj' }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          tool_calls: [{ name: 'view_file', args: { AbsolutePath: join(ws, 'package.json') } }],
        }),
      ];
      // Append >150KB of trailing text-only responses so tail scan alone misses workspace
      const padMsg = JSON.stringify({
        type: 'PLANNER_RESPONSE',
        content: 'X'.repeat(2000),
      });
      const tailPad = Array.from({ length: 85 }, () => padMsg);
      writeFileSync(
        join(convLog, 'transcript_full.jsonl'),
        [...headLines, ...tailPad].join('\n') + '\n',
        'utf-8'
      );

      const found = discoverSessionsForWorkspace(ws, Date.now(), {
        antigravityRoot: agRoot,
        claudeRoot: join(root, 'empty-claude'),
        codexRoot: join(root, 'empty-codex'),
      });
      assert.equal(found.length, 1);
      assert.ok(found[0].title?.includes('Initial prompt in big proj'));

      const parsedAssistant = parseClaudeStreamJsonLine(
        JSON.stringify({
          type: 'assistant',
          session_id: 'sess-123',
          message: {
            content: [
              { type: 'thinking', thinking: 'Checking store' },
              { type: 'tool_use', name: 'Edit', input: { file_path: 'src/app.ts' } },
              { type: 'text', text: 'Updated store cleanly.' },
            ],
          },
        })
      );
      assert.equal(parsedAssistant.sessionId, 'sess-123');
      assert.deepEqual(parsedAssistant.events, [
        { kind: 'thinking', text: 'Checking store' },
        { kind: 'tool', text: 'Edit: app.ts' },
        { kind: 'text', text: 'Updated store cleanly.' },
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
