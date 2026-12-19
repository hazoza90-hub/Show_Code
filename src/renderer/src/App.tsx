import { Component, useEffect, useRef, type ReactNode } from 'react';
import type { ShowCodeEvent } from '../../shared/types/events';
import { splitHydratedRevealChunks } from './lib/sessionBatchPacer';
import { useAppStore } from './store/useAppStore';
import { AppShell } from './components/layout/AppShell';

interface AppErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error('[ShowCode] Uncaught renderer error:', error);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isAr = useAppStore.getState().settings.language === 'ar';
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        style={{
          display: 'flex',
          minHeight: '100vh',
          width: '100%',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0b0e14',
          color: '#e6edf3',
          padding: '24px',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '560px',
            borderRadius: '14px',
            border: '1px solid #30363d',
            backgroundColor: '#161b22',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.5)',
          }}
        >
          <h1
            style={{
              margin: '0 0 10px',
              fontSize: '18px',
              fontWeight: 700,
              color: '#f87171',
            }}
          >
            {isAr ? 'حدث خطأ غير متوقع في الواجهة' : 'Unexpected UI Error'}
          </h1>
          <p
            style={{
              margin: '0 0 14px',
              fontSize: '13px',
              lineHeight: 1.6,
              color: '#9ca3af',
            }}
          >
            {isAr
              ? 'تم إيقاف عرض الشاشة لحماية التطبيق من الانهيار. يمكنك إعادة المحاولة أو إعادة تحميل النافذة.'
              : 'Rendering was stopped to prevent a blank screen. You can retry or reload the window.'}
          </p>
          <pre
            style={{
              margin: '0 0 18px',
              maxHeight: '180px',
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              borderRadius: '8px',
              border: '1px solid #30363d',
              backgroundColor: '#0b0e14',
              padding: '12px',
              fontSize: '12px',
              fontFamily: 'Consolas, monospace',
              color: '#fca5a5',
              userSelect: 'text',
            }}
          >
            {error.message || String(error)}
          </pre>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#3b82f6',
                color: '#ffffff',
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isAr ? 'إعادة تحميل' : 'Reload'}
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              style={{
                borderRadius: '8px',
                border: '1px solid #30363d',
                backgroundColor: '#21262d',
                color: '#e6edf3',
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isAr ? 'إعادة المحاولة' : 'Try Again'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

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
  const handleDeepCheckInstallEvent = useAppStore((s) => s.handleDeepCheckInstallEvent);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const diffCounterScope = useAppStore((s) => s.diffCounterScope);
  const setGitDiffStats = useAppStore((s) => s.setGitDiffStats);
  const refreshProjectAnalysis = useAppStore((s) => s.refreshProjectAnalysis);
  const refreshWorkspaceBundle = useAppStore((s) => s.refreshWorkspaceBundle);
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

    const unsubDeepInstall =
      api.onDeepCheckInstallEvent?.((evt) => {
        handleDeepCheckInstallEvent(evt);
      }) ?? (() => {});

    const unsubBgOpen =
      api.onBackgroundOpenProject?.((payload) => {
        if (!mounted || !payload?.workspacePath) return;
        void useAppStore
          .getState()
          .openProjectFromBackground(payload.workspacePath, payload.agent);
      }) ?? (() => {});

    let pendingEvents: Parameters<typeof ingestEventsBatch>[0] = [];
    let flushTimerId: number | null = null;
    let revealQueue: ShowCodeEvent[][] = [];
    let revealRafId: number | null = null;
    let lastRevealAt = 0;
    const REVEAL_STEP_INTERVAL_MS = 32;

    const cancelProgressiveReveal = () => {
      if (revealRafId !== null) {
        window.cancelAnimationFrame(revealRafId);
        revealRafId = null;
      }
      revealQueue = [];
      lastRevealAt = 0;
    };

    const tickProgressiveReveal = (now: number) => {
      revealRafId = null;
      if (!mounted || revealQueue.length === 0) return;
      if (now - lastRevealAt >= REVEAL_STEP_INTERVAL_MS) {
        const nextChunk = revealQueue.shift();
        if (nextChunk && nextChunk.length > 0) {
          ingestEventsBatch(nextChunk);
        }
        // Record timestamp AFTER commit so the next chunk keeps a steady gap and never dumps back-to-back
        lastRevealAt = performance.now();
      }
      if (revealQueue.length > 0) {
        revealRafId = window.requestAnimationFrame(tickProgressiveReveal);
      }
    };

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
      if (event.type === 'workspace:detected' && !event.files) {
        cancelProgressiveReveal();
      }
      pendingEvents.push(event);
      if (pendingEvents.length >= 40) {
        flushEvents();
      } else if (flushTimerId === null) {
        flushTimerId = window.setTimeout(flushEvents, 16);
      }
    });

    const unsubEventBatch =
      api.onEventBatch?.((batch) => {
        flushEvents();
        cancelProgressiveReveal();
        if (batch.length === 0) return;

        const revealMode =
          useAppStore.getState().settings.sessionLoadRevealMode ?? 'progressive';
        if (revealMode === 'instant' || batch.length <= 12 || !batch[0]?.hydrated) {
          ingestEventsBatch(batch);
          return;
        }

        const chunks = splitHydratedRevealChunks(batch, 8);
        if (chunks.length === 0) return;
        const firstChunk = chunks[0]!;
        ingestEventsBatch(firstChunk);
        if (chunks.length > 1) {
          revealQueue = chunks.slice(1);
          lastRevealAt = performance.now();
          revealRafId = window.requestAnimationFrame(tickProgressiveReveal);
        }
      }) ?? (() => {});

    return () => {
      mounted = false;
      cancelProgressiveReveal();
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
      unsubDeepInstall();
      unsubBgOpen();
      unsubEvents();
      unsubEventBatch();
    };
  }, [
    hydrateSettings,
    ingestEventsBatch,
    setAdapterStatus,
    setDiscoveredSessions,
    setLoadedSessionMeta,
    handleCliChatEvent,
    handleDeepCheckInstallEvent,
    setIsMaximized,
  ]);

  // Optional auto-connect/open agent on startup (only when enabled in settings)
  useEffect(() => {
    if (!settingsLoaded || didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;

    if (!settings.agentDock?.openByDefault) return;

    const mode = settings.agentDock.activeMode;
    if (
      mode === 'claude' ||
      mode === 'codex' ||
      mode === 'agy' ||
      mode === 'opencode' ||
      mode === 'hermes'
    ) {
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

  // Refresh project-scoped session list & run ONE single-pass background Worker scan for graph + Code Guard
  useEffect(() => {
    if (!workspacePath) {
      void refreshWorkspaceSessions(null);
      return;
    }
    const cg = useAppStore.getState().settings.codeGuard;
    if ((cg?.enabled ?? true) && (cg?.autoScanOnOpen ?? true)) {
      void refreshWorkspaceBundle();
    } else if (!useAppStore.getState().projectAnalysis && !useAppStore.getState().projectAnalysisLoading) {
      void refreshProjectAnalysis();
    }
    void refreshWorkspaceSessions(workspacePath);
  }, [workspacePath, refreshWorkspaceBundle, refreshProjectAnalysis, refreshWorkspaceSessions]);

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

  return (
    <AppErrorBoundary>
      <AppShell />
    </AppErrorBoundary>
  );
}
