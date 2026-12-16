import { useEffect, useRef } from 'react';
import { useAppStore } from './store/useAppStore';
import { AppShell } from './components/layout/AppShell';

export function App() {
  const hydrateSettings = useAppStore((s) => s.hydrateSettings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleHackerMode = useAppStore((s) => s.toggleHackerMode);
  const ingestEventsBatch = useAppStore((s) => s.ingestEventsBatch);
  const setIsMaximized = useAppStore((s) => s.setIsMaximized);
  const setAdapterStatus = useAppStore((s) => s.setAdapterStatus);
  const setDiscoveredSessions = useAppStore((s) => s.setDiscoveredSessions);
  const discoveredSessions = useAppStore((s) => s.discoveredSessions);
  const refreshWorkspaceSessions = useAppStore((s) => s.refreshWorkspaceSessions);
  const setLoadedSessionMeta = useAppStore((s) => s.setLoadedSessionMeta);
  const handleCliChatEvent = useAppStore((s) => s.handleCliChatEvent);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const diffCounterScope = useAppStore((s) => s.diffCounterScope);
  const setGitDiffStats = useAppStore((s) => s.setGitDiffStats);
  const refreshProjectAnalysis = useAppStore((s) => s.refreshProjectAnalysis);
  const projectSwitchNotice = useAppStore((s) => s.projectSwitchNotice);
  const dismissProjectSwitchNotice = useAppStore(
    (s) => s.dismissProjectSwitchNotice
  );
  const settingsLoaded = useAppStore((s) => s.settingsLoaded);
  const settings = useAppStore((s) => s.settings);
  const openCliAgent = useAppStore((s) => s.openCliAgent);
  const setGuiSplitState = useAppStore((s) => s.setGuiSplitState);
  const didAutoConnectRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    const api = window.showcode;
    if (!api) return;

    api.getSettings().then((settings) => {
      if (mounted) hydrateSettings(settings);
    });

    api.isWindowMaximized().then((maximized) => {
      if (mounted) setIsMaximized(maximized);
    });

    api.getAdapterStatus().then((status) => {
      if (mounted) setAdapterStatus(status);
    });

    api.listSessions().then((sessions) => {
      if (mounted) setDiscoveredSessions(sessions);
    });

    const unsubMax = api.onMaximizedChanged((maximized) => {
      setIsMaximized(maximized);
    });

    const unsubStatus = api.onAdapterStatusChanged((status) => {
      setAdapterStatus(status);
    });

    const unsubSessions = api.onSessionsUpdated((sessions) => {
      setDiscoveredSessions(sessions);
    });

    const unsubHistoryLoaded = api.onSessionHistoryLoaded((result) => {
      setLoadedSessionMeta(result);
    });

    const unsubCliChat = api.onCliChatEvent((evt) => {
      handleCliChatEvent(evt);
    });

    let pendingEvents: Parameters<typeof ingestEventsBatch>[0] = [];
    let flushTimerId: number | null = null;
    const flushEvents = () => {
      if (flushTimerId !== null) {
        window.clearTimeout(flushTimerId);
        flushTimerId = null;
      }
      if (pendingEvents.length === 0) return;
      const batch = pendingEvents;
      pendingEvents = [];
      ingestEventsBatch(batch);
    };

    const unsubEvents = api.onEvent((event) => {
      pendingEvents.push(event);
      if (pendingEvents.length >= 40) {
        flushEvents();
      } else if (flushTimerId === null) {
        flushTimerId = window.setTimeout(flushEvents, 16);
      }
    });

    return () => {
      mounted = false;
      if (flushTimerId !== null) {
        window.clearTimeout(flushTimerId);
        flushTimerId = null;
      }
      pendingEvents = [];
      unsubMax();
      unsubStatus();
      unsubSessions();
      unsubHistoryLoaded();
      unsubCliChat();
      unsubEvents();
    };
  }, [
    hydrateSettings,
    ingestEventsBatch,
    setAdapterStatus,
    setDiscoveredSessions,
    setLoadedSessionMeta,
    handleCliChatEvent,
    setIsMaximized,
  ]);

  // Optional auto-connect/open agent on startup (only when enabled in settings)
  useEffect(() => {
    if (!settingsLoaded || didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;

    if (!settings.agentDock?.openByDefault) return;

    const mode = settings.agentDock.activeMode;
    if (mode === 'claude' || mode === 'codex' || mode === 'agy') {
      openCliAgent(mode);
      return;
    }

    const api = window.showcode;
    if (!api) return;
    void api.dockListWindows().then(async (wins) => {
      const agentWins = wins.filter((w) => w.agentKind !== null);
      if (agentWins.length === 1) {
        const nextState = await api.dockAttach({
          hwnd: agentWins[0].hwnd,
          side: settings.agentDock.side,
          ratioPercent: settings.agentDock.splitRatio,
        });
        setGuiSplitState(nextState);
      }
    });
  }, [settingsLoaded, settings.agentDock, openCliAgent, setGuiSplitState]);

  // Refresh project-scoped session list & static dependency analysis when workspace or sessions change
  useEffect(() => {
    if (!workspacePath) {
      void refreshWorkspaceSessions(null);
      return;
    }
    void refreshProjectAnalysis();
    void refreshWorkspaceSessions(workspacePath);
  }, [workspacePath, refreshProjectAnalysis, refreshWorkspaceSessions]);

  useEffect(() => {
    if (!workspacePath) return;
    void refreshWorkspaceSessions(workspacePath);
  }, [workspacePath, discoveredSessions, refreshWorkspaceSessions]);

  // Reconcile line addition/removal counters with Git HEAD --numstat cleanly
  const changesCount = Object.keys(fileChanges).length;
  const changesTick = Object.values(fileChanges).reduce(
    (acc, item) => acc + item.updatedAt,
    0
  );
  useEffect(() => {
    if (!workspacePath || diffCounterScope !== 'git') return;
    const timer = setTimeout(() => {
      void window.showcode?.getGitDiffStats(workspacePath).then((res) => {
        if (res && useAppStore.getState().workspacePath === workspacePath) {
          setGitDiffStats(res);
        }
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [workspacePath, diffCounterScope, changesCount, changesTick, setGitDiffStats]);

  // Auto-dismiss workspace switch notice toast cleanly
  useEffect(() => {
    if (!projectSwitchNotice) return;
    const timer = setTimeout(() => {
      dismissProjectSwitchNotice();
    }, 4500);
    return () => clearTimeout(timer);
  }, [projectSwitchNotice, dismissProjectSwitchNotice]);

  // Optional auto-connect/open agent on startup (only when enabled in settings)
  useEffect(() => {
    if (!settingsLoaded || didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;

    if (!settings.agentDock?.openByDefault) return;

    const mode = settings.agentDock.activeMode;
    if (mode === 'claude' || mode === 'codex' || mode === 'agy') {
      openCliAgent(mode);
      return;
    }

    const api = window.showcode;
    if (!api) return;
    void api.dockListWindows().then(async (wins) => {
      const agentWins = wins.filter((w) => w.agentKind !== null);
      if (agentWins.length === 1) {
        const nextState = await api.dockAttach({
          hwnd: agentWins[0].hwnd,
          side: settings.agentDock.side,
          ratioPercent: settings.agentDock.splitRatio,
        });
        setGuiSplitState(nextState);
      }
    });
  }, [settingsLoaded, settings.agentDock, openCliAgent, setGuiSplitState]);

  // Read-only tab auto-close lifecycle (never closes the very last tab back to empty welcome)
  useEffect(() => {
    const timer = setInterval(() => {
      const state = useAppStore.getState();
      if (state.settings.displayMode === 'terminal-grid') return;
      if (state.tabs.length <= 1) return;
      const closeAfterMs = state.settings.readTabCloseSeconds * 1000;
      const now = Date.now();

      for (const tab of state.tabs) {
        if (state.tabs.length <= 1) break;
        if (
          tab.mode === 'read' &&
          tab.id !== state.activeTabId &&
          tab.animationQueue.length === 0 &&
          now - tab.lastActivityAt >= closeAfterMs
        ) {
          state.closeTab(tab.id);
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctrlOrCmd = e.ctrlKey || e.metaKey;
      if (!ctrlOrCmd) return;

      if (e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        const current = useAppStore.getState().settings.displayMode;
        void updateSettings({
          displayMode: current === 'review' ? 'cinematic' : 'review',
        });
      } else if (e.key === ',') {
        e.preventDefault();
        const open = useAppStore.getState().settingsOpen;
        setSettingsOpen(!open);
      } else if (e.shiftKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        void toggleHackerMode();
      } else if (e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        const current = useAppStore.getState().settings.displayMode;
        void updateSettings({
          displayMode: current === 'terminal-grid' ? 'review' : 'terminal-grid',
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSettingsOpen, toggleHackerMode, updateSettings]);

  return <AppShell />;
}
