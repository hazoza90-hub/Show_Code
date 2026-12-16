import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import type { ShowCodeEvent } from '../src/shared/types/events.ts';
import { eventBus } from '../src/main/bus/eventBus.ts';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import { parseVscodeBridgePayload } from '../src/main/agents/parsers/vscodeBridgeParser.ts';
import {
  discoverLocalRecordedSessions,
  LocalSessionRecorder,
} from '../src/main/agents/localSessionRecorder.ts';
import { AgentOrchestrator } from '../src/main/agents/orchestrator.ts';

describe('Phase 15: Strict Isolation, Activity Switch Prompt & Instant VS Code Mirroring', () => {
  it('emits clean single file:edit:apply on live VS Code edit and avoids spurious edit on unchanged save', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-vsc-edit-'));
    try {
      const target = join(ws, 'script.py');
      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);

      const editEvts = parseVscodeBridgePayload(
        {
          event: 'edit',
          filePath: target,
          workspacePath: ws,
          oldContent: 'def scholars_analysis():\n',
          newContent: 'def scholars_analysis_differences():\n',
          languageId: 'python',
        },
        helpers
      );

      assert.equal(editEvts.length, 1);
      assert.equal(editEvts[0]?.type, 'file:edit:apply');
      assert.equal(editEvts[0]?.agent, 'vscode');

      const saveSameEvts = parseVscodeBridgePayload(
        {
          event: 'save',
          filePath: target,
          workspacePath: ws,
          newContent: 'def scholars_analysis_differences():\n',
          languageId: 'python',
        },
        helpers
      );

      assert.equal(saveSameEvts.length, 1);
      assert.equal(saveSameEvts[0]?.type, 'agent:status');
      assert.match(
        saveSameEvts[0]?.type === 'agent:status' ? saveSameEvts[0].message : '',
        /Saved script\.py/
      );
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('coalesces rapid VS Code edits within 1s window and flushes cleanly on save or flushAll', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-coalesce-'));
    try {
      const sessionsDir = join(root, 'sessions');
      const ws = join(root, 'Mini Recommendation System');
      mkdirSync(ws, { recursive: true });
      const pyFile = join(ws, 'fatawa_recommindation.py');

      const rec = new LocalSessionRecorder(sessionsDir, { coalesceMs: 1000 });
      const t0 = 1_750_000_000_000;

      rec.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: pyFile,
            oldContent: 'v0',
            newContent: 'v1',
            linesAdded: 1,
            linesRemoved: 1,
            timestamp: t0,
          },
        ],
        t0
      );
      rec.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: pyFile,
            oldContent: 'v1',
            newContent: 'v2_final',
            linesAdded: 1,
            linesRemoved: 1,
            timestamp: t0 + 250,
          },
        ],
        t0 + 250
      );

      // Nothing flushed yet before save/flushAll
      assert.equal(discoverLocalRecordedSessions(sessionsDir, ws).length, 0);

      // Save triggers immediate flush preserving first oldContent ('v0') and final newContent ('v2_final')
      rec.recordEvents(
        [
          {
            type: 'agent:status',
            agent: 'vscode',
            workspacePath: ws,
            status: 'editing',
            message: 'Saved fatawa_recommindation.py',
            timestamp: t0 + 400,
          },
        ],
        t0 + 400
      );

      const sessions = discoverLocalRecordedSessions(sessionsDir, ws);
      assert.equal(sessions.length, 1);
      const lines = readFileSync(sessions[0]!.sessionFilePath, 'utf-8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      const editLines = lines.filter((l) => l.type === 'file:edit:apply');
      assert.equal(editLines.length, 1);
      assert.equal(editLines[0]?.oldContent, 'v0');
      assert.equal(editLines[0]?.newContent, 'v2_final');

      // Also verify explicit flushAll flushes trailing rapid edits
      rec.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: pyFile,
            oldContent: 'v2_final',
            newContent: 'v3_flushed',
            linesAdded: 1,
            linesRemoved: 1,
            timestamp: t0 + 800,
          },
        ],
        t0 + 800
      );
      rec.flushAll();
      const linesAfterFlush = readFileSync(sessions[0]!.sessionFilePath, 'utf-8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      const editLinesAfter = linesAfterFlush.filter((l) => l.type === 'file:edit:apply');
      assert.equal(editLinesAfter.length, 2);
      assert.equal(editLinesAfter[1]?.newContent, 'v3_flushed');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('strictly isolates cross-project and optional same-project agent events and emits switch banner prompt', async () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-iso-'));
    const captured: ShowCodeEvent[] = [];
    const onBusEvent = (evt: ShowCodeEvent) => {
      captured.push(evt);
    };
    eventBus.on('event', onBusEvent);
    const orch = new AgentOrchestrator({
      localSessionsRoot: join(root, 'sessions'),
      localCoalesceMs: 0,
    });

    try {
      // Plain folder without .git or package.json (like Mini Recommendation System)
      const wsMini = join(root, 'Mini Recommendation System');
      const wsShowCode = join(root, 'show_code');
      mkdirSync(wsMini, { recursive: true });
      mkdirSync(join(wsShowCode, '.git'), { recursive: true });
      const miniPy = join(wsMini, 'fatawa_recommindation.py');
      const showStore = join(wsShowCode, 'useAppStore.ts');
      writeFileSync(miniPy, 'def stale_disk():\n  pass\n', 'utf-8');
      writeFileSync(showStore, 'export const v = 1;\n', 'utf-8');

      orch.configureSettingsForTest({
        ...DEFAULT_SETTINGS,
        connectionMode: 'auto',
        sessionIsolationMode: 'by-project',
      });

      // User starts live VS Code session on Mini Recommendation System
      orch.ingestEvents(
        [
          {
            type: 'workspace:detected',
            agent: 'vscode',
            workspacePath: wsMini,
          },
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: wsMini,
            filePath: miniPy,
            oldContent: 'def stale_disk():\n  pass\n',
            newContent: 'def unsaved_live_typing():\n  pass\n',
            linesAdded: 1,
            linesRemoved: 1,
          },
        ],
        'local-api'
      );

      // Wait >220ms to prove scheduleDiskReconcile does NOT revert unsaved VS Code typing
      await new Promise((r) => setTimeout(r, 230));
      const revertEvents = captured.filter(
        (e) =>
          e.type === 'file:edit:apply' &&
          e.agent === 'vscode' &&
          e.newContent.includes('stale_disk')
      );
      assert.equal(revertEvents.length, 0);
      assert.equal(orch.getActiveWorkspaceState().activeWorkspace, wsMini);

      captured.length = 0;

      // Antigravity works in show_code (different project): read, open, status, terminal MUST ALL be blocked
      orch.ingestEvents(
        [
          {
            type: 'agent:status',
            agent: 'antigravity',
            workspacePath: wsShowCode,
            status: 'reading',
            message: 'Reading useAppStore.ts',
          },
          {
            type: 'file:read',
            agent: 'antigravity',
            workspacePath: wsShowCode,
            filePath: showStore,
            content: 'export const v = 1;\n',
            language: 'typescript',
            lineStart: 1,
            lineEnd: 1,
          },
          {
            type: 'terminal:output',
            agent: 'antigravity',
            sessionId: 'ag-term',
            chunk: 'npm test',
            stream: 'stdout',
          },
        ],
        'antigravity'
      );

      assert.equal(orch.getActiveWorkspaceState().activeWorkspace, wsMini);
      assert.equal(
        captured.some((e) => e.agent === 'antigravity' && e.type !== 'workspace:activity-prompt'),
        false
      );
      const prompts = captured.filter((e) => e.type === 'workspace:activity-prompt');
      assert.equal(prompts.length, 1);
      if (prompts[0]?.type === 'workspace:activity-prompt') {
        assert.equal(prompts[0].targetWorkspacePath, wsShowCode);
        assert.equal(prompts[0].targetAgent, 'antigravity');
      }

      // Now test by-project (allowed) vs by-project-and-agent (blocked + prompt) on SAME project
      captured.length = 0;
      orch.ingestEvents(
        [
          {
            type: 'agent:status',
            agent: 'claude-code',
            workspacePath: wsMini,
            status: 'thinking',
            message: 'Reviewing Mini Recommendation System',
          },
        ],
        'local-api'
      );
      assert.equal(
        captured.some((e) => e.type === 'agent:status' && e.agent === 'claude-code'),
        true
      );

      // Enable strict by-project-and-agent isolation
      captured.length = 0;
      orch.configureSettingsForTest({
        ...DEFAULT_SETTINGS,
        connectionMode: 'auto',
        sessionIsolationMode: 'by-project-and-agent',
      });
      orch.ingestEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'codex',
            workspacePath: wsMini,
            filePath: miniPy,
            oldContent: 'a',
            newContent: 'b',
            linesAdded: 1,
            linesRemoved: 1,
          },
        ],
        'codex'
      );

      assert.equal(
        captured.some((e) => e.type === 'file:edit:apply' && e.agent === 'codex'),
        false
      );
      const sameWsPrompts = captured.filter((e) => e.type === 'workspace:activity-prompt');
      assert.equal(sameWsPrompts.length, 1);
      if (sameWsPrompts[0]?.type === 'workspace:activity-prompt') {
        assert.equal(sameWsPrompts[0].targetWorkspacePath, wsMini);
        assert.equal(sameWsPrompts[0].targetAgent, 'codex');
      }

      // Switching via Switch Now (agentHint + clearPin) moves cleanly and unblocks antigravity
      captured.length = 0;
      orch.selectWorkspace(wsShowCode, 'antigravity', {
        skipSeed: true,
        autoLoadSession: false,
        clearPin: true,
      });
      assert.equal(orch.getActiveWorkspaceState().activeWorkspace, wsShowCode);
      assert.equal(orch.getActiveWorkspaceState().activeAgent, 'antigravity');

      orch.ingestEvents(
        [
          {
            type: 'file:open',
            agent: 'antigravity',
            workspacePath: wsShowCode,
            filePath: showStore,
            content: 'export const v = 1;\n',
            language: 'typescript',
            mode: 'read',
          },
        ],
        'antigravity'
      );
      assert.equal(
        captured.some((e) => e.type === 'file:open' && e.agent === 'antigravity'),
        true
      );
    } finally {
      eventBus.off('event', onBusEvent);
      orch.stopAll();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
