import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { GitFork, Maximize2, Minus, Plus, RotateCcw, Scan, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { computeLiveHackerMetrics } from '../../lib/hackerTelemetry';
import { computeGridPanes } from '../../lib/gridSlots';
import {
  arrangeOrbitalItems,
  buildActiveFileRelations,
  computeExpandedOrbitalPositions,
  computeOrbitalCoreGap,
  computeOrbitalEllipseRadii,
  getOrbitalInnerCap,
  type FileRelationLink,
  type OrbitalSlot,
} from '../../lib/orbitalLayout';
import { AgentRobotAvatar } from '../editor/AgentRobotAvatar';
import { TerminalGridPane } from '../editor/TerminalGridPane';
import { LiveShellTile } from '../editor/TerminalGridView';
import { ProjectGraphView } from '../review/ProjectGraphView';
import { REASONING_STAGE_STYLE } from '../review/reasoningStageStyle';
import type { ReasoningNodeKind } from '../../lib/reasoningFlow';
import { OrbitalCyberWatermarks } from './OrbitalCyberWatermarks';

const ORBITAL_RAIN_GLYPHS = '01';
const ORBITAL_RAIN_INTERVAL_MS = 42; // ~24 FPS
const RAIN_ALPHA_OPEN = 0.24;
const RAIN_ALPHA_UNDER_CODE = 0.08;

const OrbitalMatrixRainCanvas = memo(function OrbitalMatrixRainCanvas({
  heat,
  slots,
}: {
  heat: number;
  slots: OrbitalSlot[];
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heatRef = useRef(heat);
  heatRef.current = heat;
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const columnStep = 20;
    const fontSize = 14;
    let width = Math.max(1, parent.clientWidth);
    let height = Math.max(1, parent.clientHeight);
    let drops: number[] = [];

    const readThemeColors = () => {
      const cs = getComputedStyle(document.documentElement);
      return {
        accent: cs.getPropertyValue('--accent').trim() || '#34d37a',
        head: cs.getPropertyValue('--text-primary').trim() || '#ffffff',
      };
    };

    let colors = readThemeColors();
    let lastColorPoll = performance.now();

    const resize = () => {
      width = Math.max(1, parent.clientWidth);
      height = Math.max(1, parent.clientHeight);
      canvas.width = width;
      canvas.height = height;
      const cols = Math.max(1, Math.floor(width / columnStep));
      const maxRows = Math.max(1, Math.ceil(height / fontSize));
      const next = new Array<number>(cols);
      for (let i = 0; i < cols; i += 1) {
        next[i] = i < drops.length ? drops[i]! : Math.floor(Math.random() * maxRows);
      }
      drops = next;
    };

    resize();

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      ctx.font = `700 ${fontSize}px monospace`;
      ctx.fillStyle = colors.accent;
      for (let i = 0; i < drops.length; i += 1) {
        const ch = ORBITAL_RAIN_GLYPHS[(i * 7) % ORBITAL_RAIN_GLYPHS.length]!;
        ctx.fillText(ch, i * columnStep, (drops[i]! * fontSize) % height);
      }
      return;
    }

    let rafId = 0;
    let lastDraw = 0;
    let disposed = false;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(parent);

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      if (now - lastDraw < ORBITAL_RAIN_INTERVAL_MS) return;
      lastDraw = now;

      if (now - lastColorPoll > 350) {
        colors = readThemeColors();
        lastColorPoll = now;
      }

      // Crisp transparent trail fade behind core & code panes
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'source-over';

      ctx.font = `700 ${fontSize}px monospace`;
      const speed = 0.72 + heatRef.current * 1.15;

      const activeSlots = slotsRef.current;
      for (let i = 0; i < drops.length; i += 1) {
        const ch =
          ORBITAL_RAIN_GLYPHS[Math.floor(Math.random() * ORBITAL_RAIN_GLYPHS.length)]!;
        const x = i * columnStep;
        const y = drops[i]! * fontSize;
        let underCode = false;
        for (let s = 0; s < activeSlots.length; s += 1) {
          const rect = activeSlots[s]!;
          if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
            underCode = true;
            break;
          }
        }
        ctx.globalAlpha = underCode ? RAIN_ALPHA_UNDER_CODE : RAIN_ALPHA_OPEN;
        ctx.fillStyle = i % 5 === 0 ? colors.head : colors.accent;
        ctx.fillText(ch, x, y);

        if (y > height && Math.random() > 0.94) {
          drops[i] = 0;
        } else {
          drops[i] = drops[i]! + speed * (0.7 + (i % 4) * 0.16);
        }
      }
      ctx.globalAlpha = 1;
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  );
});

