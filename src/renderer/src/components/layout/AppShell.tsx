import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Activity,
  ArrowUpRight,
  FileCode2,
  FolderGit2,
  PanelLeftOpen,
  PanelRightOpen,
  Radio,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { TitleBar } from './TitleBar';
import { HackerBackgroundStream, HackerCascadeBar, HackerOverlay } from './HackerOverlay';
import { HackerOpsDeck, HackerTransferHud } from './HackerOperationsDeck';
import { OrbitalHackerView } from './OrbitalHackerView';
import { CinemaStreamView } from './CinemaStreamView';
import { AgentDockPanel } from '../panels/AgentDockPanel';
import { CliChatPanel } from '../panels/CliChatPanel';
import { Sidebar } from '../panels/Sidebar';
import { ActivitySidebar } from '../panels/ActivitySidebar';
import { TerminalDrawer } from '../panels/TerminalDrawer';
import { StatsBar } from '../panels/StatsBar';
import { TabBar } from '../editor/TabBar';
import { CodeViewport } from '../editor/CodeViewport';
import { TerminalGridView } from '../editor/TerminalGridView';
import { ProjectGraphView } from '../review/ProjectGraphView';
import { RobotSwarmLayer } from '../editor/RobotSwarmLayer';
import { CodeGuardView } from '../review/CodeGuardView';
import { ReasoningFlowView } from '../review/ReasoningFlowView';
import { SettingsModal } from '../settings/SettingsModal';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { maskPath } from '../../lib/privacyMask';

const PANEL_SIZES_STORAGE_KEY = 'showcode.panelSizes.v1';

interface PanelSizes {
  activityWidth: number;
  sidebarWidth: number;
  cliChatWidth: number;
  cliChatHeight: number;
  reasoningWidth: number;
  reasoningHeight: number;
}

const DEFAULT_PANEL_SIZES: PanelSizes = {
  activityWidth: 272,
  sidebarWidth: 256,
  cliChatWidth: 320,
  cliChatHeight: 240,
  reasoningWidth: 380,
  reasoningHeight: 280,
};

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampPanelSizes(raw: Partial<PanelSizes>): PanelSizes {
  return {
    activityWidth: clampNumber(raw.activityWidth ?? DEFAULT_PANEL_SIZES.activityWidth, 210, 480, DEFAULT_PANEL_SIZES.activityWidth),
    sidebarWidth: clampNumber(raw.sidebarWidth ?? DEFAULT_PANEL_SIZES.sidebarWidth, 200, 440, DEFAULT_PANEL_SIZES.sidebarWidth),
    cliChatWidth: clampNumber(raw.cliChatWidth ?? DEFAULT_PANEL_SIZES.cliChatWidth, 250, 640, DEFAULT_PANEL_SIZES.cliChatWidth),
    cliChatHeight: clampNumber(raw.cliChatHeight ?? DEFAULT_PANEL_SIZES.cliChatHeight, 150, 480, DEFAULT_PANEL_SIZES.cliChatHeight),
    reasoningWidth: clampNumber(raw.reasoningWidth ?? DEFAULT_PANEL_SIZES.reasoningWidth, 260, 720, DEFAULT_PANEL_SIZES.reasoningWidth),
    reasoningHeight: clampNumber(raw.reasoningHeight ?? DEFAULT_PANEL_SIZES.reasoningHeight, 150, 540, DEFAULT_PANEL_SIZES.reasoningHeight),
  };
}

function loadInitialPanelSizes(): PanelSizes {
  try {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return DEFAULT_PANEL_SIZES;
    }
    const raw = localStorage.getItem(PANEL_SIZES_STORAGE_KEY);
    if (!raw) return DEFAULT_PANEL_SIZES;
    return clampPanelSizes(JSON.parse(raw) as Partial<PanelSizes>);
  } catch {
    return DEFAULT_PANEL_SIZES;
  }
}

