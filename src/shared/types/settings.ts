import type { AgentKind } from './events';

export type Language = 'en' | 'ar';
export type DisplayMode = 'review' | 'cinematic' | 'terminal-grid';
export type ConnectionMode = 'auto' | 'picker-auto' | 'manual';
export type ParallelMode = 'multi-pane' | 'single-queue' | 'latest-only';
export type AspectRatioPreset = 'full' | '16:9' | '9:16';
export type FileOpenAnimationMode = 'edit-only' | 'stream-all' | 'hacker-only-stream';
export type EditReplaceStyle =
  | 'strike-then-type'
  | 'inline-diff-then-fade'
  | 'instant-clear-then-type';
export type SpeedStrategy = 'adaptive' | 'fixed';

export type GridOverflowMode = 'replace-oldest' | 'scrollable';
export type GridColumns = 'auto' | 2 | 3 | 4;
export type GridMaxPanes = 2 | 3 | 4 | 6 | 8;
export type GridPaneStyle = 'terminal-frame' | 'raw-terminal' | 'monaco-split';
export type GridTypingConcurrency = 'parallel' | 'sequential';
export type GridAnimationBudget = 'smooth-6' | 'unlimited';
export type GridActivePaneFocus = 'auto-scroll' | 'bring-to-top';
export type FsFilterMode =
  | 'agent-only-when-connected'
  | 'ignore-build-artifacts'
  | 'show-all';

export type SessionSwitchBehavior = 'preserve-per-session' | 'reset-on-switch';
export type SessionListFilter = 'recent-5' | 'active-only';
export type SessionGroupBy = 'by-agent' | 'by-project';

export type AgentDockSide = 'left' | 'right';
export type AgentSplitRatio = 30 | 35 | 40 | 50;
export type AgentDockMode = 'gui-split' | 'claude' | 'codex' | 'agy' | 'opencode' | 'hermes';
export type TimelineDetailView = 'modal' | 'inline';
export type ReasoningFlowPosition = 'fullscreen' | 'side' | 'bottom' | 'floating';
export type AgentPresenceStyle = 'robot-swarm' | 'agent-companion';

export interface AgentPresenceSettings {
  enabled: boolean;
  style: AgentPresenceStyle;
}
export type FolderOpenSessionBehavior = 'auto-load-latest' | 'manual-pick';
export type SessionLoadRevealMode = 'progressive' | 'instant';
export type CliChatPosition = 'right' | 'left' | 'bottom';
export type VscodeTypingMode = 'live' | 'on-pause-or-save';
export type VscodeSpotlightScope = 'function' | 'line';
export type LocalSessionSplitMode = 'idle-or-reopen' | 'never';
export type CodeGuardAlertMode = 'quiet-security-only' | 'toast-all';
export type CodeGuardPromptLanguage = 'en' | 'ar';
export type CodeGuardRuleId =
  | 'hardcoded-secret'
  | 'env-not-gitignored'
  | 'hardcoded-machine-path'
  | 'dangerous-eval-exec'
  | 'empty-catch'
  | 'ai-placeholder'
  | 'type-safety-bypass'
  | 'debug-leftover'
  | 'hallucinated-dependency'
  | 'react-hooks-violation'
  | 'broken-local-import'
  | 'silent-test-skip'
  | 'missing-cleanup'
  | 'sql-injection-concat'
  | 'unsafe-html-injection'
  | 'duplicate-code-block'
  | 'max-file-lines'
  | 'max-function-lines'
  | 'max-nesting-depth'
  | 'max-parameters'
  | 'circular-dependency'
  | 'high-fan-out'
  | 'missing-gitignore'
  | 'missing-readme'
  | 'missing-lockfile'
  | 'missing-tests'
  | 'orphan-file'
  | 'deep-check';

export interface CodeGuardIgnoredEntry {
  ruleId: CodeGuardRuleId;
  relativePath: string;
}

export interface CodeGuardSettings {
  enabled: boolean;
  autoScanOnOpen: boolean;
  respectGitignore: boolean;
  liveScanEnabled: boolean;
  liveAlertMode: CodeGuardAlertMode;
  promptLanguage: CodeGuardPromptLanguage;
  excludeMetaAndGenerated: boolean;
  maxFileLinesWarn: number;
  maxFileLinesError: number;
  maxFunctionLines: number;
  maxNestingDepth: number;
  maxParameters: number;
  maxFanOut: number;
  maxDuplicateLines: number;
  disabledRules: CodeGuardRuleId[];
}

export interface VscodeBridgeSettings {
  typingMode: VscodeTypingMode;
  spotlightDimming: boolean;
  spotlightScope: VscodeSpotlightScope;
}

export interface LocalSessionRecorderSettings {
  enabled: boolean;
  splitMode: LocalSessionSplitMode;
  idleMinutes: number;
}

