import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../../../shared/constants/defaults';
import type {
  AgentKind,
  AgentStatusState,
  FileTreeNode,
  ShowCodeEvent,
} from '../../../shared/types/events';
import type { AppSettings, ThemeId } from '../../../shared/types/settings';
import type { SettingsSearchTab } from '../lib/settingsSearch';
import type {
  AdapterRuntimeStatus,
  CliAgentId,
  CliChatStreamEvent,
  CliExecutionMode,
  CodeGuardIssue,
  CodeGuardReport,
  DeepCheckInstallStreamEvent,
  DeepCheckReport,
  DeepCheckToolId,
  DiscoveredSession,
  DockSplitState,
  GitFileNumstat,
  ProjectAnalysis,
  SessionLoadMode,
  SessionLoadResult,
} from '../../../shared/types/ipc';
import { computeNetLineDiff } from '../../../shared/lib/diffEngine';
import { normalizePathForMatch } from '../lib/fileLabels';
import { applyThemeToDocument, type CinemaThemeOverride, THEMES } from '../styles/themes';
import { playFileOpen, playTaskComplete } from '../lib/soundEngine';
import {
  computeFocusRange,
  computeInstantLiveDiff,
  type LiveSpotlightState,
} from '../lib/liveSpotlight';

export interface CliChatMessage {
  id: string;
  role: 'user' | 'assistant';
  agent: CliAgentId;
  text: string;
  thinking?: string;
  tools?: string[];
  error?: boolean;
  streaming?: boolean;
  timestamp: number;
}

export interface CliChatConversation {
  id: string;
  agent: CliAgentId;
  workspacePath: string | null;
  cliSessionId: string | null;
  title: string;
  updatedAt: number;
  messages: CliChatMessage[];
}

const CLI_CHAT_HISTORY_STORAGE_KEY = 'showcode.cliChatHistory.v1';

const VALID_CLI_CHAT_AGENTS = new Set<string>(['claude', 'codex', 'agy', 'opencode', 'hermes']);

function loadSavedCliChatHistory(): CliChatConversation[] {
  try {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return [];
    }
    const raw = localStorage.getItem(CLI_CHAT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as CliChatConversation[])
          .filter((c) => c && VALID_CLI_CHAT_AGENTS.has(String(c.agent)))
          .slice(0, 40)
      : [];
  } catch {
    return [];
  }
}

function saveCliChatHistory(list: CliChatConversation[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLI_CHAT_HISTORY_STORAGE_KEY, JSON.stringify(list.slice(0, 40)));
    }
  } catch {
    // Ignore quota errors
  }
}

function upsertCliConversation(
  history: CliChatConversation[],
  convId: string,
  agent: CliAgentId,
  workspacePath: string | null,
  cliSessionId: string | null,
  agentMessages: CliChatMessage[],
  explicitTitle?: string
): CliChatConversation[] {
  if (agentMessages.length === 0) return history;
  const firstUser = agentMessages.find((m) => m.role === 'user');
  const titleSource = explicitTitle || firstUser?.text || agentMessages[0].text || agent;
  const cleanTitle = titleSource.replace(/\s+/g, ' ').trim();
  const title = cleanTitle.length <= 68 ? cleanTitle : `${cleanTitle.slice(0, 67).trimEnd()}…`;
  const entry: CliChatConversation = {
    id: convId,
    agent,
    workspacePath,
    cliSessionId,
    title: title || agent,
    updatedAt: Date.now(),
    messages: agentMessages.slice(-80).map((m) => ({ ...m, streaming: false })),
  };
  const next = [entry, ...history.filter((c) => c.id !== convId)].slice(0, 40);
  saveCliChatHistory(next);
  return next;
}

export type TabAnimationJob =
  | {
      id: string;
      kind: 'stream-open';
      targetContent: string;
    }
  | {
      id: string;
      kind: 'read-scan';
      lineStart: number;
      lineEnd: number;
    }
  | {
      id: string;
      kind: 'create-type';
      targetContent: string;
    }
  | {
      id: string;
      kind: 'edit-diff';
      oldContent: string;
      newContent: string;
    };

export interface EditorTab {
  id: string;
  filePath: string;
  fileName: string;
  content: string;
  renderedContent: string;
  animationQueue: TabAnimationJob[];
  language: string;
  mode: 'read' | 'edit';
  lastActivityAt: number;
  linesAdded: number;
  linesRemoved: number;
  readRange?: { start: number; end: number };
  liveSpotlight?: LiveSpotlightState | null;
}

export interface TerminalLine {
  id: string;
  text: string;
  stream: 'cmd' | 'stdout' | 'stderr';
  timestamp: number;
}

export interface AgentStatusInfo {
  agent: AgentKind;
  status: AgentStatusState;
  message: string;
  model?: string;
}

export interface LiveStats {
  filesTouched: number;
  linesAdded: number;
  linesRemoved: number;
}

export type DiffLayoutMode = 'side-by-side' | 'inline';
export type DiffScopeMode = 'session' | 'last-edit';

export type DiffCounterScope = 'last-turn' | 'session' | 'git';

export interface ProjectSwitchNotice {
  fromName: string | null;
  toName: string;
  workspacePath: string;
  agent: AgentKind;
  timestamp: number;
}

export interface IncomingActivityPrompt {
  targetWorkspacePath: string;
  targetWorkspaceName: string;
  targetAgent: AgentKind;
  summary?: string;
  timestamp: number;
}

export interface CodeGuardLiveAlert {
  id: string;
  filePath: string;
  relativePath: string;
  issue: CodeGuardIssue;
  totalInFile: number;
  isSecurityError: boolean;
  timestamp: number;
}

export interface ExternalProjectReadFile {
  filePath: string;
  fileName: string;
  lineStart?: number;
  lineEnd?: number;
  timestamp: number;
}

export interface ExternalProjectReadGroup {
  workspacePath: string;
  workspaceName: string;
  agent: AgentKind;
  files: ExternalProjectReadFile[];
  lastActivityAt: number;
}

export interface FileChangeRecord {
  filePath: string;
  fileName: string;
  language: string;
  changeType: 'created' | 'modified' | 'deleted';
  sessionOriginalContent: string;
  lastEditBeforeContent: string;
  currentContent: string;
  turnId: number;
  turnOriginalContent: string;
  turnLinesAdded: number;
  turnLinesRemoved: number;
  sessionLinesAdded: number;
  sessionLinesRemoved: number;
  linesAdded: number;
  linesRemoved: number;
  editCount: number;
  updatedAt: number;
}

function projectScopedFileCounts(
  fileChanges: Record<string, FileChangeRecord>,
  tabs: EditorTab[],
  currentTurnId: number,
  scope: DiffCounterScope,
  gitDiffStats: Record<string, GitFileNumstat>
): {
  fileChanges: Record<string, FileChangeRecord>;
  tabs: EditorTab[];
  stats: LiveStats;
} {
  const nextChanges: Record<string, FileChangeRecord> = {};
  let filesTouched = 0;
  let linesAdded = 0;
  let linesRemoved = 0;

  for (const [fp, rec] of Object.entries(fileChanges)) {
    const gitStat = gitDiffStats[normalizePathForMatch(fp)];
    const displayAdded =
      scope === 'last-turn'
        ? rec.turnLinesAdded
        : scope === 'git' && gitStat
          ? gitStat.added
          : rec.sessionLinesAdded;
    const displayRemoved =
      scope === 'last-turn'
        ? rec.turnLinesRemoved
        : scope === 'git' && gitStat
          ? gitStat.removed
          : rec.sessionLinesRemoved;

    nextChanges[fp] = {
      ...rec,
      linesAdded: displayAdded,
      linesRemoved: displayRemoved,
    };

    const inScope =
      scope !== 'last-turn' || currentTurnId === 0 || rec.turnId === currentTurnId;
    if (inScope) {
      filesTouched += 1;
      linesAdded += displayAdded;
      linesRemoved += displayRemoved;
    }
  }

  const nextTabs = tabs.map((tab) => {
    const rec = nextChanges[tab.filePath];
    if (!rec) return tab;
    return {
      ...tab,
      linesAdded: rec.linesAdded,
      linesRemoved: rec.linesRemoved,
    };
  });

  return {
    fileChanges: nextChanges,
    tabs: nextTabs,
    stats: { filesTouched, linesAdded, linesRemoved },
  };
}

export interface SessionSnapshot {
  workspacePath: string | null;
  tabs: EditorTab[];
  paneOrder: string[];
  lastActivePaneId: string | null;
  lastActivePaneTick: number;
  activeTabId: string | null;
  events: ShowCodeEvent[];
  fileTree: FileTreeNode[];
  terminalLines: TerminalLine[];
  terminalOpen: boolean;
  agentStatus: AgentStatusInfo;
  stats: LiveStats;
  touchedFilesSet: Record<string, true>;
  fileChanges: Record<string, FileChangeRecord>;
  currentTurnId: number;
  diffViewOpen: boolean;
}

let jobSeq = 0;
function nextJobId(prefix: string): string {
  jobSeq += 1;
  return `${prefix}_${Date.now()}_${jobSeq}`;
}

let liveSpotlightSeq = 0;

const liveGuardAuditQueue = new Map<string, { filePath: string; content: string }>();
let liveGuardDrainTimer: ReturnType<typeof setTimeout> | null = null;
const lastGuardAlertIdByFile = new Map<string, string>();
let codeGuardScanSeq = 0;
let deepCheckScanSeq = 0;
let liveReplayTimer: ReturnType<typeof setTimeout> | null = null;

function cancelLiveReplay(): void {
  if (liveReplayTimer !== null) {
    clearTimeout(liveReplayTimer);
    liveReplayTimer = null;
  }
}

function extractFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

function isUnsafeRendererWorkspace(path: string | null | undefined): boolean {
  if (!path) return true;
  const trimmed = path.trim();
  if (!trimmed) return true;
  const slash = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!slash || slash === '/' || /^[a-z]:$/i.test(slash)) return true;
  if (/^[a-z]:\/users\/[^/]+$/i.test(slash) || /^\/(home|users)\/[^/]+$/i.test(slash)) {
    return true;
  }
  const lower = slash.toLowerCase();
  if (
    lower.endsWith('/showcode/scratch') ||
    lower.endsWith('/.showcode/scratch') ||
    lower.endsWith('/onedrive') ||
    lower.endsWith('/appdata') ||
    lower.endsWith('/appdata/local') ||
    lower.endsWith('/appdata/roaming')
  ) {
    return true;
  }
  return false;
}

function guessLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    css: 'css',
    scss: 'scss',
    html: 'html',
    md: 'markdown',
    py: 'python',
    rs: 'rust',
    go: 'go',
    yml: 'yaml',
    yaml: 'yaml',
    sh: 'shell',
    ps1: 'powershell',
  };
  return map[ext] ?? 'plaintext';
}

function applyTreeStatusUpdates(
  nodes: FileTreeNode[],
  updates: Map<string, FileTreeNode['status']>
): FileTreeNode[] {
  if (updates.size === 0) return nodes;
  let changed = false;
  const next = nodes.map((node) => {
    const nextStatus = updates.get(node.path);
    if (nextStatus !== undefined) {
      if (node.status === nextStatus) return node;
      changed = true;
      return { ...node, status: nextStatus };
    }
    if (node.children && node.children.length > 0) {
      const nextChildren = applyTreeStatusUpdates(node.children, updates);
      if (nextChildren !== node.children) {
        changed = true;
        return { ...node, children: nextChildren };
      }
    }
    return node;
  });
  return changed ? next : nodes;
}

function resolveCinemaThemeOverride(settings: AppSettings): CinemaThemeOverride {
  const hm = settings.hackerMode;
  if (!hm?.enabled || hm.layoutMode !== 'cinema-stream') return 'none';
  if ((hm.cinemaSyncTheme ?? true) === false) return 'none';
  return (hm.cinemaViewStyle ?? 'world-grid') === 'world-grid' ? 'red' : 'green';
}

