import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Maximize2,
  Minimize2,
  Play,
  Terminal,
} from 'lucide-react';
import appIconUrl from '../../assets/app-icon.png';
import type { AgentKind } from '../../../../shared/types/events';
import type { FileXrayAnalysis } from '../../../../shared/types/ipc';
import type { GridColumns } from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { buildDisambiguatedLabels } from '../../lib/fileLabels';
import {
  computeAdaptiveGridCols,
  computeAnimatedPaneIds,
  computeGridPanes,
} from '../../lib/gridSlots';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { AgentRobotAvatar } from './AgentRobotAvatar';
import { CodeXrayCard } from './CodeXrayCard';
import { TerminalGridPane } from './TerminalGridPane';

function buildCompactHintsMap(
  analysis: FileXrayAnalysis | undefined,
  isAr: boolean
): Record<number, string> | undefined {
  if (!analysis) return undefined;
  const out: Record<number, string> = {};
  let count = 0;
  for (const sym of analysis.symbols) {
    if (count >= 100) break;
    const hint = isAr ? sym.hintAr : sym.hintEn;
    if (hint) {
      out[sym.startLine] = hint;
      count += 1;
    }
  }
  const highlightRoles = new Set(['return', 'state', 'io', 'error', 'condition', 'loop', 'async']);
  for (const line of Object.values(analysis.lines)) {
    if (count >= 120) break;
    if (!highlightRoles.has(line.role) || out[line.line]) continue;
    const hint = isAr ? line.hintAr : line.hintEn;
    if (hint) {
      out[line.line] = hint;
      count += 1;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function getGridClasses(
  tileCount: number,
  scrollable: boolean,
  columns: GridColumns = 'auto',
  containerWidth = 0
): { className: string; cols: number } {
  const effectiveCols = computeAdaptiveGridCols(tileCount, columns, containerWidth);

  if (scrollable) {
    return {
      cols: effectiveCols,
      className:
        'grid auto-rows-[minmax(270px,1fr)] gap-2.5 overflow-y-auto p-2.5 h-full',
    };
  }

  const rowCount = Math.max(1, Math.ceil(tileCount / Math.max(1, effectiveCols)));
  const rowsClass =
    rowCount <= 1
      ? 'grid-rows-1'
      : rowCount === 2
        ? 'grid-rows-2'
        : rowCount === 3
          ? 'grid-rows-3'
          : 'grid-rows-4';
  return {
    cols: effectiveCols,
    className: `grid ${rowsClass} gap-2.5 p-2.5 h-full`,
  };
}

export function LiveShellTile({
  isMaximized = false,
  onToggleMaximize,
}: {
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const { t } = useTranslation();
  const terminalLines = useAppStore((s) => s.terminalLines);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const events = useAppStore((s) => s.events);
  const paneStyle = useAppStore((s) => s.settings.terminalGrid.paneStyle);
  const agentPresence = useAppStore((s) => s.settings.agentPresence);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [terminalLines.length, events.length]);

  const isRaw = paneStyle === 'raw-terminal';

  return (
    <div
      data-terminal-pane="true"
      className="flex min-h-0 flex-col overflow-hidden rounded-xl border transition-colors duration-150"
      style={{
        backgroundColor: 'var(--bg-app)',
        borderColor:
          agentStatus.status !== 'idle' ? 'var(--accent)' : 'var(--border)',
        boxShadow:
          agentStatus.status !== 'idle' ? '0 0 16px var(--accent-glow)' : 'none',
      }}
    >
      <div
        dir="ltr"
        onDoubleClick={onToggleMaximize}
        className={`orbital-pane-header flex h-7 shrink-0 items-center justify-between border-b px-2.5 font-mono text-[11px] ${agentStatus.status !== 'idle' ? 'orbital-pane-header-busy' : ''}`}
        style={{
          backgroundColor: isRaw ? 'var(--bg-app)' : 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span className="font-semibold" style={{ color: 'var(--accent)' }}>
            {t('gridShellTileTitle')}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {(agentPresence?.enabled ?? false) &&
            (agentPresence?.style ?? 'robot-swarm') === 'robot-swarm' &&
            (agentStatus.status === 'running' ||
              (terminalLines.length > 0 && terminalLines[terminalLines.length - 1]?.stream === 'cmd')) && (
              <AgentRobotAvatar
                agent={agentStatus.agent}
                tool="terminal"
                size="mini"
                working
              />
            )}
          <span
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
            }}
          >
            <AgentLogo agent={agentStatus.agent} className="h-3 w-3 shrink-0" />
            <span>
              {getAgentDisplayName(agentStatus.agent)} :: {agentStatus.status}
            </span>
          </span>
          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              className="orbital-pane-actions rounded p-0.5 opacity-65 transition-opacity hover:opacity-100"
              title={isMaximized ? t('paneRestoreTooltip') : t('paneMaximizeTooltip')}
              aria-label={isMaximized ? t('paneRestoreTooltip') : t('paneMaximizeTooltip')}
            >
              {isMaximized ? (
                <Minimize2 className="h-3 w-3" style={{ color: 'var(--accent)' }} />
              ) : (
                <Maximize2 className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        dir="ltr"
        className="orbital-pane-body flex-1 space-y-1 overflow-y-auto p-2.5 font-mono text-xs leading-relaxed"
      >
        <div style={{ color: 'var(--text-muted)' }}>
          [{agentStatus.agent}] {agentStatus.message || t('statusIdle')}
        </div>

        {terminalLines.length === 0 ? (
          events.slice(0, 8).map((evt) => (
            <div
              key={evt.id}
              className="truncate text-[11px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span style={{ color: 'var(--accent)' }}>▸</span> {evt.type}
              {'filePath' in evt ? ` :: ${evt.filePath.split(/[/\\]/).pop()}` : ''}
            </div>
          ))
        ) : (
          terminalLines.map((line) => (
            <div
              key={line.id}
              className="whitespace-pre-wrap break-all"
              style={{
                color:
                  line.stream === 'cmd'
                    ? 'var(--accent)'
                    : line.stream === 'stderr'
                      ? 'var(--edit-remove)'
                      : 'var(--text-primary)',
              }}
            >
              {line.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function TerminalGridView({
  forceHideShellTile = false,
  overrideTabIds,
}: {
  forceHideShellTile?: boolean;
  overrideTabIds?: string[];
}) {
  const { t, isRtl, language } = useTranslation();
  const tabs = useAppStore((s) => s.tabs);
  const paneOrder = useAppStore((s) => s.paneOrder);
  const lastActivePaneId = useAppStore((s) => s.lastActivePaneId);
  const lastActivePaneTick = useAppStore((s) => s.lastActivePaneTick);
  const manualPausedFollow = useAppStore((s) => s.manualPausedFollow);
  const adapterStatus = useAppStore((s) => s.adapterStatus);
  const gridSettings = useAppStore((s) => s.settings.terminalGrid);
  const xrayHoverEnabled = useAppStore((s) => s.settings.xrayHoverEnabled);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const xrayEnabled = useAppStore((s) => s.xrayEnabled);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setDiffViewOpen = useAppStore((s) => s.setDiffViewOpen);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);
  const openProjectGraph = useAppStore((s) => s.openProjectGraph);

  const [maximizedPaneId, setMaximizedPaneId] = useState<string | null>(null);
  const [inViewportIds, setInViewportIds] = useState<Set<string>>(() => new Set());
  const [focusedPaneId, setFocusedPaneId] = useState<string | null>(null);
  const [inspectedTarget, setInspectedTarget] = useState<{
    filePath: string;
    content: string;
    line: number;
  } | null>(null);
  const [xrayCardAnalysis, setXrayCardAnalysis] = useState<FileXrayAnalysis | null>(null);
  const [xrayCardLoading, setXrayCardLoading] = useState(false);
  const [xrayPinned, setXrayPinned] = useState(false);
  const [gridXrayByFile, setGridXrayByFile] = useState<Record<string, FileXrayAnalysis>>({});
  const xrayCacheRef = useRef<Map<string, FileXrayAnalysis>>(new Map());
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const gridContainerWrapRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const hasObservedRef = useRef(false);

  useEffect(() => {
    if (!maximizedPaneId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMaximizedPaneId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maximizedPaneId]);

  useEffect(() => {
    if (!lastActivePaneId || maximizedPaneId || manualPausedFollow) return;
    const container = gridScrollRef.current;
    if (!container) return;

    const rafId = requestAnimationFrame(() => {
      if (gridSettings.activePaneFocus === 'bring-to-top') {
        container.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const children = container.children;
      for (let i = 0; i < children.length; i += 1) {
        const el = children[i] as HTMLElement;
        if (el.getAttribute('data-pane-id') === lastActivePaneId) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          break;
        }
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [
    lastActivePaneId,
    lastActivePaneTick,
    gridSettings.activePaneFocus,
    maximizedPaneId,
    manualPausedFollow,
  ]);

  const tabMap = useMemo(() => new Map(tabs.map((tab) => [tab.id, tab])), [tabs]);

  // Dynamically compute visible slice at render time so Cap <-> Scrollable never loses panes
  const visibleIds = useMemo(
    () =>
      overrideTabIds
        ? overrideTabIds
        : computeGridPanes(
            paneOrder,
            tabs.map((tab) => ({
              id: tab.id,
              lastActivityAt: tab.lastActivityAt,
              hasPendingJobs: tab.animationQueue.length > 0,
            })),
            gridSettings,
            lastActivePaneId ?? undefined
          ),
    [overrideTabIds, paneOrder, tabs, gridSettings, lastActivePaneId]
  );

  const visibleTabs = useMemo(
    () =>
      visibleIds
        .map((id) => tabMap.get(id))
        .filter((tab): tab is NonNullable<typeof tab> => Boolean(tab)),
    [visibleIds, tabMap]
  );
  const visibleOrderKey = visibleTabs.map((tab) => tab.id).join('|');
  const disambiguatedLabels = useMemo(
    () => buildDisambiguatedLabels(visibleTabs.map((tab) => tab.filePath)),
    [visibleTabs]
  );

  useEffect(() => {
    const el = gridContainerWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setContainerWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.round(entry.contentRect.width));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [visibleTabs.length === 0, Boolean(maximizedPaneId)]);

  useEffect(() => {
    const container = gridScrollRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        hasObservedRef.current = true;
        setInViewportIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).getAttribute('data-pane-id');
            if (!id) continue;
            if (entry.isIntersecting) {
              if (!next.has(id)) {
                next.add(id);
                changed = true;
              }
            } else if (next.has(id)) {
              next.delete(id);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      {
        root: gridSettings.overflowMode === 'scrollable' ? container : null,
        rootMargin: '240px 0px',
        threshold: 0,
      }
    );

    const children = container.children;
    for (let i = 0; i < children.length; i += 1) {
      const el = children[i] as HTMLElement;
      if (el.hasAttribute('data-pane-id')) {
        observer.observe(el);
      }
    }

    return () => observer.disconnect();
  }, [visibleOrderKey, gridSettings.overflowMode, maximizedPaneId]);

  const inspectGridLine = useCallback(
    (filePath: string, content: string, line: number) => {
      if (xrayPinned) return;
      setInspectedTarget({ filePath, content, line });
    },
    [xrayPinned]
  );
  const handleFocusPaneId = useCallback((tabId: string) => {
    setFocusedPaneId(tabId);
  }, []);
  const handleToggleMaximizeId = useCallback((tabId: string) => {
    setMaximizedPaneId((prev) => (prev === tabId ? null : tabId));
  }, []);

  // Load X-Ray analysis for clicked line inside any grid pane
  useEffect(() => {
    if (!inspectedTarget || !window.showcode?.inspectFileXray) {
      if (!inspectedTarget) setXrayCardAnalysis(null);
      return;
    }
    const { filePath, content } = inspectedTarget;
    const cacheKey = `${workspacePath ?? ''}|${filePath}|${content.length}|${content.slice(0, 48)}|${content.slice(-48)}`;
    const cached = xrayCacheRef.current.get(cacheKey);
    if (cached) {
      setXrayCardAnalysis(cached);
      setXrayCardLoading(false);
      return;
    }
    let cancelled = false;
    setXrayCardLoading(true);
    void window.showcode
      .inspectFileXray(workspacePath, filePath, content)
      .then((res) => {
        if (cancelled || !res) return;
        xrayCacheRef.current.set(cacheKey, res);
        setXrayCardAnalysis(res);
        setXrayCardLoading(false);
      })
      .catch(() => {
        if (!cancelled) setXrayCardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inspectedTarget?.filePath, inspectedTarget?.content, workspacePath]);

  // Lazily fetch inline X-Ray hints for visible grid panes when X-Ray mode is toggled ON
  const visibleContentSignature = visibleTabs
    .slice(0, 12)
    .map((tb) => `${tb.filePath}:${tb.content.length}`)
    .join('|');
  useEffect(() => {
    if (!xrayEnabled || !window.showcode?.inspectFileXray) return;
    let cancelled = false;
    const targets = visibleTabs.slice(0, 12);
    for (const tb of targets) {
      const cacheKey = `${workspacePath ?? ''}|${tb.filePath}|${tb.content.length}|${tb.content.slice(0, 48)}|${tb.content.slice(-48)}`;
      const cached = xrayCacheRef.current.get(cacheKey);
      if (cached) {
        setGridXrayByFile((prev) =>
          prev[tb.filePath] === cached ? prev : { ...prev, [tb.filePath]: cached }
        );
        continue;
      }
      void window.showcode
        .inspectFileXray(workspacePath, tb.filePath, tb.content)
        .then((res) => {
          if (cancelled || !res) return;
          xrayCacheRef.current.set(cacheKey, res);
          setGridXrayByFile((prev) => ({ ...prev, [tb.filePath]: res }));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [xrayEnabled, visibleContentSignature, workspacePath]);

  const isAr = language === 'ar';

  const handleJumpFromGridXray = (targetFilePath: string, targetLine: number) => {
    void jumpToFileLine(targetFilePath, targetLine);
    void updateSettings({ displayMode: 'review' });
  };

  const openInReview = useCallback(
    (tabId: string) => {
      setDiffViewOpen(false);
      setActiveTab(tabId, true);
      void updateSettings({ displayMode: 'review' });
    },
    [setDiffViewOpen, setActiveTab, updateSettings]
  );

  const animatedPaneIds = useMemo(
    () =>
      computeAnimatedPaneIds(
        visibleTabs.map((tab, idx) => ({
          id: tab.id,
          lastActivityAt: tab.lastActivityAt,
          hasPendingJobs: tab.animationQueue.length > 0,
          isInViewport:
            visibleTabs.length <= 8 ||
            Boolean(overrideTabIds) ||
            inViewportIds.has(tab.id) ||
            focusedPaneId === tab.id ||
            (!hasObservedRef.current && (idx < 8 || tab.id === lastActivePaneId)),
        })),
        {
          typingConcurrency: gridSettings.typingConcurrency,
          animationBudget: gridSettings.animationBudget ?? 'smooth-6',
          lastActivePaneId,
        }
      ),
    [
      visibleTabs,
      overrideTabIds,
      inViewportIds,
      focusedPaneId,
      lastActivePaneId,
      gridSettings.typingConcurrency,
      gridSettings.animationBudget,
    ]
  );

  if (visibleTabs.length === 0) {
    return (
      <div
        className="relative flex flex-1 flex-col items-center justify-center overflow-y-auto p-8"
        style={{ backgroundColor: 'var(--bg-editor)' }}
      >
        <div
          className="w-full max-w-xl rounded-2xl border p-8 text-center shadow-2xl"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            boxShadow: '0 0 40px var(--accent-glow)',
          }}
        >
          <div
            className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
              boxShadow: '0 0 20px var(--accent-glow)',
            }}
          >
            <img
              src={appIconUrl}
              alt="ShowCode"
              className="h-10 w-10 object-contain"
              draggable={false}
            />
          </div>

          <h1
            className="mb-2 text-2xl font-bold tracking-tight hacker-phosphor"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('welcomeTitle')}
          </h1>

          <p
            className="mx-auto mb-6 max-w-md text-sm leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('welcomeSubtitle')}
          </p>

          <div className="mb-6 flex flex-wrap items-center justify-center gap-2">
            {(
              [
                { agent: 'antigravity', state: adapterStatus.antigravity },
                { agent: 'codex', state: adapterStatus.codex },
                { agent: 'claude-code', state: adapterStatus.claudeCode },
                { agent: 'universal-fs', state: adapterStatus.universalFs },
              ] as { agent: AgentKind; state: string }[]
            ).map(({ agent, state }) => {
              const dotColor =
                state === 'connected'
                  ? 'var(--edit-add)'
                  : state === 'listening'
                    ? 'var(--accent)'
                    : 'var(--text-muted)';
              return (
                <span
                  key={agent}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: state === 'connected' ? 'var(--edit-add)' : 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <AgentLogo agent={agent} className="h-3.5 w-3.5 shrink-0" />
                  <span>{getAgentDisplayName(agent)}</span>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${state !== 'off' ? 'live-dot-pulse' : ''}`}
                    style={{ backgroundColor: dotColor }}
                  />
                </span>
              );
            })}
          </div>

          <div
            className={`flex flex-wrap items-center justify-center gap-3 ${
              isRtl ? 'flex-row-reverse' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => void window.showcode?.triggerDemo()}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-[1.02] active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--accent)',
                boxShadow: '0 0 18px var(--accent-glow)',
              }}
            >
              <Play className="h-4 w-4" />
              <span>{t('previewDemo')}</span>
            </button>

            <button
              type="button"
              onClick={() => void window.showcode?.pickWorkspaceFolder()}
              className="inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-semibold transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <FolderOpen className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <span>{t('pickFolder')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const showShellTile = !forceHideShellTile && gridSettings.includeTerminalPane;
  const totalTiles = visibleTabs.length + (showShellTile ? 1 : 0);
  const firstBusyTabId =
    visibleTabs.find((tab) => tab.animationQueue.length > 0)?.id ?? null;

  if (maximizedPaneId === '__live_shell__' && showShellTile) {
    return (
      <div
        className="min-h-0 flex-1 overflow-hidden p-2.5"
        style={{ backgroundColor: 'var(--bg-app)' }}
      >
        <div className="grid h-full grid-cols-1 grid-rows-1">
          <LiveShellTile
            isMaximized
            onToggleMaximize={() => setMaximizedPaneId(null)}
          />
        </div>
      </div>
    );
  }

  const maximizedTab = maximizedPaneId ? tabMap.get(maximizedPaneId) : null;
  if (maximizedTab) {
    const canAnimate =
      gridSettings.typingConcurrency === 'parallel' ||
      maximizedTab.id === firstBusyTabId;
    const hintsMap = xrayEnabled
      ? buildCompactHintsMap(gridXrayByFile[maximizedTab.filePath], isAr)
      : undefined;
    return (
      <div
        className="relative min-h-0 flex-1 overflow-hidden p-2.5"
        style={{ backgroundColor: 'var(--bg-app)' }}
      >
        <div className="grid h-full grid-cols-1 grid-rows-1">
          <TerminalGridPane
            key={maximizedTab.id}
            tab={maximizedTab}
            displayName={disambiguatedLabels[maximizedTab.id] ?? maximizedTab.fileName}
            canAnimate={canAnimate}
            isMaximized
            inspectedLine={
              inspectedTarget?.filePath === maximizedTab.filePath
                ? inspectedTarget.line
                : null
            }
            xrayHintsByLine={hintsMap}
            onInspectPaneLine={inspectGridLine}
            onToggleMaximizeId={handleToggleMaximizeId}
            onOpenInReviewId={openInReview}
          />
        </div>
        {inspectedTarget && (
          <CodeXrayCard
            analysis={xrayCardAnalysis}
            loading={xrayCardLoading}
            inspectedLine={inspectedTarget.line}
            xrayEnabled={xrayEnabled}
            hoverEnabled={xrayHoverEnabled}
            pinned={xrayPinned}
            onTogglePin={() => setXrayPinned((p) => !p)}
            onClose={() => {
              setInspectedTarget(null);
              setXrayPinned(false);
            }}
            onJumpToLocation={handleJumpFromGridXray}
            onOpenProjectGraph={(fp) => openProjectGraph(fp)}
          />
        )}
      </div>
    );
  }

  const gridLayout = getGridClasses(
    totalTiles,
    gridSettings.overflowMode === 'scrollable',
    gridSettings.columns ?? 'auto',
    containerWidth
  );

  return (
    <div
      ref={gridContainerWrapRef}
      className="relative min-h-0 flex-1 overflow-hidden"
      style={{ backgroundColor: 'var(--bg-app)' }}
    >
      <div
        ref={gridScrollRef}
        className={gridLayout.className}
        style={{
          gridTemplateColumns: `repeat(${gridLayout.cols}, minmax(0, 1fr))`,
        }}
      >
        {visibleTabs.map((tab, idx) => {
          const canAnimate = animatedPaneIds.has(tab.id);
          const isInViewport =
            visibleTabs.length <= 8 ||
            Boolean(overrideTabIds) ||
            inViewportIds.has(tab.id) ||
            focusedPaneId === tab.id ||
            (!hasObservedRef.current && (idx < 8 || tab.id === lastActivePaneId));
          const hintsMap = xrayEnabled
            ? buildCompactHintsMap(gridXrayByFile[tab.filePath], isAr)
            : undefined;

          return (
            <TerminalGridPane
              key={tab.id}
              tab={tab}
              displayName={disambiguatedLabels[tab.id] ?? tab.fileName}
              canAnimate={canAnimate}
              isInViewport={isInViewport}
              inspectedLine={
                inspectedTarget?.filePath === tab.filePath ? inspectedTarget.line : null
              }
              xrayHintsByLine={hintsMap}
              onInspectPaneLine={inspectGridLine}
              onFocusPaneId={handleFocusPaneId}
              onToggleMaximizeId={handleToggleMaximizeId}
              onOpenInReviewId={openInReview}
            />
          );
        })}
        {showShellTile && (
          <LiveShellTile
            key="__live_shell__"
            onToggleMaximize={() => setMaximizedPaneId('__live_shell__')}
          />
        )}
      </div>

      {inspectedTarget && (
        <CodeXrayCard
          analysis={xrayCardAnalysis}
          loading={xrayCardLoading}
          inspectedLine={inspectedTarget.line}
          xrayEnabled={xrayEnabled}
          hoverEnabled={xrayHoverEnabled}
          pinned={xrayPinned}
          onTogglePin={() => setXrayPinned((p) => !p)}
          onClose={() => {
            setInspectedTarget(null);
            setXrayPinned(false);
          }}
          onJumpToLocation={handleJumpFromGridXray}
          onOpenProjectGraph={(fp) => openProjectGraph(fp)}
        />
      )}
    </div>
  );
}
