import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type AdapterRuntimeStatus,
  type BackgroundOpenProjectPayload,
  type CliAgentId,
  type CliChatSendRequest,
  type CliChatStreamEvent,
  type CliInstallStreamEvent,
  type CodeGuardIssue,
  type CodeGuardReport,
  type DeepCheckInstallStreamEvent,
  type DeepCheckToolId,
  type DiscoveredSession,
  type DockSplitRequest,
  type PtyDataPayload,
  type PtyExitPayload,
  type PtyStartRequest,
  type SessionLoadMode,
  type SessionLoadResult,
  type ShowCodeAPI,
} from '../shared/types/ipc';
import type { AgentKind, ShowCodeEvent } from '../shared/types/events';
import type { AppSettings } from '../shared/types/settings';

const api: ShowCodeAPI = {
  minimizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
  maximizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
  closeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
  isWindowMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
  onMaximizedChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, isMaximized: boolean) => {
      callback(isMaximized);
    };
    ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, handler);
    };
  },
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  pickWorkspaceFolder: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_FOLDER),
  selectWorkspace: (folderPath: string, agentHint?: AgentKind) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SELECT, folderPath, agentHint),
  getGitDiffStats: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_GIT_STATS, workspacePath),
  analyzeWorkspace: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_ANALYZE, workspacePath),
  scanWorkspaceBundle: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SCAN_BUNDLE, workspacePath),
  inspectFileXray: (workspacePath: string | null, filePath: string, content: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_INSPECT_XRAY, workspacePath, filePath, content),
  auditWorkspaceCodeGuard: (workspacePath: string): Promise<CodeGuardReport | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_AUDIT_WORKSPACE, workspacePath),
  auditFileCodeGuard: (
    workspacePath: string | null,
    filePath: string,
    content: string
  ): Promise<CodeGuardIssue[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_AUDIT_FILE, workspacePath, filePath, content),
  initProjectRulesFile: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_INIT_PROJECT_RULES, workspacePath),
  ignoreCodeGuardIssue: (workspacePath: string, ruleId, relativePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_IGNORE_ISSUE, workspacePath, ruleId, relativePath),
  unignoreCodeGuardIssue: (workspacePath: string, ruleId, relativePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_UNIGNORE_ISSUE, workspacePath, ruleId, relativePath),
  detectDeepCheckTools: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_DETECT_DEEP_TOOLS, workspacePath),
  runDeepCodeGuard: (workspacePath: string, toolIds?: DeepCheckToolId[]) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_RUN_DEEP_CHECK, workspacePath, toolIds),
  installDeepCheckTool: (workspacePath: string, toolId: DeepCheckToolId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_INSTALL_DEEP_TOOL, workspacePath, toolId),
  cancelDeepCheckInstall: (toolId: DeepCheckToolId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CODE_GUARD_CANCEL_DEEP_INSTALL, toolId),
  onDeepCheckInstallEvent: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      event: DeepCheckInstallStreamEvent
    ) => {
      callback(event);
    };
    ipcRenderer.on(IPC_CHANNELS.CODE_GUARD_DEEP_INSTALL_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.CODE_GUARD_DEEP_INSTALL_EVENT, handler);
    };
  },
  revealInExplorer: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_REVEAL, filePath),
  readFileForView: (filePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_READ_FOR_VIEW, filePath),
  listSessions: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST),
  listWorkspaceSessions: (workspacePath: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST_FOR_WORKSPACE, workspacePath),
  listSessionTurns: (sessionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST_TURNS, sessionId),
  getSessionTurnEvents: (sessionId: string, turnIndex: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_GET_TURN_EVENTS, sessionId, turnIndex),
  readSessionChatTranscript: (sessionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_READ_CHAT_TRANSCRIPT, sessionId),
  onSessionsUpdated: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      sessions: DiscoveredSession[]
    ) => {
      callback(sessions);
    };
    ipcRenderer.on(IPC_CHANNELS.SESSIONS_UPDATED, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.SESSIONS_UPDATED, handler);
    };
  },
  selectSession: (sessionId: string | null) =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SELECT, sessionId),
  loadSessionHistory: (
    sessionId: string,
    mode: SessionLoadMode,
    replayAnimated = false,
    turnIndex?: number
  ) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.SESSIONS_LOAD_HISTORY,
      sessionId,
      mode,
      replayAnimated,
      turnIndex
    ),
  onSessionHistoryLoaded: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      result: SessionLoadResult
    ) => {
      callback(result);
    };
    ipcRenderer.on(IPC_CHANNELS.SESSIONS_HISTORY_LOADED, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.SESSIONS_HISTORY_LOADED, handler);
    };
  },
  sendCliChat: (req: CliChatSendRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_CHAT_SEND, req),
  cancelCliChat: (requestId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_CHAT_CANCEL, requestId),
  onCliChatEvent: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      event: CliChatStreamEvent
    ) => {
      callback(event);
    };
    ipcRenderer.on(IPC_CHANNELS.CLI_CHAT_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.CLI_CHAT_EVENT, handler);
    };
  },
  checkCliAuthStatus: (agent: CliAgentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_CHAT_AUTH_STATUS, agent),
  loginCliAgent: (agent: CliAgentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_CHAT_LOGIN, agent),
  listCliModels: (agent: CliAgentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_CHAT_LIST_MODELS, agent),
  startCliInstall: (agent: CliAgentId, command: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_INSTALL_START, agent, command),
  cancelCliInstall: (agent: CliAgentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_INSTALL_CANCEL, agent),
  openExternalCliInstall: (agent: CliAgentId, command: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.CLI_INSTALL_OPEN_EXTERNAL, agent, command),
  onCliInstallEvent: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      event: CliInstallStreamEvent
    ) => {
      callback(event);
    };
    ipcRenderer.on(IPC_CHANNELS.CLI_INSTALL_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.CLI_INSTALL_EVENT, handler);
    };
  },
  relaunchApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_RELAUNCH),
  getAdapterStatus: () => ipcRenderer.invoke(IPC_CHANNELS.ADAPTERS_GET_STATUS),
  onAdapterStatusChanged: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      status: AdapterRuntimeStatus
    ) => {
      callback(status);
    };
    ipcRenderer.on(IPC_CHANNELS.ADAPTERS_STATUS_CHANGED, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.ADAPTERS_STATUS_CHANGED, handler);
    };
  },
  installClaudeHooks: () => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_INSTALL_CLAUDE),
  uninstallClaudeHooks: () =>
    ipcRenderer.invoke(IPC_CHANNELS.HOOKS_UNINSTALL_CLAUDE),
  installVscodeBridge: () => ipcRenderer.invoke(IPC_CHANNELS.VSCODE_BRIDGE_INSTALL),
  uninstallVscodeBridge: () =>
    ipcRenderer.invoke(IPC_CHANNELS.VSCODE_BRIDGE_UNINSTALL),
  startNewLocalSession: (workspacePath?: string | null) =>
    ipcRenderer.invoke(IPC_CHANNELS.LOCAL_SESSION_START_NEW, workspacePath),
  triggerDemo: () => ipcRenderer.invoke(IPC_CHANNELS.DEMO_TRIGGER),
  onEvent: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ShowCodeEvent) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_STREAM, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_STREAM, handler);
    };
  },
  onEventBatch: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: ShowCodeEvent[]) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_STREAM_BATCH, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_STREAM_BATCH, handler);
    };
  },
  checkAgentCliTools: (forceRefresh?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_CLI_CHECK, forceRefresh),
  startAgentPty: (req: PtyStartRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_PTY_START, req),
  writeAgentPty: (sessionId: string, data: string) => {
    ipcRenderer.send(IPC_CHANNELS.AGENT_PTY_WRITE, sessionId, data);
  },
  resizeAgentPty: (sessionId: string, cols: number, rows: number) => {
    ipcRenderer.send(IPC_CHANNELS.AGENT_PTY_RESIZE, sessionId, cols, rows);
  },
  killAgentPty: (sessionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_PTY_KILL, sessionId),
  onAgentPtyData: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: PtyDataPayload) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.AGENT_PTY_DATA, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.AGENT_PTY_DATA, handler);
    };
  },
  onAgentPtyExit: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: PtyExitPayload) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.AGENT_PTY_EXIT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.AGENT_PTY_EXIT, handler);
    };
  },
  dockListWindows: () => ipcRenderer.invoke(IPC_CHANNELS.DOCK_LIST_WINDOWS),
  dockAttach: (req: DockSplitRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOCK_ATTACH, req),
  dockUpdateLayout: (side: 'left' | 'right', ratioPercent: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOCK_UPDATE_LAYOUT, side, ratioPercent),
  dockLiveResize: (ratioPercent: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOCK_LIVE_RESIZE, ratioPercent),
  dockGetState: () => ipcRenderer.invoke(IPC_CHANNELS.DOCK_GET_STATE),
  dockSetVisible: (visible: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOCK_SET_VISIBLE, visible),
  dockDetach: () => ipcRenderer.invoke(IPC_CHANNELS.DOCK_DETACH),
  openExternalUrl: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url),
  onBackgroundOpenProject: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: BackgroundOpenProjectPayload
    ) => {
      callback(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.BACKGROUND_OPEN_PROJECT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.BACKGROUND_OPEN_PROJECT, handler);
    };
  },
  testBackgroundNotification: () =>
    ipcRenderer.invoke(IPC_CHANNELS.BACKGROUND_TEST_NOTIFICATION),
};

contextBridge.exposeInMainWorld('showcode', api);