type OrbitalTileDescriptor =
  | { id: string; kind: 'code'; tabId: string }
  | { id: '__terminal__'; kind: 'terminal' };

/**
 * Radiates live clickable project relations directly around the central Mother Robot Core
 * so the relations graph sits in the heart of the orbit and frees an extra file slot.
 */
function CenterCoreRelations({
  cx,
  cy,
  stageWidth,
  relations,
  onOpenFile,
  onExpandFullGraph,
}: {
  cx: number;
  cy: number;
  stageWidth: number;
  relations: FileRelationLink[];
  onOpenFile: (filePath: string) => void;
  onExpandFullGraph: () => void;
}) {
  const { t } = useTranslation();
  const active = relations.find((r) => r.direction === 'active') ?? relations[0] ?? null;
  const imports = relations.filter((r) => r.direction === 'imports').slice(0, 3);
  const importedBy = relations.filter((r) => r.direction === 'imported-by').slice(0, 3);
  const touched =
    imports.length === 0 && importedBy.length === 0
      ? relations.filter((r) => r.direction === 'touched').slice(0, 4)
      : [];

  const leftItems = importedBy.length > 0 ? importedBy : touched.slice(0, 2);
  const rightItems = imports.length > 0 ? imports : touched.slice(2, 4);
  const coreRadius = 45;
  const edgeGap = 10;
  // Derive wing width strictly from shared computeOrbitalCoreGap with generous 18px flank clearance
  const coreGap = computeOrbitalCoreGap(stageWidth);
  const wingW = Math.max(54, Math.min(118, Math.floor(coreGap / 2 - coreRadius - edgeGap - 18)));
  const rowOffsets = (count: number) =>
    count <= 1 ? [0] : count === 2 ? [-22, 22] : [-38, 0, 38];
  const leftYs = rowOffsets(leftItems.length);
  const rightYs = rowOffsets(rightItems.length);

  if (!active) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10" dir="ltr">
      {/* Curved Bezier arrows radiating straight from the Mother Robot Core rim */}
      <svg
        width={stageWidth}
        height={cy * 2 + 200}
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        aria-hidden="true"
      >
        {leftItems.map((item, idx) => {
          const ly = cy + (leftYs[idx] ?? 0);
          const xStart = cx - coreRadius;
          const xEnd = cx - coreRadius - edgeGap;
          return (
            <path
              key={`cl_${item.path}`}
              d={`M ${xStart} ${cy} C ${xStart - 7} ${cy}, ${xEnd + 6} ${ly}, ${xEnd} ${ly}`}
              fill="none"
              stroke="var(--accent)"
              strokeOpacity="0.62"
              strokeWidth="1.25"
              strokeDasharray={item.direction === 'imported-by' ? 'none' : '3 3'}
            />
          );
        })}
        {rightItems.map((item, idx) => {
          const ry = cy + (rightYs[idx] ?? 0);
          const xStart = cx + coreRadius;
          const xEnd = cx + coreRadius + edgeGap;
          return (
            <path
              key={`cr_${item.path}`}
              d={`M ${xStart} ${cy} C ${xStart + 7} ${cy}, ${xEnd - 6} ${ry}, ${xEnd} ${ry}`}
              fill="none"
              stroke="var(--read-glow)"
              strokeOpacity="0.68"
              strokeWidth="1.25"
            />
          );
        })}
      </svg>

      {/* Left Wing: Dependents / Touched */}
      {leftItems.map((item, idx) => (
        <button
          key={`lbtn_${item.path}`}
          type="button"
          onClick={() => onOpenFile(item.path)}
          className="pointer-events-auto absolute truncate rounded border px-1.5 py-0.5 text-start font-mono text-[9.5px] transition-all hover:brightness-125"
          style={{
            left: `${cx - coreRadius - edgeGap - wingW}px`,
            top: `${cy + (leftYs[idx] ?? 0) - 11}px`,
            width: `${wingW}px`,
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 78%, transparent)',
            borderColor: 'color-mix(in srgb, var(--accent) 45%, transparent)',
            color: 'var(--text-secondary)',
            backdropFilter: 'blur(4px)',
          }}
          title={item.path}
        >
          {item.name}
        </button>
      ))}

      {/* Right Wing: Imports */}
      {rightItems.map((item, idx) => (
        <button
          key={`rbtn_${item.path}`}
          type="button"
          onClick={() => onOpenFile(item.path)}
          className="pointer-events-auto absolute truncate rounded border px-1.5 py-0.5 text-start font-mono text-[9.5px] transition-all hover:brightness-125"
          style={{
            left: `${cx + coreRadius + edgeGap}px`,
            top: `${cy + (rightYs[idx] ?? 0) - 11}px`,
            width: `${wingW}px`,
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 78%, transparent)',
            borderColor: 'color-mix(in srgb, var(--read-glow) 55%, transparent)',
            color: 'var(--read-glow)',
            backdropFilter: 'blur(4px)',
          }}
          title={item.path}
        >
          {item.name}
        </button>
      ))}

      {/* Compact Active File Pill & Expand-to-Full-Graph Trigger directly beneath core */}
      <div
        className="pointer-events-auto absolute flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold"
        style={{
          left: `${cx}px`,
          top: `${cy + 58}px`,
          transform: 'translateX(-50%)',
          maxWidth: `${Math.max(120, Math.min(coreGap - 24, 220))}px`,
          backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 82%, transparent)',
          borderColor: 'color-mix(in srgb, var(--accent) 55%, transparent)',
          color: 'var(--accent)',
          backdropFilter: 'blur(4px)',
        }}
        title={active.path}
      >
        <button
          type="button"
          onClick={() => onOpenFile(active.path)}
          className="min-w-0 truncate hover:underline"
        >
          {active.name}
        </button>
        <button
          type="button"
          onClick={onExpandFullGraph}
          className="shrink-0 rounded p-0.5 opacity-75 transition-opacity hover:opacity-100"
          style={{ color: 'var(--text-primary)' }}
          title={t('orbitalRelationsTitle')}
          aria-label={t('orbitalRelationsTitle')}
        >
          <Maximize2 className="h-2.5 w-2.5" />
        </button>
      </div>
    </div>
  );
}

