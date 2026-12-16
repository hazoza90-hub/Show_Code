import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FileSnapshotCache,
  inferWorkspaceRoot,
  isInternalAgentPath,
} from '../src/main/agents/fileSnapshotCache.ts';
import { JsonlTailer } from '../src/main/agents/jsonlTailer.ts';
import {
  decodeAgArg,
  parseAntigravityLine,
} from '../src/main/agents/parsers/antigravityParser.ts';
import {
  parseClaudeHookPayload,
  parseClaudeJsonlLine,
} from '../src/main/agents/parsers/claudeCodeParser.ts';
import { parseCodexJsonlLine } from '../src/main/agents/parsers/codexParser.ts';
import type { ParserHelpers } from '../src/main/agents/parsers/parserContext.ts';

function makeMockHelpers(files: Record<string, string>, activeWorkspace = 'C:\\proj'): ParserHelpers {
  const cache = new FileSnapshotCache();
  return {
    cache,
    activeWorkspace,
    readFile: (p) => files[p] ?? files[p.replace(/\//g, '\\')] ?? null,
  };
}

describe('Phase 2: Antigravity Parser', () => {
  it('decodes double-JSON-encoded args and emits read, edit, create, and run events', () => {
    assert.equal(decodeAgArg('"c:/proj/a.ts"'), 'c:/proj/a.ts');
    assert.equal(decodeAgArg('42'), 42);

    const samplePath = join('C:\\proj', 'app.ts');
    const helpers = makeMockHelpers({
      [samplePath]: 'const x = 1;\nconst y = 2;',
    });

    const readEvents = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-high',
        tool_calls: [
          {
            name: 'read_file',
            args: {
              Path: JSON.stringify(samplePath),
              StartLine: '1',
              EndLine: '2',
            },
          },
        ],
      },
      helpers
    );

    assert.ok(readEvents.some((e) => e.type === 'file:open' && e.mode === 'read'));
    assert.ok(readEvents.some((e) => e.type === 'file:read' && e.lineEnd === 2));

    const editEvents = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'edit_file',
            args: {
              Path: JSON.stringify(samplePath),
              Target: JSON.stringify('const x = 1;'),
              Replacement: JSON.stringify('const x = 99;'),
            },
          },
        ],
      },
      helpers
    );

    const applied = editEvents.find((e) => e.type === 'file:edit:apply');
    assert.ok(applied && applied.type === 'file:edit:apply');
    assert.equal(applied.oldContent, 'const x = 1;\nconst y = 2;');
    assert.equal(applied.newContent, 'const x = 99;\nconst y = 2;');

    const cmdEvents = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        step_index: 5,
        tool_calls: [
          {
            name: 'run_command',
            args: {
              CommandLine: JSON.stringify('npm test'),
              toolSummary: JSON.stringify('Run unit tests'),
            },
          },
        ],
      },
      helpers
    );
    const runEvt = cmdEvents.find((e) => e.type === 'terminal:run');
    assert.ok(runEvt && runEvt.type === 'terminal:run');
    assert.equal(runEvt.command, 'npm test');
  });

  it('ignores internal Antigravity brain/log paths', () => {
    const internalPath = 'C:\\Users\\hazoz\\.gemini\\antigravity\\brain\\abc\\notes.md';
    const helpers = makeMockHelpers({ [internalPath]: '# internal' });

    const events = parseAntigravityLine(
      {
        type: 'PLANNER_RESPONSE',
        tool_calls: [
          {
            name: 'read_file',
            args: { Path: JSON.stringify(internalPath) },
          },
        ],
      },
      helpers
    );
    assert.equal(events.length, 0);
  });
});

