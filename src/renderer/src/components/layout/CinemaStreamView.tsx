import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, GitCompare, Lock, ShieldAlert } from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type { AgentPresenceStyle, CinemaFlowMode, CinemaViewStyle } from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import {
  buildAllStreamFiles,
  buildBinaryRow,
  partitionFilesIntoColumns,
  partitionPriorityStreamFiles,
  WORLD_MAP_BITMAP,
  type ChangeLike,
  type CinemaLineTone,
  type CinemaSnippetBand,
} from '../../lib/cinemaWorldMap';
import { resolveCinemaColors, type CinemaResolvedColors } from './cinema/cinemaTheme';
import { PathFloodView } from './cinema/PathFloodView';
import { MultiWallView } from './cinema/MultiWallView';
import { VulnMatrixView } from './cinema/VulnMatrixView';
import { CinemaLiveLines } from './cinema/CinemaLiveIndicator';
import { CinemaFileOverlay, type CinemaOverlayTarget } from './cinema/CinemaFileOverlay';
import { useCinemaLiveClock } from './cinema/useCinemaLiveClock';
import { computeLiveCinemaSteps, computePlaybackTotalDurationMs } from '../../lib/cinemaLivePlayback';

const STREAM_TICK_MS = 60;

/**
 * Bright, crisp crimson-red `64x24` world continent `01` bitmap filling the entire viewport.
 */