export interface AgentDockSettings {
  openByDefault: boolean;
  side: AgentDockSide;
  width: number;
  splitRatio: AgentSplitRatio;
  activeMode: AgentDockMode;
}

export interface TerminalGridSettings {
  overflowMode: GridOverflowMode;
  columns: GridColumns;
  maxPanes: GridMaxPanes;
  paneStyle: GridPaneStyle;
  includeTerminalPane: boolean;
  typingConcurrency: GridTypingConcurrency;
  animationBudget: GridAnimationBudget;
  activePaneFocus: GridActivePaneFocus;
}

export type ThemeId =
  | 'obsidian-dark'
  | 'hacker-green'
  | 'hacker-amber'
  | 'tokyo-night'
  | 'catppuccin-mocha'
  | 'dracula'
  | 'github-dark'
  | 'monokai-pro'
  | 'synthwave-84'
  | 'clean-light';

export type FontFamily =
  | 'JetBrains Mono'
  | 'Fira Code'
  | 'Cascadia Code'
  | 'Consolas';

export type AnimationSpeed = 0.5 | 1 | 2 | 4 | 0; // 0 = Instant

export interface PanelVisibility {
  fileTree: boolean;
  timeline: boolean;
  terminal: boolean;
  statusCard: boolean;
  statsBar: boolean;
}

export interface StudioSettings {
  privacyMasking: boolean;
  aestheticFrame: boolean;
  focusDimming: boolean;
  aspectRatio: AspectRatioPreset;
}

export interface AudioSettings {
  enabled: boolean;
  volume: number; // 0 to 100
}

export type SessionIsolationMode = 'by-project' | 'by-project-and-agent';

export type HackerIntensity = 'light' | 'medium' | 'cinema';
export type HackerRainMode = 'side-panel' | 'background';
export type OrbitalOverflowMode = 'replace-oldest' | 'zoom-canvas';
export type HackerLayoutMode = 'orbital' | 'cinema-stream';
export type CinemaViewStyle = 'world-grid' | 'path-flood' | 'multi-wall' | 'vuln-matrix';
export type CinemaFlowMode = 'columns' | 'horizontal-wall';
export type CinemaActiveMode = 'pin-top' | 'cycle-priority';

export interface HackerModeSettings {
  enabled: boolean;
  autoSwitchTheme: boolean;
  previousTheme: ThemeId | null;
  matrixScramble: boolean;
  operationsLayout: boolean;
  intensity: HackerIntensity;
  rainMode: HackerRainMode;
  orbitalOverflowMode: OrbitalOverflowMode;
  layoutMode: HackerLayoutMode;
  cinemaViewStyle: CinemaViewStyle;
  cinemaSyncTheme: boolean;
  cinemaFlowMode: CinemaFlowMode;
  cinemaActiveMode: CinemaActiveMode;
  cinemaScrollSpeed: number;
  cinemaAgentSpeed: number;
  pathFloodTilt: boolean;
  multiWallPerspective: boolean;
}

export interface BackgroundMonitoringSettings {
  enabled: boolean;
  launchAtStartup: boolean;
  notificationsEnabled: boolean;
}

export interface AppSettings {
  language: Language;
  theme: ThemeId;
  hackerScanlines: boolean;
  hackerCascade: boolean;
  hackerMode: HackerModeSettings;
  backgroundMonitoring: BackgroundMonitoringSettings;
  fontFamily: FontFamily;
  fontSize: number;
  fontLigatures: boolean;
  displayMode: DisplayMode;
  connectionMode: ConnectionMode;
  manualAgent: AgentKind;
  fsFilterMode: FsFilterMode;
  recentProjects: string[];
  animationSpeed: AnimationSpeed;
  speedStrategy: SpeedStrategy;
  fileOpenAnimation: FileOpenAnimationMode;
  editReplaceStyle: EditReplaceStyle;
  parallelMode: ParallelMode;
  readTabCloseSeconds: number;
  maxEditTabs: number;
  panels: PanelVisibility;
  studio: StudioSettings;
  audio: AudioSettings;
  terminalGrid: TerminalGridSettings;
  sessionSwitchBehavior: SessionSwitchBehavior;
  sessionListFilter: SessionListFilter;
  sessionGroupBy: SessionGroupBy;
  agentDock: AgentDockSettings;
  timelineDetailView: TimelineDetailView;
  reasoningFlowPosition: ReasoningFlowPosition;
  reasoningFlowToolbarButton: boolean;
  agentPresence: AgentPresenceSettings;
  xrayHoverEnabled: boolean;
  folderOpenSessionBehavior: FolderOpenSessionBehavior;
  sessionLoadRevealMode: SessionLoadRevealMode;
  sessionPickerShowTurns: boolean;
  cliChatPosition: CliChatPosition;
  vscodeBridge: VscodeBridgeSettings;
  localSessions: LocalSessionRecorderSettings;
  sessionIsolationMode: SessionIsolationMode;
  codeGuard: CodeGuardSettings;
}
