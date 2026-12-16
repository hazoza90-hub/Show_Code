import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import {
  IPC_CHANNELS,
  type CliAgentId,
  type CliChatSendRequest,
  type DockSplitRequest,
  type PtyStartRequest,
  type SessionLoadMode,
} from '../../shared/types/ipc';
import type { AgentKind } from '../../shared/types/events';
import type { AppSettings } from '../../shared/types/settings';
import { installClaudeHooks, uninstallClaudeHooks } from '../agents/claudeHookInstaller';
import { installVscodeBridge, uninstallVscodeBridge } from '../agents/vscodeBridgeInstaller';
import { cliChatRunner } from '../agents/cliChatRunner';
import { cliInstaller } from '../agents/cliInstaller';
import { checkCliTools, conPtyManager } from '../agents/conptyManager';
import { windowDocker } from '../agents/windowDocker';
import {
  guessLanguageFromPath,
  safeReadTextFile,
} from '../agents/fileSnapshotCache';
import { getGitNumstatForWorkspace } from '../agents/gitDiffStats';
import { orchestrator } from '../agents/orchestrator';
import { analyzeWorkspaceProject } from '../agents/projectAnalyzer';
import {
  auditFileCodeGuard,
  auditWorkspaceCodeGuard,
  initProjectRulesFile,
} from '../agents/codeGuardAnalyzer';
import { inspectFileXray } from '../agents/codeXrayAnalyzer';
import { eventBus } from '../bus/eventBus';
import { settingsStore } from '../store/settingsStore';