function mergeAppSettings(prev: AppSettings, patch: Partial<AppSettings>): AppSettings {
  return {
    ...prev,
    ...patch,
    hackerMode: {
      ...prev.hackerMode,
      ...(patch.hackerMode ?? {}),
    },
    panels: {
      ...prev.panels,
      ...(patch.panels ?? {}),
    },
    studio: {
      ...prev.studio,
      ...(patch.studio ?? {}),
    },
    audio: {
      ...prev.audio,
      ...(patch.audio ?? {}),
    },
    terminalGrid: {
      ...prev.terminalGrid,
      ...(patch.terminalGrid ?? {}),
    },
    agentDock: (() => {
      const merged = {
        ...prev.agentDock,
        ...(patch.agentDock ?? {}),
      };
      if ((merged.activeMode as string) === 'antigravity-gui') {
        merged.activeMode = 'gui-split';
      }
      if (![30, 35, 40, 50].includes(merged.splitRatio)) {
        merged.splitRatio = 35;
      }
      return merged;
    })(),
    xrayHoverEnabled: patch.xrayHoverEnabled ?? prev.xrayHoverEnabled ?? false,
    folderOpenSessionBehavior:
      patch.folderOpenSessionBehavior ??
      prev.folderOpenSessionBehavior ??
      'auto-load-latest',
    sessionPickerShowTurns:
      patch.sessionPickerShowTurns ?? prev.sessionPickerShowTurns ?? true,
    cliChatPosition: patch.cliChatPosition ?? prev.cliChatPosition ?? 'right',
    vscodeBridge: (() => {
      const base = prev.vscodeBridge ?? DEFAULT_SETTINGS.vscodeBridge;
      const merged = {
        ...base,
        ...(patch.vscodeBridge ?? {}),
      };
      if (typeof merged.spotlightDimming !== 'boolean') {
        merged.spotlightDimming = true;
      }
      if (merged.spotlightScope !== 'function' && merged.spotlightScope !== 'line') {
        merged.spotlightScope = 'function';
      }
      return merged;
    })(),
    localSessions: (() => {
      const base = prev.localSessions ?? DEFAULT_SETTINGS.localSessions;
      const merged = {
        ...base,
        ...(patch.localSessions ?? {}),
      };
      const mins = Number(merged.idleMinutes);
      merged.idleMinutes = Number.isFinite(mins)
        ? Math.max(1, Math.min(1440, Math.round(mins)))
        : 30;
      return merged;
    })(),
    codeGuard: (() => {
      const base = prev.codeGuard ?? DEFAULT_SETTINGS.codeGuard;
      const merged = {
        ...base,
        ...(patch.codeGuard ?? {}),
      };
      const clampNum = (val: unknown, def: number, min: number, max: number) => {
        const n = Number(val);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def;
      };
      merged.enabled = typeof merged.enabled === 'boolean' ? merged.enabled : true;
      merged.liveScanEnabled =
        typeof merged.liveScanEnabled === 'boolean' ? merged.liveScanEnabled : true;
      merged.excludeMetaAndGenerated =
        typeof merged.excludeMetaAndGenerated === 'boolean'
          ? merged.excludeMetaAndGenerated
          : true;
      merged.liveAlertMode =
        merged.liveAlertMode === 'toast-all' ? 'toast-all' : 'quiet-security-only';
      merged.promptLanguage = merged.promptLanguage === 'ar' ? 'ar' : 'en';
      merged.maxFileLinesWarn = clampNum(merged.maxFileLinesWarn, 400, 100, 5000);
      merged.maxFileLinesError = clampNum(
        merged.maxFileLinesError,
        700,
        merged.maxFileLinesWarn + 50,
        10000
      );
      merged.maxFunctionLines = clampNum(merged.maxFunctionLines, 70, 15, 500);
      merged.maxNestingDepth = clampNum(merged.maxNestingDepth, 5, 2, 15);
      merged.maxParameters = clampNum(merged.maxParameters, 6, 2, 20);
      merged.maxFanOut = clampNum(merged.maxFanOut, 15, 3, 100);
      merged.disabledRules = Array.isArray(merged.disabledRules)
        ? merged.disabledRules
        : [];
      return merged;
    })(),
  };
}

interface AppStoreState {
  settings: AppSettings;
  settingsLoaded: boolean;
  settingsOpen: boolean;
  settingsInitialTab: SettingsSearchTab | null;
  cliDockOpen: boolean;
  activeCliAgent: CliAgentId | null;
  guiSplitState: DockSplitState;
  isMaximized: boolean;
  workspacePath: string | null;
  tabs: EditorTab[];
  paneOrder: string[];
  lastActivePaneId: string | null;
  lastActivePaneTick: number;
  activeTabId: string | null;
  events: ShowCodeEvent[];
  fileTree: FileTreeNode[];
  terminalLines: TerminalLine[];
  terminalOpen: boolean;
  agentStatus: AgentStatusInfo;
  stats: LiveStats;
  touchedFilesSet: Record<string, true>;
  manualPausedFollow: boolean;
  fileChanges: Record<string, FileChangeRecord>;
  currentTurnId: number;
  diffCounterScope: DiffCounterScope;
  explorerCollapsed: boolean;
  activityCollapsed: boolean;
  hackerDeckOpen: boolean;
  workspaceSnapshots: Record<string, SessionSnapshot>;
  projectSwitchNotice: ProjectSwitchNotice | null;
  incomingActivityPrompt: IncomingActivityPrompt | null;
  externalProjectReads: Record<string, ExternalProjectReadGroup>;
  multiSessionPromptDismissed: boolean;
  gitDiffStats: Record<string, GitFileNumstat>;
  projectAnalysis: ProjectAnalysis | null;
  projectAnalysisLoading: boolean;
  projectGraphOpen: boolean;
  projectGraphMode: 'visual' | 'tree';
  projectGraphFocusFile: string | null;
  codeGuardOpen: boolean;
  reasoningFlowOpen: boolean;
  reasoningFlowFocusTick: number;
  cinemaDemoTourActive: boolean;
  codeGuardFocusFile: string | null;
  codeGuardReport: CodeGuardReport | null;
  codeGuardLoading: boolean;
  codeGuardFileIssues: Record<string, CodeGuardIssue[]>;
  codeGuardLiveAlert: CodeGuardLiveAlert | null;
  deepCheckReport: DeepCheckReport | null;
  deepCheckRunning: boolean;
  deepCheckInstalling: Record<string, boolean>;
  deepCheckInstallLogs: Record<string, string[]>;
  deepCheckInstallOutcome: Record<
    string,
    { verified: boolean; version?: string | null; exitCode?: number; cancelled?: boolean }
  >;
  diffViewOpen: boolean;
  diffLayout: DiffLayoutMode;
  diffScope: DiffScopeMode;
  xrayEnabled: boolean;
  pendingJumpLocation: { filePath: string; line: number; tick: number } | null;
  highlightedReadRange: {
    filePath: string;
    startLine: number;
    endLine: number;
    tick: number;
  } | null;
  adapterStatus: AdapterRuntimeStatus;
  discoveredSessions: DiscoveredSession[];
  workspaceSessions: DiscoveredSession[];
  loadedSessionMeta: SessionLoadResult | null;
  loadingSessionHistory: boolean;
  cliChatOpen: boolean;
  cliChatAgent: CliAgentId;
  cliChatMessages: CliChatMessage[];
  cliChatSessionIds: Partial<Record<CliAgentId, string>>;
  cliChatModels: Partial<Record<CliAgentId, string>>;
  cliChatDetectedModels: Partial<Record<CliAgentId, string>>;
  cliChatModes: Partial<Record<CliAgentId, CliExecutionMode>>;
  activeCliChatId: Record<CliAgentId, string | null>;
  cliChatHistory: CliChatConversation[];
  cliChatActiveRequestId: string | null;
  selectedSessionId: string | null;
  sessionSnapshots: Record<string, SessionSnapshot>;

  hydrateSettings: (settings: AppSettings) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  toggleHackerMode: () => Promise<void>;
  setSettingsOpen: (open: boolean, initialTab?: SettingsSearchTab | null) => void;
  setCliDockOpen: (open: boolean) => void;
  openCliAgent: (agent: CliAgentId) => void;
  closeCliPanel: () => void;
  setGuiSplitState: (state: DockSplitState) => void;
  setIsMaximized: (maximized: boolean) => void;
  setAdapterStatus: (status: AdapterRuntimeStatus) => void;
  setDiscoveredSessions: (sessions: DiscoveredSession[]) => void;
  refreshWorkspaceSessions: (workspacePath: string | null) => Promise<void>;
  setLoadedSessionMeta: (meta: SessionLoadResult | null) => void;
  loadProjectSession: (
    sessionId: string,
    mode?: SessionLoadMode,
    replayAnimated?: boolean,
    turnIndex?: number
  ) => Promise<void>;
  openProjectFromBackground: (workspacePath: string, agent?: AgentKind) => Promise<void>;
  setCliChatOpen: (open: boolean) => void;
  setCliChatAgent: (agent: CliAgentId) => void;
  setCliChatModel: (agent: CliAgentId, model: string | null) => void;
  setCliChatMode: (agent: CliAgentId, mode: CliExecutionMode) => void;
  clearCliChat: () => void;
  selectCliChatConversation: (convId: string) => void;
  deleteCliChatConversation: (convId: string) => void;
  resumeProjectSessionInCliChat: (session: DiscoveredSession) => Promise<void>;
  sendCliChatPrompt: (prompt: string) => Promise<void>;
  cancelCliChatRequest: () => Promise<void>;
  handleCliChatEvent: (evt: CliChatStreamEvent) => void;
  switchSession: (nextSessionId: string | null) => Promise<void>;
  setActiveTab: (tabId: string, userInitiated?: boolean) => void;
  closeTab: (tabId: string) => void;
  consumeTabJob: (tabId: string, jobId: string, settledContent?: string) => void;
  clearTabLiveSpotlight: (tabId: string, tick?: number) => void;
  resetSession: () => void;
  replayCurrentSession: () => void;
  setTerminalOpen: (open: boolean) => void;
  setManualPausedFollow: (paused: boolean) => void;
  setDiffViewOpen: (open: boolean) => void;
  setDiffLayout: (layout: DiffLayoutMode) => void;
  setDiffScope: (scope: DiffScopeMode) => void;
  setDiffCounterScope: (scope: DiffCounterScope) => void;
  setExplorerCollapsed: (collapsed: boolean) => void;
  setActivityCollapsed: (collapsed: boolean) => void;
  setHackerDeckOpen: (open: boolean) => void;
  toggleHackerDeckOpen: () => void;
  dismissProjectSwitchNotice: () => void;
  dismissIncomingActivityPrompt: () => void;
  acceptIncomingActivityPrompt: () => Promise<void>;
  dismissExternalProjectRead: (workspacePath: string) => void;
  clearExternalProjectReads: () => void;
  dismissMultiSessionPrompt: () => void;
  setGitDiffStats: (statsMap: Record<string, GitFileNumstat>) => void;
  refreshProjectAnalysis: () => Promise<void>;
  refreshWorkspaceBundle: () => Promise<void>;
  openProjectGraph: (focusFilePath?: string | null, mode?: 'visual' | 'tree') => void;
  closeProjectGraph: () => void;
  setProjectGraphMode: (mode: 'visual' | 'tree') => void;
  setProjectGraphFocusFile: (filePath: string | null) => void;
  openCodeGuard: (focusFilePath?: string | null) => void;
  closeCodeGuard: () => void;
  openReasoningFlow: () => void;
  closeReasoningFlow: () => void;
  toggleReasoningFlow: () => void;
  startCinemaDemoTour: () => void;
  stopCinemaDemoTour: () => void;
  refreshCodeGuardReport: () => Promise<void>;
  runDeepCodeGuard: (toolIds?: DeepCheckToolId[]) => Promise<void>;
  installDeepCodeGuardTool: (toolId: DeepCheckToolId) => Promise<void>;
  cancelDeepCodeGuardInstall: (toolId: DeepCheckToolId) => Promise<void>;
  handleDeepCheckInstallEvent: (evt: DeepCheckInstallStreamEvent) => void;
  auditLiveFile: (filePath: string, content: string) => Promise<void>;
  dismissCodeGuardLiveAlert: () => void;
  openFileFromDisk: (filePath: string) => Promise<void>;
  openChangeInDiff: (filePath: string) => void;
  setXrayEnabled: (enabled: boolean) => void;
  jumpToFileLine: (filePath: string, line: number) => Promise<void>;
  clearPendingJump: () => void;
  openFileWithReadRange: (
    filePath: string,
    startLine: number,
    endLine: number,
    enableXray?: boolean
  ) => Promise<void>;
  clearHighlightedReadRange: () => void;
  ingestEvent: (event: ShowCodeEvent) => void;
  ingestEventsBatch: (events: ShowCodeEvent[]) => void;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  settingsOpen: false,
  settingsInitialTab: null,
  cliDockOpen: false,
  activeCliAgent: null,
  guiSplitState: {
    attached: false,
    visible: false,
    window: null,
    side: DEFAULT_SETTINGS.agentDock.side,
    ratioPercent: DEFAULT_SETTINGS.agentDock.splitRatio,
  },
  isMaximized: false,
  workspacePath: null,
  tabs: [],
  paneOrder: [],
  lastActivePaneId: null,
  lastActivePaneTick: 0,
  activeTabId: null,
  events: [],
  fileTree: [],
  terminalLines: [],
  terminalOpen: false,
  agentStatus: {
    agent: 'antigravity',
    status: 'idle',
    message: '',
  },
  stats: {
    filesTouched: 0,
    linesAdded: 0,
    linesRemoved: 0,
  },
  touchedFilesSet: {},
  manualPausedFollow: false,
  fileChanges: {},
  currentTurnId: 0,
  diffCounterScope: 'last-turn',
  explorerCollapsed: false,
  activityCollapsed: false,
  hackerDeckOpen: false,
  workspaceSnapshots: {},
  projectSwitchNotice: null,
  incomingActivityPrompt: null,
  externalProjectReads: {},
  multiSessionPromptDismissed: false,
  gitDiffStats: {},
  projectAnalysis: null,
  projectAnalysisLoading: false,
  projectGraphOpen: false,
  projectGraphMode: 'visual',
  projectGraphFocusFile: null,
  codeGuardOpen: false,
  reasoningFlowOpen: false,
  reasoningFlowFocusTick: 0,
  cinemaDemoTourActive: false,
  codeGuardFocusFile: null,
  codeGuardReport: null,
  codeGuardLoading: false,
  codeGuardFileIssues: {},
  codeGuardLiveAlert: null,
  deepCheckReport: null,
  deepCheckRunning: false,
  deepCheckInstalling: {},
  deepCheckInstallLogs: {},
  deepCheckInstallOutcome: {},
  diffViewOpen: false,
  diffLayout: 'side-by-side',
  diffScope: 'session',
  xrayEnabled: false,
  pendingJumpLocation: null,
  highlightedReadRange: null,
  adapterStatus: {
    antigravity: 'listening',
    claudeCode: 'listening',
    codex: 'listening',
    opencode: 'listening',
    hermes: 'listening',
    zadloop: 'listening',
    zcode: 'listening',
    vscode: 'listening',
    universalFs: 'listening',
    localServerPort: 47821,
    claudeHooksInstalled: false,
    vscodeBridgeInstalled: false,
    activeWorkspace: null,
    pinnedSessionId: null,
  },
  discoveredSessions: [],
  workspaceSessions: [],
  loadedSessionMeta: null,
  loadingSessionHistory: false,
  cliChatOpen: false,
  cliChatAgent: 'claude',
  cliChatMessages: [],
  cliChatSessionIds: {},
  cliChatModels: {},
  cliChatDetectedModels: {},
  cliChatModes: {},
  activeCliChatId: {
    claude: null,
    codex: null,
    agy: null,
    opencode: null,
    hermes: null,
  },
  cliChatHistory: loadSavedCliChatHistory(),
  cliChatActiveRequestId: null,
  selectedSessionId: null,
  sessionSnapshots: {},

