import type { AgentKind, SessionAgentKind, ShowCodeEvent } from './events';
import type { AppSettings, CodeGuardIgnoredEntry, CodeGuardRuleId } from './settings';

export type AdapterState = 'listening' | 'connected' | 'off';

export interface DiscoveredSession {
  id: string;
  agent: SessionAgentKind;
  sessionFilePath: string;
  workspacePath: string | null;
  workspaceName: string;
  title?: string;
  turnCount?: number;
  lastActiveAt: number;
  isLive: boolean;
}

export type SessionLoadMode = 'last-3-turns' | 'full' | 'single-turn';

export interface SessionTurnSummary {
  turnIndex: number;
  promptSummary: string;
  timestamp?: number;
}

export interface SessionLoadResult {
  ok: boolean;
  sessionId: string;
  agent?: SessionAgentKind;
  workspacePath?: string | null;
  mode: SessionLoadMode;
  loadedTurnIndex?: number;
  totalTurns: number;
  loadedTurns: number;
  hasMoreTurns: boolean;
  eventCount: number;
}

export type CliExecutionMode = 'default' | 'plan' | 'auto';

export interface CliModelOption {
  id: string;
  label: string;
}

export interface CliChatSendRequest {
  requestId: string;
  agent: CliAgentId;
  prompt: string;
  cwd?: string;
  sessionId?: string | null;
  model?: string | null;
  mode?: CliExecutionMode;
}

export interface CliChatStreamEvent {
  requestId: string;
  agent: CliAgentId;
  kind: 'text' | 'thinking' | 'tool' | 'session' | 'done' | 'error';
  text?: string;
  sessionId?: string;
  model?: string;
  exitCode?: number;
}

export interface CliChatTranscriptMessage {
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  tools?: string[];
  timestamp: number;
}

export interface CliChatSessionTranscript {
  sessionId: string;
  cliResumeId: string | null;
  agent: SessionAgentKind | CliAgentId;
  title: string;
  workspacePath: string | null;
  messages: CliChatTranscriptMessage[];
}

export interface CliAuthStatus {
  agent: CliAgentId;
  installed: boolean;
  loggedIn: boolean;
  authMethod?: string;
  email?: string;
  message?: string;
}

export interface CliLoginResult {
  ok: boolean;
  agent: CliAgentId;
  loggedIn: boolean;
  message: string;
  authUrl?: string;
  requiresInteractiveTerminal?: boolean;
  interactiveCommand?: string;
}

export interface CliInstallStreamEvent {
  agent: CliAgentId;
  kind: 'status' | 'stdout' | 'stderr' | 'done';
  text?: string;
  exitCode?: number;
  cancelled?: boolean;
}

export interface AdapterRuntimeStatus {
  antigravity: AdapterState;
  claudeCode: AdapterState;
  codex: AdapterState;
  opencode: AdapterState;
  hermes: AdapterState;
  zadloop: AdapterState;
  zcode: AdapterState;
  vscode: AdapterState;
  universalFs: AdapterState;
  localServerPort: number | null;
  claudeHooksInstalled: boolean;
  vscodeBridgeInstalled: boolean;
  activeWorkspace: string | null;
  pinnedSessionId: string | null;
}

export interface HookActionResult {
  ok: boolean;
  message: string;
  installed: boolean;
}

export interface GitFileNumstat {
  added: number;
  removed: number;
}

export type CodeGuardCategory = 'security' | 'reliability' | 'architecture' | 'hygiene';
export type CodeGuardSeverity = 'error' | 'warning' | 'info';

export type DeepCheckToolId =
  | 'typescript'
  | 'eslint'
  | 'dart'
  | 'python-ruff'
  | 'python-syntax'
  | 'python-mypy'
  | 'go'
  | 'rust'
  | 'dotnet'
  | 'php'
  | 'ruby'
  | 'shellcheck';

export interface DeepCheckToolStatus {
  id: DeepCheckToolId;
  name: string;
  language: string;
  applicable: boolean;
  reason: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  checkCommandLabel: string;
  installCommand: string | null;
  docsUrl: string;
  canAutoInstall: boolean;
}

export interface DeepCheckToolRunResult {
  toolId: DeepCheckToolId;
  toolName: string;
  status: 'passed' | 'issues' | 'missing' | 'error' | 'skipped';
  durationMs: number;
  exitCode: number | null;
  issueCount: number;
  summary: string;
  issues: CodeGuardIssue[];
}