interface ResizeHandleProps {
  axis: 'horizontal' | 'vertical';
  onResizeDelta: (delta: number) => void;
  onReset: () => void;
  tooltip: string;
}

function ResizeHandle({ axis, onResizeDelta, onReset, tooltip }: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    let lastPos = axis === 'horizontal' ? e.clientX : e.clientY;
    setDragging(true);
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = axis === 'horizontal' ? 'col-resize' : 'row-resize';

    const onMove = (ev: PointerEvent) => {
      const currentPos = axis === 'horizontal' ? ev.clientX : ev.clientY;
      const delta = currentPos - lastPos;
      if (delta !== 0) {
        lastPos = currentPos;
        onResizeDelta(delta);
      }
    };

    const onUp = () => {
      setDragging(false);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      role="separator"
      aria-orientation={axis === 'horizontal' ? 'vertical' : 'horizontal'}
      onPointerDown={handlePointerDown}
      onDoubleClick={onReset}
      title={tooltip}
      className={`group relative z-20 shrink-0 transition-colors ${
        axis === 'horizontal'
          ? 'w-1 h-full cursor-col-resize'
          : 'h-1 w-full cursor-row-resize'
      }`}
      style={{
        backgroundColor: dragging ? 'var(--accent)' : 'transparent',
      }}
    >
      <div
        className={`absolute transition-opacity ${
          dragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        } ${
          axis === 'horizontal'
            ? 'inset-y-0 start-0 w-[2px]'
            : 'inset-x-0 top-0 h-[2px]'
        }`}
        style={{ backgroundColor: 'var(--accent)' }}
      />
    </div>
  );
}

