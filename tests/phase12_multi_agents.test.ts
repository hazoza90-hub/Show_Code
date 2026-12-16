import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import {
  discoverSqliteOpenCodeSessions,
  extractOpenCodeChatTranscript,
  listOpenCodeSessionTurns,
  loadOpenCodeSessionEvents,
  pollOpenCodeIncrementalParts,
} from '../src/main/agents/parsers/opencodeSqliteParser.ts';
import {
  discoverHermesSessions,
  extractHermesChatTranscript,
  listHermesSessionTurns,
  loadHermesSessionEvents,
  pollHermesIncrementalMessages,
} from '../src/main/agents/parsers/hermesParser.ts';
import {
  decodeZstdFramesFromBuffer,
  discoverZadLoopSessions,
  extractZadLoopChatTranscript,
  listZadLoopSessionTurns,
  loadZadLoopSessionEvents,
} from '../src/main/agents/parsers/zadloopParser.ts';
import { classifyWindowAgent } from '../src/main/agents/windowDocker.ts';
import {
  buildCliChatInvocation,
  parseClaudeStreamJsonLine,
} from '../src/main/agents/cliChatRunner.ts';
import { groupSessionsByAgent } from '../src/shared/lib/sessionGrouping.ts';

function createOpenCodeStyleDb(dbPath: string, workspaceDir: string): void {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session (id text PRIMARY KEY, project_id text, slug text, directory text, title text, version text, time_created integer, time_updated integer);
    CREATE TABLE message (id text PRIMARY KEY, session_id text, time_created integer, time_updated integer, data text);
    CREATE TABLE part (id text PRIMARY KEY, message_id text, session_id text, time_created integer, time_updated integer, data text);
  `);
  const now = Date.now();
  db.prepare(
    'INSERT INTO session (id, project_id, slug, directory, title, version, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('sess_1', 'proj_1', 'slug', workspaceDir, 'Add feature X', '1.0.0', now - 5000, now);

  db.prepare(
    'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
  ).run(
    'm1',
    'sess_1',
    now - 4000,
    now - 4000,
    JSON.stringify({ role: 'user', model: { modelID: 'deepseek-v4-pro' } })
  );
  db.prepare(
    'INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('p1', 'm1', 'sess_1', now - 4000, now - 4000, JSON.stringify({ type: 'text', text: 'Create hello.ts and run test' }));

  db.prepare(
    'INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)'
  ).run(
    'm2',
    'sess_1',
    now - 3000,
    now - 2000,
    JSON.stringify({ role: 'assistant', modelID: 'deepseek-v4-pro', path: { cwd: workspaceDir } })
  );
  db.prepare(
    'INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    'p2',
    'm2',
    'sess_1',
    now - 2800,
    now - 2800,
    JSON.stringify({
      type: 'tool',
      tool: 'write',
      callID: 'c1',
      state: {
        status: 'completed',
        input: { file_path: join(workspaceDir, 'hello.ts'), content: 'export const x = 1;\n' },
      },
    })
  );
  db.prepare(
    'INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    'p3',
    'm2',
    'sess_1',
    now - 2500,
    now - 2500,
    JSON.stringify({
      type: 'tool',
      tool: 'bash',
      callID: 'c2',
      state: {
        status: 'completed',
        input: { command: 'npm test' },
        output: 'all tests passed',
      },
    })
  );
  db.close();
}

describe('Phase 12: OpenCode, Hermes, ZadLoop & ZCode Full Integration', () => {
  it('discovers, loads turns, streams parts, and reads transcripts from OpenCode & ZCode SQLite DBs', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-oc-'));
    try {
      const ws = join(root, 'workspace');
      mkdirSync(ws, { recursive: true });
      const dbPath = join(root, 'opencode.db');
      createOpenCodeStyleDb(dbPath, ws);

      const sessions = discoverSqliteOpenCodeSessions('opencode', dbPath, 20, ws);
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0].agent, 'opencode');
      assert.equal(sessions[0].id, 'opencode:sess_1');

      const turns = listOpenCodeSessionTurns(dbPath, 'sess_1');
      assert.equal(turns.length, 1);
      assert.match(turns[0].promptSummary, /Create hello\.ts/);

      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);
      const loaded = loadOpenCodeSessionEvents('zcode', dbPath, 'sess_1', 'full', helpers);
      assert.equal(loaded.totalTurns, 1);
      assert.ok(loaded.events.some((e) => e.type === 'turn:start' && e.agent === 'zcode'));
      assert.ok(loaded.events.some((e) => e.type === 'file:create'));
      assert.ok(loaded.events.some((e) => e.type === 'terminal:run' && e.command === 'npm test'));

      const transcript = extractOpenCodeChatTranscript('opencode', dbPath, 'sess_1');
      assert.ok(transcript);
      assert.equal(transcript.messages.length, 2);

      // Incremental polling skips historical rows on initial attach then emits new row
      const p0 = pollOpenCodeIncrementalParts({
        agent: 'opencode',
        dbPath,
        pinnedRawSessionId: 'sess_1',
        sinceRowId: 0,
        activeSessionId: null,
        helpers,
      });
      assert.equal(p0.activeSessionId, 'sess_1');
      assert.equal(p0.events.length, 0);
      assert.ok(p0.nextSinceRowId > 0);

      const dbWrite = new DatabaseSync(dbPath);
      dbWrite
        .prepare('INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?)')
        .run('p4', 'm2', 'sess_1', Date.now(), Date.now(), JSON.stringify({ type: 'text', text: 'Done!' }));
      dbWrite.close();

      const p1 = pollOpenCodeIncrementalParts({
        agent: 'opencode',
        dbPath,
        pinnedRawSessionId: 'sess_1',
        sinceRowId: p0.nextSinceRowId,
        activeSessionId: p0.activeSessionId,
        helpers,
      });
      assert.equal(p1.events.length, 1);
      assert.equal(p1.events[0].type, 'agent:status');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('discovers and parses Hermes Agent state.db sessions including tool_calls and Unix seconds', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-hermes-'));
    try {
      const ws = join(root, 'proj');
      mkdirSync(ws, { recursive: true });
      const targetFile = join(ws, 'app.py');
      writeFileSync(targetFile, 'print("old")\n', 'utf-8');

      const dbPath = join(root, 'state.db');
      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, model TEXT, started_at REAL, ended_at REAL, cwd TEXT, git_repo_root TEXT, title TEXT);
        CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, tool_call_id TEXT, tool_calls TEXT, tool_name TEXT);
      `);
      const sec = Math.floor(Date.now() / 1000) - 5;
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        'h_1',
        'cli',
        'anthropic/claude-opus-4',
        sec,
        null,
        ws,
        null,
        'Fix print'
      );
      db.prepare('INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, tool_name) VALUES (?, ?, ?, ?, ?, ?)').run(
        'h_1',
        'user',
        '[System: model changed]',
        null,
        null,
        null
      );
      db.prepare('INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, tool_name) VALUES (?, ?, ?, ?, ?, ?)').run(
        'h_1',
        'user',
        'Update app.py please',
        null,
        null,
        null
      );
      db.prepare('INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, tool_name) VALUES (?, ?, ?, ?, ?, ?)').run(
        'h_1',
        'assistant',
        'Updating app.py now.',
        null,
        JSON.stringify([
          {
            id: 'call_1',
            function: {
              name: 'read_file',
              arguments: JSON.stringify({ file_path: targetFile }),
            },
          },
        ]),
        null
      );
      db.close();

      const discovered = discoverHermesSessions(dbPath, 20, ws);
      assert.equal(discovered.length, 1);
      assert.equal(discovered[0].id, 'hermes:h_1');
      assert.ok(discovered[0].lastActiveAt > 1e12);

      const turns = listHermesSessionTurns(dbPath, 'h_1');
      assert.equal(turns.length, 1);
      assert.equal(turns[0].promptSummary, 'Update app.py please');

      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);
      const loaded = loadHermesSessionEvents(dbPath, 'h_1', 'full', helpers);
      assert.ok(loaded.events.some((e) => e.type === 'turn:start'));
      assert.ok(loaded.events.some((e) => e.type === 'file:read' && e.filePath === targetFile));

      const tr = extractHermesChatTranscript(dbPath, 'h_1');
      assert.ok(tr);
      assert.equal(tr.messages.length, 2);

      const p0 = pollHermesIncrementalMessages({
        dbPath,
        pinnedRawSessionId: 'h_1',
        sinceMessageId: 0,
        activeSessionId: null,
        helpers,
      });
      assert.equal(p0.events.length, 0);
      assert.ok(p0.nextSinceMessageId > 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('decodes multi-frame ZadLoop session.v4.jsonl.zstd files and skips truncated trailing frames', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-zad-'));
    try {
      const ws = join(root, 'repo');
      mkdirSync(ws, { recursive: true });
      const readmePath = join(ws, 'README.md');
      writeFileSync(readmePath, '# ZadLoop\n', 'utf-8');

      const sessDir = join(root, '--repo--', 'sess-abc');
      mkdirSync(sessDir, { recursive: true });
      const zstdFile = join(sessDir, 'session.v4.jsonl.zstd');

      const f1 = zstdCompressSync(
        Buffer.from(JSON.stringify({ type: 'session', version: 4, id: 'sess-abc', cwd: ws, createdAt: Date.now() }) + '\n')
      );
      const f2 = zstdCompressSync(
        Buffer.from(
          JSON.stringify({
            type: 'user/message',
            time: Date.now(),
            data: { content: [{ type: 'text', text: 'Inspect README.md' }] },
          }) + '\n'
        )
      );
      const f3 = zstdCompressSync(
        Buffer.from(
          JSON.stringify({
            type: 'tool/call',
            time: Date.now(),
            data: { name: 'read', callId: 'c1', arguments: JSON.stringify({ file_path: 'README.md' }) },
          }) + '\n'
        )
      );
      writeFileSync(zstdFile, Buffer.concat([f1, f2, f3]));

      // Trailing corrupt/incomplete frame test
      const withPartial = Buffer.concat([f1, f2, f3.subarray(0, 6)]);
      const partialRes = decodeZstdFramesFromBuffer(withPartial);
      assert.equal(partialRes.entries.length, 2);
      assert.equal(partialRes.consumedBytes, f1.length + f2.length);

      const sessions = discoverZadLoopSessions(root, ws);
      assert.equal(sessions.length, 1);
      assert.equal(sessions[0].agent, 'zadloop');

      const turns = listZadLoopSessionTurns(zstdFile);
      assert.equal(turns.length, 1);
      assert.equal(turns[0].promptSummary, 'Inspect README.md');

      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);
      const loaded = loadZadLoopSessionEvents(zstdFile, 'full', helpers);
      assert.ok(loaded.events.some((e) => e.type === 'file:read' && e.filePath === readmePath));

      const tr = extractZadLoopChatTranscript(zstdFile);
      assert.ok(tr);
      assert.equal(tr.messages.length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('classifies GUI windows, builds CLI invocations, and groups sessions across all 7 agents', () => {
    assert.equal(classifyWindowAgent('opencode-desktop', 'OpenCode'), 'opencode');
    assert.equal(classifyWindowAgent('Hermes', 'Hermes Agent'), 'hermes');
    assert.equal(classifyWindowAgent('ZadLoop', 'ZadLoop — Project'), 'zadloop');
    assert.equal(classifyWindowAgent('ZCode', 'ZCode Studio'), 'zcode');

    const ocInv = buildCliChatInvocation(
      { requestId: 'r1', agent: 'opencode', prompt: 'مرحبا بالعربي', cwd: 'C:\\proj', mode: 'auto' },
      'C:\\Users\\test\\opencode.cmd'
    );
    assert.ok(ocInv.args.includes('run'));
    assert.ok(ocInv.args.includes('--format'));
    assert.equal(ocInv.stdinPrompt, 'مرحبا بالعربي');

    const hermesInv = buildCliChatInvocation(
      { requestId: 'r2', agent: 'hermes', prompt: 'hello', model: 'anthropic/claude-opus-4', mode: 'auto' },
      'C:\\hermes.exe'
    );
    assert.ok(hermesInv.args.includes('chat'));
    assert.ok(hermesInv.args.includes('--query-file'));
    assert.ok(hermesInv.args.includes('--yolo'));
    assert.equal(hermesInv.stdinPrompt, 'hello');

    const ocStream = parseClaudeStreamJsonLine(
      JSON.stringify({
        type: 'text',
        sessionID: 'ses_123',
        part: { type: 'text', text: 'OpenCode streaming reply' },
      })
    );
    assert.equal(ocStream.sessionId, 'ses_123');
    assert.equal(ocStream.events[0]?.kind, 'text');

    const grouped = groupSessionsByAgent([
      { id: 'opencode:1', agent: 'opencode', sessionFilePath: 'x', workspacePath: 'C:/p', workspaceName: 'p', lastActiveAt: 10, isLive: true },
      { id: 'hermes:1', agent: 'hermes', sessionFilePath: 'x', workspacePath: 'C:/p', workspaceName: 'p', lastActiveAt: 9, isLive: false },
      { id: 'zadloop:1', agent: 'zadloop', sessionFilePath: 'x', workspacePath: 'C:/p', workspaceName: 'p', lastActiveAt: 8, isLive: false },
      { id: 'zcode:1', agent: 'zcode', sessionFilePath: 'x', workspacePath: 'C:/p', workspaceName: 'p', lastActiveAt: 7, isLive: false },
    ]);
    assert.deepEqual(
      grouped.map((g) => g.agent),
      ['opencode', 'hermes', 'zadloop', 'zcode']
    );
  });
});