const WorldGridCanvas = memo(function WorldGridCanvas({
  pulseSeed,
  colors,
}: {
  pulseSeed: number;
  colors: CinemaResolvedColors;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pulseRef = useRef(pulseSeed);
  pulseRef.current = pulseSeed;
  const colorsRef = useRef(colors);
  colorsRef.current = colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mapRows = WORLD_MAP_BITMAP.length;
    const mapCols = WORLD_MAP_BITMAP[0]!.length;

    let rafId = 0;
    let lastTick = 0;
    let width = 1;
    let height = 1;
    let frame = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      width = Math.max(200, parent.clientWidth);
      height = Math.max(200, parent.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    const draw = (ts: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (ts - lastTick < STREAM_TICK_MS) return;
      lastTick = ts;
      frame += 1;

      const c = colorsRef.current;
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, width, height);

      // Crisp coordinate grid lines
      ctx.strokeStyle = c.isRed ? 'rgba(255, 51, 51, 0.16)' : c.glow;
      ctx.globalAlpha = c.isRed ? 1 : 0.22;
      ctx.lineWidth = 1;
      const gridStep = Math.max(38, Math.round(width / 22));
      for (let gx = 0; gx < width; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 0; gy < height; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      const cellW = width / mapCols;
      const cellH = height / mapRows;
      const fontSize = Math.max(10, Math.min(16, Math.floor(Math.min(cellW * 1.15, cellH * 0.9))));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const scanCol = (frame * 0.85) % mapCols;

      for (let r = 0; r < mapRows; r += 1) {
        const rowStr = WORLD_MAP_BITMAP[r]!;
        for (let col = 0; col < mapCols; col += 1) {
          const isLand = rowStr[col] === '#';
          const x = (col + 0.5) * cellW;
          const y = (r + 0.5) * cellH;
          const distScan = Math.abs(col - scanCol);
          const scanBoost = distScan < 3.5 ? (1 - distScan / 3.5) * 0.38 : 0;
          const bit = ((r * 13 + col * 7 + (frame >> 2) + (isLand ? pulseRef.current : 0)) & 1) === 0 ? '0' : '1';

          if (isLand) {
            ctx.fillStyle = c.isRed ? 'rgba(255, 42, 42, 0.24)' : c.glow;
            ctx.globalAlpha = c.isRed ? 1 : 0.3;
            ctx.fillRect(col * cellW + 1, r * cellH + 1, Math.max(2, cellW - 2), Math.max(2, cellH - 2));
            ctx.fillStyle = c.primary;
            ctx.globalAlpha = Math.min(1, 0.65 + 0.22 * Math.sin(frame * 0.08 + r * 0.35 + col * 0.2) + scanBoost);
            ctx.fillText(bit, x, y);
          } else {
            ctx.fillStyle = c.muted;
            ctx.globalAlpha = 0.24 + scanBoost * 0.25;
            ctx.fillText(bit, x, y);
          }
        }
      }

      const sweepY = ((frame * 3) % (height + 44)) - 22;
      const grad = ctx.createLinearGradient(0, sweepY - 22, 0, sweepY + 22);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(0.5, c.isRed ? 'rgba(255, 51, 51, 0.14)' : c.glow);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = c.isRed ? 1 : 0.25;
      ctx.fillStyle = grad;
      ctx.fillRect(0, sweepY - 22, width, 44);
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />;
});

function resolveLineColor(tone: CinemaLineTone, colors: CinemaResolvedColors): string {
  if (tone === 'danger' || tone === 'remove') return colors.danger;
  if (tone === 'add') return colors.secondary;
  if (tone === 'read') return colors.primary;
  return colors.secondary;
}

function StreamFileBlock({
  file,
  change,
  nowMs,
  scrollSpeed,
  agent,
  presenceStyle,
  privacy,
  colors,
  horizontalWall = false,
  rowSeed = 1,
  onOpenFile,
  onOpenDiff,
}: {
  file: CinemaSnippetBand;
  change?: ChangeLike;
  nowMs: number;
  scrollSpeed: number;
  agent: AgentKind;
  presenceStyle: AgentPresenceStyle;
  privacy: boolean;
  colors: CinemaResolvedColors;
  horizontalWall?: boolean;
  rowSeed?: number;
  onOpenFile: (fp: string, line?: number) => void;
  onOpenDiff: (fp: string) => void;
}) {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const borderAccent = file.hasSecurityError ? colors.danger : colors.primary;
  const isLivePlaying = useMemo(() => {
    if (!file.isActiveNow) return false;
    const steps = computeLiveCinemaSteps(file, change);
    if (steps.length === 0) return false;
    return Math.max(0, nowMs - file.lastActivityAt) < computePlaybackTotalDurationMs(steps, scrollSpeed);
  }, [file, change, nowMs, scrollSpeed]);

  return (
    <div
      dir="ltr"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative px-1.5 py-0.5 transition-colors"
      style={{
        backgroundColor: hovered ? colors.surface : 'transparent',
      }}
    >
      {hovered && (
        <div
          className="sticky top-0 z-30 mb-0.5 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] shadow-xl backdrop-blur-md"
          style={{
            backgroundColor: colors.surface,
            borderColor: borderAccent,
            color: colors.secondary,
          }}
        >
          <span className="max-w-[160px] truncate font-bold" title={maskPath(file.filePath, privacy)}>
            {file.fileName}
          </span>
          <span className="flex items-center gap-1 tabular-nums">
            <span style={{ color: 'var(--edit-add)' }}>+{file.linesAdded}</span>
            <span style={{ color: 'var(--edit-remove)' }}>-{file.linesRemoved}</span>
          </span>
          {file.hasChange && (
            <button
              type="button"
              onClick={() => onOpenDiff(file.filePath)}
              className="flex items-center gap-0.5 rounded border px-1.5 font-semibold hover:brightness-125"
              style={{ borderColor: borderAccent, color: borderAccent }}
            >
              <GitCompare className="h-2.5 w-2.5" />
              <span>{t('diffToggle')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenFile(file.filePath, file.lines[0]?.lineNum ?? 1)}
            className="flex items-center gap-0.5 rounded border px-1.5 font-semibold hover:brightness-125"
            style={{ borderColor: colors.border, color: colors.secondary }}
          >
            <ExternalLink className="h-2.5 w-2.5" />
            <span>{t('cinemaOpenFileBtn')}</span>
          </button>
        </div>
      )}

      <div
        className="truncate font-mono text-[10px] font-bold tracking-wider opacity-70"
        style={{
          color: file.hasSecurityError ? colors.danger : colors.primary,
          textShadow: colors.isLight ? 'none' : '0 1px 4px rgba(0,0,0,0.9)',
        }}
      >
        {`// ── ${file.fileName} (+${file.linesAdded} -${file.linesRemoved}) ──`}
      </div>

      {isLivePlaying ? (
        <CinemaLiveLines
          file={file}
          change={change}
          nowMs={nowMs}
          scrollSpeed={scrollSpeed}
          agent={agent}
          presenceStyle={presenceStyle}
          privacy={privacy}
          colors={colors}
        />
      ) : (
      <div className="font-mono text-[11px] leading-[1.35]">
        {file.lines.map((ln, idx) => {
          const clr = resolveLineColor(ln.tone, colors);
          const cleanCode = maskCodeSecrets(ln.text, privacy);
          const isDanger = ln.tone === 'danger' || ln.tone === 'remove';
          if (horizontalWall) {
            const leftBits = buildBinaryRow(20, rowSeed + idx * 7);
            const rightBits = buildBinaryRow(20, rowSeed + idx * 13 + 3);
            return (
              <div
                key={`${file.tabId}_${ln.lineNum}`}
                className="flex items-center gap-1.5 overflow-hidden whitespace-nowrap"
                style={{ textShadow: colors.isLight ? 'none' : '0 1px 3px rgba(0,0,0,0.95)' }}
              >
                <span className="shrink-0 opacity-35" style={{ color: colors.primary }}>
                  {leftBits}
                </span>
                <span
                  className={`truncate font-semibold ${isDanger ? 'font-bold' : ''}`}
                  style={{
                    color: clr,
                    textShadow: isDanger
                      ? `0 0 12px ${colors.danger}`
                      : colors.isLight
                        ? 'none'
                        : '0 0 6px rgba(0,0,0,0.9)',
                  }}
                >
                  {cleanCode}
                </span>
                <span className="min-w-0 flex-1 overflow-hidden opacity-35" style={{ color: colors.primary }}>
                  {rightBits}
                </span>
              </div>
            );
          }
          return (
            <div
              key={`${file.tabId}_${ln.lineNum}`}
              className={`truncate ${isDanger ? 'font-bold' : 'font-medium'}`}
              style={{
                color: clr,
                textShadow: isDanger
                  ? `0 0 12px ${colors.danger}, 0 1px 3px rgba(0,0,0,0.9)`
                  : colors.isLight
                    ? 'none'
                    : '0 1px 4px rgba(0,0,0,0.96)',
                backgroundColor: isDanger ? colors.dangerBg : 'transparent',
              }}
            >
              {cleanCode}
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}

/**
 * Mode 2 of Hacker Mode ("Cinema Stream"):
 *   Routes across all 4 selectable styles:
 *     - `world-grid`: World Map `01` river (crimson red when theme sync is on)
 *     - `path-flood`: Tight wall-to-wall relative paths + code lines (soft green when theme sync is on)
 *     - `multi-wall`: 3 virtual framed monitors with 100% real data & fullscreen focus
 *     - `vuln-matrix`: Binary `01` rain + glowing critical/active center line
 */
function WorldGridStreamView({
  onOpenOverlay,
}: {
  onOpenOverlay: (target: CinemaOverlayTarget) => void;
}) {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const tabs = useAppStore((s) => s.tabs);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const codeGuardReport = useAppStore((s) => s.codeGuardReport);
  const codeGuardLiveAlert = useAppStore((s) => s.codeGuardLiveAlert);
  const events = useAppStore((s) => s.events);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageW, setStageW] = useState(1120);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStageW(Math.max(360, el.clientWidth));
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const syncTheme = settings.hackerMode.cinemaSyncTheme ?? true;
  const colors = useMemo(
    () => resolveCinemaColors('world-grid', syncTheme, settings.theme),
    [syncTheme, settings.theme]
  );

  const flowMode: CinemaFlowMode = settings.hackerMode.cinemaFlowMode ?? 'columns';
  const scrollSpeed = Math.max(0.2, Math.min(8, settings.hackerMode.cinemaScrollSpeed ?? 1));
  const agentSpeed = Math.max(0.2, Math.min(4, settings.hackerMode.cinemaAgentSpeed ?? 1));
  const privacy = settings.studio.privacyMasking;
  const presenceStyle: AgentPresenceStyle = settings.agentPresence?.style ?? 'robot-swarm';
  const activeAgent: AgentKind = events[0]?.agent ?? 'antigravity';
  const { nowTick, activeOverrideIds } = useCinemaLiveClock(
    tabs,
    fileChanges,
    codeGuardFileIssues,
    agentSpeed
  );

  const activeMode = settings.hackerMode.cinemaActiveMode ?? 'pin-top';
  const allFiles = useMemo(
    () => buildAllStreamFiles(tabs, fileChanges, codeGuardFileIssues, 18, nowTick, 3500, activeOverrideIds),
    [tabs, fileChanges, codeGuardFileIssues, nowTick, activeOverrideIds]
  );
  const { pinned, flowing } = useMemo(
    () => partitionPriorityStreamFiles(allFiles, activeMode),
    [allFiles, activeMode]
  );

  const columnCount = stageW >= 1380 ? 4 : stageW >= 780 ? 3 : 2;
  const pinnedColumns = useMemo(
    () => partitionFilesIntoColumns(pinned, columnCount),
    [pinned, columnCount]
  );
  const flowingColumns = useMemo(
    () => partitionFilesIntoColumns(flowing, columnCount),
    [flowing, columnCount]
  );

  const securityErrorCount =
    codeGuardReport?.counts.byCategory.security ??
    Object.values(codeGuardFileIssues)
      .flat()
      .filter((i) => i.severity === 'error' && i.category === 'security').length;
  const hasSecurityError =
    securityErrorCount > 0 || Boolean(codeGuardLiveAlert?.isSecurityError);

  const handleOpen = (fp: string, line = 1) => {
    onOpenOverlay({ filePath: fp, mode: 'code', line });
  };

  const handleDiff = (fp: string) => {
    onOpenOverlay({ filePath: fp, mode: 'diff' });
  };

  return (
    <div
      ref={stageRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden select-none"
      style={{ backgroundColor: colors.bg }}
      data-cinema-style="world-grid"
      data-cinema-flow={flowMode}
    >
      <WorldGridCanvas pulseSeed={events.length} colors={colors} />

      <div
        className="pointer-events-none absolute top-2.5 end-2.5 z-30 flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase backdrop-blur-md"
        style={{
          backgroundColor: colors.surface,
          borderColor: hasSecurityError ? colors.danger : colors.border,
          color: hasSecurityError ? colors.danger : colors.primary,
          boxShadow: `0 0 14px ${hasSecurityError ? 'rgba(255, 51, 51, 0.35)' : colors.glow}`,
        }}
      >
        {hasSecurityError ? (
          <ShieldAlert className="h-3.5 w-3.5 animate-pulse" style={{ color: colors.danger }} />
        ) : (
          <Lock className="h-3.5 w-3.5" style={{ color: colors.primary }} />
        )}
        <span>{hasSecurityError ? t('cinemaWorldAlertLabel') : t('cinemaWorldSecureLabel')}</span>
      </div>

      {flowMode === 'horizontal-wall' ? (
        <div className="cinema-stream-wall relative z-10 flex min-h-0 flex-1 flex-col w-full overflow-hidden">
          {pinned.length > 0 && (
            <div className="flex shrink-0 flex-col">
              {pinned.map((file, idx) => (
                <StreamFileBlock
                  key={`wp_${file.tabId}`}
                  file={file}
                  change={fileChanges[file.filePath]}
                  nowMs={nowTick}
                  scrollSpeed={agentSpeed}
                  agent={activeAgent}
                  presenceStyle={presenceStyle}
                  privacy={privacy}
                  colors={colors}
                  horizontalWall
                  rowSeed={idx * 17 + 7}
                  onOpenFile={handleOpen}
                  onOpenDiff={handleDiff}
                />
              ))}
            </div>
          )}
          {flowing.length > 0 && (
            <div className="min-h-0 flex-1 overflow-hidden">
              <div
                className="cinema-stream-track flex flex-col"
                style={{
                  animationDuration: `${Math.max(1.8, Math.round((Math.max(28, flowing.length * 4) / scrollSpeed) * 10) / 10)}s`,
                }}
              >
                {[0, 1].map((dup) => (
                  <div key={`wall_${dup}`} className="flex flex-col">
                    {flowing.map((file, idx) => (
                      <StreamFileBlock
                        key={`w_${dup}_${idx}_${file.tabId}`}
                        file={file}
                        change={fileChanges[file.filePath]}
                        nowMs={nowTick}
                        scrollSpeed={agentSpeed}
                        agent={activeAgent}
                        presenceStyle={presenceStyle}
                        privacy={privacy}
                        colors={colors}
                        horizontalWall
                        rowSeed={idx * 17 + dup * 101}
                        onOpenFile={handleOpen}
                        onOpenDiff={handleDiff}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          className="relative z-10 grid min-h-0 flex-1 w-full overflow-hidden"
          style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columnCount }, (_, colIdx) => {
            const pFiles = pinnedColumns[colIdx] ?? [];
            const fFiles = flowingColumns[colIdx] ?? [];
            const baseSec = Math.max(24, fFiles.length * 7 + (colIdx % 3) * 6);
            const durationSec = Math.max(1.8, Math.round((baseSec / scrollSpeed) * 10) / 10);
            return (
              <div
                key={`col_${colIdx}`}
                className="cinema-stream-col relative flex h-full min-w-0 flex-col overflow-hidden"
              >
                {pFiles.length > 0 && (
                  <div className="flex shrink-0 flex-col">
                    {pFiles.map((file) => (
                      <StreamFileBlock
                        key={`cp_${colIdx}_${file.tabId}`}
                        file={file}
                        change={fileChanges[file.filePath]}
                        nowMs={nowTick}
                        scrollSpeed={agentSpeed}
                        agent={activeAgent}
                        presenceStyle={presenceStyle}
                        privacy={privacy}
                        colors={colors}
                        onOpenFile={handleOpen}
                        onOpenDiff={handleDiff}
                      />
                    ))}
                  </div>
                )}
                {fFiles.length > 0 && (
                  <div className="min-h-0 flex-1 overflow-hidden">
                    <div
                      className="cinema-stream-track flex flex-col"
                      style={{ animationDuration: `${durationSec}s` }}
                    >
                      {[0, 1].map((dup) => (
                        <div key={`cd_${colIdx}_${dup}`} className="flex flex-col">
                          {fFiles.map((file, idx) => (
                            <StreamFileBlock
                              key={`c_${colIdx}_${dup}_${idx}_${file.tabId}`}
                              file={file}
                              change={fileChanges[file.filePath]}
                              nowMs={nowTick}
                              scrollSpeed={agentSpeed}
                              agent={activeAgent}
                              presenceStyle={presenceStyle}
                              privacy={privacy}
                              colors={colors}
                              onOpenFile={handleOpen}
                              onOpenDiff={handleDiff}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CinemaStreamView() {
  const settings = useAppStore((s) => s.settings);
  const viewStyle: CinemaViewStyle = settings.hackerMode.cinemaViewStyle ?? 'world-grid';
  const syncTheme = settings.hackerMode.cinemaSyncTheme ?? true;
  const cinemaDemoTourActive = useAppStore((s) => s.cinemaDemoTourActive);
  const stopCinemaDemoTour = useAppStore((s) => s.stopCinemaDemoTour);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);

  const [overlayTarget, setOverlayTarget] = useState<CinemaOverlayTarget | null>(null);

  useEffect(() => {
    if (!cinemaDemoTourActive) return;
    const timer = window.setTimeout(() => stopCinemaDemoTour(), 19000);
    return () => window.clearTimeout(timer);
  }, [cinemaDemoTourActive, stopCinemaDemoTour]);

  const colors = useMemo(
    () => resolveCinemaColors(viewStyle, syncTheme, settings.theme),
    [viewStyle, syncTheme, settings.theme]
  );

  const handleOpenInEditor = (fp: string, line?: number, diff?: boolean) => {
    setOverlayTarget(null);
    void updateSettings({ hackerMode: { ...settings.hackerMode, enabled: false } });
    if (diff) {
      openChangeInDiff(fp);
    } else {
      void jumpToFileLine(fp, line ?? 1).catch(() => void openFileFromDisk(fp));
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {viewStyle === 'path-flood' ? (
        <PathFloodView onOpenOverlay={setOverlayTarget} />
      ) : viewStyle === 'multi-wall' ? (
        <MultiWallView onOpenOverlay={setOverlayTarget} />
      ) : viewStyle === 'vuln-matrix' ? (
        <VulnMatrixView onOpenOverlay={setOverlayTarget} />
      ) : (
        <WorldGridStreamView onOpenOverlay={setOverlayTarget} />
      )}

      {overlayTarget && (
        <CinemaFileOverlay
          target={overlayTarget}
          colors={colors}
          onClose={() => setOverlayTarget(null)}
          onOpenInEditor={handleOpenInEditor}
        />
      )}
    </div>
  );
}
