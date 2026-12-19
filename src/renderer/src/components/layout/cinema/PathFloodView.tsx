import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, GitCompare } from 'lucide-react';
import type { AgentKind } from '../../../../../shared/types/events';
import type { AgentPresenceStyle, CinemaFlowMode } from '../../../../../shared/types/settings';
import { useAppStore } from '../../../store/useAppStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { maskCodeSecrets, maskPath } from '../../../lib/privacyMask';
import {
  buildAllStreamFiles,
  partitionFilesIntoColumns,
  partitionPriorityStreamFiles,
  type ChangeLike,
  type CinemaSnippetBand,
} from '../../../lib/cinemaWorldMap';
import { resolveRelativeDisplayPath } from '../../../lib/cinemaStyles';
import { computeLiveCinemaSteps, computePlaybackTotalDurationMs } from '../../../lib/cinemaLivePlayback';
import { resolveCinemaColors, type CinemaResolvedColors } from './cinemaTheme';
import { CinemaLiveLines } from './CinemaLiveIndicator';
import type { CinemaOverlayTarget } from './CinemaFileOverlay';
import { useCinemaLiveClock } from './useCinemaLiveClock';

function PathFloodBlock({
  file,
  change,
  nowMs,
  scrollSpeed,
  agent,
  presenceStyle,
  displayPath,
  privacy,
  colors,
  onOpenFile,
  onOpenDiff,
}: {
  file: CinemaSnippetBand;
  change?: ChangeLike;
  nowMs: number;
  scrollSpeed: number;
  agent: AgentKind;
  presenceStyle: AgentPresenceStyle;
  displayPath: string;
  privacy: boolean;
  colors: CinemaResolvedColors;
  onOpenFile: (fp: string, line?: number) => void;
  onOpenDiff: (fp: string) => void;
}) {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const accent = file.hasSecurityError ? colors.danger : colors.primary;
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
      className="relative px-1 py-0 transition-colors"
      style={{
        backgroundColor: hovered ? colors.surface : 'transparent',
      }}
    >
      {hovered && (
        <div
          className="sticky top-0 z-30 mb-0.5 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] shadow-lg backdrop-blur-md"
          style={{
            backgroundColor: colors.surface,
            borderColor: accent,
            color: colors.secondary,
          }}
        >
          <span className="max-w-[180px] truncate font-bold" title={maskPath(file.filePath, privacy)}>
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
              style={{ borderColor: accent, color: accent }}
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
          prefixPath={displayPath}
          className="text-[11px] leading-[1.18]"
        />
      ) : (
      <div className="font-mono text-[11px] leading-[1.18]">
        {file.lines.map((ln, idx) => {
          const isDanger = ln.tone === 'danger' || ln.tone === 'remove';
          const isAdd = ln.tone === 'add';
          const lineColor = isDanger
            ? colors.danger
            : isAdd
              ? colors.secondary
              : idx % 2 === 0
                ? colors.primary
                : colors.secondary;
          const cleanCode = maskCodeSecrets(ln.text, privacy);
          return (
            <div
              key={`${file.tabId}_${ln.lineNum}`}
              className={`overflow-hidden text-ellipsis whitespace-nowrap ${
                isDanger ? 'font-bold' : 'font-medium'
              }`}
              style={{
                color: lineColor,
                opacity: isDanger ? 1 : idx % 3 === 0 ? 0.92 : 0.72,
                backgroundColor: isDanger ? colors.dangerBg : 'transparent',
                textShadow: isDanger
                  ? `0 0 10px ${colors.danger}`
                  : colors.isLight
                    ? 'none'
                    : `0 0 6px ${colors.glow}`,
              }}
            >
              <span className="opacity-70">{displayPath}</span>
              <span className="opacity-45">:{ln.lineNum} </span>
              <span>{cleanCode}</span>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}

/**
 * Cinema Mode — Path Flood:
 *   - Dense wall-to-wall real project file paths woven directly with real code lines
 *   - Zero gaps, zero borders, hover-pause action bar only
 *   - Subtle diagonal tilt by default (`hackerMode.pathFloodTilt`), toggleable straight
 *   - Continuous scroll coupled to `hackerMode.cinemaScrollSpeed`, pauses cleanly on hover
 */
export function PathFloodView({
  onOpenOverlay,
}: {
  onOpenOverlay: (target: CinemaOverlayTarget) => void;
}) {
  const settings = useAppStore((s) => s.settings);
  const tabs = useAppStore((s) => s.tabs);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const workspacePath = useAppStore((s) => s.workspacePath);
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
  const tilted = settings.hackerMode.pathFloodTilt ?? true;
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
  const colors = useMemo(
    () => resolveCinemaColors('path-flood', syncTheme, settings.theme),
    [syncTheme, settings.theme]
  );

  const activeMode = settings.hackerMode.cinemaActiveMode ?? 'pin-top';
  const allFiles = useMemo(
    () => buildAllStreamFiles(tabs, fileChanges, codeGuardFileIssues, 16, nowTick, 3500, activeOverrideIds),
    [tabs, fileChanges, codeGuardFileIssues, nowTick, activeOverrideIds]
  );
  const { pinned, flowing } = useMemo(
    () => partitionPriorityStreamFiles(allFiles, activeMode),
    [allFiles, activeMode]
  );

  const columnCount = stageW >= 1420 ? 3 : 2;
  const pinnedColumns = useMemo(
    () => partitionFilesIntoColumns(pinned, columnCount),
    [pinned, columnCount]
  );
  const flowingColumns = useMemo(
    () => partitionFilesIntoColumns(flowing, columnCount),
    [flowing, columnCount]
  );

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
      data-cinema-style="path-flood"
      data-cinema-tilt={tilted ? 'tilted' : 'flat'}
    >
      {/* Subtle CRT scanline sheen */}
      {!colors.isLight && (
        <div
          className="pointer-events-none absolute inset-0 z-20"
          style={{
            backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.18) 2px, rgba(0,0,0,0.18) 4px)`,
          }}
        />
      )}

      <div
        className="relative z-10 min-h-0 flex-1 w-full overflow-hidden transition-transform duration-300"
        style={{
          transform: tilted ? 'rotate(-4deg) scale(1.16)' : 'none',
          transformOrigin: 'center center',
        }}
      >
        {flowMode === 'horizontal-wall' ? (
          <div className="cinema-stream-wall flex h-full w-full flex-col overflow-hidden">
            {pinned.length > 0 && (
              <div className="flex shrink-0 flex-col">
                {pinned.map((file) => (
                  <PathFloodBlock
                    key={`pfwp_${file.tabId}`}
                    file={file}
                    change={fileChanges[file.filePath]}
                    nowMs={nowTick}
                    scrollSpeed={agentSpeed}
                    agent={activeAgent}
                    presenceStyle={presenceStyle}
                    displayPath={resolveRelativeDisplayPath(file.filePath, workspacePath, privacy)}
                    privacy={privacy}
                    colors={colors}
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
                    animationDuration: `${Math.max(1.8, Math.round((Math.max(26, flowing.length * 4) / scrollSpeed) * 10) / 10)}s`,
                  }}
                >
                  {[0, 1].map((dup) => (
                    <div key={`pfw_${dup}`} className="flex flex-col">
                      {flowing.map((file, idx) => (
                        <PathFloodBlock
                          key={`pfw_${dup}_${idx}_${file.tabId}`}
                          file={file}
                          change={fileChanges[file.filePath]}
                          nowMs={nowTick}
                          scrollSpeed={agentSpeed}
                          agent={activeAgent}
                          presenceStyle={presenceStyle}
                          displayPath={resolveRelativeDisplayPath(file.filePath, workspacePath, privacy)}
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
        ) : (
          <div
            className="grid h-full w-full overflow-hidden"
            style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columnCount }, (_, colIdx) => {
              const pFiles = pinnedColumns[colIdx] ?? [];
              const fFiles = flowingColumns[colIdx] ?? [];
              const baseSec = Math.max(22, fFiles.length * 6 + (colIdx % 2) * 5);
              const durationSec = Math.max(1.8, Math.round((baseSec / scrollSpeed) * 10) / 10);
              return (
                <div
                  key={`pfc_${colIdx}`}
                  className="cinema-stream-col relative flex h-full min-w-0 flex-col overflow-hidden"
                >
                  {pFiles.length > 0 && (
                    <div className="flex shrink-0 flex-col">
                      {pFiles.map((file) => (
                        <PathFloodBlock
                          key={`pfcp_${colIdx}_${file.tabId}`}
                          file={file}
                          change={fileChanges[file.filePath]}
                          nowMs={nowTick}
                          scrollSpeed={agentSpeed}
                          agent={activeAgent}
                          presenceStyle={presenceStyle}
                          displayPath={resolveRelativeDisplayPath(
                            file.filePath,
                            workspacePath,
                            privacy
                          )}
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
                          <div key={`pfcd_${colIdx}_${dup}`} className="flex flex-col">
                            {fFiles.map((file, idx) => (
                              <PathFloodBlock
                                key={`pfc_${colIdx}_${dup}_${idx}_${file.tabId}`}
                                file={file}
                                change={fileChanges[file.filePath]}
                                nowMs={nowTick}
                                scrollSpeed={agentSpeed}
                                agent={activeAgent}
                                presenceStyle={presenceStyle}
                                displayPath={resolveRelativeDisplayPath(
                                  file.filePath,
                                  workspacePath,
                                  privacy
                                )}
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
    </div>
  );
}