  hydrateSettings: (settings) => {
    applyThemeToDocument(
      settings.theme,
      settings.hackerScanlines,
      settings.hackerMode?.enabled ?? false,
      settings.hackerMode?.rainMode ?? 'side-panel',
      resolveCinemaThemeOverride(settings)
    );
    set((state) => ({
      settings,
      settingsLoaded: true,
      guiSplitState: state.guiSplitState.attached
        ? state.guiSplitState
        : {
            ...state.guiSplitState,
            side: settings.agentDock?.side ?? 'left',
            ratioPercent: settings.agentDock?.splitRatio ?? 35,
          },
    }));
  },

  updateSettings: async (patch) => {
    const prev = get().settings;
    let effectivePatch = patch;

    // If user enables autoSwitchTheme while Hacker Mode is already ON, switch immediately
    if (
      patch.hackerMode?.autoSwitchTheme === true &&
      (patch.hackerMode.enabled ?? prev.hackerMode.enabled)
    ) {
      const targetTheme = patch.theme ?? prev.theme;
      if (!(THEMES[targetTheme]?.isHacker ?? false)) {
        effectivePatch = {
          ...patch,
          theme: 'hacker-green',
          hackerMode: {
            ...prev.hackerMode,
            ...patch.hackerMode,
            previousTheme: targetTheme,
          },
        };
      }
    }

    const optimistic = mergeAppSettings(prev, effectivePatch);
    applyThemeToDocument(
      optimistic.theme,
      optimistic.hackerScanlines,
      optimistic.hackerMode.enabled,
      optimistic.hackerMode.rainMode ?? 'side-panel',
      resolveCinemaThemeOverride(optimistic)
    );
    set({ settings: optimistic });

    if (typeof window !== 'undefined' && window.showcode) {
      const persisted = await window.showcode.updateSettings(effectivePatch);
      applyThemeToDocument(
        persisted.theme,
        persisted.hackerScanlines,
        persisted.hackerMode.enabled,
        persisted.hackerMode.rainMode ?? 'side-panel',
        resolveCinemaThemeOverride(persisted)
      );
      set({ settings: persisted });
    }
  },

  toggleHackerMode: async () => {
    const current = get().settings;
    const nextEnabled = !current.hackerMode.enabled;
    const patch: Partial<AppSettings> = {
      hackerMode: {
        ...current.hackerMode,
        enabled: nextEnabled,
      },
    };

    if (current.hackerMode.autoSwitchTheme) {
      if (nextEnabled) {
        const isAlreadyHackerTheme = THEMES[current.theme]?.isHacker ?? false;
        patch.hackerMode!.previousTheme = isAlreadyHackerTheme
          ? current.hackerMode.previousTheme
          : current.theme;
        patch.theme = isAlreadyHackerTheme ? current.theme : ('hacker-green' as ThemeId);
      } else {
        if (current.hackerMode.previousTheme) {
          patch.theme = current.hackerMode.previousTheme;
        }
        patch.hackerMode!.previousTheme = null;
      }
    }

    await get().updateSettings(patch);
  },

  setSettingsOpen: (open, initialTab) =>
    set({ settingsOpen: open, settingsInitialTab: open ? (initialTab ?? null) : null }),
  setCliDockOpen: (open) => set({ cliDockOpen: open }),
  openCliAgent: (agent) => set({ activeCliAgent: agent, cliDockOpen: true }),
  closeCliPanel: () => set({ cliDockOpen: false, activeCliAgent: null }),
  setGuiSplitState: (guiSplitState) => set({ guiSplitState }),
  setIsMaximized: (isMaximized) => set({ isMaximized }),
  setAdapterStatus: (adapterStatus) => set({ adapterStatus }),
  setDiscoveredSessions: (discoveredSessions) => set({ discoveredSessions }),

  refreshWorkspaceSessions: async (workspacePath) => {
    if (!workspacePath || typeof window === 'undefined' || !window.showcode) {
      set({ workspaceSessions: [] });
      return;
    }
    try {
      const list = await window.showcode.listWorkspaceSessions(workspacePath);
      if (get().workspacePath === workspacePath) {
        set({ workspaceSessions: list });
      }
    } catch {
      // Ignore transient errors
    }
  },

  setLoadedSessionMeta: (meta) =>
    set((state) => ({
      loadedSessionMeta: meta,
      selectedSessionId: meta?.ok ? meta.sessionId : state.selectedSessionId,
    })),

  loadProjectSession: async (
    sessionId,
    mode = 'last-3-turns',
    replayAnimated = false,
    turnIndex
  ) => {
    if (typeof window === 'undefined' || !window.showcode) return;
    cancelLiveReplay();
    set({
      loadingSessionHistory: true,
      selectedSessionId: sessionId,
      tabs: [],
      paneOrder: [],
      lastActivePaneId: null,
      lastActivePaneTick: 0,
      activeTabId: null,
      events: [],
      terminalLines: [],
      terminalOpen: false,
      stats: { filesTouched: 0, linesAdded: 0, linesRemoved: 0 },
      touchedFilesSet: {},
      manualPausedFollow: false,
      fileChanges: {},
      currentTurnId: 0,
      diffViewOpen: false,
      projectGraphOpen: false,
      externalProjectReads: {},
      highlightedReadRange: null,
    });
    try {
      const result = await window.showcode.loadSessionHistory(
        sessionId,
        mode,
        replayAnimated,
        turnIndex
      );
      set({ loadedSessionMeta: result, loadingSessionHistory: false });
    } catch {
      set({ loadingSessionHistory: false });
    }
  },

  // Jumps straight to the active live turn first (fastest possible open from Windows notification),
  // then silently backfills the preceding 2 turns into the timeline without flickering any pane.
  openProjectFromBackground: async (workspacePath, agent) => {
    if (typeof window === 'undefined' || !window.showcode || !workspacePath) return;
    await window.showcode.selectWorkspace(workspacePath, agent);
    const sessions = await window.showcode.listWorkspaceSessions(workspacePath);
    if (sessions.length === 0) return;

    const sorted = [...sessions].sort((a, b) => b.lastActiveAt - a.lastActiveAt);
    const chosen =
      (agent ? sorted.find((s) => s.agent === agent) : undefined) ?? sorted[0]!;

    const turns = await window.showcode.listSessionTurns(chosen.id);
    if (turns.length <= 1) {
      await get().loadProjectSession(chosen.id, 'last-3-turns', false);
      return;
    }

    const latestTurnIdx = turns[turns.length - 1]!.turnIndex;
    await get().loadProjectSession(chosen.id, 'single-turn', false, latestTurnIdx);

    // Backfill the prior 2 turns smoothly in the background while staying on the same session
    const targetSessionId = chosen.id;
    window.setTimeout(async () => {
      if (get().selectedSessionId !== targetSessionId) return;
      const olderTurnIndices = turns
        .slice(Math.max(0, turns.length - 3), turns.length - 1)
        .map((tr) => tr.turnIndex)
        .reverse();
      if (olderTurnIndices.length === 0) return;

      const olderChunks = await Promise.all(
        olderTurnIndices.map((idx) =>
          window.showcode.getSessionTurnEvents(targetSessionId, idx).catch(() => [])
        )
      );
      if (get().selectedSessionId !== targetSessionId) return;

      const olderFlat = olderChunks.flat().reverse();
      if (olderFlat.length === 0) return;

      set((state) => {
        const seenIds = new Set(state.events.map((e) => e.id));
        const uniqueOlder = olderFlat.filter((e) => !seenIds.has(e.id));
        if (uniqueOlder.length === 0) return state;
        const meta = state.loadedSessionMeta;
        return {
          events: [...state.events, ...uniqueOlder],
          loadedSessionMeta: meta
            ? {
                ...meta,
                mode: 'last-3-turns',
                loadedTurns: Math.min(3, meta.totalTurns),
                hasMoreTurns: meta.totalTurns > 3,
              }
            : meta,
        };
      });
    }, 160);
  },

