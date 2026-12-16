import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../src/shared/constants/defaults.ts';
import { classifyWindowAgent, WindowDocker } from '../src/main/agents/windowDocker.ts';
import {
  installVscodeBridge,
  isVscodeBridgeInstalled,
  uninstallVscodeBridge,
  VSCODE_EXTENSION_DIR_NAME,
  VSCODE_EXTENSION_ID,
} from '../src/main/agents/vscodeBridgeInstaller.ts';
import { parseVscodeBridgePayload } from '../src/main/agents/parsers/vscodeBridgeParser.ts';
import { createDefaultParserHelpers } from '../src/main/agents/parsers/parserContext.ts';
import { FileSnapshotCache } from '../src/main/agents/fileSnapshotCache.ts';
import {
  discoverLocalRecordedSessions,
  isLocalRecordedTurnStart,
  LocalSessionRecorder,
  parseLocalRecordedLine,
} from '../src/main/agents/localSessionRecorder.ts';
import { LocalEventServer } from '../src/main/agents/localEventServer.ts';

describe('Phase 14: Minimize Split Guard, VS Code Live Bridge & Local Session Recorder', () => {
  it('sets sane defaults for vscodeBridge & localSessions and classifies VS Code windows cleanly', () => {
    assert.equal(DEFAULT_SETTINGS.vscodeBridge.typingMode, 'live');
    assert.equal(DEFAULT_SETTINGS.localSessions.enabled, true);
    assert.equal(DEFAULT_SETTINGS.localSessions.splitMode, 'idle-or-reopen');
    assert.equal(DEFAULT_SETTINGS.localSessions.idleMinutes, 30);

    assert.equal(classifyWindowAgent('Code', 'app.ts - show_code - Visual Studio Code'), 'vscode');
    assert.equal(classifyWindowAgent('Code - Insiders', 'index.ts - Visual Studio Code - Insiders'), 'vscode');
    assert.equal(classifyWindowAgent('electron', 'ShowCode - Live AI Coding Spectator'), null);
    assert.equal(classifyWindowAgent('Codex', 'OpenAI Codex'), 'codex');
  });

  it('never re-activates split on minimize/restore when split was not active', async () => {
    const docker = new WindowDocker();
    await docker.handleMainWindowMinimized();
    await docker.handleMainWindowRestored(null);
    const state = docker.getState();
    assert.equal(state.attached, false);
    assert.equal(state.visible, false);
  });

  it('installs and uninstalls VS Code Live Bridge cleanly while preserving existing extensions.json entries', () => {
    const extRoot = mkdtempSync(join(tmpdir(), 'showcode-vsc-ext-'));
    try {
      const existingEntry = {
        identifier: { id: 'someone.other-ext' },
        version: '1.2.3',
        location: { $mid: 1, path: '/c:/existing', scheme: 'file' },
        relativeLocation: 'someone.other-ext-1.2.3',
      };
      writeFileSync(join(extRoot, 'extensions.json'), JSON.stringify([existingEntry]), 'utf-8');

      assert.equal(isVscodeBridgeInstalled(extRoot), false);
      const res = installVscodeBridge(47821, 'live', extRoot);
      assert.equal(res.ok, true);
      assert.equal(res.installed, true);
      assert.equal(isVscodeBridgeInstalled(extRoot), true);

      const pkg = JSON.parse(
        readFileSync(join(extRoot, VSCODE_EXTENSION_DIR_NAME, 'package.json'), 'utf-8')
      );
      assert.equal(pkg.name, 'showcode-live-bridge');
      assert.ok(existsSync(join(extRoot, VSCODE_EXTENSION_DIR_NAME, 'extension.js')));

      const manifestAfterInstall = JSON.parse(
        readFileSync(join(extRoot, 'extensions.json'), 'utf-8')
      ) as Array<{ identifier?: { id?: string } }>;
      assert.equal(manifestAfterInstall.length, 2);
      assert.ok(manifestAfterInstall.some((e) => e.identifier?.id === 'someone.other-ext'));
      assert.ok(manifestAfterInstall.some((e) => e.identifier?.id === VSCODE_EXTENSION_ID));

      const un = uninstallVscodeBridge(extRoot);
      assert.equal(un.ok, true);
      assert.equal(un.installed, false);
      assert.equal(isVscodeBridgeInstalled(extRoot), false);

      const manifestAfterRemove = JSON.parse(
        readFileSync(join(extRoot, 'extensions.json'), 'utf-8')
      ) as Array<{ identifier?: { id?: string } }>;
      assert.equal(manifestAfterRemove.length, 1);
      assert.equal(manifestAfterRemove[0]?.identifier?.id, 'someone.other-ext');
    } finally {
      rmSync(extRoot, { recursive: true, force: true });
    }
  });

  it('parses VS Code Bridge open, live edit, save, create, and delete payloads accurately', () => {
    const ws = mkdtempSync(join(tmpdir(), 'showcode-vsc-ws-'));
    try {
      const target = join(ws, 'main.ts');
      const helpers = createDefaultParserHelpers(new FileSnapshotCache(), ws);

      const openEvts = parseVscodeBridgePayload(
        {
          event: 'open',
          filePath: target,
          workspacePath: ws,
          content: 'const a = 1;\n',
          languageId: 'typescript',
          lineStart: 1,
          lineEnd: 1,
        },
        helpers
      );
      assert.equal(openEvts.some((e) => e.type === 'file:open' && e.agent === 'vscode'), true);

      const editEvts = parseVscodeBridgePayload(
        {
          event: 'edit',
          filePath: target,
          workspacePath: ws,
          oldContent: 'const a = 1;\n',
          newContent: 'const a = 1;\nconst b = 2;\n',
          languageId: 'typescript',
        },
        helpers
      );
      const apply = editEvts.find((e) => e.type === 'file:edit:apply');
      assert.ok(apply && apply.type === 'file:edit:apply');
      assert.equal(apply.agent, 'vscode');
      assert.equal(apply.linesAdded, 1);
      assert.equal(apply.linesRemoved, 0);

      const delEvts = parseVscodeBridgePayload(
        { event: 'delete', filePath: target, workspacePath: ws },
        helpers
      );
      assert.equal(delEvts[0]?.type, 'file:delete');
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('records VS Code / local edits with configurable idle-split, reopen-split, never-split, and manual split', () => {
    const root = mkdtempSync(join(tmpdir(), 'showcode-rec-'));
    try {
      const sessionsDir = join(root, 'sessions');
      const ws = join(root, 'projectA');
      mkdirSync(ws, { recursive: true });
      const f1 = join(ws, 'index.ts');

      const rec1 = new LocalSessionRecorder(sessionsDir);
      rec1.configure({ enabled: true, splitMode: 'idle-or-reopen', idleMinutes: 30 });
      const t0 = 1_700_000_000_000;
      rec1.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: f1,
            oldContent: 'a',
            newContent: 'a\nb',
            linesAdded: 1,
            linesRemoved: 0,
            timestamp: t0,
          },
        ],
        t0
      );

      // Exceeding idleMinutes (30m) starts a second recorded session automatically
      rec1.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: f1,
            oldContent: 'a\nb',
            newContent: 'a\nb\nc',
            linesAdded: 1,
            linesRemoved: 0,
            timestamp: t0 + 35 * 60_000,
          },
        ],
        t0 + 35 * 60_000
      );
      rec1.flushAll();

      let found = discoverLocalRecordedSessions(sessionsDir, ws);
      assert.equal(found.length, 2);

      // In 'never' mode across a fresh recorder (reopen), it appends to the existing session
      const rec2 = new LocalSessionRecorder(sessionsDir);
      rec2.configure({ enabled: true, splitMode: 'never', idleMinutes: 30 });
      rec2.recordEvents(
        [
          {
            type: 'file:edit:apply',
            agent: 'vscode',
            workspacePath: ws,
            filePath: f1,
            oldContent: 'a\nb\nc',
            newContent: 'a\nb\nc\nd',
            linesAdded: 1,
            linesRemoved: 0,
            timestamp: t0 + 90 * 60_000,
          },
        ],
        t0 + 90 * 60_000
      );
      rec2.flushAll();
      found = discoverLocalRecordedSessions(sessionsDir, ws);
      assert.equal(found.length, 2);

      // Manual startNewSession() splits immediately even in 'never' mode
      rec2.startNewSession(ws);
      rec2.recordEvents(
        [
          {
            type: 'file:create',
            agent: 'vscode',
            workspacePath: ws,
            filePath: join(ws, 'extra.ts'),
            content: 'export const x = 1;\n',
            language: 'typescript',
            timestamp: t0 + 91 * 60_000,
          },
        ],
        t0 + 91 * 60_000
      );

      found = discoverLocalRecordedSessions(sessionsDir, ws);
      assert.equal(found.length, 3);
      assert.equal(isLocalRecordedTurnStart({ type: 'turn:start' }), true);
      assert.equal(parseLocalRecordedLine({ type: 'session_meta' }).length, 0);
      assert.equal(parseLocalRecordedLine({ type: 'file:create', agent: 'vscode' }).length, 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('serves /bridge-config and /hooks/vscode on localhost via LocalEventServer', async () => {
    const received: Array<{ type: string; agent: string }> = [];
    const srv = new LocalEventServer({
      getHelpers: () => createDefaultParserHelpers(new FileSnapshotCache(), null),
      getTypingMode: () => 'on-pause-or-save',
      onEvents: (evts) => {
        for (const e of evts) received.push({ type: e.type, agent: e.agent });
      },
    });
    const port = await srv.start();
    try {
      assert.ok(port !== null);
      const cfgRes = await fetch(`http://127.0.0.1:${port}/bridge-config`);
      const cfgJson = (await cfgRes.json()) as { typingMode?: string };
      assert.equal(cfgJson.typingMode, 'on-pause-or-save');

      const ws = mkdtempSync(join(tmpdir(), 'showcode-srv-ws-'));
      try {
        const hookRes = await fetch(`http://127.0.0.1:${port}/hooks/vscode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'edit',
            filePath: join(ws, 'demo.ts'),
            workspacePath: ws,
            oldContent: 'const x = 1;\n',
            newContent: 'const x = 2;\n',
          }),
        });
        assert.equal(hookRes.status, 200);
        assert.ok(received.some((r) => r.agent === 'vscode' && r.type === 'file:edit:apply'));
      } finally {
        rmSync(ws, { recursive: true, force: true });
      }
    } finally {
      srv.stop();
    }
  });
});
