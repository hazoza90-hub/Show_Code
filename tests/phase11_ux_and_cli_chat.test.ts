import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { extractSessionChatTranscriptFromFile } from '../src/main/agents/jsonlTailer.ts';
import {
  buildCliChatInvocation,
  parseAgyModelsOutput,
  parseClaudeAuthStatusJson,
  parseClaudeStreamJsonLine,
} from '../src/main/agents/cliChatRunner.ts';
import {
  checkCliTools,
  ConPtyManager,
  selectWindowsExecutable,
} from '../src/main/agents/conptyManager.ts';
import {
  buildExternalInstallerEncodedCommand,
  cliInstaller,
  prepareInAppInstallCommand,
  stripAnsiCodes,
} from '../src/main/agents/cliInstaller.ts';
import { computeAdaptiveGridCols } from '../src/renderer/src/lib/gridSlots.ts';
import { groupEventsByTurn } from '../src/renderer/src/lib/turnGrouping.ts';

describe('Phase 11: UX Polish, Adaptive Grid, CLI Auth, Resume Transcript & Turn Grouping', () => {
  it('computeAdaptiveGridCols prevents cramped headers inside narrow containers', () => {
    // 480px middle container: auto allows only 1 col (< 600px) so panes stay readable
    assert.equal(computeAdaptiveGridCols(4, 'auto', 480), 1);
    // 700px middle container: auto allows 2 cols
    assert.equal(computeAdaptiveGridCols(4, 'auto', 700), 2);
    // Explicit 4 columns capped smoothly on 500px width
    assert.equal(computeAdaptiveGridCols(4, 4, 500), 2);
    // Wide 1400px width preserves 4 columns
    assert.equal(computeAdaptiveGridCols(6, 4, 1400), 4);
  });

  it('parseClaudeAuthStatusJson parses loggedIn, authMethod, and invalid payloads safely', () => {
    const loggedOut = parseClaudeAuthStatusJson(
      '{\n  "loggedIn": false,\n  "authMethod": "none"\n}\n'
    );
    assert.deepEqual(loggedOut, {
      loggedIn: false,
      authMethod: 'none',
      email: undefined,
    });

    const loggedIn = parseClaudeAuthStatusJson(
      '{"loggedIn": true, "authMethod": "oauth", "email": "dev@example.com"}'
    );
    assert.deepEqual(loggedIn, {
      loggedIn: true,
      authMethod: 'oauth',
      email: 'dev@example.com',
    });

    assert.equal(parseClaudeAuthStatusJson('not json output'), null);
  });

  it('extractSessionChatTranscriptFromFile recovers chat history & resume IDs for Antigravity, Claude Code, and Codex', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-transcript-'));
    try {
      const claudeFile = join(root, 'uuid-claude-123.jsonl');
      writeFileSync(
        claudeFile,
        [
          JSON.stringify({
            type: 'user',
            sessionId: 'sess-claude-abc',
            message: { role: 'user', content: 'Fix login bug' },
            timestamp: 1000,
          }),
          JSON.stringify({
            type: 'assistant',
            message: {
              content: [
                { type: 'thinking', thinking: 'Checking auth handler' },
                { type: 'tool_use', name: 'Read', input: { file_path: 'src/auth.ts' } },
                { type: 'text', text: 'Updated auth handler safely.' },
              ],
            },
            timestamp: 2000,
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      const claudeTranscript = extractSessionChatTranscriptFromFile(
        claudeFile,
        'claude-code',
        'claude:uuid-claude-123',
        'Fix login bug',
        'c:/repo'
      );
      assert.equal(claudeTranscript.agent, 'claude');
      assert.equal(claudeTranscript.cliResumeId, 'sess-claude-abc');
      assert.equal(claudeTranscript.messages.length, 2);
      assert.equal(claudeTranscript.messages[1].thinking, 'Checking auth handler');
      assert.deepEqual(claudeTranscript.messages[1].tools, ['Read: auth.ts']);

      const codexFile = join(root, 'rollout-2026-00000000-1111-2222-3333-444444444444.jsonl');
      writeFileSync(
        codexFile,
        [
          JSON.stringify({
            type: 'session_meta',
            payload: { id: 'codex-thread-xyz', cwd: 'c:/repo' },
          }),
          JSON.stringify({
            type: 'event_msg',
            payload: { type: 'user_message', message: 'Add tests' },
            timestamp: 3000,
          }),
          JSON.stringify({
            type: 'event_msg',
            payload: { type: 'agent_message', message: 'Added unit tests.' },
            timestamp: 4000,
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      const codexTranscript = extractSessionChatTranscriptFromFile(
        codexFile,
        'codex',
        'codex:1',
        'Add tests',
        'c:/repo'
      );
      assert.equal(codexTranscript.agent, 'codex');
      assert.equal(codexTranscript.cliResumeId, 'codex-thread-xyz');
      assert.equal(codexTranscript.messages.length, 2);

      const agyFile = join(root, 'agy-session-uuid.jsonl');
      writeFileSync(
        agyFile,
        [
          JSON.stringify({
            type: 'USER_INPUT',
            content: '<USER_REQUEST>Refactor grid</USER_REQUEST><ADDITIONAL_METADATA>ignore',
          }),
          JSON.stringify({
            type: 'PLANNER_RESPONSE',
            response: 'Refactored grid cleanly.',
            thinking: 'Analyzing columns',
            tool_calls: [{ name: 'edit_file' }],
          }),
        ].join('\n') + '\n',
        'utf-8'
      );

      const agyTranscript = extractSessionChatTranscriptFromFile(
        agyFile,
        'antigravity',
        'antigravity:agy-session-uuid',
        'Refactor grid',
        'c:/repo'
      );
      assert.equal(agyTranscript.agent, 'agy');
      assert.equal(agyTranscript.cliResumeId, 'agy-session-uuid');
      assert.equal(agyTranscript.messages[0].text, 'Refactor grid');
      assert.equal(agyTranscript.messages[1].text, 'Refactored grid cleanly.');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('groupEventsByTurn clusters sequential events under their request boundaries', () => {
    const events: ShowCodeEvent[] = [
      {
        id: 'e1',
        timestamp: 100,
        agent: 'antigravity',
        type: 'turn:start',
        promptSummary: 'First prompt',
      },
      {
        id: 'e2',
        timestamp: 200,
        agent: 'antigravity',
        type: 'file:read',
        filePath: 'a.ts',
        lineStart: 1,
        lineEnd: 20,
      },
      {
        id: 'e3',
        timestamp: 300,
        agent: 'antigravity',
        type: 'turn:start',
        promptSummary: 'Second prompt',
      },
      {
        id: 'e4',
        timestamp: 400,
        agent: 'antigravity',
        type: 'file:create',
        filePath: 'b.ts',
        content: 'export {}',
        language: 'typescript',
      },
    ];

    const grouped = groupEventsByTurn(events);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0].turnIndex, 1);
    assert.equal(grouped[0].promptSummary, 'First prompt');
    assert.equal(grouped[0].events.length, 2);
    assert.equal(grouped[1].turnIndex, 2);
    assert.equal(grouped[1].promptSummary, 'Second prompt');
    assert.equal(grouped[1].events.length, 2);
  });

  it('checkCliTools exposes one-click installCommand for claude, codex, and agy', async () => {
    const tools = await checkCliTools();
    const byId = new Map(tools.map((t) => [t.id, t]));
    assert.ok(byId.get('claude')?.installCommand);
    assert.ok(byId.get('codex')?.installCommand);
    const agyCmd = byId.get('agy')?.installCommand ?? '';
    assert.ok(agyCmd.length > 0);
    if (process.platform === 'win32') {
      assert.ok(agyCmd.includes('antigravity.google/cli/install.ps1'));
    }
  });

  it('ConPtyManager initialCommand streams stdout and exits cleanly so installers trigger onCommandFinished', async () => {
    const mgr = new ConPtyManager();
    const sid = `test_init_${Date.now()}`;
    let output = '';
    let exitCode: number | null = null;

    const unsubData = mgr.onData((id, data) => {
      if (id === sid) output += data;
    });

    const exited = new Promise<number>((resolve) => {
      const timer = setTimeout(() => {
        mgr.kill(sid);
        resolve(-999);
      }, 8000);
      const unsubExit = mgr.onExit((id, code) => {
        if (id === sid) {
          clearTimeout(timer);
          unsubExit();
          exitCode = code;
          resolve(code);
        }
      });
    });

    await mgr.startSession({
      sessionId: sid,
      agent: 'shell',
      cols: 80,
      rows: 24,
      initialCommand: 'Write-Output SHOWCODE_CONPTY_OK',
    });

    const code = await exited;
    unsubData();
    mgr.killAll();

    assert.equal(code, 0);
    assert.equal(exitCode, 0);
    assert.ok(output.includes('SHOWCODE_CONPTY_OK'));
  });

  it('cliInstaller helpers format commands, strip ANSI, and stream live output cleanly', async () => {
    assert.equal(stripAnsiCodes('\x1b[32mInstalled\x1b[0m\x1b]0;npm\x07'), 'Installed');
    assert.equal(
      prepareInAppInstallCommand('npm install -g @openai/codex'),
      'npm install -g @openai/codex --loglevel=info'
    );
    assert.equal(
      prepareInAppInstallCommand('npm install -g @openai/codex --loglevel=verbose'),
      'npm install -g @openai/codex --loglevel=verbose'
    );
    assert.equal(
      prepareInAppInstallCommand('irm https://antigravity.google/cli/install.ps1 | iex'),
      'irm https://antigravity.google/cli/install.ps1 | iex'
    );

    const b64 = buildExternalInstallerEncodedCommand(
      'agy',
      'irm https://antigravity.google/cli/install.ps1 | iex'
    );
    const decoded = Buffer.from(b64, 'base64').toString('utf16le');
    assert.ok(decoded.includes('irm https://antigravity.google/cli/install.ps1 | iex'));

    let streamed = '';
    const donePromise = new Promise<number | undefined>((resolve) => {
      const timer = setTimeout(() => {
        cliInstaller.cancelInstall('codex', false);
        resolve(-999);
      }, 8000);
      const unsub = cliInstaller.onEvent((evt) => {
        if (evt.agent !== 'codex') return;
        if (evt.kind === 'stdout' && evt.text) streamed += evt.text;
        if (evt.kind === 'done') {
          clearTimeout(timer);
          unsub();
          resolve(evt.exitCode);
        }
      });
    });

    cliInstaller.startInstall('codex', 'Write-Output SHOWCODE_INSTALLER_STREAM_OK');
    const code = await donePromise;
    assert.equal(code, 0);
    assert.ok(streamed.includes('SHOWCODE_INSTALLER_STREAM_OK'));
  });

  it('selectWindowsExecutable prefers runnable Windows extensions over extensionless shims', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-winbin-'));
    try {
      const shim = join(root, 'codex');
      const cmd = join(root, 'codex.cmd');
      writeFileSync(shim, '#!/bin/sh\n', 'utf-8');
      writeFileSync(cmd, '@echo off\r\n', 'utf-8');

      const chosen = selectWindowsExecutable([shim, cmd]);
      if (process.platform === 'win32') {
        assert.equal(chosen, cmd);
      } else {
        assert.ok(chosen);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('parseAgyModelsOutput and parseClaudeStreamJsonLine extract models and conversation IDs cleanly', () => {
    const models = parseAgyModelsOutput(
      'Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\nclaude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)\n'
    );
    assert.deepEqual(models, [
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
    ]);

    const parsed = parseClaudeStreamJsonLine(
      JSON.stringify({
        type: 'assistant',
        conversation_id: 'conv-agy-123',
        message: {
          model: 'gemini-4-neon-high',
          content: [{ type: 'text', text: 'Ready' }],
        },
      })
    );
    assert.equal(parsed.sessionId, 'conv-agy-123');
    assert.equal(parsed.model, 'gemini-4-neon-high');
    assert.deepEqual(parsed.events, [{ kind: 'text', text: 'Ready' }]);

    const codexThreadEvt = parseClaudeStreamJsonLine(
      JSON.stringify({ type: 'thread.started', thread_id: 'thr_123' })
    );
    assert.equal(codexThreadEvt.sessionId, 'thr_123');
  });

  it('buildCliChatInvocation passes prompts via stdin for codex and .cmd wrappers cleanly', () => {
    const prompt = 'سلام عليكم انت اي نسخة';
    const newCodex = buildCliChatInvocation(
      { requestId: 'r1', agent: 'codex', prompt, mode: 'plan', model: 'o3' },
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd'
    );
    assert.equal(newCodex.stdinPrompt, prompt);
    assert.ok(!newCodex.args.some((a) => a.includes('سلام')));
    assert.deepEqual(newCodex.args, [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--model',
      'o3',
      '--sandbox',
      'read-only',
      '-',
    ]);

    const resumeCodex = buildCliChatInvocation(
      { requestId: 'r2', agent: 'codex', prompt, sessionId: 'thr_123', mode: 'auto' },
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd'
    );
    assert.equal(resumeCodex.stdinPrompt, prompt);
    assert.deepEqual(resumeCodex.args, [
      'exec',
      'resume',
      '--json',
      '--skip-git-repo-check',
      '-c',
      'approval_policy="never"',
      'thr_123',
      '-',
    ]);

    const claudeCmd = buildCliChatInvocation(
      { requestId: 'r3', agent: 'claude', prompt },
      'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd'
    );
    if (process.platform === 'win32') {
      assert.equal(claudeCmd.stdinPrompt, prompt);
      assert.ok(!claudeCmd.args.some((a) => a.includes('سلام')));
    }
  });
});