  setCliChatOpen: (open) => set({ cliChatOpen: open }),
  setCliChatAgent: (agent) => set({ cliChatAgent: agent }),
  setCliChatModel: (agent, model) =>
    set((state) => {
      const next = { ...state.cliChatModels };
      if (model && model.trim()) {
        next[agent] = model.trim();
      } else {
        delete next[agent];
      }
      return { cliChatModels: next };
    }),
  setCliChatMode: (agent, mode) =>
    set((state) => ({
      cliChatModes: { ...state.cliChatModes, [agent]: mode },
    })),
  clearCliChat: () =>
    set((state) => {
      const agent = state.cliChatAgent;
      const agentMsgs = state.cliChatMessages.filter((m) => m.agent === agent);
      let nextHistory = state.cliChatHistory;
      if (agentMsgs.length > 0) {
        const convId =
          state.activeCliChatId[agent] ??
          `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        nextHistory = upsertCliConversation(
          nextHistory,
          convId,
          agent,
          state.workspacePath,
          state.cliChatSessionIds[agent] ?? null,
          agentMsgs
        );
      }
      const nextSess = { ...state.cliChatSessionIds };
      delete nextSess[agent];
      return {
        cliChatMessages: state.cliChatMessages.filter((m) => m.agent !== agent),
        cliChatSessionIds: nextSess,
        activeCliChatId: { ...state.activeCliChatId, [agent]: null },
        cliChatHistory: nextHistory,
      };
    }),

  selectCliChatConversation: (convId) =>
    set((state) => {
      const target = state.cliChatHistory.find((c) => c.id === convId);
      if (!target) return state;

      const curAgent = state.cliChatAgent;
      const curMsgs = state.cliChatMessages.filter((m) => m.agent === curAgent);
      let nextHistory = state.cliChatHistory;
      if (curMsgs.length > 0) {
        const curConvId =
          state.activeCliChatId[curAgent] ??
          `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        nextHistory = upsertCliConversation(
          nextHistory,
          curConvId,
          curAgent,
          state.workspacePath,
          state.cliChatSessionIds[curAgent] ?? null,
          curMsgs
        );
      }

      const nextAgent = target.agent;
      const otherAgentMsgs = state.cliChatMessages.filter((m) => m.agent !== nextAgent);
      const restoredMsgs = target.messages.map((m) => ({
        ...m,
        agent: nextAgent,
        streaming: false,
      }));
      const nextSessIds = { ...state.cliChatSessionIds };
      if (target.cliSessionId) {
        nextSessIds[nextAgent] = target.cliSessionId;
      } else {
        delete nextSessIds[nextAgent];
      }

      return {
        cliChatOpen: true,
        cliChatAgent: nextAgent,
        cliChatMessages: [...otherAgentMsgs, ...restoredMsgs],
        cliChatSessionIds: nextSessIds,
        activeCliChatId: { ...state.activeCliChatId, [nextAgent]: target.id },
        cliChatHistory: nextHistory,
      };
    }),

  deleteCliChatConversation: (convId) =>
    set((state) => {
      const next = state.cliChatHistory.filter((c) => c.id !== convId);
      saveCliChatHistory(next);
      return { cliChatHistory: next };
    }),