export interface DeepCheckReport {
  workspacePath: string;
  tools: DeepCheckToolStatus[];
  results: DeepCheckToolRunResult[];
  issues: CodeGuardIssue[];
  generatedAt: number;
}

export interface DeepCheckInstallStreamEvent {
  toolId: DeepCheckToolId;
  kind: 'status' | 'stdout' | 'stderr' | 'done';
  text?: string;
  exitCode?: number;
  verified?: boolean;
  version?: string | null;
  resolvedPath?: string | null;
  cancelled?: boolean;
}

export interface CodeGuardIssue {
  id: string;
  ruleId: CodeGuardRuleId;
  category: CodeGuardCategory;
  severity: CodeGuardSeverity;
  filePath: string;
  relativePath: string;
  line: number;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
  snippet?: string;
  metricValue?: number;
  metricLimit?: number;
  source?: 'static' | 'deep';
  toolId?: DeepCheckToolId;
  toolName?: string;
  diagnosticCode?: string;
}

export interface CodeGuardReport {
  workspacePath: string;
  workspaceName: string;
  healthScore: number;
  scannedFiles: number;
  excludedMetaFiles: number;
  hasProjectRulesFile: boolean;
  projectRulesPath: string;
  ignoredIssues?: CodeGuardIgnoredEntry[];
  ignoredCount?: number;
  counts: {
    error: number;
    warning: number;
    info: number;
    byCategory: Record<CodeGuardCategory, number>;
  };
  issues: CodeGuardIssue[];
  generatedAt: number;
}

export interface ProjectFileNode {
  id: string;
  filePath: string;
  name: string;
  dir: string;
  language: string;
  lines: number;
  imports: string[];
  importedBy: string[];
  externalImports: string[];
}

export interface ProjectAnalysis {
  workspacePath: string;
  totalFiles: number;
  totalLines: number;
  truncated?: boolean;
  languages: Array<{ language: string; files: number; lines: number }>;
  nodes: ProjectFileNode[];
  edges: Array<{ from: string; to: string }>;
  generatedAt: number;
}

export interface WorkspaceScanBundle {
  analysis: ProjectAnalysis | null;
  codeGuardReport: CodeGuardReport | null;
}

export type XraySymbolKind =
  | 'function'
  | 'method'
  | 'class'
  | 'component'
  | 'hook'
  | 'struct'
  | 'trait'
  | 'enum'
  | 'impl'
  | 'interface'
  | 'type'
  | 'const';

export interface XrayReferenceLocation {
  filePath: string;
  fileName: string;
  line: number;
  snippet: string;
}

export interface XrayCalleeInfo {
  name: string;
  targetFilePath?: string;
  targetLine?: number;
  packageName?: string;
  isExternal: boolean;
  origin: 'same-file' | 'project-file' | 'external' | 'builtin';
}

export type XrayLineRole =
  | 'declaration'
  | 'return'
  | 'condition'
  | 'loop'
  | 'async'
  | 'state'
  | 'io'
  | 'error'
  | 'import'
  | 'export'
  | 'assignment'
  | 'call'
  | 'comment'
  | 'other';

export interface XrayLineInsight {
  line: number;
  code: string;
  role: XrayLineRole;
  symbolId: string | null;
  hintEn: string;
  hintAr: string;
  summaryEn: string;
  summaryAr: string;
  valueExpr: string | null;
  calls: XrayCalleeInfo[];
  doesNotEn: string | null;
  doesNotAr: string | null;
}

export interface XrayExecutionStep {
  line: number;
  role: XrayLineRole;
  textEn: string;
  textAr: string;
  code: string;
}

export interface XrayVariableFlow {
  name: string;
  declaredLine: number;
  initExpr: string;
  usedLines: number[];
  returned: boolean;
}

export interface XrayDecisionPath {
  line: number;
  condition: string;
  outcomeEn: string;
  outcomeAr: string;
}

export interface XraySideEffect {
  line: number;
  kind: 'state' | 'network' | 'storage-ipc' | 'error' | 'log';
  target: string;
  detailEn: string;
  detailAr: string;
}

export interface XraySymbolInfo {
  id: string;
  name: string;
  kind: XraySymbolKind;
  signature: string;
  startLine: number;
  endLine: number;
  isAsync: boolean;
  isExported: boolean;
  params: Array<{ name: string; type?: string }>;
  returnType: string | null;
  returnExpressions: string[];
  docComment: string | null;
  hintEn: string;
  hintAr: string;
  summaryEn: string;
  summaryAr: string;
  doesListEn: string[];
  doesListAr: string[];
  doesNotListEn: string[];
  doesNotListAr: string[];
  callers: XrayReferenceLocation[];
  callees: XrayCalleeInfo[];
  executionSteps: XrayExecutionStep[];
  variables: XrayVariableFlow[];
  decisionPaths: XrayDecisionPath[];
  sideEffects: XraySideEffect[];
  metrics: {
    lines: number;
    branches: number;
    loops: number;
    awaits: number;
    returns: number;
  };
}

