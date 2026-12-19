import { useState, useRef, useEffect } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Eye,
  FolderOpen,
  History,
  Languages,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Minus,
  Monitor,
  MoreVertical,
  Palette,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ScanSearch,
  Settings,
  ShieldCheck,
  Square,
  Copy,
  Unlink,
  X,
  Zap,
} from 'lucide-react';
import appIconUrl from '../../assets/app-icon.png';
import type {
  CliAgentId,
  CliToolStatus,
  DockableWindowInfo,
  SessionTurnSummary,
} from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { THEMES, THEME_LIST } from '../../styles/themes';
import type {
  GridActivePaneFocus,
  GridColumns,
  GridMaxPanes,
  ThemeId,
} from '../../../../shared/types/settings';
import {
  filterSessions,
  groupSessionsByAgent,
  groupSessionsByProject,
} from '../../../../shared/lib/sessionGrouping';
import { maskPath } from '../../lib/privacyMask';
import {
  AgentLogo,
  CLI_AGENT_ITEMS,
  cliAgentToLogoKind,
  getAgentDisplayName,
} from '../common/AgentLogo';

function formatRelativeTime(timestampMs: number, justNowLabel: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return justNowLabel;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

export function TitleBar() {
  const { t, language } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleHackerMode = useAppStore((s) => s.toggleHackerMode);
  const resetSession = useAppStore((s) => s.resetSession);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const cliDockOpen = useAppStore((s) => s.cliDockOpen);
  const setCliDockOpen = useAppStore((s) => s.setCliDockOpen);
  const activeCliAgent = useAppStore((s) => s.activeCliAgent);
  const openCliAgent = useAppStore((s) => s.openCliAgent);
  const closeCliPanel = useAppStore((s) => s.closeCliPanel);
  const guiSplitState = useAppStore((s) => s.guiSplitState);
  const setGuiSplitState = useAppStore((s) => s.setGuiSplitState);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const isMaximized = useAppStore((s) => s.isMaximized);
  const discoveredSessions = useAppStore((s) => s.discoveredSessions);
  const workspaceSessions = useAppStore((s) => s.workspaceSessions);
  const selectedSessionId = useAppStore((s) => s.selectedSessionId);
  const switchSession = useAppStore((s) => s.switchSession);
  const loadProjectSession = useAppStore((s) => s.loadProjectSession);
  const xrayEnabled = useAppStore((s) => s.xrayEnabled);
  const setXrayEnabled = useAppStore((s) => s.setXrayEnabled);
  const codeGuardOpen = useAppStore((s) => s.codeGuardOpen);
  const openCodeGuard = useAppStore((s) => s.openCodeGuard);
  const reasoningFlowOpen = useAppStore((s) => s.reasoningFlowOpen);
  const toggleReasoningFlow = useAppStore((s) => s.toggleReasoningFlow);
  const closeCodeGuard = useAppStore((s) => s.closeCodeGuard);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const codeGuardReport = useAppStore((s) => s.codeGuardReport);
  const codeGuardLoading = useAppStore((s) => s.codeGuardLoading);
  const refreshWorkspaceBundle = useAppStore((s) => s.refreshWorkspaceBundle);
  const cliChatOpen = useAppStore((s) => s.cliChatOpen);
  const setCliChatOpen = useAppStore((s) => s.setCliChatOpen);

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [projectSessionsOpen, setProjectSessionsOpen] = useState(false);
  const [expandedSessionTurnsId, setExpandedSessionTurnsId] = useState<string | null>(null);
  const [turnsBySession, setTurnsBySession] = useState<Record<string, SessionTurnSummary[]>>({});
  const [loadingTurnsId, setLoadingTurnsId] = useState<string | null>(null);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [gridMenuOpen, setGridMenuOpen] = useState(false);
  const [hackerMenuOpen, setHackerMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [dockWindows, setDockWindows] = useState<DockableWindowInfo[]>([]);
  const [cliTools, setCliTools] = useState<CliToolStatus[]>([]);
  const [agentListBusy, setAgentListBusy] = useState(false);
  const [showOtherWindows, setShowOtherWindows] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const sessionMenuRef = useRef<HTMLDivElement>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);
  const projectSessionsRef = useRef<HTMLDivElement>(null);
  const agentMenuRef = useRef<HTMLDivElement>(null);
  const gridMenuRef = useRef<HTMLDivElement>(null);
  const hackerMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
      if (
        sessionMenuRef.current &&
        !sessionMenuRef.current.contains(e.target as Node)
      ) {
        setSessionMenuOpen(false);
      }
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuOpen(false);
      }
      if (
        projectSessionsRef.current &&
        !projectSessionsRef.current.contains(e.target as Node)
      ) {
        setProjectSessionsOpen(false);
      }
      if (
        agentMenuRef.current &&
        !agentMenuRef.current.contains(e.target as Node)
      ) {
        setAgentMenuOpen(false);
      }
      if (gridMenuRef.current && !gridMenuRef.current.contains(e.target as Node)) {
        setGridMenuOpen(false);
      }
      if (hackerMenuRef.current && !hackerMenuRef.current.contains(e.target as Node)) {
        setHackerMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const refreshAgentPickerData = async () => {
    const api = window.showcode;
    if (!api) return;
    setAgentListBusy(true);
    try {
      const [wins, clis, splitState] = await Promise.all([
        api.dockListWindows(),
        api.checkAgentCliTools(),
        api.dockGetState(),
      ]);
      setDockWindows(wins);
      setCliTools(clis);
      setGuiSplitState(splitState);
    } finally {
      setAgentListBusy(false);
    }
  };

  const handleAttachWindow = async (win: DockableWindowInfo) => {
    const api = window.showcode;
    if (!api) return;
    setAgentMenuOpen(false);
    if (cliDockOpen) {
      setCliDockOpen(false);
    }
    const nextState = await api.dockAttach({
      hwnd: win.hwnd,
      side: settings.agentDock.side,
      ratioPercent: settings.agentDock.splitRatio,
    });
    setGuiSplitState(nextState);
    void updateSettings({
      agentDock: { ...settings.agentDock, activeMode: 'gui-split' },
    });
  };

  const handleOpenCliFromMenu = async (agentId: CliAgentId) => {
    setAgentMenuOpen(false);
    if (guiSplitState.attached && guiSplitState.visible && window.showcode) {
      const nextState = await window.showcode.dockSetVisible(false);
      setGuiSplitState(nextState);
    }
    openCliAgent(agentId);
    void updateSettings({
      agentDock: { ...settings.agentDock, activeMode: agentId },
    });
  };

  const handleDetachGuiSplit = async () => {
    const api = window.showcode;
    if (!api) return;
    setAgentMenuOpen(false);
    const nextState = await api.dockDetach();
    setGuiSplitState(nextState);
  };

  const handleLayoutQuickChange = async (
    side: 'left' | 'right',
    ratioPercent: 30 | 35 | 40 | 50
  ) => {
    void updateSettings({
      agentDock: { ...settings.agentDock, side, splitRatio: ratioPercent },
    });
    if (guiSplitState.attached && window.showcode) {
      const nextState = await window.showcode.dockUpdateLayout(side, ratioPercent);
      setGuiSplitState(nextState);
    }
  };

  const handleSmartAgentPrimaryClick = async () => {
    const api = window.showcode;
    if (!api) return;

    if (guiSplitState.attached) {
      const nextState = await api.dockSetVisible(!guiSplitState.visible);
      setGuiSplitState(nextState);
      return;
    }

    if (activeCliAgent) {
      setCliDockOpen(!cliDockOpen);
      return;
    }

    setAgentListBusy(true);
    try {
      const [wins, clis] = await Promise.all([
        api.dockListWindows(),
        api.checkAgentCliTools(),
      ]);
      setDockWindows(wins);
      setCliTools(clis);

      const agentWins = wins.filter((w) => w.agentKind !== null);
      if (agentWins.length === 1) {
        const nextState = await api.dockAttach({
          hwnd: agentWins[0].hwnd,
          side: settings.agentDock.side,
          ratioPercent: settings.agentDock.splitRatio,
        });
        setGuiSplitState(nextState);
        return;
      }

      setAgentMenuOpen(true);
    } finally {
      setAgentListBusy(false);
    }
  };

  const isLive = agentStatus.status !== 'idle';
  const currentTheme = THEMES[settings.theme] ?? THEMES['obsidian-dark'];

  const handlePickFolder = async () => {
    setFolderMenuOpen(false);
    const chosen = await window.showcode?.pickWorkspaceFolder();
    if (
      chosen &&
      workspacePath &&
      chosen.toLowerCase() === workspacePath.toLowerCase() &&
      !codeGuardReport &&
      !codeGuardLoading &&
      (settings.codeGuard?.enabled ?? true)
    ) {
      void refreshWorkspaceBundle();
    }
  };

  const handleSelectRecentFolder = async (folderPath: string) => {
    setFolderMenuOpen(false);
    await window.showcode?.selectWorkspace(folderPath);
    if (
      workspacePath &&
      folderPath.toLowerCase() === workspacePath.toLowerCase() &&
      !codeGuardReport &&
      !codeGuardLoading &&
      (settings.codeGuard?.enabled ?? true)
    ) {
      void refreshWorkspaceBundle();
    }
  };

  const handleReplayDemo = async () => {
    const curSettings = useAppStore.getState().settings;
    resetSession();
    if (curSettings.hackerMode.enabled && curSettings.hackerMode.layoutMode === 'cinema-stream') {
      useAppStore.getState().startCinemaDemoTour();
    }
    await window.showcode?.triggerDemo();
    window.setTimeout(() => {
      const state = useAppStore.getState();
      if (state.workspacePath && !state.codeGuardLoading && !state.codeGuardReport) {
        void state.refreshWorkspaceBundle();
      }
    }, 220);
  };

  const maskedWorkspace = workspacePath
    ? maskPath(workspacePath, settings.studio.privacyMasking)
    : null;

  const filteredSessions = filterSessions(
    discoveredSessions,
    settings.sessionListFilter
  );
  const activeSelectedSession =
    discoveredSessions.find((s) => s.id === selectedSessionId) ?? null;
  const liveSessionsCount = discoveredSessions.filter((s) => s.isLive).length;

  return (
    <header
      className="app-drag flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Left: Brand & Workspace Pill */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
            <img
              src={appIconUrl}
              alt="ShowCode"
              className="h-6 w-6 rounded-md object-contain"
              draggable={false}
            />
            <span
              className={`2xl:hidden absolute -top-0.5 -end-0.5 h-2 w-2 rounded-full border border-[var(--bg-surface)] ${
                isLive ? 'live-dot-pulse' : ''
              }`}
              style={{
                backgroundColor: isLive ? 'var(--edit-add)' : 'var(--text-muted)',
              }}
            />
          </div>
          <span
            className="hidden 2xl:inline text-sm font-bold tracking-tight hacker-phosphor"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('appName')}
          </span>
        </div>

        {/* Live Status Badge */}
        <div
          className="hidden 2xl:flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: isLive ? 'var(--accent)' : 'var(--border)',
            color: isLive ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${isLive ? 'live-dot-pulse' : ''}`}
            style={{
              backgroundColor: isLive ? 'var(--edit-add)' : 'var(--text-muted)',
            }}
          />
          <span>{isLive ? t('liveBadge') : t('waitingBadge')}</span>
        </div>

        {/* Always-visible Project Folder Selector */}
        <div className="app-no-drag relative min-w-0 shrink" ref={folderMenuRef}>
          <button
            type="button"
            onClick={() => setFolderMenuOpen((prev) => !prev)}
            className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs transition-colors hover:opacity-90 max-w-[100px] md:max-w-[130px] xl:max-w-[175px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: workspacePath ? 'var(--border)' : 'var(--accent)',
              color: 'var(--text-primary)',
            }}
            title={maskedWorkspace ?? t('folderMenuTooltip')}
          >
            <FolderOpen
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--accent)' }}
            />
            <span dir="ltr" className="truncate font-mono text-[11px]">
              {maskedWorkspace
                ? maskedWorkspace.split(/[/\\]/).pop()
                : t('pickFolder')}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>

          {folderMenuOpen && (
            <div
              className="absolute start-0 top-9 z-50 flex w-80 flex-col overflow-hidden rounded-xl border shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              {maskedWorkspace && (
                <div
                  className="border-b px-3 py-2"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="text-[10px] font-semibold uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('currentFolderLabel')}
                  </div>
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    {maskedWorkspace}
                  </div>
                </div>
              )}

              <div className="max-h-56 space-y-1 overflow-y-auto p-2">
                <div
                  className="px-1.5 text-[10px] font-bold uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t('recentProjectsTitle')}
                </div>
                {settings.recentProjects.length === 0 ? (
                  <div
                    className="px-2 py-2 text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('noRecentProjects')}
                  </div>
                ) : (
                  settings.recentProjects.map((projPath) => {
                    const display = maskPath(
                      projPath,
                      settings.studio.privacyMasking
                    );
                    const name = display.split(/[/\\]/).pop() ?? display;
                    const isActive =
                      workspacePath !== null &&
                      workspacePath.toLowerCase() === projPath.toLowerCase();
                    return (
                      <button
                        key={projPath}
                        type="button"
                        onClick={() => void handleSelectRecentFolder(projPath)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: isActive
                            ? 'var(--bg-elevated)'
                            : 'var(--bg-app)',
                          borderColor: isActive
                            ? 'var(--accent)'
                            : 'var(--border)',
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            dir="ltr"
                            className="truncate font-mono font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {name}
                          </div>
                          <div
                            dir="ltr"
                            className="truncate font-mono text-[10px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {display}
                          </div>
                        </div>
                        {isActive && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--accent)' }}
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              <div
                className="border-t p-2"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t('pickFolder')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Dedicated Standalone Project Sessions Button */}
        {workspacePath && (
          <div className="app-no-drag relative shrink-0" ref={projectSessionsRef}>
            <button
              type="button"
              onClick={() => {
                const next = !projectSessionsOpen;
                setProjectSessionsOpen(next);
                if (next && workspacePath) {
                  void useAppStore.getState().refreshWorkspaceSessions(workspacePath);
                }
              }}
              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs transition-colors hover:opacity-90"
              style={{
                backgroundColor: projectSessionsOpen
                  ? 'var(--bg-surface)'
                  : 'var(--bg-elevated)',
                borderColor: projectSessionsOpen ? 'var(--accent)' : 'var(--border)',
                color: 'var(--text-primary)',
              }}
              title={t('projectSessionsTooltip')}
            >
              <History className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="hidden min-[1720px]:inline">{t('projectSessionsBtn')}</span>
              <span
                className="rounded-full px-1.5 py-0.2 font-mono text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--accent-glow)',
                  color: 'var(--accent)',
                }}
              >
                {workspaceSessions.length}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
            </button>

            {projectSessionsOpen && (
              <div
                className="absolute start-0 top-9 z-50 flex max-h-[440px] w-96 flex-col overflow-hidden rounded-xl border shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <div
                  className="flex items-center justify-between border-b px-3 py-2 text-[11px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  <span>{t('projectSessionsHeader')}</span>
                  <span className="font-mono text-[10px]">
                    {workspaceSessions.length}
                  </span>
                </div>

                <div className="max-h-[380px] space-y-1.5 overflow-y-auto p-2">
                  {workspaceSessions.length === 0 ? (
                    <div
                      className="px-2 py-4 text-center text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('projectSessionsEmpty')}
                    </div>
                  ) : (
                    workspaceSessions.map((sess) => {
                      const isSelected = selectedSessionId === sess.id;
                      const isExpanded =
                        settings.sessionPickerShowTurns &&
                        expandedSessionTurnsId === sess.id;
                      const turns = turnsBySession[sess.id] ?? [];
                      const isLoadingTurns = loadingTurnsId === sess.id;

                      const toggleTurns = async () => {
                        if (!settings.sessionPickerShowTurns) return;
                        if (isExpanded) {
                          setExpandedSessionTurnsId(null);
                          return;
                        }
                        setExpandedSessionTurnsId(sess.id);
                        setLoadingTurnsId(sess.id);
                        try {
                          const loaded = await window.showcode?.listSessionTurns(sess.id);
                          if (loaded) {
                            setTurnsBySession((prev) => ({ ...prev, [sess.id]: loaded }));
                          }
                        } finally {
                          setLoadingTurnsId((curr) => (curr === sess.id ? null : curr));
                        }
                      };

                      return (
                        <div
                          key={`proj_sess_${sess.id}`}
                          className="overflow-hidden rounded-lg border"
                          style={{
                            backgroundColor: isSelected
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="flex items-center gap-1 p-1.5">
                            {settings.sessionPickerShowTurns && (
                              <button
                                type="button"
                                onClick={() => void toggleTurns()}
                                className="rounded p-1 opacity-75 transition-opacity hover:opacity-100"
                                style={{ color: 'var(--accent)' }}
                                title={t('sessionTurnsExpand')}
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                void loadProjectSession(sess.id, 'last-3-turns', false);
                                setProjectSessionsOpen(false);
                              }}
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1 py-0.5 text-start text-xs hover:opacity-90"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <AgentLogo
                                  agent={sess.agent}
                                  className="h-3.5 w-3.5 shrink-0"
                                />
                                <span
                                  className="truncate font-semibold"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {sess.title || getAgentDisplayName(sess.agent)}
                                </span>
                                {sess.isLive && (
                                  <span
                                    className="shrink-0 rounded px-1 py-0.2 text-[9px] font-bold uppercase"
                                    style={{
                                      backgroundColor: 'var(--accent-glow)',
                                      color: 'var(--edit-add)',
                                    }}
                                  >
                                    {t('liveBadge')}
                                  </span>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {formatRelativeTime(
                                    sess.lastActiveAt,
                                    t('sessionJustNow')
                                  )}
                                </span>
                                {isSelected && (
                                  <Check
                                    className="h-3.5 w-3.5"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                )}
                              </div>
                            </button>
                          </div>

                          {isExpanded && (
                            <div
                              className="max-h-48 space-y-1 overflow-y-auto border-t p-1.5"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              {isLoadingTurns ? (
                                <div
                                  className="px-2 py-1 text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {t('sessionLoadingHistory')}
                                </div>
                              ) : turns.length === 0 ? (
                                <div
                                  className="px-2 py-1 text-[11px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {t('projectSessionsEmpty')}
                                </div>
                              ) : (
                                [...turns].reverse().map((turn) => (
                                  <button
                                    key={turn.turnIndex}
                                    type="button"
                                    onClick={() => {
                                      void loadProjectSession(
                                        sess.id,
                                        'single-turn',
                                        false,
                                        turn.turnIndex
                                      );
                                      setProjectSessionsOpen(false);
                                    }}
                                    className="flex w-full items-center gap-2 rounded border px-2 py-1 text-start text-[11px] hover:opacity-90"
                                    style={{
                                      backgroundColor: 'var(--bg-app)',
                                      borderColor: 'var(--border)',
                                      color: 'var(--text-primary)',
                                    }}
                                  >
                                    <span
                                      dir="ltr"
                                      className="shrink-0 font-mono text-[10px] font-bold"
                                      style={{ color: 'var(--accent)' }}
                                    >
                                      #{turn.turnIndex}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                      {turn.promptSummary}
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Multi-Agent Sessions & Workspace Switcher Dropdown */}
        <div className="app-no-drag relative min-w-0 shrink" ref={sessionMenuRef}>
          <button
            type="button"
            onClick={() => setSessionMenuOpen((prev) => !prev)}
            className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs transition-colors hover:opacity-90 max-w-[105px] md:max-w-[140px] xl:max-w-[205px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor:
                selectedSessionId !== null ? 'var(--accent)' : 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={maskedWorkspace ?? t('pickFolder')}
          >
            <AgentLogo
              agent={activeSelectedSession?.agent ?? agentStatus.agent}
              className="h-3.5 w-3.5 shrink-0"
            />
            <span
              dir="ltr"
              className="truncate font-mono text-[11px]"
              style={{ color: 'var(--text-primary)' }}
            >
              {activeSelectedSession
                ? `${getAgentDisplayName(activeSelectedSession.agent)} · ${
                    !activeSelectedSession.workspacePath && activeSelectedSession.title?.trim()
                      ? activeSelectedSession.title.trim()
                      : activeSelectedSession.workspaceName
                  }`
                : maskedWorkspace
                  ? `${getAgentDisplayName(agentStatus.agent)} · ${maskedWorkspace.split(/[/\\]/).pop()}`
                  : t('noWorkspace')}
            </span>
            {liveSessionsCount > 0 && (
              <span
                className="shrink-0 rounded-full px-1.5 py-0.2 text-[9px] font-bold"
                style={{
                  backgroundColor: 'var(--accent-glow)',
                  color: 'var(--accent)',
                }}
              >
                {liveSessionsCount}
              </span>
            )}
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>

          {sessionMenuOpen && (
            <div
              className="absolute start-0 top-9 z-50 flex max-h-[460px] w-96 flex-col overflow-hidden rounded-xl border shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              {/* Quick Controls: Group By (Agent / Project) + Filter (Recent / Live Only) */}
              <div
                className="flex items-center justify-between gap-2 border-b px-2.5 py-2"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <div
                  className="flex items-center rounded-md border p-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({ sessionGroupBy: 'by-agent' })
                    }
                    className="rounded px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor:
                        settings.sessionGroupBy === 'by-agent'
                          ? 'var(--accent)'
                          : 'transparent',
                      color:
                        settings.sessionGroupBy === 'by-agent'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('sessionGroupByAgent')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({ sessionGroupBy: 'by-project' })
                    }
                    className="rounded px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor:
                        settings.sessionGroupBy === 'by-project'
                          ? 'var(--accent)'
                          : 'transparent',
                      color:
                        settings.sessionGroupBy === 'by-project'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('sessionGroupByProject')}
                  </button>
                </div>

                <div
                  className="flex items-center rounded-md border p-0.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({ sessionListFilter: 'recent-5' })
                    }
                    className="rounded px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor:
                        settings.sessionListFilter === 'recent-5'
                          ? 'var(--accent)'
                          : 'transparent',
                      color:
                        settings.sessionListFilter === 'recent-5'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('sessionFilterRecent')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({ sessionListFilter: 'active-only' })
                    }
                    className="rounded px-2 py-0.5 font-semibold"
                    style={{
                      backgroundColor:
                        settings.sessionListFilter === 'active-only'
                          ? 'var(--accent)'
                          : 'transparent',
                      color:
                        settings.sessionListFilter === 'active-only'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('sessionFilterLive')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void window.showcode?.startNewLocalSession(workspacePath);
                    setSessionMenuOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                  title={t('localSessionsStartNewBtn')}
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('sessionNewBtn')}</span>
                </button>
              </div>

              {/* Session List */}
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {/* Auto-Follow Latest */}
                <button
                  type="button"
                  onClick={() => {
                    void switchSession(null);
                    setSessionMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition-colors hover:opacity-90"
                  style={{
                    backgroundColor:
                      selectedSessionId === null
                        ? 'var(--bg-elevated)'
                        : 'var(--bg-app)',
                    borderColor:
                      selectedSessionId === null
                        ? 'var(--accent)'
                        : 'var(--border)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Radio
                      className="h-3.5 w-3.5 live-dot-pulse"
                      style={{ color: 'var(--accent)' }}
                    />
                    <span className="font-semibold">
                      {t('sessionAutoFollow')}
                    </span>
                  </div>
                  {selectedSessionId === null && (
                    <Check
                      className="h-3.5 w-3.5"
                      style={{ color: 'var(--accent)' }}
                    />
                  )}
                </button>

                {filteredSessions.length === 0 ? (
                  <div
                    className="px-2 py-4 text-center text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('sessionEmpty')}
                  </div>
                ) : settings.sessionGroupBy === 'by-agent' ? (
                  groupSessionsByAgent(filteredSessions).map((group) => (
                    <div key={group.agent} className="space-y-1">
                      <div
                        className="flex items-center gap-1.5 px-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <AgentLogo agent={group.agent} className="h-3.5 w-3.5 shrink-0" />
                        <span>{getAgentDisplayName(group.agent)}</span>
                      </div>
                        {group.sessions.map((sess) => {
                          const isSelected = selectedSessionId === sess.id;
                          const maskedFull = sess.workspacePath
                            ? maskPath(
                                sess.workspacePath,
                                settings.studio.privacyMasking
                              )
                            : '';
                          return (
                            <button
                              key={sess.id}
                              type="button"
                              onClick={() => {
                                void switchSession(sess.id);
                                setSessionMenuOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                              style={{
                                backgroundColor: isSelected
                                  ? 'var(--bg-elevated)'
                                  : 'var(--bg-app)',
                                borderColor: isSelected
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              }}
                              title={maskedFull}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    dir={sess.workspacePath ? 'ltr' : 'auto'}
                                    className={`truncate text-[11px] font-semibold ${
                                      sess.workspacePath ? 'font-mono' : ''
                                    }`}
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {!sess.workspacePath && sess.title?.trim()
                                      ? sess.title.trim()
                                      : sess.workspaceName}
                                  </span>
                                  {!sess.workspacePath && (
                                    <span
                                      className="shrink-0 rounded border px-1 py-0.2 text-[9px] font-semibold"
                                      style={{
                                        borderColor: 'var(--border)',
                                        backgroundColor: 'var(--bg-surface)',
                                        color: 'var(--text-muted)',
                                      }}
                                    >
                                      {t('sessionGeneralChatBadge')}
                                    </span>
                                  )}
                                  {sess.isLive && (
                                    <span
                                      className="inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.2 text-[9px] font-bold uppercase"
                                      style={{
                                        backgroundColor: 'var(--accent-glow)',
                                        color: 'var(--edit-add)',
                                      }}
                                    >
                                      <span
                                        className="h-1.5 w-1.5 rounded-full live-dot-pulse"
                                        style={{
                                          backgroundColor: 'var(--edit-add)',
                                        }}
                                      />
                                      {t('liveBadge')}
                                    </span>
                                  )}
                                </div>
                                {sess.workspacePath && sess.title?.trim() && (
                                  <div
                                    dir="auto"
                                    className="truncate text-[10px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {sess.title.trim()}
                                  </div>
                                )}
                                {maskedFull && (
                                  <div
                                    dir="ltr"
                                    className="truncate font-mono text-[10px]"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    {maskedFull}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {formatRelativeTime(
                                    sess.lastActiveAt,
                                    t('sessionJustNow')
                                  )}
                                </span>
                                {isSelected && (
                                  <Check
                                    className="h-3.5 w-3.5"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                )}
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  ))
                ) : (
                  groupSessionsByProject(filteredSessions).map((proj) => {
                    const maskedFull = proj.workspacePath
                      ? maskPath(
                          proj.workspacePath,
                          settings.studio.privacyMasking
                        )
                      : '';
                    return (
                      <div key={proj.projectKey} className="space-y-1">
                        <div
                          dir={proj.workspacePath ? 'ltr' : 'auto'}
                          className="flex items-center justify-between gap-2 px-1.5 pt-1 text-[10px] font-bold"
                          style={{ color: 'var(--text-muted)' }}
                          title={maskedFull}
                        >
                          <span
                            className={`flex min-w-0 items-center gap-1.5 truncate ${
                              proj.workspacePath ? 'font-mono' : ''
                            }`}
                          >
                            <FolderOpen
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--accent)' }}
                            />
                            {!proj.workspacePath && proj.sessions[0]?.title?.trim()
                              ? proj.sessions[0].title.trim()
                              : proj.projectName}
                          </span>
                          {!proj.workspacePath && (
                            <span
                              className="shrink-0 rounded border px-1 py-0.2 text-[9px] font-semibold"
                              style={{
                                borderColor: 'var(--border)',
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {t('sessionGeneralChatBadge')}
                            </span>
                          )}
                        </div>
                        {proj.sessions.map((sess) => {
                          const isSelected = selectedSessionId === sess.id;
                          return (
                            <button
                              key={sess.id}
                              type="button"
                              onClick={() => {
                                void switchSession(sess.id);
                                setSessionMenuOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                              style={{
                                backgroundColor: isSelected
                                  ? 'var(--bg-elevated)'
                                  : 'var(--bg-app)',
                                borderColor: isSelected
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              }}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <AgentLogo
                                    agent={sess.agent}
                                    className="h-3.5 w-3.5 shrink-0"
                                  />
                                  <span className="truncate font-semibold">
                                    {getAgentDisplayName(sess.agent)}
                                  </span>
                                  {sess.isLive && (
                                    <span
                                      className="inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.2 text-[9px] font-bold uppercase"
                                      style={{
                                        backgroundColor: 'var(--accent-glow)',
                                        color: 'var(--edit-add)',
                                      }}
                                    >
                                      <span
                                        className="h-1.5 w-1.5 rounded-full live-dot-pulse"
                                        style={{
                                          backgroundColor: 'var(--edit-add)',
                                        }}
                                      />
                                      {t('liveBadge')}
                                    </span>
                                  )}
                                </div>
                                {sess.title?.trim() && (
                                  <div
                                    dir="auto"
                                    className="truncate text-[10px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    {sess.title.trim()}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {formatRelativeTime(
                                    sess.lastActiveAt,
                                    t('sessionJustNow')
                                  )}
                                </span>
                                {isSelected && (
                                  <Check
                                    className="h-3.5 w-3.5"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer: Pick Project Folder */}
              <div
                className="border-t p-2"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSessionMenuOpen(false);
                    void handlePickFolder();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FolderOpen
                    className="h-3.5 w-3.5"
                    style={{ color: 'var(--accent)' }}
                  />
                  <span>{t('pickFolder')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Replay Live Demo Button (inline on 2xl, in More menu on narrower windows) */}
        <button
          type="button"
          onClick={handleReplayDemo}
          className="app-no-drag hidden 2xl:flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-medium transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--text-primary)',
          }}
          title={t('replayDemoTooltip')}
        >
          <Play className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>{t('replayDemo')}</span>
        </button>

        {/* Smart Agent Split & CLI Launcher */}
        <div className="app-no-drag relative flex shrink-0 items-center" ref={agentMenuRef}>
          <button
            type="button"
            disabled={agentListBusy}
            onClick={() => void handleSmartAgentPrimaryClick()}
            className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-s-md border border-e-0 px-2 text-xs font-medium transition-colors hover:opacity-90"
            style={{
              backgroundColor:
                (guiSplitState.attached && guiSplitState.visible) || cliDockOpen
                  ? 'var(--accent)'
                  : 'var(--bg-elevated)',
              borderColor:
                (guiSplitState.attached && guiSplitState.visible) || cliDockOpen
                  ? 'var(--accent)'
                  : 'var(--border)',
              color:
                (guiSplitState.attached && guiSplitState.visible) || cliDockOpen
                  ? '#ffffff'
                  : 'var(--text-primary)',
            }}
            title={t('agentDockToggleTooltip')}
          >
            {guiSplitState.attached && guiSplitState.window?.agentKind ? (
              <AgentLogo agent={guiSplitState.window.agentKind} className="h-3.5 w-3.5 shrink-0" />
            ) : activeCliAgent ? (
              <AgentLogo
                agent={cliAgentToLogoKind(activeCliAgent)}
                className="h-3.5 w-3.5 shrink-0"
              />
            ) : settings.agentDock.side === 'right' ? (
              <PanelRight className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <PanelLeft className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden min-[1720px]:inline">
              {guiSplitState.attached
                ? guiSplitState.visible
                  ? t('agentBtnHide')
                  : t('agentBtnShow')
                : activeCliAgent
                  ? cliDockOpen
                    ? t('agentBtnHide')
                    : t('agentBtnShow')
                  : t('agentBtnShow')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !agentMenuOpen;
              setAgentMenuOpen(next);
              if (next) void refreshAgentPickerData();
            }}
            className="flex h-7 items-center justify-center rounded-e-md border px-1.5 transition-colors hover:opacity-90"
            style={{
              backgroundColor: agentMenuOpen ? 'var(--bg-surface)' : 'var(--bg-elevated)',
              borderColor:
                (guiSplitState.attached && guiSplitState.visible) || cliDockOpen
                  ? 'var(--accent)'
                  : 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('agentDockToggleTooltip')}
          >
            <ChevronDown className="h-3 w-3" />
          </button>

          {agentMenuOpen && (
            <div
              className="absolute start-0 top-9 z-50 flex max-h-[480px] w-88 flex-col overflow-hidden rounded-xl border shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="max-h-[410px] space-y-3 overflow-y-auto p-2.5">
                {/* Desktop GUI Apps (Side-by-Side Split) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--accent)' }}
                    >
                      {t('dockMenuDesktopSection')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshAgentPickerData()}
                      className="rounded p-0.5 opacity-70 hover:opacity-100"
                      title={t('graphRefresh')}
                    >
                      <RefreshCw className={`h-3 w-3 ${agentListBusy ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {dockWindows.filter((w) => w.agentKind !== null).length === 0 ? (
                    <div
                      className="rounded-lg border px-2.5 py-2 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {t('dockMenuNoAgentsDetected')}
                    </div>
                  ) : (
                    dockWindows
                      .filter((w) => w.agentKind !== null)
                      .map((win) => {
                        const isDockedThis =
                          guiSplitState.attached &&
                          guiSplitState.window?.hwnd === win.hwnd;
                        return (
                          <button
                            key={win.hwnd}
                            type="button"
                            onClick={() => void handleAttachWindow(win)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                            style={{
                              backgroundColor: isDockedThis
                                ? 'var(--bg-elevated)'
                                : 'var(--bg-app)',
                              borderColor: isDockedThis
                                ? 'var(--accent)'
                                : 'var(--border)',
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <AgentLogo
                                agent={win.agentKind!}
                                className="h-4 w-4 shrink-0"
                              />
                              <div className="min-w-0">
                                <div
                                  className="truncate font-semibold"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {win.title}
                                </div>
                                <div
                                  dir="ltr"
                                  className="truncate font-mono text-[10px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {win.processName}
                                </div>
                              </div>
                            </div>
                            {isDockedThis && (
                              <Check
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: 'var(--accent)' }}
                              />
                            )}
                          </button>
                        );
                      })
                  )}

                  {dockWindows.some((w) => w.agentKind === null) && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowOtherWindows((v) => !v)}
                        className="px-1 text-[10px] font-semibold underline opacity-75 hover:opacity-100"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t('dockMenuOtherApps')} ({dockWindows.filter((w) => w.agentKind === null).length})
                      </button>
                      {showOtherWindows && (
                        <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
                          {dockWindows
                            .filter((w) => w.agentKind === null)
                            .map((win) => (
                              <button
                                key={win.hwnd}
                                type="button"
                                onClick={() => void handleAttachWindow(win)}
                                className="flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-start text-[11px] hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--bg-app)',
                                  borderColor: 'var(--border)',
                                }}
                              >
                                <Monitor className="h-3 w-3 shrink-0 opacity-60" />
                                <span
                                  className="truncate"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {win.title}
                                </span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {guiSplitState.attached && (
                    <button
                      type="button"
                      onClick={() => void handleDetachGuiSplit()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border py-1 text-[11px] font-semibold hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                        color: 'var(--edit-remove)',
                      }}
                    >
                      <Unlink className="h-3 w-3" />
                      <span>{t('dockUndockBtn')}</span>
                    </button>
                  )}
                </div>

                {/* Embedded CLI Agents (Inside ShowCode) */}
                <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
                  <div
                    className="px-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('dockMenuCliSection')}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {CLI_AGENT_ITEMS.map((cli) => {
                      const st = cliTools.find((item) => item.id === cli.id);
                      const isActiveCli = cliDockOpen && activeCliAgent === cli.id;
                      return (
                        <button
                          key={cli.id}
                          type="button"
                          onClick={() => void handleOpenCliFromMenu(cli.id)}
                          className="flex flex-col items-center gap-1 rounded-lg border p-2 text-[11px] font-semibold transition-colors hover:opacity-90"
                          style={{
                            backgroundColor: isActiveCli
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: isActiveCli
                              ? 'var(--accent)'
                              : 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <AgentLogo agent={cli.logoAgent} className="h-4 w-4" />
                          <span>{cli.shortLabel}</span>
                          <span
                            className="text-[9px] font-bold"
                            style={{
                              color: st?.installed ? 'var(--edit-add)' : 'var(--text-muted)',
                            }}
                          >
                            {st?.installed ? t('dockMenuInstalledDot') : t('dockMenuSetupDot')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {activeCliAgent && (
                    <button
                      type="button"
                      onClick={() => {
                        closeCliPanel();
                        setAgentMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                        color: 'var(--edit-remove)',
                      }}
                    >
                      <X className="h-3 w-3" />
                      <span>{t('settingsClose')} CLI</span>
                    </button>
                  )}
                </div>

                {/* Quick Side & Split Ratio */}
                <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
                  <div
                    className="px-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('dockMenuLayoutSection')}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'left', label: t('settingAgentDockSideLeft') },
                          { id: 'right', label: t('settingAgentDockSideRight') },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() =>
                            void handleLayoutQuickChange(s.id, settings.agentDock.splitRatio)
                          }
                          className="rounded border px-2 py-1 text-[10px] font-semibold"
                          style={{
                            backgroundColor:
                              settings.agentDock.side === s.id
                                ? 'var(--accent)'
                                : 'var(--bg-app)',
                            borderColor:
                              settings.agentDock.side === s.id
                                ? 'var(--accent)'
                                : 'var(--border)',
                            color:
                              settings.agentDock.side === s.id
                                ? '#ffffff'
                                : 'var(--text-secondary)',
                          }}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1">
                      {([30, 35, 40, 50] as const).map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() =>
                            void handleLayoutQuickChange(settings.agentDock.side, pct)
                          }
                          className="rounded border px-1.5 py-1 font-mono text-[10px] font-bold"
                          style={{
                            backgroundColor:
                              settings.agentDock.splitRatio === pct
                                ? 'var(--accent)'
                                : 'var(--bg-app)',
                            borderColor:
                              settings.agentDock.splitRatio === pct
                                ? 'var(--accent)'
                                : 'var(--border)',
                            color:
                              settings.agentDock.splitRatio === pct
                                ? '#ffffff'
                                : 'var(--text-secondary)',
                          }}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Mode Switcher, Theme Quick Picker, EN/AR, Settings, Window Controls */}
      <div className="app-no-drag flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        {/* Review vs Cinematic Switcher */}
        <div
          className="flex shrink-0 items-center rounded-lg border p-0.5"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
          title={t('toggleModeTooltip')}
        >
          <button
            type="button"
            onClick={() => void updateSettings({ displayMode: 'review' })}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium leading-none transition-all"
            style={{
              backgroundColor:
                settings.displayMode === 'review' ? 'var(--accent)' : 'transparent',
              color:
                settings.displayMode === 'review' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <Eye className="h-3 w-3 shrink-0" />
            <span className="hidden min-[1440px]:inline">{t('modeReview')}</span>
          </button>
          <button
            type="button"
            onClick={() => void updateSettings({ displayMode: 'cinematic' })}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium leading-none transition-all"
            style={{
              backgroundColor:
                settings.displayMode === 'cinematic' ? 'var(--accent)' : 'transparent',
              color:
                settings.displayMode === 'cinematic' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <Clapperboard className="h-3 w-3 shrink-0" />
            <span className="hidden min-[1440px]:inline">{t('modeCinematic')}</span>
          </button>
          <button
            type="button"
            onClick={() => void updateSettings({ displayMode: 'terminal-grid' })}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium leading-none transition-all"
            style={{
              backgroundColor:
                settings.displayMode === 'terminal-grid' ? 'var(--accent)' : 'transparent',
              color:
                settings.displayMode === 'terminal-grid' ? '#ffffff' : 'var(--text-secondary)',
            }}
            title={t('terminalGridTooltip')}
          >
            <LayoutGrid className="h-3 w-3 shrink-0" />
            <span className="hidden min-[1440px]:inline">{t('modeTerminalGrid')}</span>
          </button>

          {/* Quick Terminal Grid Layout Popover Trigger */}
          <div className="relative shrink-0" ref={gridMenuRef}>
            <button
              type="button"
              onClick={() => setGridMenuOpen((prev) => !prev)}
              className="flex h-6 w-5 items-center justify-center rounded-md transition-colors hover:opacity-100 opacity-80"
              style={{
                backgroundColor: gridMenuOpen ? 'var(--bg-elevated)' : 'transparent',
                color: gridMenuOpen ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title={t('gridQuickMenuTooltip')}
              aria-label={t('gridQuickMenuTooltip')}
            >
              <ChevronDown className="h-3 w-3" />
            </button>

            {gridMenuOpen && (
              <div
                className="absolute end-0 top-8 z-50 w-72 space-y-3 rounded-xl border p-3 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--accent)' }}
                  >
                    {t('gridQuickMenuTitle')}
                  </span>
                  {settings.displayMode !== 'terminal-grid' && (
                    <button
                      type="button"
                      onClick={() => {
                        void updateSettings({ displayMode: 'terminal-grid' });
                      }}
                      className="rounded px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: '#ffffff',
                      }}
                    >
                      {t('modeTerminalGrid')}
                    </button>
                  )}
                </div>

                {/* Columns per Row */}
                <div>
                  <div
                    className="mb-1.5 text-[10px] font-semibold uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('gridColumnsLabel')}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['auto', 2, 3, 4] as GridColumns[]).map((col) => {
                      const active = (settings.terminalGrid.columns ?? 'auto') === col;
                      return (
                        <button
                          key={String(col)}
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                columns: col,
                              },
                            })
                          }
                          className="rounded-lg border py-1 text-xs font-semibold transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--accent)'
                              : 'var(--bg-elevated)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            color: active ? '#ffffff' : 'var(--text-primary)',
                          }}
                        >
                          {col === 'auto' ? t('gridColAuto') : col}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Max Panes / Unlimited */}
                <div>
                  <div
                    className="mb-1.5 text-[10px] font-semibold uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('gridQuickMaxPanesLabel')}
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {([2, 3, 4, 6, 8] as GridMaxPanes[]).map((count) => {
                      const active =
                        settings.terminalGrid.overflowMode === 'replace-oldest' &&
                        settings.terminalGrid.maxPanes === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                overflowMode: 'replace-oldest',
                                maxPanes: count,
                              },
                            })
                          }
                          className="rounded-lg border py-1 text-xs font-semibold transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--accent)'
                              : 'var(--bg-elevated)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            color: active ? '#ffffff' : 'var(--text-primary)',
                          }}
                        >
                          {count}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() =>
                        void updateSettings({
                          terminalGrid: {
                            ...settings.terminalGrid,
                            overflowMode: 'scrollable',
                          },
                        })
                      }
                      className="rounded-lg border py-1 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor:
                          settings.terminalGrid.overflowMode === 'scrollable'
                            ? 'var(--accent)'
                            : 'var(--bg-elevated)',
                        borderColor:
                          settings.terminalGrid.overflowMode === 'scrollable'
                            ? 'var(--accent)'
                            : 'var(--border)',
                        color:
                          settings.terminalGrid.overflowMode === 'scrollable'
                            ? '#ffffff'
                            : 'var(--text-primary)',
                      }}
                      title={t('gridUnlimitedLabel')}
                    >
                      ∞
                    </button>
                  </div>
                </div>

                {/* Active Pane Focus */}
                <div>
                  <div
                    className="mb-1.5 text-[10px] font-semibold uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('gridActiveFocusLabel')}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'auto-scroll', label: t('gridFocusAutoScrollShort') },
                        { id: 'bring-to-top', label: t('gridFocusBringToTopShort') },
                      ] as { id: GridActivePaneFocus; label: string }[]
                    ).map((opt) => {
                      const active = settings.terminalGrid.activePaneFocus === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                activePaneFocus: opt.id,
                              },
                            })
                          }
                          className="rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--accent)'
                              : 'var(--bg-elevated)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            color: active ? '#ffffff' : 'var(--text-primary)',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Include Live Shell Tile */}
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      terminalGrid: {
                        ...settings.terminalGrid,
                        includeTerminalPane: !settings.terminalGrid.includeTerminalPane,
                      },
                    })
                  }
                  className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: settings.terminalGrid.includeTerminalPane
                      ? 'var(--accent)'
                      : 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span>{t('gridQuickShellToggle')}</span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: settings.terminalGrid.includeTerminalPane
                        ? 'var(--accent)'
                        : 'var(--bg-surface)',
                      color: settings.terminalGrid.includeTerminalPane
                        ? '#ffffff'
                        : 'var(--text-muted)',
                    }}
                  >
                    {settings.terminalGrid.includeTerminalPane ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Global CLI AI Chat Panel Toggle (always visible icon on narrow, full label at >=1720px) */}
        <button
          type="button"
          onClick={() => setCliChatOpen(!cliChatOpen)}
          className="flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 min-[1720px]:px-2 text-xs font-semibold transition-all"
          style={{
            backgroundColor: cliChatOpen ? 'var(--accent)' : 'var(--bg-elevated)',
            borderColor: cliChatOpen ? 'var(--accent)' : 'var(--border)',
            color: cliChatOpen ? '#ffffff' : 'var(--text-secondary)',
            boxShadow: cliChatOpen ? '0 0 12px var(--accent-glow)' : 'none',
          }}
          title={t('cliChatToggleTooltip')}
          aria-label={t('cliChatToggleBtn')}
        >
          <MessageSquare className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden min-[1720px]:inline">{t('cliChatToggleBtn')}</span>
        </button>

        {/* Global Code X-Ray Toggle (icon on md+, full label at >=1720px, in More menu below md) */}
        <button
          type="button"
          onClick={() => setXrayEnabled(!xrayEnabled)}
          className="hidden md:flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 min-[1720px]:px-2 text-xs font-semibold transition-all"
          style={{
            backgroundColor: xrayEnabled ? 'var(--accent)' : 'var(--bg-elevated)',
            borderColor: xrayEnabled ? 'var(--accent)' : 'var(--border)',
            color: xrayEnabled ? '#ffffff' : 'var(--text-secondary)',
            boxShadow: xrayEnabled ? '0 0 12px var(--accent-glow)' : 'none',
          }}
          title={t('xrayToggleTooltip')}
          aria-label={t('xrayToggleBtn')}
        >
          <ScanSearch className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden min-[1720px]:inline">{t('xrayToggleBtn')}</span>
        </button>

        {/* Code Guard Quality Audit Toggle */}
        {(() => {
          const liveFileCount = Object.values(codeGuardFileIssues).reduce(
            (sum, list) => sum + list.length,
            0
          );
          const totalIssues = codeGuardReport
            ? codeGuardReport.issues.length
            : liveFileCount;
          const hasErrors = codeGuardReport
            ? codeGuardReport.counts.error > 0
            : Object.values(codeGuardFileIssues).some((list) =>
                list.some((i) => i.severity === 'error')
              );
          const isClean = !codeGuardLoading && codeGuardReport !== null && totalIssues === 0;
          return (
            <button
              type="button"
              onClick={() => (codeGuardOpen ? closeCodeGuard() : openCodeGuard())}
              className="hidden md:flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 min-[1720px]:px-2 text-xs font-semibold transition-all"
              style={{
                backgroundColor: codeGuardOpen ? 'var(--accent)' : 'var(--bg-elevated)',
                borderColor: codeGuardOpen || codeGuardLoading
                  ? 'var(--accent)'
                  : totalIssues > 0
                    ? hasErrors
                      ? 'var(--edit-remove)'
                      : '#f59e0b'
                    : isClean
                      ? 'var(--edit-add)'
                      : 'var(--border)',
                color: codeGuardOpen ? '#ffffff' : 'var(--text-secondary)',
                boxShadow: codeGuardOpen
                  ? '0 0 12px var(--accent-glow)'
                  : codeGuardLoading
                    ? '0 0 10px var(--accent-glow)'
                    : 'none',
              }}
              title={
                codeGuardLoading
                  ? t('codeGuardScanningTooltip')
                  : isClean
                    ? t('codeGuardCleanTooltip')
                    : t('codeGuardTooltip')
              }
              aria-label={t('codeGuardBtn')}
            >
              {codeGuardLoading ? (
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                  style={{ color: codeGuardOpen ? '#ffffff' : 'var(--accent)' }}
                />
              ) : (
                <ShieldCheck
                  className="h-3.5 w-3.5 shrink-0"
                  style={{
                    color: codeGuardOpen
                      ? '#ffffff'
                      : hasErrors
                        ? 'var(--edit-remove)'
                        : totalIssues > 0
                          ? '#f59e0b'
                          : isClean
                            ? 'var(--edit-add)'
                            : 'var(--accent)',
                  }}
                />
              )}
              <span className="hidden min-[1720px]:inline">{t('codeGuardBtn')}</span>
              {!codeGuardLoading && totalIssues > 0 && (
                <span
                  className="rounded-full px-1.5 py-0 font-mono text-[10px] font-bold"
                  style={{
                    backgroundColor: codeGuardOpen
                      ? 'rgba(255,255,255,0.22)'
                      : hasErrors
                        ? 'var(--edit-remove)'
                        : '#f59e0b',
                    color: '#ffffff',
                  }}
                >
                  {totalIssues}
                </span>
              )}
              {isClean && (
                <span
                  className="flex h-4 w-4 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: codeGuardOpen
                      ? 'rgba(255,255,255,0.22)'
                      : 'var(--edit-add)',
                    color: '#ffffff',
                  }}
                >
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
            </button>
          );
        })()}

        {/* Optional Dedicated Reasoning Flow ("Agent Brain") Quick Toggle */}
        {(settings.reasoningFlowToolbarButton ?? true) && (
          <button
            type="button"
            onClick={toggleReasoningFlow}
            className="hidden lg:flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 min-[1720px]:px-2 text-xs font-semibold transition-all"
            style={{
              backgroundColor: reasoningFlowOpen ? '#a855f7' : 'var(--bg-elevated)',
              borderColor: reasoningFlowOpen ? '#a855f7' : 'var(--border)',
              color: reasoningFlowOpen ? '#ffffff' : 'var(--text-secondary)',
              boxShadow: reasoningFlowOpen ? '0 0 12px rgba(168, 85, 247, 0.45)' : 'none',
            }}
            title={t('reasoningFlowTooltip')}
            aria-label={t('reasoningFlowBtn')}
          >
            <Brain className="h-3.5 w-3.5 shrink-0" style={{ color: reasoningFlowOpen ? '#ffffff' : '#a855f7' }} />
            <span className="hidden min-[1720px]:inline">{t('reasoningFlowBtn')}</span>
          </button>
        )}

        {/* Dedicated Hacker Mode Split Toggle + Dropdown Chevron (always visible outside More menu) */}
        <div className="app-no-drag relative flex shrink-0 items-center" ref={hackerMenuRef}>
          <button
            type="button"
            onClick={() => void toggleHackerMode()}
            className="flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-s-md border px-1.5 min-[1720px]:px-2 text-xs font-semibold transition-all"
            style={{
              backgroundColor: settings.hackerMode.enabled
                ? 'var(--accent)'
                : 'var(--bg-elevated)',
              borderColor: settings.hackerMode.enabled
                ? 'var(--accent)'
                : 'var(--border)',
              color: settings.hackerMode.enabled ? '#ffffff' : 'var(--text-secondary)',
              boxShadow: settings.hackerMode.enabled
                ? '0 0 12px var(--accent-glow)'
                : 'none',
            }}
            title={t('hackerModeTooltip')}
            aria-label={t('hackerModeBtn')}
          >
            <Zap className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden min-[1720px]:inline">{t('hackerModeBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => setHackerMenuOpen((prev) => !prev)}
            className="flex h-7 w-5 shrink-0 items-center justify-center rounded-e-md border border-s-0 transition-all hover:opacity-90"
            style={{
              backgroundColor: settings.hackerMode.enabled
                ? 'var(--accent)'
                : 'var(--bg-elevated)',
              borderColor: settings.hackerMode.enabled
                ? 'var(--accent)'
                : 'var(--border)',
              color: settings.hackerMode.enabled ? '#ffffff' : 'var(--text-secondary)',
            }}
            title={t('hackerLayoutLabel')}
            aria-label={t('hackerLayoutLabel')}
          >
            <ChevronDown className="h-3 w-3" />
          </button>

          {hackerMenuOpen && (
            <div
              className="absolute end-0 top-9 z-50 w-64 space-y-2 rounded-xl border p-2.5 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              <button
                type="button"
                onClick={() => void toggleHackerMode()}
                className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:opacity-90"
                style={{
                  backgroundColor: settings.hackerMode.enabled ? 'var(--bg-elevated)' : 'var(--bg-app)',
                  borderColor: settings.hackerMode.enabled ? 'var(--accent)' : 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('hackerModeBtn')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: settings.hackerMode.enabled ? 'var(--accent)' : 'var(--bg-surface)',
                    color: settings.hackerMode.enabled ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {settings.hackerMode.enabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <div className="space-y-1">
                <div className="text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {t('hackerLayoutLabel')}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      useAppStore.getState().stopCinemaDemoTour();
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          enabled: true,
                          layoutMode: 'orbital',
                        },
                      });
                    }}
                    className="rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors"
                    style={{
                      backgroundColor:
                        (settings.hackerMode.layoutMode ?? 'orbital') === 'orbital'
                          ? 'var(--accent)'
                          : 'var(--bg-app)',
                      borderColor:
                        (settings.hackerMode.layoutMode ?? 'orbital') === 'orbital'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color:
                        (settings.hackerMode.layoutMode ?? 'orbital') === 'orbital'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('hackerLayoutOrbital')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          enabled: true,
                          layoutMode: 'cinema-stream',
                        },
                      });
                    }}
                    className="rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors"
                    style={{
                      backgroundColor:
                        settings.hackerMode.layoutMode === 'cinema-stream'
                          ? 'var(--accent)'
                          : 'var(--bg-app)',
                      borderColor:
                        settings.hackerMode.layoutMode === 'cinema-stream'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color:
                        settings.hackerMode.layoutMode === 'cinema-stream'
                          ? '#ffffff'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {t('hackerLayoutCinema')}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: 'world-grid', label: t('cinemaStyleWorldGrid'), isRed: true },
                      { id: 'path-flood', label: t('cinemaStylePathFlood'), isRed: false },
                      { id: 'multi-wall', label: t('cinemaStyleMultiWall'), isRed: false },
                      { id: 'vuln-matrix', label: t('cinemaStyleVulnMatrix'), isRed: false },
                    ] as const
                  ).map((item) => {
                    const active =
                      settings.hackerMode.layoutMode === 'cinema-stream' &&
                      (settings.hackerMode.cinemaViewStyle ?? 'world-grid') === item.id;
                    const accentHex = item.isRed ? '#ff4444' : '#34c47a';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          useAppStore.getState().stopCinemaDemoTour();
                          void updateSettings({
                            hackerMode: {
                              ...settings.hackerMode,
                              enabled: true,
                              layoutMode: 'cinema-stream',
                              cinemaViewStyle: item.id,
                            },
                          });
                        }}
                        className="rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors"
                        style={{
                          backgroundColor: active
                            ? item.isRed
                              ? 'rgba(255, 51, 51, 0.22)'
                              : 'rgba(45, 184, 108, 0.22)'
                            : 'var(--bg-app)',
                          borderColor: active ? accentHex : 'var(--border)',
                          color: active ? accentHex : 'var(--text-secondary)',
                        }}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void updateSettings({
                      hackerMode: {
                        ...settings.hackerMode,
                        cinemaSyncTheme: !(settings.hackerMode.cinemaSyncTheme ?? true),
                      },
                    })
                  }
                  className="flex w-full items-center justify-between rounded-lg border px-2 py-1 text-[10px] font-semibold"
                  style={{
                    backgroundColor: (settings.hackerMode.cinemaSyncTheme ?? true)
                      ? 'var(--accent-glow)'
                      : 'var(--bg-app)',
                    borderColor: (settings.hackerMode.cinemaSyncTheme ?? true)
                      ? 'var(--accent)'
                      : 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="truncate">{t('cinemaSyncThemeLabel')}</span>
                  <span
                    className="ms-1.5 inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: (settings.hackerMode.cinemaSyncTheme ?? true)
                        ? 'var(--accent)'
                        : 'var(--text-muted)',
                    }}
                  />
                </button>

                <div
                  className="rounded-lg border px-2 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="mb-1 flex items-center justify-between text-[10px] font-semibold">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {t('cinemaScrollSpeedLabel')}
                    </span>
                    <span
                      className="font-mono tabular-nums"
                      style={{ color: 'var(--accent)' }}
                    >
                      {Math.max(0.2, Math.min(8, settings.hackerMode.cinemaScrollSpeed ?? 1)).toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={8}
                    step={0.2}
                    value={Math.max(0.2, Math.min(8, settings.hackerMode.cinemaScrollSpeed ?? 1))}
                    aria-label={t('cinemaScrollSpeedLabel')}
                    onChange={(e) => {
                      const nextSpeed = Number(e.target.value);
                      if (!Number.isFinite(nextSpeed)) return;
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaScrollSpeed: Math.max(0.2, Math.min(8, Number(nextSpeed.toFixed(1)))),
                        },
                      });
                    }}
                    className="h-1.5 w-full cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </div>

                <div
                  className="rounded-lg border px-2 py-1.5"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="mb-1 flex items-center justify-between text-[10px] font-semibold">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {t('cinemaAgentSpeedLabel')}
                    </span>
                    <span
                      className="font-mono tabular-nums"
                      style={{ color: 'var(--accent)' }}
                    >
                      {Math.max(0.2, Math.min(4, settings.hackerMode.cinemaAgentSpeed ?? 1)).toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={4}
                    step={0.2}
                    value={Math.max(0.2, Math.min(4, settings.hackerMode.cinemaAgentSpeed ?? 1))}
                    aria-label={t('cinemaAgentSpeedLabel')}
                    onChange={(e) => {
                      const nextSpeed = Number(e.target.value);
                      if (!Number.isFinite(nextSpeed)) return;
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaAgentSpeed: Math.max(0.2, Math.min(4, Number(nextSpeed.toFixed(1)))),
                        },
                      });
                    }}
                    className="h-1.5 w-full cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaFlowMode: 'columns',
                        },
                      })
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        (settings.hackerMode.cinemaFlowMode ?? 'columns') === 'columns'
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-app)',
                      borderColor:
                        (settings.hackerMode.cinemaFlowMode ?? 'columns') === 'columns'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {t('cinemaFlowColumns')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaFlowMode: 'horizontal-wall',
                        },
                      })
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        settings.hackerMode.cinemaFlowMode === 'horizontal-wall'
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-app)',
                      borderColor:
                        settings.hackerMode.cinemaFlowMode === 'horizontal-wall'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {t('cinemaFlowHorizontal')}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaActiveMode: 'pin-top',
                        },
                      })
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        (settings.hackerMode.cinemaActiveMode ?? 'pin-top') === 'pin-top'
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-app)',
                      borderColor:
                        (settings.hackerMode.cinemaActiveMode ?? 'pin-top') === 'pin-top'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {t('cinemaActiveModePinTop')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          cinemaActiveMode: 'cycle-priority',
                        },
                      })
                    }
                    className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        settings.hackerMode.cinemaActiveMode === 'cycle-priority'
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-app)',
                      borderColor:
                        settings.hackerMode.cinemaActiveMode === 'cycle-priority'
                          ? 'var(--accent)'
                          : 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {t('cinemaActiveModeCycle')}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHackerMenuOpen(false);
                    void (async () => {
                      await updateSettings({
                        hackerMode: {
                          ...settings.hackerMode,
                          enabled: true,
                          layoutMode: 'cinema-stream',
                        },
                      });
                      resetSession();
                      useAppStore.getState().startCinemaDemoTour();
                      await window.showcode?.triggerDemo();
                      window.setTimeout(() => {
                        const st = useAppStore.getState();
                        if (st.workspacePath && !st.codeGuardLoading && !st.codeGuardReport) {
                          void st.refreshWorkspaceBundle();
                        }
                      }, 220);
                    })();
                  }}
                  className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  }}
                >
                  <Play className="h-2.5 w-2.5" />
                  <span>{t('cinemaDemoTourBtn')}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setHackerMenuOpen(false);
                  setSettingsOpen(true, 'hacker');
                }}
                className="flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Settings className="h-3 w-3" />
                <span>{t('cinemaSettingsBtn')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Quick Theme Selector (compact icon on lg+, full name at >=1720px) */}
        <div className="relative hidden lg:block shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setThemeMenuOpen((prev) => !prev)}
            className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-1.5 min-[1720px]:px-2 text-xs transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: currentTheme.isHacker ? 'var(--accent)' : 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('themeQuickTooltip')}
          >
            <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="hidden min-[1720px]:inline max-w-[110px] truncate">
              {language === 'ar' ? currentTheme.nameAr : currentTheme.nameEn}
            </span>
          </button>

          {themeMenuOpen && (
            <div
              className="absolute end-0 top-9 z-50 w-64 rounded-xl border p-1.5 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              {THEME_LIST.map((theme) => {
                const active = theme.id === settings.theme;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      void updateSettings({ theme: theme.id as ThemeId });
                      setThemeMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border"
                        style={{
                          backgroundColor: theme.cssVars['--bg-editor'],
                          borderColor: theme.cssVars['--accent'],
                        }}
                      />
                      <span className="truncate">
                        {language === 'ar' ? theme.nameAr : theme.nameEn}
                      </span>
                    </div>
                    {theme.isHacker && (
                      <span
                        className="rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wider"
                        style={{
                          backgroundColor: theme.cssVars['--accent-glow'],
                          color: theme.cssVars['--accent'],
                        }}
                      >
                        {t('hackerTag')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Language Toggle EN / AR (inline on xl+) */}
        <button
          type="button"
          onClick={() =>
            void updateSettings({ language: language === 'en' ? 'ar' : 'en' })
          }
          className="hidden xl:flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--text-secondary)',
          }}
        >
          <Languages className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span>{t('languageToggle')}</span>
        </button>

        {/* Compact Overflow Menu (MoreVertical) on narrow/split widths */}
        <div className="relative 2xl:hidden shrink-0" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => setMoreMenuOpen((prev) => !prev)}
            className="flex h-7 w-7 items-center justify-center rounded-md border transition-colors hover:opacity-90"
            style={{
              backgroundColor: moreMenuOpen ? 'var(--bg-surface)' : 'var(--bg-elevated)',
              borderColor: moreMenuOpen ? 'var(--accent)' : 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('moreMenuTooltip')}
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </button>

          {moreMenuOpen && (
            <div
              className="absolute end-0 top-9 z-50 w-64 space-y-2 rounded-xl border p-2 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void handleReplayDemo();
                }}
                className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <Play className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('replayDemo')}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => setXrayEnabled(!xrayEnabled)}
                className="md:hidden flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor: xrayEnabled ? 'var(--bg-elevated)' : 'var(--bg-app)',
                  borderColor: xrayEnabled ? 'var(--accent)' : 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <ScanSearch className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('xrayToggleBtn')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: xrayEnabled ? 'var(--accent)' : 'var(--bg-surface)',
                    color: xrayEnabled ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {xrayEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  if (codeGuardOpen) closeCodeGuard();
                  else openCodeGuard();
                }}
                className="md:hidden flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor: codeGuardOpen ? 'var(--bg-elevated)' : 'var(--bg-app)',
                  borderColor: codeGuardOpen ? 'var(--accent)' : 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('codeGuardBtn')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: codeGuardOpen ? 'var(--accent)' : 'var(--bg-surface)',
                    color: codeGuardOpen ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {codeGuardReport ? codeGuardReport.issues.length : 'ON'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void toggleHackerMode()}
                className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor: settings.hackerMode.enabled
                    ? 'var(--bg-elevated)'
                    : 'var(--bg-app)',
                  borderColor: settings.hackerMode.enabled
                    ? 'var(--accent)'
                    : 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('hackerModeBtn')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: settings.hackerMode.enabled
                      ? 'var(--accent)'
                      : 'var(--bg-surface)',
                    color: settings.hackerMode.enabled ? '#ffffff' : 'var(--text-muted)',
                  }}
                >
                  {settings.hackerMode.enabled ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const isGreen = settings.theme === 'hacker-green';
                  void updateSettings({
                    theme: isGreen
                      ? (settings.hackerMode.previousTheme ?? 'obsidian-dark')
                      : 'hacker-green',
                    hackerMode: {
                      ...settings.hackerMode,
                      previousTheme: isGreen ? null : settings.theme,
                    },
                  });
                }}
                className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor:
                    settings.theme === 'hacker-green'
                      ? 'var(--bg-elevated)'
                      : 'var(--bg-app)',
                  borderColor:
                    settings.theme === 'hacker-green'
                      ? 'var(--accent)'
                      : 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <Palette className="h-3.5 w-3.5" style={{ color: '#34d37a' }} />
                  <span>{t('hackerGreenThemeToggle')}</span>
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor:
                      settings.theme === 'hacker-green'
                        ? '#34d37a'
                        : 'var(--bg-surface)',
                    color: settings.theme === 'hacker-green' ? '#041109' : 'var(--text-muted)',
                  }}
                >
                  {settings.theme === 'hacker-green' ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void updateSettings({ language: language === 'en' ? 'ar' : 'en' });
                  setMoreMenuOpen(false);
                }}
                className="xl:hidden flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2">
                  <Languages className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('settingLanguage')}</span>
                </span>
                <span className="font-mono font-bold" style={{ color: 'var(--accent)' }}>
                  {t('languageToggle')}
                </span>
              </button>

              <div className="xl:hidden space-y-1 border-t pt-1.5" style={{ borderColor: 'var(--border)' }}>
                <div className="px-1 text-[10px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t('themeQuickTooltip')}
                </div>
                <div className="max-h-40 space-y-0.5 overflow-y-auto">
                  {THEME_LIST.map((theme) => {
                    const active = theme.id === settings.theme;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          void updateSettings({ theme: theme.id as ThemeId });
                          setMoreMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-xs"
                        style={{
                          backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                          color: active ? 'var(--accent)' : 'var(--text-primary)',
                        }}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border"
                          style={{
                            backgroundColor: theme.cssVars['--bg-editor'],
                            borderColor: theme.cssVars['--accent'],
                          }}
                        />
                        <span className="truncate">
                          {language === 'ar' ? theme.nameAr : theme.nameEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Settings Gear */}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex h-7 w-7 items-center justify-center rounded-md border transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--text-secondary)',
          }}
          title={t('settingsTooltip')}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        {/* Divider */}
        <div
          className="mx-1 h-4 w-px"
          style={{ backgroundColor: 'var(--border)' }}
        />

        {/* Window Controls */}
        <button
          type="button"
          onClick={() => void window.showcode?.minimizeWindow()}
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-white/10"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Minimize"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void window.showcode?.maximizeWindow()}
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-white/10"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Maximize"
        >
          {isMaximized ? (
            <Copy className="h-3 w-3" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void window.showcode?.closeWindow()}
          className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-red-500/80 hover:text-white"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