/**
 * Theme-reactive Orbital Hacker Core active whenever Hacker Mode is enabled.
 * Orbits live code panes + Terminal tile + ProjectGraph-style mini relation tile
 * around the central Mother Robot with radar gauge, equalizer bars, and cyber emblems.
 */
export function OrbitalHackerView() {
  const { t } = useTranslation();
  const tabs = useAppStore((s) => s.tabs);
  const paneOrder = useAppStore((s) => s.paneOrder);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const lastActivePaneId = useAppStore((s) => s.lastActivePaneId);
  const gridSettings = useAppStore((s) => s.settings.terminalGrid);
  const orbitalOverflowMode = useAppStore(
    (s) => s.settings.hackerMode.orbitalOverflowMode ?? 'replace-oldest'
  );
  const isZoomCanvas = orbitalOverflowMode === 'zoom-canvas';
  const agentStatus = useAppStore((s) => s.agentStatus);
  const events = useAppStore((s) => s.events);
  const projectAnalysis = useAppStore((s) => s.projectAnalysis);
  const touchedFilesSet = useAppStore((s) => s.touchedFilesSet);
  const securityErrorCount = useAppStore((s) => (s.codeGuardLiveAlert?.isSecurityError ? 1 : 0));
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const reasoningFlowOpen = useAppStore((s) => s.reasoningFlowOpen);
  const toggleReasoningFlow = useAppStore((s) => s.toggleReasoningFlow);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 1024, h: 560 });
  const [maximizedPaneId, setMaximizedPaneId] = useState<string | null>(null);
  const [fullGraphOpen, setFullGraphOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const manualZoomedRef = useRef(false);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(360, el.clientWidth);
      const h = Math.max(300, el.clientHeight);
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Inner ring capacity obeys the top Grid Layout column setting:
  //   'auto' / 3 -> 8 tiles ([3, 2, 3]), 2 -> 6 tiles ([2, 2, 2]), 4 -> 10 tiles ([4, 2, 4]).
  // In zoom-canvas mode, active/newest fill the inner ring and remaining/overflow files sit in outer rings!
  const innerCap = getOrbitalInnerCap(size.w, gridSettings.columns);
  const maxTiles = isZoomCanvas ? 49 : innerCap;
  const maxCodePanes = Math.max(1, maxTiles - 1);
  const visibleCodeIds = useMemo(
    () =>
      computeGridPanes(
        paneOrder,
        tabs.map((tab) => ({
          id: tab.id,
          lastActivityAt: tab.lastActivityAt,
          hasPendingJobs: tab.animationQueue.length > 0,
        })),
        {
          ...gridSettings,
          overflowMode: 'replace-oldest',
          maxPanes: maxCodePanes,
          includeTerminalPane: false,
          activePaneFocus: isZoomCanvas ? 'bring-to-top' : gridSettings.activePaneFocus,
        },
        lastActivePaneId ?? undefined
      ).slice(0, maxCodePanes),
    [paneOrder, tabs, gridSettings, lastActivePaneId, maxCodePanes, isZoomCanvas]
  );

  const tabMap = useMemo(() => new Map(tabs.map((tab) => [tab.id, tab])), [tabs]);
  const orbitalDescriptors: OrbitalTileDescriptor[] = useMemo(() => {
    const codeItems: OrbitalTileDescriptor[] = visibleCodeIds
      .filter((id) => tabMap.has(id))
      .map((id) => ({ id, kind: 'code' as const, tabId: id }));
    return arrangeOrbitalItems(
      codeItems,
      activeTabId ?? lastActivePaneId ?? null,
      agentStatus.status === 'running',
      { id: '__terminal__', kind: 'terminal' },
      maxTiles,
      innerCap
    );
  }, [visibleCodeIds, tabMap, activeTabId, lastActivePaneId, agentStatus.status, maxTiles, innerCap]);

  const world = useMemo(
    () => computeExpandedOrbitalPositions(orbitalDescriptors.length, size.w, size.h, innerCap),
    [orbitalDescriptors.length, size.w, size.h, innerCap]
  );
  const slots = world.slots;
  const ellipseRadii = useMemo(
    () => computeOrbitalEllipseRadii(size.w, size.h),
    [size.w, size.h]
  );

  // Reset or auto-fit when toggling zoom-canvas or crossing into outer rings (>18 files)
  useEffect(() => {
    if (!isZoomCanvas) {
      manualZoomedRef.current = false;
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    if (!manualZoomedRef.current) {
      setZoom(Number(world.fitScale.toFixed(3)));
      setPan({ x: 0, y: 0 });
    }
  }, [isZoomCanvas, world.fitScale]);

  const handleStageWheel = useCallback(
    (e: ReactWheelEvent<HTMLDivElement>) => {
      if (!isZoomCanvas || maximizedPaneId) return;
      // Allow normal vertical scroll inside a zoomed-in code pane unless holding Ctrl or zoomed out
      const target = e.target as HTMLElement | null;
      const insideScrollablePane = Boolean(target?.closest('.orbital-pane-body'));
      if (insideScrollablePane && !e.ctrlKey && zoom >= 0.85) return;
      e.preventDefault();
      manualZoomedRef.current = true;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setZoom((prev) => Math.max(0.24, Math.min(2.0, Number((prev * factor).toFixed(3)))));
    },
    [isZoomCanvas, maximizedPaneId, zoom]
  );

  const handleStagePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isZoomCanvas || maximizedPaneId || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, [data-pane-id], [data-terminal-pane]')) return;
      manualZoomedRef.current = true;
      panStartRef.current = { px: e.clientX, py: e.clientY, x: pan.x, y: pan.y };
      setIsPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [isZoomCanvas, maximizedPaneId, pan.x, pan.y]
  );

  const handleStagePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const start = panStartRef.current;
    if (!start) return;
    setPan({ x: start.x + (e.clientX - start.px), y: start.y + (e.clientY - start.py) });
  }, []);

  const handleStagePointerUp = useCallback(() => {
    panStartRef.current = null;
    setIsPanning(false);
  }, []);

  const handleFitAll = useCallback(() => {
    manualZoomedRef.current = false;
    setZoom(Number(world.fitScale.toFixed(3)));
    setPan({ x: 0, y: 0 });
  }, [world.fitScale]);

  const handleResetZoom = useCallback(() => {
    manualZoomedRef.current = true;
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const busyCount = useMemo(
    () =>
      visibleCodeIds.filter((id) => {
        const tab = tabMap.get(id);
        return Boolean(tab && (tab.animationQueue.length > 0 || tab.liveSpotlight));
      }).length,
    [visibleCodeIds, tabMap]
  );

  const metrics = useMemo(
    () => computeLiveHackerMetrics(events, busyCount, securityErrorCount),
    [events, busyCount, securityErrorCount]
  );

  // Real 12-bar stepped activity levels from the latest session events for the background Transfer wave
  const waveLevels = useMemo(() => {
    const sample = events.slice(0, 60);
    if (sample.length === 0) return [2, 3, 5, 4, 3, 6, 5, 3, 2, 4, 3, 2];
    const buckets = new Array<number>(12).fill(0);
    for (let i = 0; i < sample.length; i += 1) {
      const idx = Math.floor((i / sample.length) * 12);
      const safeIdx = Math.min(11, Math.max(0, idx));
      const evt = sample[i]!;
      const weight =
        evt.type === 'file:edit:apply' ? 2 : evt.type === 'terminal:run' ? 2 : 1;
      buckets[safeIdx] = buckets[safeIdx]! + weight;
    }
    const maxVal = Math.max(1, ...buckets);
    return buckets.map((v) => Math.max(1, Math.min(6, Math.round((v / maxVal) * 6))));
  }, [events]);

  const isWorkingNow = agentStatus.status !== 'idle' || busyCount > 0;
  const currentStep = useMemo<{ kind: ReasoningNodeKind; text: string }>(() => {
    const firstLine = (raw: string) => raw.split(/\r?\n/)[0]!.trim();
    const rawMsg = agentStatus.message?.trim() ?? '';
    const latestEvent = events[0];

    let kind: ReasoningNodeKind = 'result';
    switch (agentStatus.status) {
      case 'thinking':
      case 'fixing':
        kind = latestEvent?.type === 'turn:start' ? 'prompt' : 'thinking';
        break;
      case 'reading':
      case 'searching':
        kind = 'inspect';
        break;
      case 'editing':
        kind = 'edit';
        break;
      case 'running':
        kind = 'command';
        break;
      default:
        kind = 'result';
        break;
    }

    if (rawMsg) {
      return { kind, text: firstLine(rawMsg) };
    }
    const latestMeaningful = events.find(
      (evt) => evt.type === 'agent:status' && evt.message?.trim()
    );
    if (latestMeaningful && latestMeaningful.type === 'agent:status' && latestMeaningful.message) {
      return { kind, text: firstLine(latestMeaningful.message) };
    }
    if (latestEvent?.type === 'turn:start' && latestEvent.promptSummary?.trim()) {
      return { kind: 'prompt', text: firstLine(latestEvent.promptSummary) };
    }
    return { kind: 'result', text: t('statusIdle') };
  }, [agentStatus.status, agentStatus.message, events, t]);
  const currentStepStyle = REASONING_STAGE_STYLE[currentStep.kind];
  const CurrentStepIcon = currentStepStyle.Icon;
  const currentStepText = currentStep.text;

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabMap.get(visibleCodeIds[0] ?? '') ?? null;
  const relations = useMemo(
    () =>
      buildActiveFileRelations(
        projectAnalysis,
        activeTab?.filePath ?? null,
        Object.keys(touchedFilesSet),
        8
      ),
    [projectAnalysis, activeTab?.filePath, touchedFilesSet]
  );

  const onFocusPaneId = useCallback((tabId: string) => setActiveTab(tabId), [setActiveTab]);
  const onToggleMaximizeId = useCallback(
    (tabId: string) => setMaximizedPaneId((prev) => (prev === tabId ? null : tabId)),
    []
  );
  const onOpenInReviewId = useCallback(
    (tabId: string) => {
      setActiveTab(tabId);
      void updateSettings({
        displayMode: 'review',
        hackerMode: { ...useAppStore.getState().settings.hackerMode, enabled: false },
      });
    },
    [setActiveTab, updateSettings]
  );

  const cx = world.cx;
  const cy = world.cy;
  const screenCx = Math.round(size.w / 2);
  const screenCy = Math.round(size.h / 2);
  const gaugeRadius = 53;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeDash = Math.max(24, Math.min(1, 0.16 + metrics.activityHeat * 0.84) * gaugeCircumference);
  const maximizedCodeTab =
    maximizedPaneId && maximizedPaneId !== '__terminal__'
      ? tabMap.get(maximizedPaneId) ?? null
      : null;
  const isMaximizedViewActive = maximizedPaneId === '__terminal__' || Boolean(maximizedCodeTab);

  // Clear stale maximizedPaneId if the maximized tab is closed or removed so orbiting tiles always reappear
  useEffect(() => {
    if (maximizedPaneId && maximizedPaneId !== '__terminal__' && !tabMap.has(maximizedPaneId)) {
      setMaximizedPaneId(null);
    }
  }, [maximizedPaneId, tabMap]);

  if (fullGraphOpen) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          className="flex shrink-0 items-center justify-between border-b px-3 py-1.5 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          <span className="flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
            <GitFork className="h-3.5 w-3.5" />
            {t('orbitalRelationsTitle')}
          </span>
          <button
            type="button"
            onClick={() => setFullGraphOpen(false)}
            className="rounded border px-2 py-0.5 text-[11px] hover:opacity-90"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
          >
            <X className="inline h-3 w-3 me-1" />
            {t('settingsClose')}
          </button>
        </div>
        <ProjectGraphView />
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      dir="ltr"
      onWheel={handleStageWheel}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      className={`relative flex min-h-0 flex-1 overflow-hidden select-none ${
        isZoomCanvas && !maximizedPaneId ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
      style={{
        backgroundColor: 'var(--bg-app)',
        backgroundImage:
          'radial-gradient(circle at center, color-mix(in srgb, var(--accent) 14%, transparent) 0%, transparent 56%), radial-gradient(var(--border) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 24px 24px',
      }}
    >
      {/* Dual-Intensity Theme-Reactive Matrix Rain: fixed behind viewport */}
      <OrbitalMatrixRainCanvas heat={metrics.activityHeat} slots={isZoomCanvas ? [] : slots} />

      {/* Prominent Tactical Corner Brackets (theme-reactive) */}
      <span className="pointer-events-none absolute top-2.5 left-2.5 z-20 h-6 w-6 border-t-2 border-l-2 opacity-80" style={{ borderColor: 'var(--accent)' }} />
      <span className="pointer-events-none absolute top-2.5 right-2.5 z-20 h-6 w-6 border-t-2 border-r-2 opacity-80" style={{ borderColor: 'var(--accent)' }} />
      <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 h-6 w-6 border-b-2 border-l-2 opacity-80" style={{ borderColor: 'var(--accent)' }} />
      <span className="pointer-events-none absolute bottom-2.5 right-2.5 z-20 h-6 w-6 border-b-2 border-r-2 opacity-80" style={{ borderColor: 'var(--accent)' }} />

      {/* Viewport-Pinned Retro CRT Watermarks (never stretch or distort while zooming) */}
      <svg width={size.w} height={size.h} className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
        <OrbitalCyberWatermarks
          width={size.w}
          height={size.h}
          cx={screenCx}
          cy={screenCy}
          waveLevels={waveLevels}
          isWorking={agentStatus.status !== 'idle' || busyCount > 0}
          hasSecurityAlert={securityErrorCount > 0}
          activityHeat={metrics.activityHeat}
        />
      </svg>

      {/* GPU-Accelerated Orbital World Layer (identity transform in default replace-oldest mode) */}
      <div
        className="absolute"
        style={
          isZoomCanvas
            ? {
                width: `${world.worldW}px`,
                height: `${world.worldH}px`,
                left: '50%',
                top: '50%',
                transform: `translate(-50%, -50%) translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: 'center center',
                willChange: 'transform',
              }
            : {
                inset: 0,
              }
        }
      >
      {/* Theme-Colored Orbital Geometry & Laser Beams */}
      <svg width={world.worldW} height={world.worldH} className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">

        {/* Outer elliptical orbital ring uniting borderless floating code */}
        <ellipse
          cx={cx}
          cy={cy}
          rx={ellipseRadii.rx}
          ry={ellipseRadii.ry}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity="0.24"
          strokeWidth="1.2"
          strokeDasharray="6 8"
        />
        {/* Shield emblem (framed cleanly above the current-step reasoning pill) */}
        <g transform={`translate(${cx - 18}, ${cy - 134})`} opacity="0.72">
          <path
            d="M18 2L32 8V18C32 27 25.5 33.5 18 36C10.5 33.5 4 27 4 18V8L18 2Z"
            fill="color-mix(in srgb, var(--bg-surface) 80%, transparent)"
            stroke={securityErrorCount > 0 ? 'var(--edit-remove)' : 'var(--accent)'}
            strokeWidth="1.6"
          />
          <path
            d="M12 18L16.5 22.5L24.5 14"
            fill="none"
            stroke={securityErrorCount > 0 ? 'var(--edit-remove)' : 'var(--edit-add)'}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Cyber Eye emblem (bottom-center subtle glow) */}
        <g transform={`translate(${cx - 22}, ${cy + 96})`} opacity="0.7">
          <path
            d="M2 14C7.5 6 14.5 3 22 3C29.5 3 36.5 6 42 14C36.5 22 29.5 25 22 25C14.5 25 7.5 22 2 14Z"
            fill="color-mix(in srgb, var(--bg-surface) 80%, transparent)"
            stroke="var(--read-glow)"
            strokeWidth="1.5"
          />
          <circle cx="22" cy="14" r="6" fill="none" stroke="var(--accent)" strokeWidth="1.4" strokeDasharray="3 2" />
          <circle cx="22" cy="14" r="2.6" fill="var(--read-glow)" />
        </g>

        {/* Rotating Radar Rings + Network Star Geometry */}
        <g style={{ transformOrigin: `${cx}px ${cy}px` }} className="orbital-spin-slow">
          <circle
            cx={cx}
            cy={cy}
            r="96"
            fill="none"
            stroke="var(--accent)"
            strokeOpacity="0.34"
            strokeWidth="1.2"
            strokeDasharray="8 6"
          />
          <polygon
            points={`${cx},${cy - 88} ${cx + 22},${cy - 22} ${cx + 88},${cy} ${cx + 22},${cy + 22} ${cx},${cy + 88} ${cx - 22},${cy + 22} ${cx - 88},${cy} ${cx - 22},${cy - 22}`}
            fill="none"
            stroke="var(--accent)"
            strokeOpacity="0.28"
            strokeWidth="1.2"
          />
        </g>

        <g style={{ transformOrigin: `${cx}px ${cy}px` }} className="orbital-spin-reverse">
          <circle
            cx={cx}
            cy={cy}
            r="78"
            fill="none"
            stroke="var(--read-glow)"
            strokeOpacity="0.42"
            strokeWidth="1.3"
            strokeDasharray="20 8 5 8"
          />
        </g>

        {/* Live Radial Load Gauge Arc around Mother Robot */}
        <circle
          cx={cx}
          cy={cy}
          r={gaugeRadius}
          fill="none"
          stroke="var(--border)"
          strokeWidth="3.5"
          strokeOpacity="0.5"
        />
        <circle
          cx={cx}
          cy={cy}
          r={gaugeRadius}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${gaugeDash} ${gaugeCircumference}`}
          transform={`rotate(-90 ${cx} ${cy})`}
        />

        {/* Real Laser Beams from Center Core to Every Orbiting Tile */}
        {orbitalDescriptors.map((desc, idx) => {
          const slot = slots[idx];
          if (!slot) return null;
          const isBusy =
            desc.kind === 'code'
              ? Boolean(
                  tabMap.get(desc.tabId)?.animationQueue.length ||
                    tabMap.get(desc.tabId)?.liveSpotlight
                )
              : agentStatus.status === 'running';
          const beamColor =
            desc.kind === 'terminal'
              ? isBusy
                ? 'var(--accent)'
                : 'var(--read-glow)'
              : isBusy
                ? 'var(--accent)'
                : 'var(--border)';
          return (
            <g key={`beam_${desc.id}`}>
              <line
                x1={cx}
                y1={cy}
                x2={slot.cx}
                y2={slot.cy}
                stroke={beamColor}
                strokeOpacity={isBusy ? 0.9 : 0.55}
                strokeWidth={isBusy ? 2.2 : 1.1}
                strokeDasharray={isBusy ? '8 5' : '4 5'}
                className={isBusy ? 'orbital-beam-active' : undefined}
              />
              <circle cx={slot.cx} cy={slot.cy} r={isBusy ? 4.5 : 3} fill={beamColor} />
            </g>
          );
        })}
      </svg>

      {/* Center Project Relations Tree radiating directly around the Mother Robot Core */}
      {!isMaximizedViewActive && (
        <CenterCoreRelations
          cx={cx}
          cy={cy}
          stageWidth={size.w}
          relations={relations}
          onOpenFile={(fp) => void openFileFromDisk(fp)}
          onExpandFullGraph={() => setFullGraphOpen(true)}
        />
      )}

      {/* Clickable Current Thinking/Action Step Pill between Shield and Mother Robot */}
      {!isMaximizedViewActive && (
        <button
          type="button"
          onClick={toggleReasoningFlow}
          dir="auto"
          className="pointer-events-auto absolute z-20 flex items-center gap-1.5 rounded-full border py-1 ps-1.5 pe-2.5 font-mono text-[10px] font-medium shadow-lg backdrop-blur-md transition-all hover:brightness-115"
          style={{
            left: `${cx}px`,
            top: `${cy - 72}px`,
            transform: 'translate(-50%, -50%)',
            maxWidth: `${Math.max(150, Math.min(computeOrbitalCoreGap(size.w) - 16, 300))}px`,
            backgroundColor: reasoningFlowOpen
              ? `color-mix(in srgb, ${currentStepStyle.color} 20%, var(--bg-surface))`
              : 'color-mix(in srgb, var(--bg-surface) 90%, transparent)',
            borderColor: currentStepStyle.border,
            color: reasoningFlowOpen || isWorkingNow ? 'var(--text-primary)' : 'var(--text-secondary)',
            boxShadow:
              reasoningFlowOpen || isWorkingNow
                ? `0 0 16px color-mix(in srgb, ${currentStepStyle.color} 38%, transparent), 0 4px 14px rgba(0,0,0,0.42)`
                : '0 4px 12px rgba(0,0,0,0.35)',
          }}
          title={currentStepText}
          aria-label={t('reasoningFlowBtn')}
        >
          <span
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${isWorkingNow ? 'animate-pulse' : ''}`}
            style={{
              backgroundColor: currentStepStyle.bg,
              borderColor: currentStepStyle.border,
              color: currentStepStyle.color,
            }}
          >
            <CurrentStepIcon className="h-2.5 w-2.5" />
          </span>
          <span className="truncate">{currentStepText}</span>
        </button>
      )}

      {/* Center Orbital Core Hosting the Mother Robot */}
      <div
        className="pointer-events-none absolute z-20 flex items-center gap-1.5"
        style={{
          left: `${cx}px`,
          top: `${cy}px`,
          transform: 'translate(-50%, -50%)',
        }}
      >
        <div
          data-mother-robot-anchor="true"
          className="flex h-[90px] w-[90px] flex-col items-center justify-center rounded-full border-2 backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 90%, transparent)',
            borderColor: 'var(--accent)',
            boxShadow: '0 0 26px var(--accent-glow), inset 0 0 16px var(--accent-glow)',
          }}
        >
          <AgentRobotAvatar
            agent={agentStatus.agent}
            size="mother"
            working={agentStatus.status !== 'idle' || busyCount > 0}
          />
          <span
            className="mt-0.5 font-mono text-[7.5px] font-bold tracking-widest uppercase"
            style={{ color: 'var(--accent)' }}
          >
            {t('orbitalCoreTitle')}
          </span>
          <span className="font-mono text-[7px]" style={{ color: 'var(--text-secondary)' }}>
            {metrics.linesPerSec.toFixed(1)} L/s · {metrics.opsPerSec.toFixed(1)} O/s
          </span>
        </div>
      </div>

      {/* Live Orbiting Real Tiles (up to 15 Borderless Code Files + Borderless Terminal) */}
      {!isMaximizedViewActive &&
        orbitalDescriptors.map((desc, idx) => {
          const slot = slots[idx];
          if (!slot) return null;
          return (
            <div
              key={desc.id}
              className="orbital-tile-shell absolute z-10 flex flex-col"
              style={{
                left: `${slot.x}px`,
                top: `${slot.y}px`,
                width: `${slot.w}px`,
                height: `${slot.h}px`,
              }}
            >
              {desc.kind === 'terminal' ? (
                <LiveShellTile onToggleMaximize={() => onToggleMaximizeId('__terminal__')} />
              ) : (
                <TerminalGridPane
                  tab={tabMap.get(desc.tabId)!}
                  canAnimate={!isZoomCanvas || idx < world.innerCount || zoom >= 0.65}
                  isInViewport={!isZoomCanvas || idx < world.innerCount || zoom >= 0.72}
                  onFocusPaneId={onFocusPaneId}
                  onToggleMaximizeId={onToggleMaximizeId}
                  onOpenInReviewId={onOpenInReviewId}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Floating Zoom & Pan HUD Bar (shown ONLY in optional zoom-canvas mode) */}
      {isZoomCanvas && !isMaximizedViewActive && (
        <div
          className="absolute bottom-3 end-3 z-30 flex items-center gap-1 rounded-full border px-2 py-1 font-mono text-[10px] shadow-lg backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 88%, transparent)',
            borderColor: 'color-mix(in srgb, var(--accent) 55%, transparent)',
            color: 'var(--text-primary)',
          }}
          title={t('orbitalZoomHint')}
        >
          <span className="px-1 font-bold" style={{ color: 'var(--accent)' }}>
            {orbitalDescriptors.length}
          </span>
          <button
            type="button"
            onClick={() => {
              manualZoomedRef.current = true;
              setZoom((z) => Math.max(0.24, Number((z * 0.85).toFixed(3))));
            }}
            className="rounded p-1 hover:bg-white/10"
            aria-label="Zoom out"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-9 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => {
              manualZoomedRef.current = true;
              setZoom((z) => Math.min(2.0, Number((z * 1.18).toFixed(3))));
            }}
            className="rounded p-1 hover:bg-white/10"
            aria-label="Zoom in"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleFitAll}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--accent)',
            }}
          >
            <Scan className="h-2.5 w-2.5" />
            <span>{t('orbitalZoomFitAll')}</span>
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>{t('orbitalZoomReset')}</span>
          </button>
        </div>
      )}

      {/* Maximized Full-Stage Tile View */}
      {maximizedPaneId === '__terminal__' && (
        <div className="absolute inset-3 z-30 flex flex-col">
          <LiveShellTile isMaximized onToggleMaximize={() => setMaximizedPaneId(null)} />
        </div>
      )}
      {maximizedCodeTab && (
        <div className="absolute inset-3 z-30 flex flex-col">
          <TerminalGridPane
            tab={maximizedCodeTab}
            canAnimate
            isMaximized
            isInViewport
            onFocusPaneId={onFocusPaneId}
            onToggleMaximizeId={onToggleMaximizeId}
            onOpenInReviewId={onOpenInReviewId}
          />
        </div>
      )}
    </div>
  );
}