export interface FileXrayAnalysis {
  filePath: string;
  fileName: string;
  language: string;
  totalLines: number;
  symbols: XraySymbolInfo[];
  lines: Record<number, XrayLineInsight>;
  fileImports: Array<{ filePath: string; fileName: string }>;
  fileImportedBy: Array<{ filePath: string; fileName: string }>;
  externalPackages: string[];
  generatedAt: number;
}

export interface FileReadPayload {
  filePath: string;
  content: string;
  language: string;
}

export type CliAgentId = 'claude' | 'codex' | 'agy' | 'opencode' | 'hermes';

export interface CliToolStatus {
  id: CliAgentId;
  command: string;
  installed: boolean;
  resolvedPath: string | null;
  installCommand: string | null;
  docsUrl: string;
  version?: string | null;
  broken?: boolean;
  brokenReason?: string | null;
}

export interface DockableWindowInfo {
  hwnd: string;
  pid: number;
  processName: string;
  title: string;
  isAntigravity: boolean;
  agentKind: SessionAgentKind | null;
}

export interface DockSplitRequest {
  hwnd: string;
  side: 'left' | 'right';
  ratioPercent: number;
}

export interface DockSplitState {
  attached: boolean;
  visible: boolean;
  window: DockableWindowInfo | null;
  side: 'left' | 'right';
  ratioPercent: number;
}

export interface PtyStartRequest {
  sessionId: string;
  agent: CliAgentId | 'shell';
  cwd?: string;
  cols: number;
  rows: number;
  initialCommand?: string;
}

export interface PtyDataPayload {
  sessionId: string;
  data: string;
}

export interface PtyExitPayload {
  sessionId: string;
  exitCode: number;
}