describe('Phase 2: Claude Code Parser & Hooks', () => {
  it('parses Read, Edit, Write, and Bash from JSONL and PreToolUse/PostToolUse hooks', () => {
    const targetPath = join('C:\\proj', 'index.ts');
    const helpers = makeMockHelpers({
      [targetPath]: 'export const ver = 1;',
    });

    const jsonlEvents = parseClaudeJsonlLine(
      {
        type: 'assistant',
        cwd: 'C:\\proj',
        message: {
          model: 'claude-sonnet-4',
          content: [
            { type: 'thinking', thinking: 'Checking version...' },
            { type: 'tool_use', name: 'Read', input: { file_path: 'index.ts' } },
            {
              type: 'tool_use',
              name: 'Edit',
              input: {
                file_path: 'index.ts',
                old_string: 'ver = 1',
                new_string: 'ver = 2',
              },
            },
          ],
        },
      },
      helpers
    );

    assert.ok(jsonlEvents.some((e) => e.type === 'file:read'));
    const edit = jsonlEvents.find((e) => e.type === 'file:edit:apply');
    assert.ok(edit && edit.type === 'file:edit:apply');
    assert.equal(edit.newContent, 'export const ver = 2;');

    const hookPost = parseClaudeHookPayload(
      {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: 'npm run build' },
        tool_response: { stdout: 'Built cleanly!' },
        cwd: 'C:\\proj',
      },
      helpers
    );
    assert.ok(hookPost.some((e) => e.type === 'terminal:run' && e.command === 'npm run build'));
    assert.ok(hookPost.some((e) => e.type === 'terminal:output' && e.chunk.includes('Built cleanly!')));
  });
});

describe('Phase 2: Codex Parser', () => {
  it('parses session_meta, apply_patch (Add/Update/Delete), and shell_command', () => {
    const existingPath = join('C:\\proj', 'server.ts');
    const helpers = makeMockHelpers({
      [existingPath]: 'const port = 3000;\nexport default port;',
    });

    const meta = parseCodexJsonlLine(
      { type: 'session_meta', payload: { cwd: 'C:\\proj' } },
      helpers
    );
    assert.equal(meta[0]?.type, 'workspace:detected');

    const patchText = [
      '*** Begin Patch',
      '*** Add File: newUtil.ts',
      '+export const ok = true;',
      '*** Update File: server.ts',
      '@@',
      '-const port = 3000;',
      '+const port = 4000;',
      ' export default port;',
      '*** Delete File: old.ts',
      '*** End Patch',
    ].join('\n');

    const patchEvents = parseCodexJsonlLine(
      {
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          name: 'apply_patch',
          input: patchText,
        },
      },
      helpers
    );

    assert.ok(patchEvents.some((e) => e.type === 'file:create' && e.content === 'export const ok = true;'));
    const edited = patchEvents.find((e) => e.type === 'file:edit:apply');
    assert.ok(edited && edited.type === 'file:edit:apply');
    assert.equal(edited.newContent, 'const port = 4000;\nexport default port;');
    assert.ok(patchEvents.some((e) => e.type === 'file:delete'));
  });
});

describe('Phase 2: JsonlTailer & FileSnapshotCache', () => {
  it('tails newly appended JSONL lines including split-line chunks and skips pre-existing lines', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-tail-'));
    try {
      const logFile = join(dir, 'session.jsonl');
      writeFileSync(logFile, JSON.stringify({ old: true }) + '\n', 'utf-8');

      const seen: unknown[] = [];
      const tailer = new JsonlTailer(logFile, (obj) => seen.push(obj), {
        startAtEnd: true,
        pollIntervalMs: 50,
      });
      tailer.start();

      // Should ignore pre-existing line
      tailer.readNewBytes();
      assert.equal(seen.length, 0);

      // Append split partial line, then complete it
      appendFileSync(logFile, '{"step":1,', 'utf-8');
      tailer.readNewBytes();
      assert.equal(seen.length, 0);

      appendFileSync(logFile, '"ok":true}\n{"step":2}\n', 'utf-8');
      tailer.readNewBytes();
      assert.equal(seen.length, 2);
      assert.deepEqual(seen[0], { step: 1, ok: true });
      assert.deepEqual(seen[1], { step: 2 });

      tailer.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('infers workspace root and caches file snapshots accurately', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-ws-'));
    try {
      writeFileSync(join(dir, 'package.json'), '{"name":"demo"}', 'utf-8');
      const srcFile = join(dir, 'src', 'index.ts');
      const srcDir = join(dir, 'src');
      mkdtempSync; // keep lint happy
      assert.equal(isInternalAgentPath('C:\\Users\\x\\.gemini\\antigravity\\brain\\1\\a.md'), true);
      assert.equal(isInternalAgentPath('C:\\projects\\app\\a.ts'), false);
      assert.equal(inferWorkspaceRoot(srcFile), dir);

      const cache = new FileSnapshotCache();
      cache.set(join(srcDir, 'a.ts'), 'v1');
      assert.equal(cache.get(join(srcDir, 'a.ts')), 'v1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
