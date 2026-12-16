import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  FileSnapshotCache,
  isUnsafeWorkspaceRoot,
  scanWorkspaceTree,
} from '../src/main/agents/fileSnapshotCache.ts';
import { analyzeWorkspaceProject } from '../src/main/agents/projectAnalyzer.ts';
import {
  buildCliChatInvocation,
  cliChatRunner,
  parseAgyModelsOutput,
  parseClaudeStreamJsonLine,
} from '../src/main/agents/cliChatRunner.ts';
import { resolveSafeCliScratchDir } from '../src/main/agents/conptyManager.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import {
  extractOpenCodeChatTranscript,
  loadOpenCodeSessionEvents,
} from '../src/main/agents/parsers/opencodeSqliteParser.ts';

describe('Phase 13: Stability Guards, Bounded SQLite & Cross-Agent CLI Fixes', () => {
  it('blocks unsafe root/home/appdata/onedrive/scratch workspaces and returns null cleanly', () => {
    const home = homedir();
    assert.equal(isUnsafeWorkspaceRoot(home), true);
    assert.equal(isUnsafeWorkspaceRoot(join(home, 'OneDrive')), true);
    assert.equal(isUnsafeWorkspaceRoot(join(home, 'AppData')), true);
    assert.equal(isUnsafeWorkspaceRoot(resolveSafeCliScratchDir()), true);
    if (process.platform === 'win32') {
      assert.equal(isUnsafeWorkspaceRoot('C:\\'), true);
      assert.equal(isUnsafeWorkspaceRoot('C:\\Windows'), true);
    }

    assert.equal(analyzeWorkspaceProject(home), null);
    assert.deepEqual(scanWorkspaceTree(home), []);

    const tmpProj = mkdtempSync(join(tmpdir(), 'showcode-safe-proj-'));
    try {
      assert.equal(isUnsafeWorkspaceRoot(tmpProj), false);
      writeFileSync(join(tmpProj, 'index.ts'), 'export const ok = 1;\n', 'utf-8');
      const analysis = analyzeWorkspaceProject(tmpProj);
      assert.ok(analysis);
      assert.equal(analysis.totalFiles, 1);
    } finally {
      rmSync(tmpProj, { recursive: true, force: true });
    }
  });

  it('halts projectAnalyzer walk immediately at maxFiles without recursing extra directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-cap-'));
    try {
      for (let i = 0; i < 6; i += 1) {
        const sub = join(root, `dir_${i}`);
        mkdirSync(sub, { recursive: true });
        for (let j = 0; j < 5; j += 1) {
          writeFileSync(join(sub, `f_${j}.ts`), `export const x${j} = ${j};\n`, 'utf-8');
        }
      }
      const res = analyzeWorkspaceProject(root, 4, 2500);
      assert.ok(res);
      assert.equal(res.truncated, true);
      assert.equal(res.totalFiles, 4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('parses OpenCode & Codex error JSON events and slash/colon model IDs accurately', () => {
    const ocErr = parseClaudeStreamJsonLine(
      JSON.stringify({
        type: 'error',
        sessionID: 'ses_abc',
        error: {
          name: 'APIError',
          data: { message: 'This API key has expired. Create a new API key.' },
        },
      })
    );
    assert.equal(ocErr.sessionId, 'ses_abc');
    assert.equal(ocErr.isErrorResult, true);
    assert.equal(ocErr.resultText, 'This API key has expired. Create a new API key.');

    const codexErr = parseClaudeStreamJsonLine(
      JSON.stringify({
        type: 'turn.failed',
        error: { message: 'Approval policy rejected turn' },
      })
    );
    assert.equal(codexErr.isErrorResult, true);
    assert.equal(codexErr.resultText, 'Approval policy rejected turn');

    const models = parseAgyModelsOutput(
      [
        'opencode/big-pickle',
        'anthropic/claude-sonnet-4-5',
        'openrouter/qwen/qwen3:free',
        'gemini-3-pro\tGemini 3 Pro',
      ].join('\n')
    );
    assert.deepEqual(
      models.map((m) => m.id),
      [
        'opencode/big-pickle',
        'anthropic/claude-sonnet-4-5',
        'openrouter/qwen/qwen3:free',
        'gemini-3-pro',
      ]
    );
  });

  it('uses haiku for claude models and applies mode flags on codex resume & cmd-safe agy', async () => {
    const claudeModels = await cliChatRunner.listModels('claude');
    assert.ok(claudeModels.some((m) => m.id === 'haiku'));
    assert.equal(claudeModels.some((m) => m.id === 'fable'), false);

    const codexResumeAuto = buildCliChatInvocation(
      {
        requestId: 'r1',
        agent: 'codex',
        prompt: 'continue',
        sessionId: '019f-test',
        mode: 'auto',
      },
      'C:\\codex.cmd'
    );
    assert.ok(codexResumeAuto.args.includes('resume'));
    assert.ok(codexResumeAuto.args.includes('approval_policy="never"'));

    const agyCmd = buildCliChatInvocation(
      { requestId: 'r2', agent: 'agy', prompt: 'مرحبا بك', mode: 'auto' },
      'C:\\Users\\test\\agy.cmd'
    );
    if (process.platform === 'win32') {
      assert.equal(agyCmd.useShell, true);
      assert.equal(agyCmd.stdinPrompt, 'مرحبا بك');
    }
  });

  it('bounds OpenCode SQLite session loading & transcript extraction on large multi-turn DBs', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-oc-big-'));
    try {
      const ws = join(root, 'repo');
      mkdirSync(ws, { recursive: true });
      const targetFile = join(ws, 'app.ts');
      writeFileSync(targetFile, 'export const a = 1;\n', 'utf-8');

      const dbPath = join(root, 'opencode.db');
      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
        CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
        CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
        CREATE INDEX part_session_idx ON part (session_id);
        CREATE INDEX part_message_id_id_idx ON part (message_id, id);
      `);
      db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?)').run(
        'ses_big',
        ws,
        'Big Session',
        1000,
        90000
      );

      let ts = 1000;
      const insMsg = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)');
      const insPart = db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)');
      for (let t = 1; t <= 10; t += 1) {
        const uId = `m_u_${t}`;
        ts += 100;
        insMsg.run(uId, 'ses_big', ts, ts, JSON.stringify({ role: 'user' }));
        insPart.run(`p_u_${t}`, uId, 'ses_big', ts, ts, JSON.stringify({ type: 'text', text: `Turn ${t}` }));

        const aId = `m_a_${t}`;
        ts += 100;
        insMsg.run(aId, 'ses_big', ts, ts, JSON.stringify({ role: 'assistant' }));
        insPart.run(
          `p_a_${t}`,
          aId,
          'ses_big',
          ts,
          ts,
          JSON.stringify({
            type: 'tool',
            tool: 'read',
            state: { input: { file_path: 'app.ts' } },
          })
        );
      }
      db.close();

      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);
      const last3 = loadOpenCodeSessionEvents('opencode', dbPath, 'ses_big', 'last-3-turns', helpers);
      assert.equal(last3.totalTurns, 10);
      assert.equal(last3.loadedTurns, 3);
      assert.ok(last3.events.some((e) => e.type === 'turn:start' && e.promptSummary === 'Turn 8'));
      assert.equal(last3.events.some((e) => e.type === 'turn:start' && e.promptSummary === 'Turn 1'), false);

      const transcript = extractOpenCodeChatTranscript('opencode', dbPath, 'ses_big');
      assert.ok(transcript);
      assert.equal(transcript.messages.length, 20);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