export const IPC_CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximizedChanged',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  WORKSPACE_PICK_FOLDER: 'workspace:pickFolder',
  WORKSPACE_SELECT: 'workspace:select',
  WORKSPACE_GET_GIT_STATS: 'workspace:getGitStats',
  WORKSPACE_ANALYZE: 'workspace:analyze',
  WORKSPACE_SCAN_BUNDLE: 'workspace:scanBundle',
  WORKSPACE_INSPECT_XRAY: 'workspace:inspectXray',
  CODE_GUARD_AUDIT_WORKSPACE: 'codeGuard:auditWorkspace',
  CODE_GUARD_AUDIT_FILE: 'codeGuard:auditFile',
  CODE_GUARD_INIT_PROJECT_RULES: 'codeGuard:initProjectRules',
  CODE_GUARD_IGNORE_ISSUE: 'codeGuard:ignoreIssue',
  CODE_GUARD_UNIGNORE_ISSUE: 'codeGuard:unignoreIssue',
  CODE_GUARD_DETECT_DEEP_TOOLS: 'codeGuard:detectDeepTools',
  CODE_GUARD_RUN_DEEP_CHECK: 'codeGuard:runDeepCheck',
  CODE_GUARD_INSTALL_DEEP_TOOL: 'codeGuard:installDeepTool',
  CODE_GUARD_CANCEL_DEEP_INSTALL: 'codeGuard:cancelDeepInstall',
  CODE_GUARD_DEEP_INSTALL_EVENT: 'codeGuard:deepInstallEvent',
  FILE_REVEAL: 'file:reveal',
  FILE_READ_FOR_VIEW: 'file:readForView',
  SESSIONS_LIST: 'sessions:list',
  SESSIONS_LIST_FOR_WORKSPACE: 'sessions:listForWorkspace',
  SESSIONS_LIST_TURNS: 'sessions:listTurns',
  SESSIONS_GET_TURN_EVENTS: 'sessions:getTurnEvents',
  SESSIONS_READ_CHAT_TRANSCRIPT: 'sessions:readChatTranscript',
  SESSIONS_UPDATED: 'sessions:updated',
  SESSIONS_SELECT: 'sessions:select',
  SESSIONS_LOAD_HISTORY: 'sessions:loadHistory',
  SESSIONS_HISTORY_LOADED: 'sessions:historyLoaded',
  CLI_CHAT_SEND: 'cliChat:send',
  CLI_CHAT_CANCEL: 'cliChat:cancel',
  CLI_CHAT_EVENT: 'cliChat:event',
  CLI_CHAT_AUTH_STATUS: 'cliChat:authStatus',
  CLI_CHAT_LOGIN: 'cliChat:login',
  CLI_CHAT_LIST_MODELS: 'cliChat:listModels',
  CLI_INSTALL_START: 'cliInstall:start',
  CLI_INSTALL_CANCEL: 'cliInstall:cancel',
  CLI_INSTALL_OPEN_EXTERNAL: 'cliInstall:openExternal',
  CLI_INSTALL_EVENT: 'cliInstall:event',
  APP_RELAUNCH: 'app:relaunch',
  ADAPTERS_GET_STATUS: 'adapters:getStatus',
  ADAPTERS_STATUS_CHANGED: 'adapters:statusChanged',
  HOOKS_INSTALL_CLAUDE: 'hooks:installClaude',
  HOOKS_UNINSTALL_CLAUDE: 'hooks:uninstallClaude',
  VSCODE_BRIDGE_INSTALL: 'vscodeBridge:install',
  VSCODE_BRIDGE_UNINSTALL: 'vscodeBridge:uninstall',
  LOCAL_SESSION_START_NEW: 'localSession:startNew',
  DEMO_TRIGGER: 'demo:trigger',
  EVENT_STREAM: 'event:stream',
  EVENT_STREAM_BATCH: 'event:streamBatch',
  AGENT_CLI_CHECK: 'agent:cliCheck',
  AGENT_PTY_START: 'agent:ptyStart',
  AGENT_PTY_WRITE: 'agent:ptyWrite',
  AGENT_PTY_RESIZE: 'agent:ptyResize',
  AGENT_PTY_KILL: 'agent:ptyKill',
  AGENT_PTY_DATA: 'agent:ptyData',
  AGENT_PTY_EXIT: 'agent:ptyExit',
  DOCK_LIST_WINDOWS: 'dock:listWindows',
  DOCK_ATTACH: 'dock:attach',
  DOCK_UPDATE_LAYOUT: 'dock:updateLayout',
  DOCK_LIVE_RESIZE: 'dock:liveResize',
  DOCK_GET_STATE: 'dock:getState',
  DOCK_SET_VISIBLE: 'dock:setVisible',
  DOCK_DETACH: 'dock:detach',
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',
  BACKGROUND_OPEN_PROJECT: 'background:openProject',
  BACKGROUND_TEST_NOTIFICATION: 'background:testNotification',
} as const;

export interface BackgroundOpenProjectPayload {
  workspacePath: string;
  agent?: AgentKind;
}