function activateWorkspace(folderPath: string, agentHint?: AgentKind): string {
  const current = settingsStore.get();
  const deduped = [
    folderPath,
    ...current.recentProjects.filter((p) => p !== folderPath),
  ].slice(0, 8);
  settingsStore.update({ recentProjects: deduped });
  orchestrator.selectWorkspace(folderPath, agentHint, {
    autoLoadSession: !agentHint,
    clearPin: true,
  });
  return folderPath;
}

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    getMainWindow()?.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE, () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => {
    getMainWindow()?.close();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, () => {
    return getMainWindow()?.isMaximized() ?? false;
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => {
    return settingsStore.get();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (_event, patch: Partial<AppSettings>) => {
    const updated = settingsStore.update(patch);
    if (
      patch.connectionMode !== undefined ||
      patch.manualAgent !== undefined ||
      patch.fsFilterMode !== undefined ||
      patch.vscodeBridge !== undefined ||
      patch.localSessions !== undefined ||
      patch.sessionIsolationMode !== undefined
    ) {
      await orchestrator.applySettings(updated);
    }
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK_FOLDER, async () => {
    const win = getMainWindow();
    const result = win
      ? await dialog.showOpenDialog(win, {
          properties: ['openDirectory'],
          title: 'Select Project Workspace',
        })
      : await dialog.showOpenDialog({
          properties: ['openDirectory'],
          title: 'Select Project Workspace',
        });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return activateWorkspace(result.filePaths[0]);
  });

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_SELECT,
    (_event, folderPath: string, agentHint?: AgentKind) => {
      if (!folderPath) return null;
      return activateWorkspace(folderPath, agentHint);
    }
  );

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_GIT_STATS, async (_event, workspacePath: string) => {
    if (!workspacePath) return null;
    return await getGitNumstatForWorkspace(workspacePath);
  });

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_ANALYZE, (_event, workspacePath: string) => {
    if (!workspacePath) return null;
    return analyzeWorkspaceProject(workspacePath);
  });

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_INSPECT_XRAY,
    (_event, workspacePath: string | null, filePath: string, content: string) => {
      if (!filePath) return null;
      return inspectFileXray(workspacePath, filePath, content ?? '');
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CODE_GUARD_AUDIT_WORKSPACE,
    (_event, workspacePath: string) => {
      if (!workspacePath) return null;
      return auditWorkspaceCodeGuard(workspacePath, settingsStore.get().codeGuard);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CODE_GUARD_AUDIT_FILE,
    (_event, workspacePath: string | null, filePath: string, content: string) => {
      if (!filePath) return [];
      return auditFileCodeGuard(
        workspacePath,
        filePath,
        content ?? '',
        settingsStore.get().codeGuard
      );
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CODE_GUARD_INIT_PROJECT_RULES,
    (_event, workspacePath: string) => {
      if (!workspacePath) {
        return {
          ok: false,
          filePath: '',
          created: false,
          message: 'No project folder selected.',
        };
      }
      return initProjectRulesFile(workspacePath, settingsStore.get().codeGuard);
    }
  );

  ipcMain.handle(IPC_CHANNELS.FILE_REVEAL, (_event, filePath: string) => {
    if (!filePath) return;
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.FILE_READ_FOR_VIEW, (_event, filePath: string) => {
    if (!filePath) return null;
    const content = safeReadTextFile(filePath);
    if (content === null) return null;
    return {
      filePath,
      content,
      language: guessLanguageFromPath(filePath),
    };
  });

  ipcMain.handle(IPC_CHANNELS.SESSIONS_LIST, () => {
    return orchestrator.getSessions();
  });

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_LIST_FOR_WORKSPACE,
    (_event, workspacePath: string) => {
      return orchestrator.listWorkspaceSessions(workspacePath);
    }
  );

  ipcMain.handle(IPC_CHANNELS.SESSIONS_LIST_TURNS, (_event, sessionId: string) => {
    return orchestrator.listSessionTurns(sessionId);
  });

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_GET_TURN_EVENTS,
    (_event, sessionId: string, turnIndex: number) => {
      return orchestrator.getSessionTurnEvents(sessionId, turnIndex);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_READ_CHAT_TRANSCRIPT,
    (_event, sessionId: string) => {
      return orchestrator.readSessionChatTranscript(sessionId);
    }
  );

  ipcMain.handle(IPC_CHANNELS.SESSIONS_SELECT, (_event, sessionId: string | null) => {
    orchestrator.selectSession(sessionId);
  });

  ipcMain.handle(
    IPC_CHANNELS.SESSIONS_LOAD_HISTORY,
    (
      _event,
      sessionId: string,
      mode: SessionLoadMode = 'last-3-turns',
      replayAnimated = false,
      turnIndex?: number
    ) => {
      return orchestrator.loadSessionHistory(sessionId, mode, replayAnimated, turnIndex);
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADAPTERS_GET_STATUS, () => {
    return orchestrator.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.HOOKS_INSTALL_CLAUDE, () => {
    const status = orchestrator.getStatus();
    const res = installClaudeHooks(status.localServerPort ?? 47821);
    orchestrator.refreshHookStatus();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.HOOKS_UNINSTALL_CLAUDE, () => {
    const res = uninstallClaudeHooks();
    orchestrator.refreshHookStatus();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.VSCODE_BRIDGE_INSTALL, () => {
    const status = orchestrator.getStatus();
    const res = installVscodeBridge(
      status.localServerPort ?? 47821,
      settingsStore.get().vscodeBridge?.typingMode ?? 'live'
    );
    orchestrator.refreshVscodeBridgeStatus();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.VSCODE_BRIDGE_UNINSTALL, () => {
    const res = uninstallVscodeBridge();
    orchestrator.refreshVscodeBridgeStatus();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_SESSION_START_NEW, (_event, workspacePath?: string | null) => {
    const sessionId = orchestrator.startNewLocalSession(workspacePath);
    return { ok: true, sessionId };
  });

  ipcMain.handle(IPC_CHANNELS.DEMO_TRIGGER, () => {
    eventBus.runDemoSequence();
  });

  ipcMain.handle(IPC_CHANNELS.AGENT_CLI_CHECK, async (_event, forceRefresh?: boolean) => {
    return await checkCliTools(Boolean(forceRefresh));
  });

  ipcMain.handle(IPC_CHANNELS.AGENT_PTY_START, async (_event, req: PtyStartRequest) => {
    await conPtyManager.startSession(req);
  });

  ipcMain.on(IPC_CHANNELS.AGENT_PTY_WRITE, (_event, sessionId: string, data: string) => {
    conPtyManager.write(sessionId, data);
  });

  ipcMain.on(
    IPC_CHANNELS.AGENT_PTY_RESIZE,
    (_event, sessionId: string, cols: number, rows: number) => {
      conPtyManager.resize(sessionId, cols, rows);
    }
  );

  ipcMain.handle(IPC_CHANNELS.AGENT_PTY_KILL, (_event, sessionId: string) => {
    conPtyManager.kill(sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.CLI_CHAT_SEND, (_event, req: CliChatSendRequest) => {
    void cliChatRunner.send(req);
  });

  ipcMain.handle(IPC_CHANNELS.CLI_CHAT_CANCEL, (_event, requestId: string) => {
    cliChatRunner.cancel(requestId);
  });

  ipcMain.handle(IPC_CHANNELS.CLI_CHAT_AUTH_STATUS, async (_event, agent: CliAgentId) => {
    return await cliChatRunner.checkAuthStatus(agent);
  });

  ipcMain.handle(IPC_CHANNELS.CLI_CHAT_LOGIN, async (_event, agent: CliAgentId) => {
    return await cliChatRunner.loginAgent(agent);
  });

  ipcMain.handle(
    IPC_CHANNELS.CLI_CHAT_LIST_MODELS,
    async (_event, agent: CliAgentId) => {
      return await cliChatRunner.listModels(agent);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CLI_INSTALL_START,
    (_event, agent: CliAgentId, command: string) => {
      cliInstaller.startInstall(agent, command);
    }
  );

  ipcMain.handle(IPC_CHANNELS.CLI_INSTALL_CANCEL, (_event, agent: CliAgentId) => {
    cliInstaller.cancelInstall(agent);
  });

  ipcMain.handle(
    IPC_CHANNELS.CLI_INSTALL_OPEN_EXTERNAL,
    (_event, agent: CliAgentId, command: string) => {
      cliInstaller.openExternalInstall(agent, command);
    }
  );

  ipcMain.handle(IPC_CHANNELS.APP_RELAUNCH, () => {
    // Strip stale electron-vite dev server URL so relaunch falls back to built HTML if dev server exits
    delete process.env['ELECTRON_RENDERER_URL'];
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle(IPC_CHANNELS.DOCK_LIST_WINDOWS, async () => {
    return await windowDocker.listWindows();
  });

  ipcMain.handle(
    IPC_CHANNELS.DOCK_ATTACH,
    async (_event, req: DockSplitRequest) => {
      return await windowDocker.attach(req, getMainWindow());
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DOCK_UPDATE_LAYOUT,
    async (_event, side: 'left' | 'right', ratioPercent: number) => {
      return await windowDocker.updateLayout(side, ratioPercent, getMainWindow());
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.DOCK_LIVE_RESIZE,
    async (_event, ratioPercent: number) => {
      await windowDocker.setLiveRatio(ratioPercent, getMainWindow());
    }
  );

  ipcMain.handle(IPC_CHANNELS.DOCK_GET_STATE, () => {
    return windowDocker.getState();
  });

  ipcMain.handle(IPC_CHANNELS.DOCK_SET_VISIBLE, async (_event, visible: boolean) => {
    return await windowDocker.setVisible(visible, getMainWindow());
  });

  ipcMain.handle(IPC_CHANNELS.DOCK_DETACH, async () => {
    return await windowDocker.detach(getMainWindow());
  });

  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, async (_event, url: string) => {
    if (typeof url === 'string' && url.startsWith('https://')) {
      await shell.openExternal(url);
    }
  });
}