  resumeProjectSessionInCliChat: async (session) => {
    if (typeof window === 'undefined' || !window.showcode) return;
    const transcript = await window.showcode.readSessionChatTranscript(session.id);
    if (
      !transcript ||
      transcript.agent === 'zadloop' ||
      transcript.agent === 'zcode' ||
      transcript.agent === 'vscode' ||
      transcript.agent === 'universal-fs'
    ) {
      return;
    }
    const targetCliAgent: CliAgentId =
      transcript.agent === 'claude-code'
        ? 'claude'
        : transcript.agent === 'antigravity'
          ? 'agy'
          : transcript.agent;

    set((state) => {
      const curAgent = state.cliChatAgent;
      const curMsgs = state.cliChatMessages.filter((m) => m.agent === curAgent);
      let nextHistory = state.cliChatHistory;
      if (curMsgs.length > 0) {
        const curConvId =
          state.activeCliChatId[curAgent] ??
          `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        nextHistory = upsertCliConversation(
          nextHistory,
          curConvId,
          curAgent,
          state.workspacePath,
          state.cliChatSessionIds[curAgent] ?? null,
          curMsgs
        );
      }

      const nextAgent = targetCliAgent;
      const convId = `proj_${session.id}`;
      const mappedMessages: CliChatMessage[] = transcript.messages.map((m, idx) => ({
        id: `${convId}_${idx}_${m.timestamp}`,
        role: m.role,
        agent: nextAgent,
        text: m.text,
        thinking: m.thinking,
        tools: m.tools,
        timestamp: m.timestamp,
      }));

      nextHistory = upsertCliConversation(
        nextHistory,
        convId,
        nextAgent,
        transcript.workspacePath,
        transcript.cliResumeId,
        mappedMessages,
        transcript.title
      );

      const nextSessIds = { ...state.cliChatSessionIds };
      if (transcript.cliResumeId) {
        nextSessIds[nextAgent] = transcript.cliResumeId;
      } else {
        delete nextSessIds[nextAgent];
      }

      const otherAgentMsgs = state.cliChatMessages.filter((m) => m.agent !== nextAgent);
      return {
        cliChatOpen: true,
        cliChatAgent: nextAgent,
        cliChatMessages: [...otherAgentMsgs, ...mappedMessages],
        cliChatSessionIds: nextSessIds,
        activeCliChatId: { ...state.activeCliChatId, [nextAgent]: convId },
        cliChatHistory: nextHistory,
      };
    });
  },

  sendCliChatPrompt: async (prompt) => {
    const clean = prompt.trim();
    if (!clean || typeof window === 'undefined' || !window.showcode) return;
    const state = get();
    if (state.cliChatActiveRequestId) return;

    const agent = state.cliChatAgent;
    const convId =
      state.activeCliChatId[agent] ??
      `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const requestId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    const userMsg: CliChatMessage = {
      id: `${requestId}_u`,
      role: 'user',
      agent,
      text: clean,
      timestamp: now,
    };
    const assistantMsg: CliChatMessage = {
      id: `${requestId}_a`,
      role: 'assistant',
      agent,
      text: '',
      thinking: '',
      tools: [],
      streaming: true,
      timestamp: now + 1,
    };

    set((s) => {
      const nextMsgs = [...s.cliChatMessages, userMsg, assistantMsg];
      const nextHistory = upsertCliConversation(
        s.cliChatHistory,
        convId,
        agent,
        s.workspacePath,
        s.cliChatSessionIds[agent] ?? null,
        nextMsgs.filter((m) => m.agent === agent)
      );
      return {
        cliChatMessages: nextMsgs,
        activeCliChatId: { ...s.activeCliChatId, [agent]: convId },
        cliChatHistory: nextHistory,
        cliChatActiveRequestId: requestId,
      };
    });

    await window.showcode.sendCliChat({
      requestId,
      agent,
      prompt: clean,
      cwd: state.workspacePath ?? undefined,
      sessionId: state.cliChatSessionIds[agent] ?? null,
      model: state.cliChatModels[agent] ?? null,
      mode: state.cliChatModes[agent] ?? 'default',
    });
  },

  cancelCliChatRequest: async () => {
    const reqId = get().cliChatActiveRequestId;
    if (!reqId || typeof window === 'undefined' || !window.showcode) return;
    await window.showcode.cancelCliChat(reqId);
  },

  handleCliChatEvent: (evt) =>
    set((state) => {
      let nextSessIds = state.cliChatSessionIds;
      if (evt.kind === 'session' && evt.sessionId) {
        nextSessIds = { ...nextSessIds, [evt.agent]: evt.sessionId };
      }
      let nextDetectedModels = state.cliChatDetectedModels;
      if (evt.model) {
        nextDetectedModels = { ...nextDetectedModels, [evt.agent]: evt.model };
      }

      const targetId = `${evt.requestId}_a`;
      const idx = state.cliChatMessages.findIndex((m) => m.id === targetId);
      if (idx === -1) {
        return {
          cliChatSessionIds: nextSessIds,
          cliChatDetectedModels: nextDetectedModels,
          cliChatActiveRequestId:
            evt.kind === 'done' && state.cliChatActiveRequestId === evt.requestId
              ? null
              : state.cliChatActiveRequestId,
        };
      }

      const nextMessages = [...state.cliChatMessages];
      const msg = { ...nextMessages[idx] };

      if (evt.kind === 'text' && evt.text) {
        msg.text = msg.text ? `${msg.text}\n${evt.text}` : evt.text;
      } else if (evt.kind === 'thinking' && evt.text) {
        msg.thinking = msg.thinking ? `${msg.thinking}\n${evt.text}` : evt.text;
      } else if (evt.kind === 'tool' && evt.text) {
        msg.tools = [...(msg.tools ?? []), evt.text];
      } else if (evt.kind === 'error' && evt.text) {
        msg.error = true;
        msg.text = msg.text ? `${msg.text}\n${evt.text}` : evt.text;
      } else if (evt.kind === 'done') {
        msg.streaming = false;
      }

      nextMessages[idx] = msg;

      let nextHistory = state.cliChatHistory;
      if (evt.kind === 'done' || evt.kind === 'session') {
        const convId = state.activeCliChatId[evt.agent];
        if (convId) {
          nextHistory = upsertCliConversation(
            nextHistory,
            convId,
            evt.agent,
            state.workspacePath,
            nextSessIds[evt.agent] ?? null,
            nextMessages.filter((m) => m.agent === evt.agent)
          );
        }
      }

      return {
        cliChatMessages: nextMessages,
        cliChatSessionIds: nextSessIds,
        cliChatDetectedModels: nextDetectedModels,
        cliChatHistory: nextHistory,
        cliChatActiveRequestId:
          evt.kind === 'done' && state.cliChatActiveRequestId === evt.requestId
            ? null
            : state.cliChatActiveRequestId,
      };
    }),
  switchSession: async (nextSessionId) => {
    const state = get();
    const prevKey = state.selectedSessionId ?? '__auto__';
    const nextKey = nextSessionId ?? '__auto__';

    if (state.settings.sessionSwitchBehavior === 'preserve-per-session') {
      const saved: SessionSnapshot = {
        workspacePath: state.workspacePath,
        tabs: state.tabs,
        paneOrder: state.paneOrder,
        lastActivePaneId: state.lastActivePaneId,
        lastActivePaneTick: state.lastActivePaneTick,
        activeTabId: state.activeTabId,
        events: state.events,
        fileTree: state.fileTree,
        terminalLines: state.terminalLines,
        terminalOpen: state.terminalOpen,
        agentStatus: state.agentStatus,
        stats: state.stats,
        touchedFilesSet: state.touchedFilesSet,
        fileChanges: state.fileChanges,
        currentTurnId: state.currentTurnId,
        diffViewOpen: state.diffViewOpen,
      };
      const nextSnapshots = { ...state.sessionSnapshots, [prevKey]: saved };
      const restored = nextSnapshots[nextKey];

      if (restored) {
        set({
          selectedSessionId: nextSessionId,
          sessionSnapshots: nextSnapshots,
          ...restored,
          lastActivePaneId: restored.activeTabId ?? null,
          lastActivePaneTick: 0,
          gitDiffStats: {},
          projectAnalysis: null,
          projectGraphOpen: false,
          projectGraphFocusFile: null,
          manualPausedFollow: false,
        });
      } else {
        set({
          selectedSessionId: nextSessionId,
          sessionSnapshots: nextSnapshots,
          workspacePath: null,
          tabs: [],
          paneOrder: [],
          lastActivePaneId: null,
          lastActivePaneTick: 0,
          activeTabId: null,
          events: [],
          fileTree: [],
          terminalLines: [],
          terminalOpen: false,
          stats: { filesTouched: 0, linesAdded: 0, linesRemoved: 0 },
          touchedFilesSet: {},
          fileChanges: {},
          currentTurnId: 0,
          gitDiffStats: {},
          projectAnalysis: null,
          projectGraphOpen: false,
          projectGraphFocusFile: null,
          diffViewOpen: false,
          manualPausedFollow: false,
          agentStatus: { agent: 'antigravity', status: 'idle', message: '' },
        });
      }
    } else {
      set({
        selectedSessionId: nextSessionId,
        workspacePath: null,
        tabs: [],
        paneOrder: [],
        lastActivePaneId: null,
        lastActivePaneTick: 0,
        activeTabId: null,
        events: [],
        fileTree: [],
        terminalLines: [],
        terminalOpen: false,
        stats: { filesTouched: 0, linesAdded: 0, linesRemoved: 0 },
        touchedFilesSet: {},
        fileChanges: {},
        currentTurnId: 0,
        gitDiffStats: {},
        projectAnalysis: null,
        projectGraphOpen: false,
        projectGraphFocusFile: null,
        diffViewOpen: false,
        manualPausedFollow: false,
        agentStatus: { agent: 'antigravity', status: 'idle', message: '' },
      });
    }

    if (typeof window !== 'undefined' && window.showcode) {
      await window.showcode.selectSession(nextSessionId);
    }
  },

  setActiveTab: (tabId, userInitiated = false) =>
    set((state) => ({
      activeTabId: tabId,
      projectGraphOpen: false,
      manualPausedFollow: userInitiated ? true : state.manualPausedFollow,
    })),

  closeTab: (tabId) =>
    set((state) => {
      const remaining = state.tabs.filter((t) => t.id !== tabId);
      const nextPaneOrder = state.paneOrder.filter((id) => id !== tabId);
      const nextActive =
        state.activeTabId === tabId
          ? remaining[remaining.length - 1]?.id ?? null
          : state.activeTabId;
      return { tabs: remaining, paneOrder: nextPaneOrder, activeTabId: nextActive };
    }),

  consumeTabJob: (tabId, jobId, settledContent) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const remainingQueue = tab.animationQueue.filter((j) => j.id !== jobId);
        return {
          ...tab,
          renderedContent:
            settledContent !== undefined ? settledContent : tab.renderedContent,
          animationQueue: remainingQueue,
        };
      }),
    })),

  clearTabLiveSpotlight: (tabId, tick) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId || !tab.liveSpotlight) return tab;
        if (tick !== undefined && tab.liveSpotlight.tick !== tick) return tab;
        return { ...tab, liveSpotlight: null };
      }),
    })),

  setTerminalOpen: (open) => set({ terminalOpen: open }),
  resetSession: () => {
    cancelLiveReplay();
    set({
      tabs: [],
      paneOrder: [],
      lastActivePaneId: null,
      lastActivePaneTick: 0,
      activeTabId: null,
      events: [],
      terminalLines: [],
      terminalOpen: false,
      stats: { filesTouched: 0, linesAdded: 0, linesRemoved: 0 },
      touchedFilesSet: {},
      manualPausedFollow: false,
      fileChanges: {},
      currentTurnId: 0,
      gitDiffStats: {},
      projectGraphOpen: false,
      projectGraphFocusFile: null,
      codeGuardOpen: false,
      codeGuardFocusFile: null,
      codeGuardReport: null,
      codeGuardFileIssues: {},
      codeGuardLiveAlert: null,
      deepCheckReport: null,
      deepCheckRunning: false,
      deepCheckInstalling: {},
      deepCheckInstallLogs: {},
      deepCheckInstallOutcome: {},
      diffViewOpen: false,
      incomingActivityPrompt: null,
      externalProjectReads: {},
      agentStatus: { agent: 'antigravity', status: 'idle', message: '' },
    });
  },
  replayCurrentSession: () => {
    const currentEvents = get().events;
    if (currentEvents.length === 0) return;
    cancelLiveReplay();
    const chronological: ShowCodeEvent[] = currentEvents
      .slice()
      .reverse()
      .map((evt) => ({ ...evt, hydrated: false }));

    set({
      tabs: [],
      paneOrder: [],
      lastActivePaneId: null,
      lastActivePaneTick: 0,
      activeTabId: null,
      events: [],
      terminalLines: [],
      terminalOpen: false,
      stats: { filesTouched: 0, linesAdded: 0, linesRemoved: 0 },
      touchedFilesSet: {},
      manualPausedFollow: false,
      fileChanges: {},
      currentTurnId: 0,
      diffViewOpen: false,
      projectGraphOpen: false,
      highlightedReadRange: null,
    });

    let cursor = 0;
    const chunkSize = 2;
    const step = () => {
      if (cursor >= chronological.length) {
        liveReplayTimer = null;
        return;
      }
      const slice = chronological.slice(cursor, cursor + chunkSize);
      cursor += chunkSize;
      get().ingestEventsBatch(slice);
      if (cursor < chronological.length) {
        liveReplayTimer = setTimeout(step, 140);
      } else {
        liveReplayTimer = null;
      }
    };
    step();
  },
  setManualPausedFollow: (paused) => set({ manualPausedFollow: paused }),
  setDiffViewOpen: (open) => set({ diffViewOpen: open }),
  setDiffLayout: (layout) => set({ diffLayout: layout }),
  setDiffScope: (scope) => set({ diffScope: scope }),
  setDiffCounterScope: (scope) =>
    set((state) => {
      const projected = projectScopedFileCounts(
        state.fileChanges,
        state.tabs,
        state.currentTurnId,
        scope,
        state.gitDiffStats
      );
      return {
        diffCounterScope: scope,
        fileChanges: projected.fileChanges,
        tabs: projected.tabs,
        stats: projected.stats,
      };
    }),
  setExplorerCollapsed: (collapsed) => set({ explorerCollapsed: collapsed }),
  setActivityCollapsed: (collapsed) => set({ activityCollapsed: collapsed }),
  setHackerDeckOpen: (open) => set({ hackerDeckOpen: open }),
  toggleHackerDeckOpen: () => set((s) => ({ hackerDeckOpen: !s.hackerDeckOpen })),
  dismissProjectSwitchNotice: () => set({ projectSwitchNotice: null }),
  dismissIncomingActivityPrompt: () => set({ incomingActivityPrompt: null }),
  acceptIncomingActivityPrompt: async () => {
    const prompt = get().incomingActivityPrompt;
    if (!prompt) return;
    set({ incomingActivityPrompt: null });
    await window.showcode.selectWorkspace(prompt.targetWorkspacePath, prompt.targetAgent);
  },
  dismissExternalProjectRead: (workspacePath) =>
    set((state) => {
      const key = normalizePathForMatch(workspacePath);
      if (!(key in state.externalProjectReads)) return state;
      const next = { ...state.externalProjectReads };
      delete next[key];
      return { externalProjectReads: next };
    }),
  clearExternalProjectReads: () => set({ externalProjectReads: {} }),
  dismissMultiSessionPrompt: () => set({ multiSessionPromptDismissed: true }),

  setGitDiffStats: (statsMap) =>
    set((state) => {
      if (state.diffCounterScope !== 'git') {
        return { gitDiffStats: statsMap };
      }
      const projected = projectScopedFileCounts(
        state.fileChanges,
        state.tabs,
        state.currentTurnId,
        'git',
        statsMap
      );
      return {
        gitDiffStats: statsMap,
        fileChanges: projected.fileChanges,
        tabs: projected.tabs,
        stats: projected.stats,
      };
    }),

  refreshProjectAnalysis: async () => {
    const wp = get().workspacePath;
    if (!wp || typeof window === 'undefined' || !window.showcode) return;
    set({ projectAnalysisLoading: true });
    try {
      const analysis = await window.showcode.analyzeWorkspace(wp);
      if (get().workspacePath === wp) {
        set({ projectAnalysis: analysis, projectAnalysisLoading: false });
      } else {
        set({ projectAnalysisLoading: false });
      }
    } catch {
      set({ projectAnalysisLoading: false });
    }
  },

  refreshWorkspaceBundle: async () => {
    const wp = get().workspacePath;
    if (!wp || typeof window === 'undefined' || !window.showcode) return;
    const reqId = ++codeGuardScanSeq;
    set({ codeGuardLoading: true, projectAnalysisLoading: true });
    try {
      const bundle = await window.showcode.scanWorkspaceBundle(wp);
      if (reqId !== codeGuardScanSeq) return;
      if (get().workspacePath === wp && bundle) {
        const grouped: Record<string, CodeGuardIssue[]> = {};
        if (bundle.codeGuardReport) {
          for (const iss of bundle.codeGuardReport.issues) {
            const key = normalizePathForMatch(iss.filePath);
            if (!grouped[key]) grouped[key] = [];
            grouped[key]!.push(iss);
          }
        }
        set({
          projectAnalysis: bundle.analysis ?? get().projectAnalysis,
          projectAnalysisLoading: false,
          codeGuardReport: bundle.codeGuardReport,
          codeGuardFileIssues: grouped,
          codeGuardLoading: false,
        });
      } else {
        set({ codeGuardLoading: false, projectAnalysisLoading: false });
      }
    } catch {
      if (reqId === codeGuardScanSeq) {
        set({ codeGuardLoading: false, projectAnalysisLoading: false });
      }
    }
  },

  openProjectGraph: (focusFilePath, mode) => {
    const state = get();
    set({
      projectGraphOpen: true,
      codeGuardOpen: false,
      ...(state.settings.reasoningFlowPosition === 'fullscreen'
        ? { reasoningFlowOpen: false }
        : {}),
      projectGraphFocusFile:
        focusFilePath !== undefined ? focusFilePath : state.projectGraphFocusFile,
      projectGraphMode: mode ?? state.projectGraphMode,
    });
    if (!state.projectAnalysis && !state.projectAnalysisLoading && state.workspacePath) {
      void get().refreshProjectAnalysis();
    }
  },

  closeProjectGraph: () => set({ projectGraphOpen: false }),
  setProjectGraphMode: (mode) => set({ projectGraphMode: mode }),
  setProjectGraphFocusFile: (filePath) => set({ projectGraphFocusFile: filePath }),

  openCodeGuard: (focusFilePath) => {
    const state = get();
    set({
      codeGuardOpen: true,
      projectGraphOpen: false,
      ...(state.settings.reasoningFlowPosition === 'fullscreen'
        ? { reasoningFlowOpen: false }
        : {}),
      codeGuardFocusFile:
        focusFilePath !== undefined ? focusFilePath : null,
    });
    if (state.workspacePath && !state.codeGuardLoading && !state.codeGuardReport) {
      void get().refreshWorkspaceBundle();
    }
  },

  closeCodeGuard: () => set({ codeGuardOpen: false, codeGuardFocusFile: null }),

  openReasoningFlow: () => {
    const state = get();
    const isFull = (state.settings.reasoningFlowPosition ?? 'fullscreen') === 'fullscreen';
    set({
      reasoningFlowOpen: true,
      reasoningFlowFocusTick: state.reasoningFlowFocusTick + 1,
      ...(isFull ? { codeGuardOpen: false, projectGraphOpen: false } : {}),
    });
  },

  closeReasoningFlow: () => set({ reasoningFlowOpen: false }),

  toggleReasoningFlow: () => {
    const state = get();
    if (state.reasoningFlowOpen) {
      set({ reasoningFlowOpen: false });
    } else {
      get().openReasoningFlow();
    }
  },

  startCinemaDemoTour: () => set({ cinemaDemoTourActive: true }),
  stopCinemaDemoTour: () => set({ cinemaDemoTourActive: false }),

  refreshCodeGuardReport: async () => {
    const wp = get().workspacePath;
    if (!wp || typeof window === 'undefined' || !window.showcode) return;
    const reqId = ++codeGuardScanSeq;
    set({ codeGuardLoading: true });
    try {
      const report = await window.showcode.auditWorkspaceCodeGuard(wp);
      if (reqId !== codeGuardScanSeq) return;
      if (get().workspacePath === wp && report) {
        const grouped: Record<string, CodeGuardIssue[]> = {};
        for (const iss of report.issues) {
          const key = normalizePathForMatch(iss.filePath);
          if (!grouped[key]) grouped[key] = [];
          grouped[key]!.push(iss);
        }
        set({
          codeGuardReport: report,
          codeGuardFileIssues: grouped,
          codeGuardLoading: false,
        });
      } else {
        set({ codeGuardLoading: false });
      }
    } catch {
      if (reqId === codeGuardScanSeq) {
        set({ codeGuardLoading: false });
      }
    }
  },

  runDeepCodeGuard: async (toolIds) => {
    const wp = get().workspacePath;
    if (!wp || typeof window === 'undefined' || !window.showcode?.runDeepCodeGuard) return;
    const reqId = ++deepCheckScanSeq;
    set({ deepCheckRunning: true });
    try {
      const report = await window.showcode.runDeepCodeGuard(wp, toolIds);
      if (reqId !== deepCheckScanSeq) return;
      if (get().workspacePath === wp && report) {
        const prev = get().deepCheckReport;
        if (toolIds && toolIds.length > 0 && prev && prev.workspacePath === report.workspacePath) {
          const replaceSet = new Set(toolIds);
          const mergedResults = [
            ...prev.results.filter((r) => !replaceSet.has(r.toolId)),
            ...report.results,
          ];
          const mergedIssues = [
            ...prev.issues.filter((i) => !i.toolId || !replaceSet.has(i.toolId)),
            ...report.issues,
          ];
          set({
            deepCheckReport: {
              ...report,
              results: mergedResults,
              issues: mergedIssues,
            },
            deepCheckRunning: false,
          });
        } else {
          set({ deepCheckReport: report, deepCheckRunning: false });
        }
      } else {
        set({ deepCheckRunning: false });
      }
    } catch {
      if (reqId === deepCheckScanSeq) {
        set({ deepCheckRunning: false });
      }
    }
  },

  installDeepCodeGuardTool: async (toolId) => {
    const wp = get().workspacePath;
    if (!wp || typeof window === 'undefined' || !window.showcode?.installDeepCheckTool) return;
    set((state) => ({
      deepCheckInstalling: { ...state.deepCheckInstalling, [toolId]: true },
      deepCheckInstallLogs: { ...state.deepCheckInstallLogs, [toolId]: [] },
      deepCheckInstallOutcome: Object.fromEntries(
        Object.entries(state.deepCheckInstallOutcome).filter(([k]) => k !== toolId)
      ),
    }));
    await window.showcode.installDeepCheckTool(wp, toolId);
  },

  cancelDeepCodeGuardInstall: async (toolId) => {
    if (typeof window === 'undefined' || !window.showcode?.cancelDeepCheckInstall) return;
    await window.showcode.cancelDeepCheckInstall(toolId);
  },

  handleDeepCheckInstallEvent: (evt) => {
    set((state) => {
      const nextLogs = { ...state.deepCheckInstallLogs };
      const existing = nextLogs[evt.toolId] ?? [];
      if (evt.text) {
        nextLogs[evt.toolId] = [...existing, evt.text].slice(-120);
      }
      if (evt.kind === 'done') {
        const nextInstalling = { ...state.deepCheckInstalling, [evt.toolId]: false };
        const nextOutcome = {
          ...state.deepCheckInstallOutcome,
          [evt.toolId]: {
            verified: Boolean(evt.verified),
            version: evt.version ?? null,
            exitCode: evt.exitCode,
            cancelled: evt.cancelled,
          },
        };
        const nextReport = state.deepCheckReport
          ? {
              ...state.deepCheckReport,
              tools: state.deepCheckReport.tools.map((tool) =>
                tool.id === evt.toolId && evt.verified
                  ? {
                      ...tool,
                      installed: true,
                      version: evt.version ?? tool.version,
                      resolvedPath: evt.resolvedPath ?? tool.resolvedPath,
                    }
                  : tool
              ),
            }
          : null;
        return {
          deepCheckInstallLogs: nextLogs,
          deepCheckInstalling: nextInstalling,
          deepCheckInstallOutcome: nextOutcome,
          deepCheckReport: nextReport,
        };
      }
      return { deepCheckInstallLogs: nextLogs };
    });
  },

  auditLiveFile: async (filePath, content) => {
    const state = get();
    const cg = state.settings.codeGuard ?? DEFAULT_SETTINGS.codeGuard;
    if (!cg.enabled || !cg.liveScanEnabled || typeof window === 'undefined' || !window.showcode) {
      return;
    }
    try {
      const issues = await window.showcode.auditFileCodeGuard(
        state.workspacePath,
        filePath,
        content
      );
      const normKey = normalizePathForMatch(filePath);
      const prevAlertId = lastGuardAlertIdByFile.get(normKey);

      set((cur) => {
        const nextMap = { ...cur.codeGuardFileIssues };
        if (issues.length > 0) {
          nextMap[normKey] = issues;
        } else {
          delete nextMap[normKey];
        }
        return { codeGuardFileIssues: nextMap };
      });

      if (issues.length === 0) {
        lastGuardAlertIdByFile.delete(normKey);
        return;
      }

      const secErr = issues.find((i) => i.category === 'security' && i.severity === 'error');
      const topWarnOrErr =
        secErr ??
        issues.find((i) => i.severity === 'error') ??
        issues.find((i) => i.severity === 'warning');

      const alertCandidate =
        cg.liveAlertMode === 'toast-all' ? topWarnOrErr : secErr;

      if (alertCandidate && alertCandidate.id !== prevAlertId) {
        lastGuardAlertIdByFile.set(normKey, alertCandidate.id);
        set({
          codeGuardLiveAlert: {
            id: `${alertCandidate.id}_${Date.now()}`,
            filePath,
            relativePath: alertCandidate.relativePath,
            issue: alertCandidate,
            totalInFile: issues.length,
            isSecurityError: Boolean(secErr),
            timestamp: Date.now(),
          },
        });
      }
    } catch {
      // Ignore transient IPC failure during rapid edits
    }
  },

  dismissCodeGuardLiveAlert: () => set({ codeGuardLiveAlert: null }),

  openFileFromDisk: async (filePath) => {
    const state = get();
    const existing = state.tabs.find((t) => t.filePath === filePath);
    if (existing) {
      set({
        activeTabId: existing.id,
        diffViewOpen: false,
        projectGraphOpen: false,
        manualPausedFollow: true,
      });
      return;
    }

    if (typeof window === 'undefined' || !window.showcode) return;
    const payload = await window.showcode.readFileForView(filePath);
    if (!payload) return;

    set((curr) => {
      const again = curr.tabs.find((t) => t.filePath === payload.filePath);
      if (again) {
        return {
          activeTabId: again.id,
          diffViewOpen: false,
          projectGraphOpen: false,
          manualPausedFollow: true,
        };
      }
      const newTab: EditorTab = {
        id: payload.filePath,
        filePath: payload.filePath,
        fileName: extractFileName(payload.filePath),
        content: payload.content,
        renderedContent: payload.content,
        animationQueue: [],
        language: payload.language,
        mode: 'read',
        lastActivityAt: Date.now(),
        linesAdded: 0,
        linesRemoved: 0,
      };
      return {
        tabs: [...curr.tabs, newTab],
        activeTabId: newTab.id,
        diffViewOpen: false,
        projectGraphOpen: false,
        manualPausedFollow: true,
      };
    });
  },

  openChangeInDiff: (filePath) =>
    set((state) => {
      const record = state.fileChanges[filePath];
      if (!record) return state;

      const existing = state.tabs.find((t) => t.filePath === filePath);
      const nextTabs = existing
        ? state.tabs
        : [
            ...state.tabs,
            {
              id: filePath,
              filePath,
              fileName: record.fileName,
              content: record.currentContent,
              renderedContent: record.currentContent,
              animationQueue: [],
              language: record.language,
              mode: 'edit' as const,
              lastActivityAt: record.updatedAt,
              linesAdded: record.linesAdded,
              linesRemoved: record.linesRemoved,
            },
          ];

      return {
        tabs: nextTabs,
        activeTabId: filePath,
        manualPausedFollow: true,
        projectGraphOpen: false,
        diffViewOpen: true,
      };
    }),

  setXrayEnabled: (enabled) => set({ xrayEnabled: enabled }),

  jumpToFileLine: async (filePath, line) => {
    const safeLine = Math.max(1, Math.floor(line || 1));
    const normTarget = normalizePathForMatch(filePath);
    const existing = get().tabs.find(
      (t) => normalizePathForMatch(t.filePath) === normTarget
    );
    if (existing) {
      set({
        activeTabId: existing.id,
        diffViewOpen: false,
        projectGraphOpen: false,
        manualPausedFollow: true,
        pendingJumpLocation: {
          filePath: existing.filePath,
          line: safeLine,
          tick: Date.now(),
        },
      });
      return;
    }

    await get().openFileFromDisk(filePath);
    const opened = get().tabs.find(
      (t) => normalizePathForMatch(t.filePath) === normTarget
    );
    set({
      pendingJumpLocation: {
        filePath: opened?.filePath ?? filePath,
        line: safeLine,
        tick: Date.now(),
      },
    });
  },

  clearPendingJump: () => set({ pendingJumpLocation: null }),

  openFileWithReadRange: async (filePath, startLine, endLine, enableXray = false) => {
    const safeStart = Math.max(1, Math.floor(startLine || 1));
    const safeEnd = Math.max(safeStart, Math.floor(endLine || safeStart));
    if (get().settings.displayMode === 'terminal-grid') {
      await get().updateSettings({ displayMode: 'review' });
    }
    if (enableXray) {
      set({ xrayEnabled: true });
    }
    await get().jumpToFileLine(filePath, safeStart);
    set({
      highlightedReadRange: {
        filePath,
        startLine: safeStart,
        endLine: safeEnd,
        tick: Date.now(),
      },
    });
  },

  clearHighlightedReadRange: () => set({ highlightedReadRange: null }),

  ingestEvent: (event) => {
    get().ingestEventsBatch([event]);
  },

  ingestEventsBatch: (batch) => {
    if (batch.length === 0) return;
    const pendingLiveAudits: Array<{ filePath: string; content: string }> = [];
    set((state) => {
      let nextEvents = state.events;
      let nextTabs = [...state.tabs];
      let nextPaneOrder = [...state.paneOrder];
      let nextLastActivePaneId = state.lastActivePaneId;
      let nextLastActivePaneTick = state.lastActivePaneTick;
      let nextActiveTabId = state.activeTabId;
      let nextFileTree = state.fileTree;
      let nextTerminalLines = state.terminalLines;
      let nextTerminalOpen = state.terminalOpen;
      let nextAgentStatus = state.agentStatus;
      let nextStats = { ...state.stats };
      let nextTouched: Record<string, true> = { ...state.touchedFilesSet };
      let nextFileChanges: Record<string, FileChangeRecord> = { ...state.fileChanges };
      let nextCurrentTurnId = state.currentTurnId;
      let nextWorkspaceSnapshots = state.workspaceSnapshots;
      let nextProjectSwitchNotice = state.projectSwitchNotice;
      let nextIncomingActivityPrompt = state.incomingActivityPrompt;
      let nextExternalProjectReads = state.externalProjectReads;
      let nextProjectGraphOpen = state.projectGraphOpen;
      let nextProjectGraphFocusFile = state.projectGraphFocusFile;
      let nextCodeGuardOpen = state.codeGuardOpen;
      let nextCodeGuardFocusFile = state.codeGuardFocusFile;
      let nextCodeGuardReport = state.codeGuardReport;
      let nextCodeGuardFileIssues = state.codeGuardFileIssues;
      let nextCodeGuardLiveAlert = state.codeGuardLiveAlert;
      let nextDeepCheckReport = state.deepCheckReport;
      let nextDeepCheckRunning = state.deepCheckRunning;
      let nextDiffViewOpen = state.diffViewOpen;
      let nextProjectAnalysis = state.projectAnalysis;
      let nextGitDiffStats = state.gitDiffStats;
      let nextWorkspace = state.workspacePath;
      let countsDirty = false;
      const treeStatusUpdates = new Map<string, FileTreeNode['status']>();

      const shouldStreamOpen =
        state.settings.fileOpenAnimation === 'stream-all' ||
        (state.settings.fileOpenAnimation === 'hacker-only-stream' &&
          state.settings.hackerMode.enabled);

      for (const event of batch) {
        if (event.type === 'workspace:activity-prompt') {
          if (!isUnsafeRendererWorkspace(event.targetWorkspacePath)) {
            nextIncomingActivityPrompt = {
              targetWorkspacePath: event.targetWorkspacePath,
              targetWorkspaceName: event.targetWorkspaceName,
              targetAgent: event.targetAgent,
              summary: event.summary,
              timestamp: event.timestamp,
            };
          }
          continue;
        }

        if (event.type === 'file:cursor') {
          const normPath = normalizePathForMatch(event.filePath);
          const idx = nextTabs.findIndex(
            (t) => normalizePathForMatch(t.filePath) === normPath
          );
          if (idx >= 0) {
            const targetTab = nextTabs[idx]!;
            const scope = state.settings.vscodeBridge?.spotlightScope ?? 'function';
            const lines = targetTab.renderedContent.replace(/\r\n/g, '\n').split('\n');
            const clampedLine = Math.max(1, Math.min(lines.length, event.line));
            const focusRange = computeFocusRange(
              lines,
              clampedLine,
              scope,
              targetTab.language
            );
            liveSpotlightSeq += 1;
            nextTabs[idx] = {
              ...targetTab,
              liveSpotlight: {
                tick: liveSpotlightSeq,
                kind: 'cursor',
                focusLine: clampedLine,
                focusStartLine: focusRange.startLine,
                focusEndLine: focusRange.endLine,
                lineChanges: [],
                deletedLineGhosts: [],
                updatedAt: event.timestamp,
              },
              lastActivityAt: event.timestamp,
            };
            if (!state.manualPausedFollow) {
              nextActiveTabId = targetTab.id;
            }
            if (!nextPaneOrder.includes(targetTab.id)) {
              nextPaneOrder = [...nextPaneOrder, targetTab.id];
            }
            nextLastActivePaneId = targetTab.id;
            nextLastActivePaneTick += 1;
          }
          continue;
        }

        if (
          event.agent === 'vscode' &&
          event.type === 'file:edit:apply' &&
          nextEvents[0]?.agent === 'vscode' &&
          nextEvents[0]?.type === 'file:edit:apply' &&
          nextEvents[0]?.filePath === event.filePath &&
          Math.abs(event.timestamp - nextEvents[0].timestamp) <= 2500
        ) {
          nextEvents = [
            {
              ...event,
              oldContent: nextEvents[0].oldContent,
            },
            ...nextEvents.slice(1),
          ];
        } else {
          nextEvents = [event, ...nextEvents].slice(0, 150);
        }
        if (!nextWorkspace && event.workspacePath && !isUnsafeRendererWorkspace(event.workspacePath)) {
          nextWorkspace = event.workspacePath;
        }
        const isHydrated = Boolean(event.hydrated);

        const upsertTab = (
          filePath: string,
          updates: Partial<EditorTab>,
          newJob?: TabAnimationJob
        ): string => {
          const idx = nextTabs.findIndex((t) => t.filePath === filePath);
          if (idx >= 0) {
            const existing = nextTabs[idx];
            nextTabs[idx] = {
              ...existing,
              ...updates,
              mode: existing.mode === 'edit' ? 'edit' : updates.mode ?? existing.mode,
              animationQueue: newJob
                ? [...existing.animationQueue, newJob]
                : updates.animationQueue ?? existing.animationQueue,
              lastActivityAt: event.timestamp,
            };
            return existing.id;
          }

          const newTab: EditorTab = {
            id: filePath,
            filePath,
            fileName: extractFileName(filePath),
            content: updates.content ?? '',
            renderedContent: updates.renderedContent ?? updates.content ?? '',
            animationQueue: newJob ? [newJob] : [],
            language: updates.language ?? guessLanguage(filePath),
            mode: updates.mode ?? 'read',
            lastActivityAt: event.timestamp,
            linesAdded: updates.linesAdded ?? 0,
            linesRemoved: updates.linesRemoved ?? 0,
            readRange: updates.readRange,
          };
          nextTabs.push(newTab);
          if (state.settings.displayMode !== 'terminal-grid') {
            const maxTabs = Math.max(4, state.settings.maxEditTabs + 2);
            if (nextTabs.length > maxTabs) {
              const readIdx = nextTabs.findIndex((t) => t.mode === 'read' && t.id !== newTab.id);
              if (readIdx >= 0) {
                nextTabs.splice(readIdx, 1);
              } else {
                nextTabs.shift();
              }
            }
          }
          return newTab.id;
        };

        const pinPane = (tabId: string) => {
          if (
            state.settings.displayMode !== 'terminal-grid' &&
            state.settings.parallelMode === 'latest-only'
          ) {
            // Fast-settle superseded background tabs in latest-only mode
            nextTabs = nextTabs.map((t) =>
              t.id !== tabId && t.animationQueue.length > 0
                ? { ...t, renderedContent: t.content, animationQueue: [] }
                : t
            );
          }
          // Preserve full non-destructive pane history so Scrollable mode retains every file (50–100+)
          if (!nextPaneOrder.includes(tabId)) {
            nextPaneOrder = [...nextPaneOrder, tabId];
          }
          nextLastActivePaneId = tabId;
          nextLastActivePaneTick += 1;
        };

        switch (event.type) {
          case 'turn:start': {
            nextCurrentTurnId = nextCurrentTurnId + 1;
            nextAgentStatus = {
              ...nextAgentStatus,
              agent: event.agent,
              status: isHydrated ? 'idle' : 'thinking',
              message: isHydrated
                ? nextAgentStatus.message
                : event.promptSummary || nextAgentStatus.message,
            };
            break;
          }

          case 'workspace:detected': {
            if (isUnsafeRendererWorkspace(event.workspacePath)) {
              break;
            }
            const prevWs = nextWorkspace;
            const switchedWorkspace =
              Boolean(prevWs) &&
              normalizePathForMatch(event.workspacePath) !==
                normalizePathForMatch(prevWs!);

            if (switchedWorkspace && prevWs) {
              const savedSnap: SessionSnapshot = {
                workspacePath: prevWs,
                tabs: nextTabs,
                paneOrder: nextPaneOrder,
                lastActivePaneId: nextLastActivePaneId,
                lastActivePaneTick: nextLastActivePaneTick,
                activeTabId: nextActiveTabId,
                events: nextEvents,
                fileTree: nextFileTree,
                terminalLines: nextTerminalLines,
                terminalOpen: nextTerminalOpen,
                agentStatus: nextAgentStatus,
                stats: nextStats,
                touchedFilesSet: nextTouched,
                fileChanges: nextFileChanges,
                currentTurnId: nextCurrentTurnId,
                diffViewOpen: nextDiffViewOpen,
              };
              const prevKey = normalizePathForMatch(prevWs);
              const nextKey = normalizePathForMatch(event.workspacePath);
              nextWorkspaceSnapshots = {
                ...nextWorkspaceSnapshots,
                [prevKey]: savedSnap,
              };

              const restored = nextWorkspaceSnapshots[nextKey];
              if (restored) {
                nextTabs = [...restored.tabs];
                nextPaneOrder = [...restored.paneOrder];
                nextLastActivePaneId = restored.lastActivePaneId;
                nextLastActivePaneTick = restored.lastActivePaneTick;
                nextActiveTabId = restored.activeTabId;
                nextEvents = [event, ...restored.events].slice(0, 150);
                nextTerminalLines = [...restored.terminalLines];
                nextTerminalOpen = restored.terminalOpen;
                nextFileChanges = { ...restored.fileChanges };
                nextCurrentTurnId = restored.currentTurnId;
                nextTouched = { ...restored.touchedFilesSet };
                nextStats = { ...restored.stats };
              } else {
                nextTabs = [];
                nextPaneOrder = [];
                nextLastActivePaneId = null;
                nextLastActivePaneTick = 0;
                nextActiveTabId = null;
                nextEvents = [event];
                nextTerminalLines = [];
                nextTerminalOpen = false;
                nextFileChanges = {};
                nextCurrentTurnId = 0;
                nextTouched = {};
                nextStats = { filesTouched: 0, linesAdded: 0, linesRemoved: 0 };
              }
              nextDiffViewOpen = false;
              nextProjectGraphOpen = false;
              nextProjectGraphFocusFile = null;
              nextCodeGuardOpen = false;
              nextCodeGuardFocusFile = null;
              nextCodeGuardReport = null;
              nextCodeGuardFileIssues = {};
              nextCodeGuardLiveAlert = null;
              nextDeepCheckReport = null;
              nextDeepCheckRunning = false;
              deepCheckScanSeq += 1;
              nextProjectAnalysis = null;
              nextGitDiffStats = {};
              countsDirty = false;
              treeStatusUpdates.clear();
              lastGuardAlertIdByFile.clear();
              nextProjectSwitchNotice = {
                fromName: extractFileName(prevWs),
                toName: extractFileName(event.workspacePath),
                workspacePath: event.workspacePath,
                agent: event.agent,
                timestamp: event.timestamp,
              };
            }

            nextWorkspace = event.workspacePath;
            const targetKey = normalizePathForMatch(event.workspacePath);
            if (
              switchedWorkspace ||
              (nextIncomingActivityPrompt &&
                normalizePathForMatch(nextIncomingActivityPrompt.targetWorkspacePath) === targetKey)
            ) {
              nextIncomingActivityPrompt = null;
            }
            if (targetKey in nextExternalProjectReads) {
              const filtered = { ...nextExternalProjectReads };
              delete filtered[targetKey];
              nextExternalProjectReads = filtered;
            }
            if (event.files) {
              nextFileTree = event.files;
            }
            nextAgentStatus = {
              ...nextAgentStatus,
              agent: event.agent,
            };
            break;
          }

          case 'workspace:external-read': {
            const extKey = normalizePathForMatch(event.externalWorkspacePath);
            if (nextWorkspace && normalizePathForMatch(nextWorkspace) === extKey) {
              break;
            }
            const existingGroup = nextExternalProjectReads[extKey];
            const newFile: ExternalProjectReadFile = {
              filePath: event.filePath,
              fileName: extractFileName(event.filePath),
              lineStart: event.lineStart,
              lineEnd: event.lineEnd,
              timestamp: event.timestamp,
            };
            const mergedFiles = [
              newFile,
              ...(existingGroup?.files ?? []).filter(
                (f) => normalizePathForMatch(f.filePath) !== normalizePathForMatch(event.filePath)
              ),
            ].slice(0, 30);
            nextExternalProjectReads = {
              ...nextExternalProjectReads,
              [extKey]: {
                workspacePath: event.externalWorkspacePath,
                workspaceName: event.externalWorkspaceName,
                agent: event.agent,
                files: mergedFiles,
                lastActivityAt: event.timestamp,
              },
            };
            break;
          }

          case 'agent:status': {
            if (
              !isHydrated &&
              state.settings.audio.enabled &&
              nextAgentStatus.status !== 'idle' &&
              event.status === 'idle'
            ) {
              playTaskComplete(state.settings.audio.volume);
            }
            nextAgentStatus = {
              agent: event.agent,
              status: isHydrated ? 'idle' : event.status,
              message: isHydrated
                ? event.status === 'idle'
                  ? event.message
                  : ''
                : event.message,
              model: event.model ?? nextAgentStatus.model,
            };
            break;
          }

          case 'file:open': {
            const existing = nextTabs.find((t) => t.filePath === event.filePath);
            if (!isHydrated && !existing && state.settings.audio.enabled) {
              playFileOpen(state.settings.audio.volume);
            }
            const alreadyHasContent = existing && existing.content === event.content;
            const job: TabAnimationJob | undefined =
              !isHydrated &&
              shouldStreamOpen &&
              !alreadyHasContent &&
              event.content.length > 0
                ? {
                    id: nextJobId('open'),
                    kind: 'stream-open',
                    targetContent: event.content,
                  }
                : undefined;

            const vscodeOpenSpotlight: LiveSpotlightState | undefined =
              event.agent === 'vscode' && !isHydrated && event.lineRange?.start
                ? (() => {
                    const lines = event.content.replace(/\r\n/g, '\n').split('\n');
                    const clamped = Math.max(1, Math.min(lines.length, event.lineRange!.start));
                    const scope = state.settings.vscodeBridge?.spotlightScope ?? 'function';
                    const focusRange = computeFocusRange(lines, clamped, scope, event.language);
                    liveSpotlightSeq += 1;
                    return {
                      tick: liveSpotlightSeq,
                      kind: 'cursor',
                      focusLine: clamped,
                      focusStartLine: focusRange.startLine,
                      focusEndLine: focusRange.endLine,
                      lineChanges: [],
                      deletedLineGhosts: [],
                      updatedAt: event.timestamp,
                    };
                  })()
                : undefined;

            const tabId = upsertTab(
              event.filePath,
              {
                content: event.content,
                ...(isHydrated
                  ? { renderedContent: event.content }
                  : existing
                    ? {}
                    : { renderedContent: job ? '' : event.content }),
                language: event.language,
                mode: event.mode,
                readRange: event.lineRange,
                ...(vscodeOpenSpotlight ? { liveSpotlight: vscodeOpenSpotlight } : {}),
              },
              job
            );
            if (!state.manualPausedFollow) {
              nextActiveTabId = tabId;
            }
            pinPane(tabId);
            treeStatusUpdates.set(event.filePath, 'active');
            break;
          }

          case 'file:read': {
            const job: TabAnimationJob | undefined = isHydrated
              ? undefined
              : {
                  id: nextJobId('read'),
                  kind: 'read-scan',
                  lineStart: event.lineStart,
                  lineEnd: event.lineEnd,
                };
            const existing = nextTabs.find((t) => t.filePath === event.filePath);
            const tabId = upsertTab(
              event.filePath,
              {
                ...(event.content !== undefined ? { content: event.content } : {}),
                ...((isHydrated || !existing) && event.content !== undefined
                  ? { renderedContent: event.content }
                  : {}),
                mode: 'read',
                readRange: { start: event.lineStart, end: event.lineEnd },
              },
              job
            );
            if (!state.manualPausedFollow) {
              nextActiveTabId = tabId;
            }
            pinPane(tabId);
            treeStatusUpdates.set(event.filePath, 'active');
            break;
          }

          case 'file:edit:start': {
            const tabId = upsertTab(event.filePath, {
              mode: 'edit',
              readRange: { start: event.lineStart, end: event.lineEnd },
            });
            if (!state.manualPausedFollow) {
              nextActiveTabId = tabId;
            }
            pinPane(tabId);
            treeStatusUpdates.set(event.filePath, 'active');
            break;
          }

          case 'file:edit:apply': {
            const existing = nextTabs.find((t) => t.filePath === event.filePath);
            const prevChange = nextFileChanges[event.filePath];
            const sessionOriginal =
              prevChange?.sessionOriginalContent ?? event.oldContent;
            const turnOriginal =
              prevChange && prevChange.turnId === nextCurrentTurnId
                ? prevChange.turnOriginalContent
                : event.oldContent;

            const turnNet = computeNetLineDiff(turnOriginal, event.newContent);
            const sessionNet = computeNetLineDiff(sessionOriginal, event.newContent);
            const gitStat =
              nextGitDiffStats[normalizePathForMatch(event.filePath)];
            const effectiveAdded =
              state.diffCounterScope === 'last-turn'
                ? turnNet.linesAdded
                : state.diffCounterScope === 'git' && gitStat
                  ? gitStat.added
                  : sessionNet.linesAdded;
            const effectiveRemoved =
              state.diffCounterScope === 'last-turn'
                ? turnNet.linesRemoved
                : state.diffCounterScope === 'git' && gitStat
                  ? gitStat.removed
                  : sessionNet.linesRemoved;

            const isVscodeDirectMirror = event.agent === 'vscode' && !isHydrated;
            let liveSpotlight: LiveSpotlightState | null = null;
            if (isVscodeDirectMirror) {
              const diff = computeInstantLiveDiff(
                event.oldContent,
                event.newContent,
                event.lineStart
              );
              const newLines = event.newContent.replace(/\r\n/g, '\n').split('\n');
              const scope = state.settings.vscodeBridge?.spotlightScope ?? 'function';
              const lang = existing?.language ?? guessLanguage(event.filePath);
              const focusRange = computeFocusRange(
                newLines,
                diff.focusLine,
                scope,
                lang
              );
              liveSpotlightSeq += 1;
              liveSpotlight = {
                tick: liveSpotlightSeq,
                kind: 'edit',
                focusLine: diff.focusLine,
                focusStartLine: focusRange.startLine,
                focusEndLine: focusRange.endLine,
                lineChanges: diff.lineChanges,
                deletedLineGhosts: diff.deletedLineGhosts,
                updatedAt: event.timestamp,
              };
            }
            const job: TabAnimationJob | undefined =
              isHydrated || isVscodeDirectMirror
                ? undefined
                : {
                    id: nextJobId('edit'),
                    kind: 'edit-diff',
                    oldContent: event.oldContent,
                    newContent: event.newContent,
                  };
            const tabId = upsertTab(
              event.filePath,
              {
                content: event.newContent,
                ...(isHydrated || isVscodeDirectMirror
                  ? {
                      renderedContent: event.newContent,
                      animationQueue: [],
                      liveSpotlight,
                    }
                  : {
                      liveSpotlight: null,
                      ...(!existing ? { renderedContent: event.oldContent } : {}),
                    }),
                mode: 'edit',
                linesAdded: effectiveAdded,
                linesRemoved: effectiveRemoved,
              },
              job
            );
            nextFileChanges[event.filePath] = {
              filePath: event.filePath,
              fileName: extractFileName(event.filePath),
              language: existing?.language ?? guessLanguage(event.filePath),
              changeType:
                prevChange?.changeType === 'created' ? 'created' : 'modified',
              sessionOriginalContent: sessionOriginal,
              lastEditBeforeContent: event.oldContent,
              currentContent: event.newContent,
              turnId: nextCurrentTurnId,
              turnOriginalContent: turnOriginal,
              turnLinesAdded: turnNet.linesAdded,
              turnLinesRemoved: turnNet.linesRemoved,
              sessionLinesAdded: sessionNet.linesAdded,
              sessionLinesRemoved: sessionNet.linesRemoved,
              linesAdded: effectiveAdded,
              linesRemoved: effectiveRemoved,
              editCount: (prevChange?.editCount ?? 0) + 1,
              updatedAt: event.timestamp,
            };
            if (!state.manualPausedFollow) {
              nextActiveTabId = tabId;
            }
            pinPane(tabId);
            nextTouched[event.filePath] = true;
            countsDirty = true;
            treeStatusUpdates.set(event.filePath, 'modified');
            if (
              !isHydrated &&
              (state.settings.codeGuard?.enabled ?? true) &&
              (state.settings.codeGuard?.liveScanEnabled ?? true)
            ) {
              pendingLiveAudits.push({
                filePath: event.filePath,
                content: event.newContent,
              });
            }
            break;
          }

          case 'file:create': {
            if (!isHydrated && state.settings.audio.enabled) {
              playFileOpen(state.settings.audio.volume);
            }
            const createdLineCount = event.content
              ? event.content.replace(/\r\n/g, '\n').split('\n').length
              : 0;
            const job: TabAnimationJob | undefined = isHydrated
              ? undefined
              : {
                  id: nextJobId('create'),
                  kind: 'create-type',
                  targetContent: event.content,
                };
            const tabId = upsertTab(
              event.filePath,
              {
                content: event.content,
                renderedContent: isHydrated ? event.content : '',
                language: event.language,
                mode: 'edit',
                linesAdded: createdLineCount,
                linesRemoved: 0,
              },
              job
            );
            nextFileChanges[event.filePath] = {
              filePath: event.filePath,
              fileName: extractFileName(event.filePath),
              language: event.language || guessLanguage(event.filePath),
              changeType: 'created',
              sessionOriginalContent: '',
              lastEditBeforeContent: '',
              currentContent: event.content,
              turnId: nextCurrentTurnId,
              turnOriginalContent: '',
              turnLinesAdded: createdLineCount,
              turnLinesRemoved: 0,
              sessionLinesAdded: createdLineCount,
              sessionLinesRemoved: 0,
              linesAdded: createdLineCount,
              linesRemoved: 0,
              editCount: 1,
              updatedAt: event.timestamp,
            };
            if (!state.manualPausedFollow) {
              nextActiveTabId = tabId;
            }
            pinPane(tabId);
            nextTouched[event.filePath] = true;
            countsDirty = true;
            treeStatusUpdates.set(event.filePath, 'created');
            if (
              !isHydrated &&
              (state.settings.codeGuard?.enabled ?? true) &&
              (state.settings.codeGuard?.liveScanEnabled ?? true)
            ) {
              pendingLiveAudits.push({
                filePath: event.filePath,
                content: event.content,
              });
            }
            break;
          }

          case 'file:delete': {
            const existingTab = nextTabs.find((t) => t.filePath === event.filePath);
            const prevChange = nextFileChanges[event.filePath];
            const oldContent =
              prevChange?.currentContent ?? existingTab?.content ?? '';
            const sessionOriginal =
              prevChange?.sessionOriginalContent ?? oldContent;
            const removedCount = sessionOriginal
              ? sessionOriginal.replace(/\r\n/g, '\n').split('\n').length
              : 0;
            nextFileChanges[event.filePath] = {
              filePath: event.filePath,
              fileName: extractFileName(event.filePath),
              language:
                prevChange?.language ??
                existingTab?.language ??
                guessLanguage(event.filePath),
              changeType: 'deleted',
              sessionOriginalContent: sessionOriginal,
              lastEditBeforeContent: oldContent,
              currentContent: '',
              turnId: nextCurrentTurnId,
              turnOriginalContent:
                prevChange && prevChange.turnId === nextCurrentTurnId
                  ? prevChange.turnOriginalContent
                  : oldContent,
              turnLinesAdded: 0,
              turnLinesRemoved: removedCount,
              sessionLinesAdded: 0,
              sessionLinesRemoved: removedCount,
              linesAdded: 0,
              linesRemoved: removedCount,
              editCount: (prevChange?.editCount ?? 0) + 1,
              updatedAt: event.timestamp,
            };
            countsDirty = true;
            nextTabs = nextTabs.filter((t) => t.filePath !== event.filePath);
            nextPaneOrder = nextPaneOrder.filter((id) => id !== event.filePath);
            if (nextActiveTabId === event.filePath) {
              nextActiveTabId = nextTabs[nextTabs.length - 1]?.id ?? null;
            }
            treeStatusUpdates.set(event.filePath, 'deleted');
            break;
          }

          case 'file:close': {
            nextTabs = nextTabs.filter((t) => t.filePath !== event.filePath);
            nextPaneOrder = nextPaneOrder.filter((id) => id !== event.filePath);
            if (nextActiveTabId === event.filePath) {
              nextActiveTabId = nextTabs[nextTabs.length - 1]?.id ?? null;
            }
            break;
          }

          case 'terminal:run': {
            nextTerminalOpen = true;
            nextTerminalLines = [
              ...nextTerminalLines,
              {
                id: `${event.id}_cmd`,
                text: `$ ${event.command}`,
                stream: 'cmd' as const,
                timestamp: event.timestamp,
              },
            ].slice(-300);
            break;
          }

          case 'terminal:output': {
            nextTerminalOpen = true;
            nextTerminalLines = [
              ...nextTerminalLines,
              {
                id: `${event.id}_out`,
                text: event.chunk,
                stream: event.stream,
                timestamp: event.timestamp,
              },
            ].slice(-300);
            break;
          }

          case 'agent:search': {
            nextAgentStatus = {
              ...nextAgentStatus,
              agent: event.agent,
              status: 'searching',
              message: `Searching: "${event.query}"`,
            };
            break;
          }
        }
      }

      // Apply expensive projections ONCE per batch instead of per event (avoids O(N²) stalls on 30-40 file bursts)
      if (countsDirty) {
        const projected = projectScopedFileCounts(
          nextFileChanges,
          nextTabs,
          nextCurrentTurnId,
          state.diffCounterScope,
          nextGitDiffStats
        );
        nextFileChanges = projected.fileChanges;
        nextTabs = projected.tabs;
        nextStats = projected.stats;
      }
      if (treeStatusUpdates.size > 0) {
        nextFileTree = applyTreeStatusUpdates(nextFileTree, treeStatusUpdates);
      }

      return {
        events: nextEvents,
        tabs: nextTabs,
        paneOrder: nextPaneOrder,
        lastActivePaneId: nextLastActivePaneId,
        lastActivePaneTick: nextLastActivePaneTick,
        activeTabId: nextActiveTabId,
        fileTree: nextFileTree,
        terminalLines: nextTerminalLines,
        terminalOpen: nextTerminalOpen,
        agentStatus: nextAgentStatus,
        stats: nextStats,
        touchedFilesSet: nextTouched,
        fileChanges: nextFileChanges,
        currentTurnId: nextCurrentTurnId,
        workspaceSnapshots: nextWorkspaceSnapshots,
        projectSwitchNotice: nextProjectSwitchNotice,
        incomingActivityPrompt: nextIncomingActivityPrompt,
        externalProjectReads: nextExternalProjectReads,
        projectGraphOpen: nextProjectGraphOpen,
        projectGraphFocusFile: nextProjectGraphFocusFile,
        codeGuardOpen: nextCodeGuardOpen,
        codeGuardFocusFile: nextCodeGuardFocusFile,
        codeGuardReport: nextCodeGuardReport,
        codeGuardFileIssues: nextCodeGuardFileIssues,
        codeGuardLiveAlert: nextCodeGuardLiveAlert,
        deepCheckReport: nextDeepCheckReport,
        deepCheckRunning: nextDeepCheckRunning,
        diffViewOpen: nextDiffViewOpen,
        projectAnalysis: nextProjectAnalysis,
        gitDiffStats: nextGitDiffStats,
        workspacePath: nextWorkspace,
      };
    });

    if (pendingLiveAudits.length > 0 && typeof window !== 'undefined' && window.showcode) {
      for (const item of pendingLiveAudits) {
        liveGuardAuditQueue.set(normalizePathForMatch(item.filePath), item);
      }
      const scheduleDrain = () => {
        if (liveGuardDrainTimer !== null || liveGuardAuditQueue.size === 0) return;
        liveGuardDrainTimer = setTimeout(() => {
          liveGuardDrainTimer = null;
          const entries = Array.from(liveGuardAuditQueue.entries()).slice(0, 2);
          for (const [key, item] of entries) {
            liveGuardAuditQueue.delete(key);
            void get().auditLiveFile(item.filePath, item.content);
          }
          if (liveGuardAuditQueue.size > 0) {
            scheduleDrain();
          }
        }, 150);
      };
      scheduleDrain();
    }
  },
}));