export interface ShowCodeAPI {
  minimizeWindow: () => Promise<void>;
  maximizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onMaximizedChanged: (callback: (isMaximized: boolean) => void) => () => void;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  pickWorkspaceFolder: () => Promise<string | null>;
  selectWorkspace: (folderPath: string, agentHint?: AgentKind) => Promise<string | null>;
  getGitDiffStats: (
    workspacePath: string
  ) => Promise<Record<string, GitFileNumstat> | null>;
  analyzeWorkspace: (workspacePath: string) => Promise<ProjectAnalysis | null>;
  scanWorkspaceBundle: (workspacePath: string) => Promise<WorkspaceScanBundle | null>;
  inspectFileXray: (
    workspacePath: string | null,
    filePath: string,
    content: string
  ) => Promise<FileXrayAnalysis | null>;
  auditWorkspaceCodeGuard: (workspacePath: string) => Promise<CodeGuardReport | null>;
  auditFileCodeGuard: (
    workspacePath: string | null,
    filePath: string,
    content: string
  ) => Promise<CodeGuardIssue[]>;
  initProjectRulesFile: (
    workspacePath: string
  ) => Promise<{ ok: boolean; filePath: string; created: boolean; message: string }>;
  ignoreCodeGuardIssue: (
    workspacePath: string,
    ruleId: CodeGuardRuleId,
    relativePath: string
  ) => Promise<{ ok: boolean; filePath: string; message: string }>;
  unignoreCodeGuardIssue: (
    workspacePath: string,
    ruleId: CodeGuardRuleId,
    relativePath: string
  ) => Promise<{ ok: boolean; filePath: string; message: string }>;
  detectDeepCheckTools: (workspacePath: string) => Promise<DeepCheckToolStatus[]>;
  runDeepCodeGuard: (
    workspacePath: string,
    toolIds?: DeepCheckToolId[]
  ) => Promise<DeepCheckReport | null>;
  installDeepCheckTool: (workspacePath: string, toolId: DeepCheckToolId) => Promise<void>;
  cancelDeepCheckInstall: (toolId: DeepCheckToolId) => Promise<void>;
  onDeepCheckInstallEvent: (
    callback: (event: DeepCheckInstallStreamEvent) => void
  ) => () => void;
  revealInExplorer: (filePath: string) => Promise<void>;
  readFileForView: (filePath: string) => Promise<FileReadPayload | null>;
  listSessions: () => Promise<DiscoveredSession[]>;
  listWorkspaceSessions: (workspacePath: string) => Promise<DiscoveredSession[]>;
  listSessionTurns: (sessionId: string) => Promise<SessionTurnSummary[]>;
  getSessionTurnEvents: (sessionId: string, turnIndex: number) => Promise<ShowCodeEvent[]>;
  readSessionChatTranscript: (sessionId: string) => Promise<CliChatSessionTranscript | null>;
  onSessionsUpdated: (
    callback: (sessions: DiscoveredSession[]) => void
  ) => () => void;
  selectSession: (sessionId: string | null) => Promise<void>;
  loadSessionHistory: (
    sessionId: string,
    mode: SessionLoadMode,
    replayAnimated?: boolean,
    turnIndex?: number
  ) => Promise<SessionLoadResult>;
  onSessionHistoryLoaded: (
    callback: (result: SessionLoadResult) => void
  ) => () => void;
  sendCliChat: (req: CliChatSendRequest) => Promise<void>;
  cancelCliChat: (requestId: string) => Promise<void>;
  onCliChatEvent: (callback: (event: CliChatStreamEvent) => void) => () => void;
  checkCliAuthStatus: (agent: CliAgentId) => Promise<CliAuthStatus>;
  loginCliAgent: (agent: CliAgentId) => Promise<CliLoginResult>;
  listCliModels: (agent: CliAgentId) => Promise<CliModelOption[]>;
  startCliInstall: (agent: CliAgentId, command: string) => Promise<void>;
  cancelCliInstall: (agent: CliAgentId) => Promise<void>;
  openExternalCliInstall: (agent: CliAgentId, command: string) => Promise<void>;
  onCliInstallEvent: (callback: (event: CliInstallStreamEvent) => void) => () => void;
  relaunchApp: () => Promise<void>;
  getAdapterStatus: () => Promise<AdapterRuntimeStatus>;
  onAdapterStatusChanged: (
    callback: (status: AdapterRuntimeStatus) => void
  ) => () => void;
  installClaudeHooks: () => Promise<HookActionResult>;
  uninstallClaudeHooks: () => Promise<HookActionResult>;
  installVscodeBridge: () => Promise<HookActionResult>;
  uninstallVscodeBridge: () => Promise<HookActionResult>;
  startNewLocalSession: (
    workspacePath?: string | null
  ) => Promise<{ ok: boolean; sessionId: string | null }>;
  triggerDemo: () => Promise<void>;
  onEvent: (callback: (event: ShowCodeEvent) => void) => () => void;
  onEventBatch: (callback: (events: ShowCodeEvent[]) => void) => () => void;
  checkAgentCliTools: (forceRefresh?: boolean) => Promise<CliToolStatus[]>;
  startAgentPty: (req: PtyStartRequest) => Promise<void>;
  writeAgentPty: (sessionId: string, data: string) => void;
  resizeAgentPty: (sessionId: string, cols: number, rows: number) => void;
  killAgentPty: (sessionId: string) => Promise<void>;
  onAgentPtyData: (callback: (payload: PtyDataPayload) => void) => () => void;
  onAgentPtyExit: (callback: (payload: PtyExitPayload) => void) => () => void;
  dockListWindows: () => Promise<DockableWindowInfo[]>;
  dockAttach: (req: DockSplitRequest) => Promise<DockSplitState>;
  dockUpdateLayout: (side: 'left' | 'right', ratioPercent: number) => Promise<DockSplitState>;
  dockLiveResize: (ratioPercent: number) => Promise<void>;
  dockGetState: () => Promise<DockSplitState>;
  dockSetVisible: (visible: boolean) => Promise<DockSplitState>;
  dockDetach: () => Promise<DockSplitState>;
  openExternalUrl: (url: string) => Promise<void>;
  onBackgroundOpenProject: (
    callback: (payload: BackgroundOpenProjectPayload) => void
  ) => () => void;
  testBackgroundNotification: () => Promise<{ ok: boolean; message: string }>;
}