export function AppShell() {
  const { t, isRtl } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const busySplitIdsKey = useAppStore((s) => {
    if (
      s.settings.displayMode === 'terminal-grid' ||
      s.settings.parallelMode !== 'multi-pane'
    ) {
      return '';
    }
    const ids: string[] = [];
    for (const t of s.tabs) {
      if (t.animationQueue.length > 0) ids.push(t.id);
    }
    return ids.length >= 2 ? ids.join('\0') : '';
  });
  const filesTouched = useAppStore((s) => s.stats.filesTouched);
  const projectGraphOpen = useAppStore((s) => s.projectGraphOpen);
  const codeGuardOpen = useAppStore((s) => s.codeGuardOpen);
  const reasoningFlowOpen = useAppStore((s) => s.reasoningFlowOpen);
  const reasoningFlowPosition = settings.reasoningFlowPosition ?? 'fullscreen';
  const openCodeGuard = useAppStore((s) => s.openCodeGuard);
  const codeGuardLiveAlert = useAppStore((s) => s.codeGuardLiveAlert);
  const dismissCodeGuardLiveAlert = useAppStore((s) => s.dismissCodeGuardLiveAlert);
  const explorerCollapsed = useAppStore((s) => s.explorerCollapsed);
  const activityCollapsed = useAppStore((s) => s.activityCollapsed);
  const setExplorerCollapsed = useAppStore((s) => s.setExplorerCollapsed);
  const setActivityCollapsed = useAppStore((s) => s.setActivityCollapsed);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const projectSwitchNotice = useAppStore((s) => s.projectSwitchNotice);
  const dismissProjectSwitchNotice = useAppStore(
    (s) => s.dismissProjectSwitchNotice
  );
  const incomingActivityPrompt = useAppStore((s) => s.incomingActivityPrompt);
  const dismissIncomingActivityPrompt = useAppStore(
    (s) => s.dismissIncomingActivityPrompt
  );
  const acceptIncomingActivityPrompt = useAppStore(
    (s) => s.acceptIncomingActivityPrompt
  );
  const externalProjectReads = useAppStore((s) => s.externalProjectReads);
  const dismissExternalProjectRead = useAppStore(
    (s) => s.dismissExternalProjectRead
  );
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const discoveredSessions = useAppStore((s) => s.discoveredSessions);
  const selectedSessionId = useAppStore((s) => s.selectedSessionId);
  const multiSessionPromptDismissed = useAppStore(
    (s) => s.multiSessionPromptDismissed
  );
  const switchSession = useAppStore((s) => s.switchSession);
  const dismissMultiSessionPrompt = useAppStore(
    (s) => s.dismissMultiSessionPrompt
  );

  const isReview = settings.displayMode === 'review';
  const isTerminalGrid = settings.displayMode === 'terminal-grid';
  const opsLayout =
    settings.hackerMode.enabled && settings.hackerMode.operationsLayout;
  const cliChatOpen = useAppStore((s) => s.cliChatOpen);
  const [panelSizes, setPanelSizes] = useState<PanelSizes>(loadInitialPanelSizes);
  const updatePanelSize = (key: keyof PanelSizes, delta: number) => {
    setPanelSizes((prev) => clampPanelSizes({ ...prev, [key]: prev[key] + delta }));
  };
  const resetPanelSize = (key: keyof PanelSizes) => {
    setPanelSizes((prev) => ({ ...prev, [key]: DEFAULT_PANEL_SIZES[key] }));
  };
  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PANEL_SIZES_STORAGE_KEY, JSON.stringify(panelSizes));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [panelSizes]);

  useEffect(() => {
    if (!codeGuardLiveAlert || codeGuardLiveAlert.isSecurityError) return;
    const timer = setTimeout(() => {
      dismissCodeGuardLiveAlert();
    }, 5000);
    return () => clearTimeout(timer);
  }, [codeGuardLiveAlert?.id, dismissCodeGuardLiveAlert]);

  const defaultActivitySide: 'left' | 'right' = isRtl ? 'left' : 'right';
  const defaultSidebarSide: 'left' | 'right' = isRtl ? 'right' : 'left';
  const showActivitySidebar = settings.panels.timeline || settings.panels.statusCard;
  const showExplorerSidebar = isReview && settings.panels.fileTree;
  const cliChatSide =
    cliChatOpen && settings.cliChatPosition !== 'bottom'
      ? settings.cliChatPosition
      : null;
  const activitySide: 'left' | 'right' =
    cliChatSide && cliChatSide === defaultActivitySide
      ? cliChatSide === 'left'
        ? 'right'
        : 'left'
      : defaultActivitySide;
  const wantsAutoSplit =
    !isTerminalGrid &&
    settings.parallelMode === 'multi-pane' &&
    busySplitIdsKey.length > 0;
  const [stableAutoSplit, setStableAutoSplit] = useState(wantsAutoSplit);
  const stableSplitIdsRef = useRef<string[]>([]);
  if (busySplitIdsKey.length > 0) {
    stableSplitIdsRef.current = busySplitIdsKey.split('\0');
  }

  useEffect(() => {
    if (isTerminalGrid || settings.parallelMode !== 'multi-pane') {
      setStableAutoSplit(false);
      return;
    }
    if (wantsAutoSplit) {
      setStableAutoSplit(true);
      return;
    }
    const timer = setTimeout(() => {
      setStableAutoSplit(false);
    }, 700);
    return () => clearTimeout(timer);
  }, [wantsAutoSplit, isTerminalGrid, settings.parallelMode]);
  const liveSessions = discoveredSessions.filter((s) => s.isLive);
  const externalReadGroups = Object.values(externalProjectReads)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    .slice(0, 2);
  const showMultiSessionChooser =
    selectedSessionId === null &&
    !multiSessionPromptDismissed &&
    liveSessions.length >= 2;

  const aspectContainerStyle =
    settings.studio.aspectRatio === '16:9'
      ? 'max-w-[1280px] aspect-video max-h-full'
      : settings.studio.aspectRatio === '9:16'
        ? 'max-w-[440px] aspect-[9/16] max-h-full'
        : 'w-full h-full';

  const outerFrameStyle = settings.studio.aestheticFrame
    ? {
        background: `linear-gradient(135deg, var(--gradient-from), var(--gradient-to))`,
      }
    : {
        backgroundColor: 'var(--bg-app)',
      };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-app)',
        color: 'var(--text-primary)',
      }}
    >
      <TitleBar />
      <HackerTransferHud />
      <HackerOpsDeck />

      {codeGuardLiveAlert && (
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: codeGuardLiveAlert.isSecurityError
              ? 'rgba(239, 68, 68, 0.14)'
              : 'rgba(245, 158, 11, 0.12)',
            borderColor: codeGuardLiveAlert.isSecurityError
              ? 'rgba(239, 68, 68, 0.35)'
              : 'rgba(245, 158, 11, 0.35)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <ShieldAlert
              className="h-3.5 w-3.5 shrink-0"
              style={{
                color: codeGuardLiveAlert.isSecurityError
                  ? 'var(--edit-remove)'
                  : '#f59e0b',
              }}
            />
            <span className="font-bold">
              {codeGuardLiveAlert.isSecurityError
                ? t('codeGuardCriticalAlert')
                : t('codeGuardLiveWarnAlert')}
            </span>
            <span dir="ltr" className="truncate font-mono text-[10px]" style={{ color: 'var(--accent)' }}>
              {maskPath(codeGuardLiveAlert.relativePath, settings.studio.privacyMasking)}:
              {codeGuardLiveAlert.issue.line}
            </span>
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {isRtl
                ? codeGuardLiveAlert.issue.titleAr
                : codeGuardLiveAlert.issue.titleEn}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const target = codeGuardLiveAlert.filePath;
                dismissCodeGuardLiveAlert();
                openCodeGuard(target);
              }}
              className="rounded px-2 py-0.5 text-[10px] font-semibold text-white hover:opacity-90"
              style={{
                backgroundColor: codeGuardLiveAlert.isSecurityError
                  ? 'var(--edit-remove)'
                  : '#f59e0b',
              }}
            >
              {t('codeGuardInspectBtn')}
            </button>
            <button
              type="button"
              onClick={dismissCodeGuardLiveAlert}
              className="rounded p-1 opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {incomingActivityPrompt && (
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent) 12%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent) 35%, var(--border))',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Radio className="h-3.5 w-3.5 shrink-0 animate-pulse" style={{ color: 'var(--accent)' }} />
            <AgentLogo
              agent={incomingActivityPrompt.targetAgent}
              className="h-3.5 w-3.5 shrink-0"
            />
            <span className="font-semibold">
              {getAgentDisplayName(incomingActivityPrompt.targetAgent)}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              {workspacePath &&
              incomingActivityPrompt.targetWorkspacePath.toLowerCase() ===
                workspacePath.toLowerCase()
                ? t('activityPromptSameProjectAgent')
                : t('activityPromptTitle')}
            </span>
            <span
              className="truncate rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--accent)',
              }}
              title={maskPath(
                incomingActivityPrompt.targetWorkspacePath,
                settings.studio.privacyMasking
              )}
            >
              {maskPath(
                incomingActivityPrompt.targetWorkspaceName,
                settings.studio.privacyMasking
              )}
            </span>
            {incomingActivityPrompt.summary && (
              <span
                className="hidden truncate font-mono text-[10px] sm:inline"
                style={{ color: 'var(--text-muted)' }}
              >
                · {incomingActivityPrompt.summary}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void acceptIncomingActivityPrompt()}
              className="flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <span>{t('activityPromptSwitchBtn')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={dismissIncomingActivityPrompt}
              className="rounded p-1 opacity-70 transition-opacity hover:opacity-100"
              style={{ color: 'var(--text-secondary)' }}
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <div
        dir="ltr"
        className="relative flex flex-1 flex-row overflow-hidden"
        style={{ backgroundColor: 'var(--bg-app)' }}
      >
        {settings.agentDock.side === 'left' && <AgentDockPanel />}

        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          <div
            className={`relative flex min-h-0 flex-1 overflow-hidden ${
              settings.studio.aestheticFrame || settings.studio.aspectRatio !== 'full'
                ? 'items-center justify-center p-5'
                : ''
            }`}
            style={outerFrameStyle}
          >
        <div
          dir="ltr"
          className={`flex overflow-hidden ${aspectContainerStyle} ${
            settings.studio.aestheticFrame
              ? 'rounded-2xl border shadow-2xl'
              : ''
          } hacker-border-glow`}
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          {/* Physical Left Docked Panels */}
          {cliChatSide === 'left' && (
            <>
              <CliChatPanel
                layout="side"
                side="left"
                sizePx={panelSizes.cliChatWidth}
              />
              <ResizeHandle
                axis="horizontal"
                onResizeDelta={(dx) => updatePanelSize('cliChatWidth', dx)}
                onReset={() => resetPanelSize('cliChatWidth')}
                tooltip={t('panelResizeTooltip')}
              />
            </>
          )}

          {showExplorerSidebar && defaultSidebarSide === 'left' && (
            <>
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex h-full shrink-0">
                {explorerCollapsed ? (
                  <div
                    className="flex w-7 shrink-0 flex-col items-center gap-2 border-e py-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setExplorerCollapsed(false)}
                      className="rounded p-1 opacity-80 transition-colors hover:opacity-100"
                      style={{ color: 'var(--accent)' }}
                      title={t('panelExpandLeft')}
                      aria-label={t('panelExpandLeft')}
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" />
                    </button>
                    {filesTouched > 0 && (
                      <span
                        className="rounded-full px-1 py-0.5 font-mono text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {filesTouched}
                      </span>
                    )}
                  </div>
                ) : (
                  <Sidebar widthPx={panelSizes.sidebarWidth} />
                )}
              </div>
              {!explorerCollapsed && (
                <ResizeHandle
                  axis="horizontal"
                  onResizeDelta={(dx) => updatePanelSize('sidebarWidth', dx)}
                  onReset={() => resetPanelSize('sidebarWidth')}
                  tooltip={t('panelResizeTooltip')}
                />
              )}
            </>
          )}

          {showActivitySidebar && activitySide === 'left' && (
            <>
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex h-full shrink-0">
                {activityCollapsed ? (
                  <div
                    className="flex w-7 shrink-0 flex-col items-center gap-2 border-e py-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActivityCollapsed(false)}
                      className="rounded p-1 opacity-80 transition-colors hover:opacity-100"
                      style={{ color: 'var(--accent)' }}
                      title={t('panelExpandRight')}
                      aria-label={t('panelExpandRight')}
                    >
                      <PanelRightOpen className="h-3.5 w-3.5" />
                    </button>
                    <Activity
                      className={`h-3.5 w-3.5 ${agentStatus.status !== 'idle' ? 'live-dot-pulse' : 'opacity-50'}`}
                      style={{
                        color:
                          agentStatus.status !== 'idle'
                            ? 'var(--edit-add)'
                            : 'var(--text-muted)',
                      }}
                    />
                  </div>
                ) : (
                  <ActivitySidebar widthPx={panelSizes.activityWidth} />
                )}
              </div>
              {!activityCollapsed && (
                <ResizeHandle
                  axis="horizontal"
                  onResizeDelta={(dx) => updatePanelSize('activityWidth', dx)}
                  onReset={() => resetPanelSize('activityWidth')}
                  tooltip={t('panelResizeTooltip')}
                />
              )}
            </>
          )}

          {/* Center Editor & Terminal + Optional Bottom CLI Chat */}
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            <HackerBackgroundStream />
            <main className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Project Switched Banner */}
            {projectSwitchNotice && (
              <div
                className="pointer-events-auto absolute top-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1 text-xs shadow-xl backdrop-blur-md"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--accent)',
                  boxShadow: '0 0 18px var(--accent-glow)',
                }}
              >
                <AgentLogo agent={projectSwitchNotice.agent} className="h-3.5 w-3.5 shrink-0" />
                <FolderGit2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="whitespace-nowrap font-semibold">
                  {t('projectSwitchedBanner')}:
                </span>
                <span
                  dir="ltr"
                  className="max-w-[180px] truncate font-mono font-bold"
                  style={{ color: 'var(--accent)' }}
                >
                  {projectSwitchNotice.toName}
                </span>
                <button
                  type="button"
                  onClick={dismissProjectSwitchNotice}
                  className="rounded p-0.5 opacity-65 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* External Project Reads Floating Card (Right side, visually separate from active workspace) */}
            {externalReadGroups.length > 0 && (
              <div className="pointer-events-auto absolute right-4 top-14 z-30 flex w-80 max-w-[calc(100%-2rem)] flex-col gap-2">
                {externalReadGroups.map((group) => (
                  <div
                    key={group.workspacePath}
                    className="overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--accent)',
                      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.45), 0 0 18px var(--accent-glow)',
                    }}
                  >
                    <div
                      className="flex items-center justify-between gap-2 border-b px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void window.showcode?.selectWorkspace(group.workspacePath)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-start transition-opacity hover:opacity-85"
                        title={maskPath(group.workspacePath, settings.studio.privacyMasking)}
                      >
                        <AgentLogo agent={group.agent} className="h-3.5 w-3.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="rounded px-1.5 py-0.2 text-[9px] font-bold uppercase"
                              style={{
                                backgroundColor: 'var(--accent-glow)',
                                color: 'var(--accent)',
                              }}
                            >
                              {t('externalReadBadge')}
                            </span>
                            <span
                              className="text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {group.files.length} {t('externalReadFilesCount')}
                            </span>
                          </div>
                          <div
                            dir="ltr"
                            className="truncate font-mono text-xs font-bold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {group.workspaceName}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => dismissExternalProjectRead(group.workspacePath)}
                        className="rounded p-1 opacity-60 transition-opacity hover:opacity-100"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="max-h-40 space-y-1 overflow-y-auto p-2">
                      {group.files.map((file) => (
                        <button
                          key={file.filePath}
                          type="button"
                          onClick={() => {
                            void window.showcode
                              ?.selectWorkspace(group.workspacePath)
                              .then(() => openFileFromDisk(file.filePath));
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-start text-[11px] transition-colors hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                          title={maskPath(file.filePath, settings.studio.privacyMasking)}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <FileCode2
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--read-glow)' }}
                            />
                            <span dir="ltr" className="truncate font-mono">
                              {file.fileName}
                            </span>
                          </span>
                          {file.lineStart !== undefined && file.lineEnd !== undefined && (
                            <span
                              dir="ltr"
                              className="shrink-0 font-mono text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              L{file.lineStart}-{file.lineEnd}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>

                    <div
                      className="border-t px-2.5 py-1.5"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void window.showcode?.selectWorkspace(group.workspacePath)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        <FolderGit2 className="h-3.5 w-3.5" />
                        <span>{t('externalReadSwitchBtn')}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Multi-Live-Session Chooser Prompt when 2+ live agents are running */}
            {showMultiSessionChooser && (
              <div
                className="pointer-events-auto absolute top-12 right-4 z-30 w-80 space-y-2 rounded-xl border p-3 shadow-2xl backdrop-blur-md"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--accent)',
                  boxShadow: '0 0 24px var(--accent-glow)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Radio className="h-3.5 w-3.5 live-dot-pulse" style={{ color: 'var(--edit-add)' }} />
                    <span>
                      {t('multiSessionPromptTitle')} ({liveSessions.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={dismissMultiSessionPrompt}
                    className="rounded p-0.5 opacity-60 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {t('multiSessionPromptDesc')}
                </p>
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {liveSessions.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => {
                        dismissMultiSessionPrompt();
                        void switchSession(sess.id);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <AgentLogo agent={sess.agent} className="h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {getAgentDisplayName(sess.agent)} · {sess.workspaceName}
                          </div>
                          {sess.workspacePath && (
                            <div
                              dir="ltr"
                              className="truncate font-mono text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {maskPath(sess.workspacePath, settings.studio.privacyMasking)}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {t('liveBadge')}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={dismissMultiSessionPrompt}
                  className="w-full rounded-lg border py-1 text-[11px] font-semibold transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {t('multiSessionStayAuto')}
                </button>
              </div>
            )}
            {codeGuardOpen ? (
              <CodeGuardView />
            ) : reasoningFlowOpen && reasoningFlowPosition === 'fullscreen' ? (
              <ReasoningFlowView layout="fullscreen" />
            ) : settings.hackerMode.enabled ? (
              settings.hackerMode.layoutMode === 'cinema-stream' ? (
                <CinemaStreamView />
              ) : (
                <OrbitalHackerView />
              )
            ) : isTerminalGrid ? (
              <TerminalGridView />
            ) : (
              <>
                {stableAutoSplit && (
                  <TerminalGridView
                    forceHideShellTile
                    overrideTabIds={
                      busySplitIdsKey.length > 0
                        ? busySplitIdsKey.split('\0')
                        : stableSplitIdsRef.current
                    }
                  />
                )}
                <div
                  className={
                    stableAutoSplit
                      ? 'hidden'
                      : 'flex min-h-0 flex-1 flex-col overflow-hidden'
                  }
                >
                  <TabBar />
                  {isReview && projectGraphOpen ? (
                    <ProjectGraphView />
                  ) : (
                    <CodeViewport paused={stableAutoSplit} />
                  )}
                </div>
              </>
            )}

            {!settings.hackerMode.enabled &&
              ((isTerminalGrid && !settings.terminalGrid.includeTerminalPane) ||
                (!isTerminalGrid && (opsLayout || (isReview && settings.panels.terminal)))) && (
                <TerminalDrawer />
              )}

            {/* Cinematic Mode Floating Agent Pill */}
            {!isReview && !isTerminalGrid && !opsLayout && (
              <div
                className="pointer-events-none absolute bottom-4 end-4 z-20 flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs shadow-xl backdrop-blur-md"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--accent)',
                  boxShadow: '0 0 18px var(--accent-glow)',
                }}
              >
                <AgentLogo agent={agentStatus.agent} className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold uppercase" style={{ color: 'var(--accent)' }}>
                  {getAgentDisplayName(agentStatus.agent)}
                </span>
                {agentStatus.message && (
                  <span
                    className="max-w-[260px] truncate"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {agentStatus.message}
                  </span>
                )}
              </div>
            )}
            </main>

            {reasoningFlowOpen && reasoningFlowPosition === 'bottom' && (
              <>
                <ResizeHandle
                  axis="vertical"
                  onResizeDelta={(dy) => updatePanelSize('reasoningHeight', -dy)}
                  onReset={() => resetPanelSize('reasoningHeight')}
                  tooltip={t('panelResizeTooltip')}
                />
                <ReasoningFlowView layout="bottom" sizePx={panelSizes.reasoningHeight} />
              </>
            )}

            {cliChatOpen && settings.cliChatPosition === 'bottom' && (
              <>
                <ResizeHandle
                  axis="vertical"
                  onResizeDelta={(dy) => updatePanelSize('cliChatHeight', -dy)}
                  onReset={() => resetPanelSize('cliChatHeight')}
                  tooltip={t('panelResizeTooltip')}
                />
                <CliChatPanel
                  layout="bottom"
                  sizePx={panelSizes.cliChatHeight}
                />
              </>
            )}
          </div>

          {reasoningFlowOpen && reasoningFlowPosition === 'side' && (
            <>
              <ResizeHandle
                axis="horizontal"
                onResizeDelta={(dx) => updatePanelSize('reasoningWidth', -dx)}
                onReset={() => resetPanelSize('reasoningWidth')}
                tooltip={t('panelResizeTooltip')}
              />
              <ReasoningFlowView layout="side" sizePx={panelSizes.reasoningWidth} />
            </>
          )}

          {/* Physical Right Docked Panels */}
          {showActivitySidebar && activitySide === 'right' && (
            <>
              {!activityCollapsed && (
                <ResizeHandle
                  axis="horizontal"
                  onResizeDelta={(dx) => updatePanelSize('activityWidth', -dx)}
                  onReset={() => resetPanelSize('activityWidth')}
                  tooltip={t('panelResizeTooltip')}
                />
              )}
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex h-full shrink-0">
                {activityCollapsed ? (
                  <div
                    className="flex w-7 shrink-0 flex-col items-center gap-2 border-s py-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActivityCollapsed(false)}
                      className="rounded p-1 opacity-80 transition-colors hover:opacity-100"
                      style={{ color: 'var(--accent)' }}
                      title={t('panelExpandRight')}
                      aria-label={t('panelExpandRight')}
                    >
                      <PanelRightOpen className="h-3.5 w-3.5" />
                    </button>
                    <Activity
                      className={`h-3.5 w-3.5 ${agentStatus.status !== 'idle' ? 'live-dot-pulse' : 'opacity-50'}`}
                      style={{
                        color:
                          agentStatus.status !== 'idle'
                            ? 'var(--edit-add)'
                            : 'var(--text-muted)',
                      }}
                    />
                  </div>
                ) : (
                  <ActivitySidebar widthPx={panelSizes.activityWidth} />
                )}
              </div>
            </>
          )}

          {showExplorerSidebar && defaultSidebarSide === 'right' && (
            <>
              {!explorerCollapsed && (
                <ResizeHandle
                  axis="horizontal"
                  onResizeDelta={(dx) => updatePanelSize('sidebarWidth', -dx)}
                  onReset={() => resetPanelSize('sidebarWidth')}
                  tooltip={t('panelResizeTooltip')}
                />
              )}
              <div dir={isRtl ? 'rtl' : 'ltr'} className="flex h-full shrink-0">
                {explorerCollapsed ? (
                  <div
                    className="flex w-7 shrink-0 flex-col items-center gap-2 border-s py-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setExplorerCollapsed(false)}
                      className="rounded p-1 opacity-80 transition-colors hover:opacity-100"
                      style={{ color: 'var(--accent)' }}
                      title={t('panelExpandLeft')}
                      aria-label={t('panelExpandLeft')}
                    >
                      <PanelLeftOpen className="h-3.5 w-3.5" />
                    </button>
                    {filesTouched > 0 && (
                      <span
                        className="rounded-full px-1 py-0.5 font-mono text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: '#ffffff',
                        }}
                      >
                        {filesTouched}
                      </span>
                    )}
                  </div>
                ) : (
                  <Sidebar widthPx={panelSizes.sidebarWidth} />
                )}
              </div>
            </>
          )}

          {cliChatSide === 'right' && (
            <>
              <ResizeHandle
                axis="horizontal"
                onResizeDelta={(dx) => updatePanelSize('cliChatWidth', -dx)}
                onReset={() => resetPanelSize('cliChatWidth')}
                tooltip={t('panelResizeTooltip')}
              />
              <CliChatPanel
                layout="side"
                side="right"
                sizePx={panelSizes.cliChatWidth}
              />
            </>
          )}
        </div>
          </div>

          {/* In-Flow Hacker Cascade Telemetry Bar + Bottom Live Stats Bar */}
          <HackerCascadeBar />
          {isReview && settings.panels.statsBar && <StatsBar />}
          <HackerOverlay />
        </div>

        {settings.agentDock.side === 'right' && <AgentDockPanel />}
      </div>

      <SettingsModal />
      {reasoningFlowOpen && reasoningFlowPosition === 'floating' && (
        <ReasoningFlowView layout="floating" />
      )}
      <RobotSwarmLayer />
    </div>
  );
}
