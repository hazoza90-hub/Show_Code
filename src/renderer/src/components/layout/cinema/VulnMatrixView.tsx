import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, GitCompare } from 'lucide-react';
import type { AgentKind } from '../../../../../shared/types/events';
import type { AgentPresenceStyle } from '../../../../../shared/types/settings';
import { useAppStore } from '../../../store/useAppStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { maskCodeSecrets, maskPath } from '../../../lib/privacyMask';
import {
  buildAllStreamFiles,
  partitionPriorityStreamFiles,
} from '../../../lib/cinemaWorldMap';
import { selectVulnSpotlight } from '../../../lib/cinemaStyles';
import { computeLiveCinemaSteps, computePlaybackTotalDurationMs } from '../../../lib/cinemaLivePlayback';
import { resolveCinemaColors, type CinemaResolvedColors } from './cinemaTheme';
import { CinemaLiveLines } from './CinemaLiveIndicator';
import type { CinemaOverlayTarget } from './CinemaFileOverlay';
import { useCinemaLiveClock } from './useCinemaLiveClock';

/**
 * Dense square `01` binary grid canvas with falling binary digits from the top,
 * speed driven cleanly by `scrollSpeed` (`0.2x`..`4.0x`).
 */
const BinaryMatrixRainCanvas = memo(function BinaryMatrixRainCanvas({
  scrollSpeed,
  colors,
}: {
  scrollSpeed: number;
  colors: CinemaResolvedColors;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const speedRef = useRef(scrollSpeed);
  speedRef.current = scrollSpeed;
  const colorsRef = useRef(colors);
  colorsRef.current = colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTs = 0;
    let width = 1;
    let height = 1;
    let cols = 1;
    let rows = 1;
    let drops: number[] = [];
    let tick = 0;

    const cellSize = 18;
    const resetSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      width = Math.max(200, parent.clientWidth);
      height = Math.max(200, parent.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.max(10, Math.ceil(width / cellSize));
      rows = Math.max(8, Math.ceil(height / cellSize));
      drops = Array.from({ length: cols }, (_, i) => ((i * 7) % rows) - (i % 5));
    };

    resetSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resetSize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    const draw = (ts: number) => {
      rafId = window.requestAnimationFrame(draw);
      const interval = Math.max(28, 85 / Math.max(0.2, speedRef.current));
      if (ts - lastTs < interval) return;
      lastTs = ts;
      tick += 1;

      const c = colorsRef.current;
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, width, height);

      ctx.font = '700 12px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let r = 0; r < rows; r += 1) {
        for (let col = 0; col < cols; col += 1) {
          const dropY = drops[col] ?? 0;
          const distFromHead = dropY - r;
          const bit = ((col * 17 + r * 31 + (tick >> 1)) & 1) === 0 ? '0' : '1';
          const x = col * cellSize + cellSize * 0.5;
          const y = r * cellSize + cellSize * 0.5;

          if (distFromHead >= 0 && distFromHead < 5) {
            ctx.fillStyle = distFromHead === 0 ? c.secondary : c.primary;
            ctx.globalAlpha = distFromHead === 0 ? 0.9 : Math.max(0.22, 0.72 - distFromHead * 0.14);
            ctx.fillText(bit, x, y);
          } else {
            ctx.fillStyle = c.muted;
            ctx.globalAlpha = 0.28;
            ctx.fillText(bit, x, y);
          }
        }
      }

      for (let col = 0; col < cols; col += 1) {
        const next = (drops[col] ?? 0) + (col % 3 === 0 ? 1 : 0.72);
        drops[col] = next > rows + 6 ? -((col * 3 + tick) % 8) : next;
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    />
  );
});

/**
 * Cinema Mode — Vuln Matrix:
 *   - Edge-to-edge dense wall of real code lines packed tightly with ZERO gaps over `01` binary rain
 *   - Pinned Top Priority Zone whenever files are actively editing/reading (Edit > Security > Read)
 *   - Razor-thin glowing horizontal spotlight strip across the center (NO bulky modal card/box!)
 *     showing the exact critical/security error in red or active edited line in soft green
 *   - Hovering the glowing strip reveals a sleek compact action bar (`file:line | reason | Diff | Open`)
 */
