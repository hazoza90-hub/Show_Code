import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { checkCliTools, ConPtyManager } from '../src/main/agents/conptyManager.ts';
import { parseAntigravityLine } from '../src/main/agents/parsers/antigravityParser.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import { classifyWindowAgent } from '../src/main/agents/windowDocker.ts';

describe('Phase 8: Agent Dock Defaults, Window Classifier, CLI Discovery & ConPTY', () => {
  it('sets clean default agentDock & timeline settings (closed by default, left side, 35% split, modal detail)', () => {
    assert.equal(DEFAULT_SETTINGS.agentDock.openByDefault, false);
    assert.equal(DEFAULT_SETTINGS.agentDock.side, 'left');
    assert.equal(DEFAULT_SETTINGS.agentDock.width, 420);
    assert.equal(DEFAULT_SETTINGS.agentDock.splitRatio, 35);
    assert.equal(DEFAULT_SETTINGS.agentDock.activeMode, 'gui-split');
    assert.equal(DEFAULT_SETTINGS.timelineDetailView, 'modal');
  });

  it('preserves full multi-line response and thinking in antigravity events while keeping summary concise', () => {
    const helpers = createDefaultParserHelpers(() => undefined);
    const longContent = 'Line 1 summary\n' + 'Details on line 2 '.repeat(20);
    const evts = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        thinking: 'First thought\nSecond thought details',
        content: longContent,
        tool_calls: [],
      },
      helpers
    );
    assert.equal(evts.length, 1);
    const statusEvt = evts[0];
    assert.equal(statusEvt.type, 'agent:status');
    if (statusEvt.type === 'agent:status') {
      assert.equal(statusEvt.message, 'Line 1 summary');
      assert.equal(statusEvt.fullText, longContent.trim());
      assert.equal(statusEvt.thinking, 'First thought\nSecond thought details');
    }
  });

  it('classifies Antigravity, Claude Desktop, and Codex desktop windows cleanly', () => {
    assert.equal(classifyWindowAgent('Antigravity', 'ShowCode'), 'antigravity');
    assert.equal(classifyWindowAgent('Claude', 'Claude'), 'claude-code');
    assert.equal(classifyWindowAgent('Codex', 'OpenAI Codex'), 'codex');
    assert.equal(classifyWindowAgent('msedge', 'Google'), null);
  });

  it('checks installed CLI tools cleanly without throwing', async () => {
    const tools = await checkCliTools();
    assert.equal(tools.length, 5);
    const ids = tools.map((t) => t.id);
    assert.deepEqual(ids, ['claude', 'codex', 'agy', 'opencode', 'hermes']);
    for (const tool of tools) {
      assert.equal(typeof tool.installed, 'boolean');
      assert.ok(tool.docsUrl.startsWith('https://'));
    }
  });

  it('compiles/runs ConPTY session and captures real PTY output on Windows', async () => {
    if (process.platform !== 'win32') return;

    const mgr = new ConPtyManager();
    let collected = '';
    const marker = 'SHOWCODE_PTY_OK';

    const unsubData = mgr.onData((sid, chunk) => {
      if (sid === 'smoke-1') collected += chunk;
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        mgr.kill('smoke-1');
        reject(new Error(`ConPTY smoke test timed out. Output: ${collected}`));
      }, 20_000);

      const unsubExit = mgr.onExit((sid) => {
        if (sid === 'smoke-1') {
          clearTimeout(timeout);
          unsubExit();
          resolve();
        }
      });

      void mgr.startSession({
        sessionId: 'smoke-1',
        agent: 'shell',
        cols: 80,
        rows: 24,
        initialCommand: `Write-Output '${marker}'; exit 0`,
      });
    });

    unsubData();
    assert.ok(
      collected.includes(marker),
      `Expected ConPTY output to contain ${marker}, got: ${collected}`
    );
  });
});