export function VulnMatrixView({
  onOpenOverlay,
}: {
  onOpenOverlay: (target: CinemaOverlayTarget) => void;
}) {
  const { t, language } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const tabs = useAppStore((s) => s.tabs);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const events = useAppStore((s) => s.events);

  const [hoveredFile, setHoveredFile] = useState<string | null>(null);
  const [stripHovered, setStripHovered] = useState(false);

  const syncTheme = settings.hackerMode.cinemaSyncTheme ?? true;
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
  const colors = useMemo(
    () => resolveCinemaColors('vuln-matrix', syncTheme, settings.theme),
    [syncTheme, settings.theme]
  );

  const activeMode = settings.hackerMode.cinemaActiveMode ?? 'pin-top';
  const allFiles = useMemo(
    () => buildAllStreamFiles(tabs, fileChanges, codeGuardFileIssues, 14, nowTick, 3500, activeOverrideIds),
    [tabs, fileChanges, codeGuardFileIssues, nowTick, activeOverrideIds]
  );
  const { pinned, flowing } = useMemo(
    () => partitionPriorityStreamFiles(allFiles, activeMode),
    [allFiles, activeMode]
  );

  const spotlight = useMemo(
    () => selectVulnSpotlight(tabs, fileChanges, codeGuardFileIssues, language),
    [tabs, fileChanges, codeGuardFileIssues, language]
  );

  const handleOpen = (fp: string, line = 1) => {
    onOpenOverlay({ filePath: fp, mode: 'code', line });
  };

  const handleDiff = (fp: string) => {
    onOpenOverlay({ filePath: fp, mode: 'diff' });
  };

  const spotColor =
    spotlight?.severity === 'error'
      ? colors.danger
      : spotlight?.severity === 'warning'
        ? colors.warning
        : colors.primary;

  const spotTint =
    spotlight?.severity === 'error'
      ? 'rgba(239, 68, 68, 0.16)'
      : spotlight?.severity === 'warning'
        ? 'rgba(245, 158, 11, 0.14)'
        : colors.isLight
          ? 'rgba(99, 102, 241, 0.12)'
          : 'rgba(45, 184, 108, 0.14)';

  const baseSec = Math.max(24, flowing.length * 4);
  const durationSec = Math.max(1.8, Math.round((baseSec / scrollSpeed) * 10) / 10);

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden select-none"
      style={{ backgroundColor: colors.bg }}
      data-cinema-style="vuln-matrix"
      data-vuln-severity={spotlight?.severity ?? 'idle'}
    >
      <BinaryMatrixRainCanvas scrollSpeed={scrollSpeed} colors={colors} />

      {/* Tight, gapless, full-width code matrix wall glued right across the 01 rain */}
      <div className="cinema-stream-wall relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        {pinned.length > 0 && (
          <div className="flex shrink-0 flex-col">
            {pinned.map((file) => {
              const keyId = `pin_${file.tabId}`;
              const isHov = hoveredFile === keyId;
              return (
                <div
                  key={`vm_${keyId}`}
                  dir="ltr"
                  onMouseEnter={() => setHoveredFile(keyId)}
                  onMouseLeave={() => setHoveredFile(null)}
                  className="relative px-1 py-0 font-mono text-[11px] leading-[1.15]"
                  style={{ backgroundColor: isHov ? colors.surface : 'transparent' }}
                >
                  {isHov && (
                    <div
                      className="sticky top-0 z-20 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] backdrop-blur-md"
                      style={{ borderColor: colors.primary, color: colors.secondary }}
                    >
                      <span className="truncate font-bold">{file.fileName}</span>
                      <span className="tabular-nums">
                        <span style={{ color: 'var(--edit-add)' }}>+{file.linesAdded}</span>{' '}
                        <span style={{ color: 'var(--edit-remove)' }}>-{file.linesRemoved}</span>
                      </span>
                      {file.hasChange && (
                        <button
                          type="button"
                          onClick={() => handleDiff(file.filePath)}
                          className="rounded border px-1 font-semibold"
                          style={{ borderColor: colors.primary, color: colors.primary }}
                        >
                          {t('diffToggle')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpen(file.filePath, file.lines[0]?.lineNum ?? 1)}
                        className="rounded border px-1 font-semibold"
                        style={{ borderColor: colors.border, color: colors.secondary }}
                      >
                        {t('cinemaOpenFileBtn')}
                      </button>
                    </div>
                  )}
                  {(() => {
                    const ch = fileChanges[file.filePath];
                    const steps = file.isActiveNow ? computeLiveCinemaSteps(file, ch) : [];
                    const isLive =
                      steps.length > 0 &&
                      Math.max(0, nowTick - file.lastActivityAt) <
                        computePlaybackTotalDurationMs(steps, agentSpeed);
                    if (isLive) {
                      return (
                        <CinemaLiveLines
                          file={file}
                          change={ch}
                          nowMs={nowTick}
                          scrollSpeed={agentSpeed}
                          agent={activeAgent}
                          presenceStyle={presenceStyle}
                          privacy={privacy}
                          colors={colors}
                          className="text-[11px] leading-[1.18]"
                        />
                      );
                    }
                    return (
                      <div className="flex flex-wrap gap-x-2 overflow-hidden whitespace-nowrap">
                        {file.lines.map((ln) => (
                          <span
                            key={`p_${file.tabId}_${ln.lineNum}`}
                            style={{
                              color:
                                file.hasSecurityError || ln.tone === 'danger' || ln.tone === 'remove'
                                  ? colors.danger
                                  : colors.primary,
                              opacity:
                                file.hasSecurityError || ln.tone === 'danger' || ln.tone === 'remove'
                                  ? 0.98
                                  : 0.9,
                            }}
                          >
                            {maskCodeSecrets(ln.text, privacy)}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}
        {flowing.length > 0 && (
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <div
              className="cinema-stream-track flex flex-col"
              style={{ animationDuration: `${durationSec}s` }}
            >
              {[0, 1].map((dup) => (
                <div key={`vmw_${dup}`} className="flex flex-col">
                  {flowing.map((file, idx) => {
                    const keyId = `${dup}_${idx}_${file.tabId}`;
                    const isHov = hoveredFile === keyId;
                    return (
                      <div
                        key={`vm_${keyId}`}
                        dir="ltr"
                        onMouseEnter={() => setHoveredFile(keyId)}
                        onMouseLeave={() => setHoveredFile(null)}
                        className="relative px-1 py-0 font-mono text-[11px] leading-[1.15]"
                        style={{ backgroundColor: isHov ? colors.surface : 'transparent' }}
                      >
                        {isHov && (
                          <div
                            className="sticky top-0 z-20 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] backdrop-blur-md"
                            style={{ borderColor: colors.primary, color: colors.secondary }}
                          >
                            <span className="truncate font-bold">{file.fileName}</span>
                            <span className="tabular-nums">
                              <span style={{ color: 'var(--edit-add)' }}>+{file.linesAdded}</span>{' '}
                              <span style={{ color: 'var(--edit-remove)' }}>-{file.linesRemoved}</span>
                            </span>
                            {file.hasChange && (
                              <button
                                type="button"
                                onClick={() => handleDiff(file.filePath)}
                                className="rounded border px-1 font-semibold"
                                style={{ borderColor: colors.primary, color: colors.primary }}
                              >
                                {t('diffToggle')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpen(file.filePath, file.lines[0]?.lineNum ?? 1)}
                              className="rounded border px-1 font-semibold"
                              style={{ borderColor: colors.border, color: colors.secondary }}
                            >
                              {t('cinemaOpenFileBtn')}
                            </button>
                          </div>
                        )}
                        {(() => {
                          const ch = fileChanges[file.filePath];
                          const steps = file.isActiveNow ? computeLiveCinemaSteps(file, ch) : [];
                          const isLive =
                            steps.length > 0 &&
                            Math.max(0, nowTick - file.lastActivityAt) <
                              computePlaybackTotalDurationMs(steps, agentSpeed);
                          if (isLive) {
                            return (
                              <CinemaLiveLines
                                file={file}
                                change={ch}
                                nowMs={nowTick}
                                scrollSpeed={agentSpeed}
                                agent={activeAgent}
                                presenceStyle={presenceStyle}
                                privacy={privacy}
                                colors={colors}
                                className="text-[11px] leading-[1.18]"
                              />
                            );
                          }
                          return (
                            <div className="flex flex-wrap gap-x-2 overflow-hidden whitespace-nowrap">
                              {file.lines.map((ln) => (
                                <span
                                  key={`${file.tabId}_${ln.lineNum}`}
                                  style={{
                                    color:
                                      ln.tone === 'danger' || ln.tone === 'remove'
                                        ? colors.danger
                                        : colors.primary,
                                    opacity: ln.tone === 'danger' || ln.tone === 'remove' ? 0.95 : 0.62,
                                  }}
                                >
                                  {maskCodeSecrets(ln.text, privacy)}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Razor-thin glowing horizontal spotlight strip directly across the 01 matrix */}
        <div
          className="absolute inset-x-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center"
          onMouseEnter={() => setStripHovered(true)}
          onMouseLeave={() => setStripHovered(false)}
          data-vuln-strip="thin-band"
        >
          {spotlight && stripHovered && (
            <div
              className="mb-1 inline-flex max-w-[95%] flex-wrap items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] shadow-xl backdrop-blur-md"
              style={{
                backgroundColor: colors.surface,
                borderColor: spotColor,
                color: colors.secondary,
              }}
            >
              <span className="truncate font-bold" title={maskPath(spotlight.filePath, privacy)}>
                {spotlight.relativePath}:{spotlight.lineNum}
              </span>
              {spotlight.reason && (
                <span className="truncate font-semibold" style={{ color: spotColor }}>
                  · {spotlight.reason}
                </span>
              )}
              {spotlight.hasChange && (
                <button
                  type="button"
                  onClick={() => handleDiff(spotlight.filePath)}
                  className="inline-flex items-center gap-0.5 rounded border px-1.5 font-semibold hover:brightness-125"
                  style={{ borderColor: spotColor, color: spotColor }}
                >
                  <GitCompare className="h-2.5 w-2.5" />
                  <span>{t('diffToggle')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleOpen(spotlight.filePath, spotlight.lineNum)}
                className="inline-flex items-center gap-0.5 rounded border px-1.5 font-semibold hover:brightness-125"
                style={{ borderColor: colors.border, color: colors.secondary }}
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>{t('cinemaOpenFileBtn')}</span>
              </button>
            </div>
          )}

          <div
            onClick={() => {
              if (spotlight) handleOpen(spotlight.filePath, spotlight.lineNum);
            }}
            className={`w-full border-y px-4 py-1 text-center backdrop-blur-[1px] ${
              spotlight ? 'cursor-pointer' : ''
            }`}
            style={{
              backgroundColor: spotTint,
              borderColor: spotlight ? spotColor : colors.border,
              boxShadow: spotlight
                ? `0 0 22px ${spotlight.severity === 'error' ? 'rgba(239,68,68,0.36)' : colors.glow}`
                : 'none',
            }}
          >
            <code
              dir="ltr"
              className="block w-full overflow-hidden text-ellipsis whitespace-nowrap font-mono text-sm font-bold tracking-wide sm:text-lg"
              style={{
                color: spotlight ? spotColor : colors.secondary,
                textShadow: spotlight
                  ? `0 0 14px ${spotlight.severity === 'error' ? 'rgba(255,59,59,0.95)' : colors.glow}`
                  : 'none',
              }}
            >
              {spotlight
                ? maskCodeSecrets(spotlight.codeText, privacy)
                : t('cinemaVulnCleanMsg')}
            </code>
          </div>
        </div>
      </div>
    </div>
  );
}
