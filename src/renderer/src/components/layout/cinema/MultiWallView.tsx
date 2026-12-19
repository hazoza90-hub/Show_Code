import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Code2,
  ExternalLink,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import type { AgentKind } from '../../../../../shared/types/events';
import type { AgentPresenceStyle } from '../../../../../shared/types/settings';
import { useAppStore } from '../../../store/useAppStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { maskCodeSecrets } from '../../../lib/privacyMask';
import {
  buildRealStreamLines,
  computeLiveHackerMetrics,
} from '../../../lib/hackerTelemetry';
import {
  buildAllStreamFiles,
  partitionPriorityStreamFiles,
} from '../../../lib/cinemaWorldMap';
import { buildRealActivityWaveform } from '../../../lib/cinemaStyles';
import { computeLiveCinemaSteps, computePlaybackTotalDurationMs } from '../../../lib/cinemaLivePlayback';
import { PIXEL_SKULL_ROWS } from '../OrbitalCyberWatermarks';
import { resolveCinemaColors } from './cinemaTheme';
import { CinemaLiveLines } from './CinemaLiveIndicator';
import type { CinemaOverlayTarget } from './CinemaFileOverlay';
import { useCinemaLiveClock } from './useCinemaLiveClock';

type MonitorId = 'left' | 'center' | 'right';

function PixelSkullMini({
  color,
  glow,
  large = false,
}: {
  color: string;
  glow: string;
  large?: boolean;
}) {
  return (
    <svg
      viewBox={`0 0 ${PIXEL_SKULL_ROWS[0]!.length} ${PIXEL_SKULL_ROWS.length}`}
      className={`${large ? 'h-32' : 'h-20'} w-auto select-none`}
      style={{ filter: `drop-shadow(0 0 10px ${glow})` }}
      aria-hidden="true"
    >
      {PIXEL_SKULL_ROWS.map((row, r) =>
        [...row].map((ch, c) =>
          ch === '#' ? (
            <rect
              key={`${r}_${c}`}
              x={c}
              y={r}
              width={0.9}
              height={0.9}
              fill={color}
              rx={0.1}
            />
          ) : null
        )
      )}
    </svg>
  );
}

/**
 * Cinema Mode — Multi-Wall:
 *   - 3 virtual hacker monitors side-by-side (100% real project data, zero fake stats)
 *   - Click ANYWHERE on ANY monitor body (not just the header!) to enlarge it fullscreen
 *   - Press `Esc` or click header restore button to return to all 3 monitors
 *   - Left Monitor pins active edit/security/read files at top before flowing lower files
 *   - Enlarged Center Monitor displays clickable Live Events & clickable Code Guard Issues!
 */
export function MultiWallView({
  onOpenOverlay,
}: {
  onOpenOverlay: (target: CinemaOverlayTarget) => void;
}) {
  const { t, language } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const tabs = useAppStore((s) => s.tabs);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const codeGuardReport = useAppStore((s) => s.codeGuardReport);
  const events = useAppStore((s) => s.events);
  const terminalLines = useAppStore((s) => s.terminalLines);

  const [focusedMonitor, setFocusedMonitor] = useState<MonitorId | null>(null);

  useEffect(() => {
    if (!focusedMonitor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusedMonitor(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusedMonitor]);

  const syncTheme = settings.hackerMode.cinemaSyncTheme ?? true;
  const perspective3d = settings.hackerMode.multiWallPerspective ?? true;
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
    () => resolveCinemaColors('multi-wall', syncTheme, settings.theme),
    [syncTheme, settings.theme]
  );

  const activeMode = settings.hackerMode.cinemaActiveMode ?? 'pin-top';
  const allFiles = useMemo(
    () => buildAllStreamFiles(tabs, fileChanges, codeGuardFileIssues, 12, nowTick, 3500, activeOverrideIds),
    [tabs, fileChanges, codeGuardFileIssues, nowTick, activeOverrideIds]
  );
  const { pinned, flowing } = useMemo(
    () => partitionPriorityStreamFiles(allFiles, activeMode),
    [allFiles, activeMode]
  );

  const activeTabsCount = useMemo(
    () => allFiles.filter((f) => f.isActiveNow).length,
    [allFiles]
  );

  const metrics = useMemo(
    () => computeLiveHackerMetrics(events, activeTabsCount, nowTick),
    [events, activeTabsCount, nowTick]
  );

  const streamLines = useMemo(() => buildRealStreamLines(events, 28), [events]);

  const eventFileById = useMemo(() => {
    const map = new Map<string, string>();
    for (const evt of events) {
      if ('filePath' in evt && typeof evt.filePath === 'string') {
        map.set(evt.id, evt.filePath);
      }
    }
    return map;
  }, [events]);

  const guardIssuesList = useMemo(() => {
    const list = Object.values(codeGuardFileIssues).flat();
    return list
      .sort((a, b) => {
        const score = (i: typeof a) =>
          (i.severity === 'error' && i.category === 'security' ? 300 : 0) +
          (i.severity === 'error' ? 200 : i.severity === 'warning' ? 100 : 0);
        return score(b) - score(a);
      })
      .slice(0, 40);
  }, [codeGuardFileIssues]);

  const waveform = useMemo(
    () => buildRealActivityWaveform(events.map((e) => e.timestamp), 24, 60_000, nowTick),
    [events, nowTick]
  );
  const maxWave = Math.max(1, ...waveform);

  const guardErrors =
    codeGuardReport?.counts.error ??
    guardIssuesList.filter((i) => i.severity === 'error').length;
  const guardWarnings =
    codeGuardReport?.counts.warning ??
    guardIssuesList.filter((i) => i.severity === 'warning').length;

  const openFile = (fp: string, line = 1) => {
    onOpenOverlay({ filePath: fp, mode: 'code', line });
  };

  const toggleFocus = (id: MonitorId) => {
    setFocusedMonitor((prev) => (prev === id ? null : id));
  };

  const monitorFrameStyle = (id: MonitorId): React.CSSProperties => {
    const isFocused = focusedMonitor === id;
    let transform = 'none';
    if (!focusedMonitor && perspective3d) {
      // Independent per-monitor perspective avoids Chromium preserve-3d Z hit-test swallowing on center
      if (id === 'left') transform = 'perspective(1200px) rotateY(10deg) scale(0.96)';
      else if (id === 'center') transform = 'scale(0.99)';
      else transform = 'perspective(1200px) rotateY(-10deg) scale(0.96)';
    }
    return {
      backgroundColor: colors.surface,
      borderColor: isFocused ? colors.primary : colors.border,
      boxShadow: `0 0 ${isFocused ? '28px' : '18px'} ${colors.glow}, inset 0 0 24px rgba(0,0,0,0.45)`,
      transform,
      transformOrigin: id === 'left' ? 'right center' : id === 'right' ? 'left center' : 'center',
      position: 'relative',
      zIndex: id === 'center' ? 20 : 10,
    };
  };

  const showMonitor = (id: MonitorId) => focusedMonitor === null || focusedMonitor === id;
  const scrollDuration = Math.max(2.2, Math.round((Math.max(26, flowing.length * 4) / scrollSpeed) * 10) / 10);
  const tickerDuration = Math.max(1.8, Math.round((20 / scrollSpeed) * 10) / 10);

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden p-3 select-none"
      style={{ backgroundColor: colors.bg }}
      data-cinema-style="multi-wall"
      data-cinema-perspective={perspective3d ? '3d' : 'flat'}
      data-focused-monitor={focusedMonitor ?? 'all'}
    >
      <div
        className={`relative z-10 grid min-h-0 flex-1 gap-3 ${
          focusedMonitor ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'
        }`}
      >
        {/* LEFT MONITOR: Dense mini real code matrix + active priority top zone */}
        {showMonitor('left') && (
          <section
            onClick={() => {
              if (!focusedMonitor) toggleFocus('left');
            }}
            data-monitor-id="left"
            className={`flex min-h-0 flex-col overflow-hidden rounded-xl border transition-all duration-300 ${
              focusedMonitor ? 'col-span-1' : 'cursor-pointer lg:col-span-4'
            }`}
            style={monitorFrameStyle('left')}
          >
            <header
              onClick={(e) => {
                e.stopPropagation();
                toggleFocus('left');
              }}
              className="flex shrink-0 cursor-pointer items-center justify-between border-b px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider"
              style={{ borderColor: colors.border, color: colors.primary }}
              title={focusedMonitor === 'left' ? t('cinemaMultiWallRestore') : t('cinemaMultiWallEnlarge')}
            >
              <span className="flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5" />
                <span>{t('cinemaMultiWallLeftTitle')}</span>
                <span className="opacity-65">({allFiles.length})</span>
              </span>
              <span className="flex items-center gap-1 opacity-80">
                {focusedMonitor === 'left' ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    <span>{t('cinemaMultiWallRestore')}</span>
                  </>
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
              </span>
            </header>

            <div className="cinema-stream-col relative flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden p-1.5">
              {pinned.length > 0 && (
                <div className="grid shrink-0 grid-cols-2 gap-1.5">
                  {pinned.map((file) => (
                    <div
                      key={`mwlp_${file.tabId}`}
                      dir="ltr"
                      onClick={(e) => {
                        if (focusedMonitor === 'left') {
                          e.stopPropagation();
                          openFile(file.filePath, file.lines[0]?.lineNum ?? 1);
                        }
                      }}
                      className="cursor-pointer overflow-hidden rounded border p-1 font-mono text-[9px] leading-[1.25] transition-colors hover:brightness-125"
                      style={{
                        borderColor: file.hasSecurityError ? colors.danger : colors.primary,
                        backgroundColor: colors.isLight ? 'rgba(0,0,0,0.03)' : 'rgba(0,0,0,0.35)',
                        color: file.hasSecurityError ? colors.danger : colors.primary,
                      }}
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-1 font-bold">
                        <span className="truncate">{file.fileName}</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" />
                      </div>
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
                              compact
                            />
                          );
                        }
                        return file.lines.slice(0, focusedMonitor === 'left' ? 8 : 5).map((ln) => (
                          <div
                            key={`p_${file.tabId}_${ln.lineNum}`}
                            className="truncate opacity-90"
                            style={{
                              color:
                                ln.tone === 'danger' || ln.tone === 'remove'
                                  ? colors.danger
                                  : colors.secondary,
                            }}
                          >
                            {maskCodeSecrets(ln.text, privacy)}
                          </div>
                        ));
                      })()}
                    </div>
                  ))}
                </div>
              )}
              {flowing.length > 0 && (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <div
                    className="cinema-stream-track grid grid-cols-2 gap-1.5"
                    style={{ animationDuration: `${scrollDuration}s` }}
                  >
                    {[0, 1].map((dup) => (
                      <div key={`mwl_${dup}`} className="col-span-2 grid grid-cols-2 gap-1.5">
                        {flowing.map((file, idx) => (
                          <div
                            key={`mwl_${dup}_${idx}_${file.tabId}`}
                            dir="ltr"
                            onClick={(e) => {
                              if (focusedMonitor === 'left') {
                                e.stopPropagation();
                                openFile(file.filePath, file.lines[0]?.lineNum ?? 1);
                              }
                            }}
                            className="cursor-pointer overflow-hidden rounded border p-1 font-mono text-[9px] leading-[1.25] transition-colors hover:brightness-125"
                            style={{
                              borderColor: file.hasSecurityError ? colors.danger : colors.border,
                              backgroundColor: colors.isLight ? 'rgba(0,0,0,0.03)' : 'rgba(0,0,0,0.35)',
                              color: file.hasSecurityError ? colors.danger : colors.primary,
                            }}
                          >
                            <div className="mb-0.5 flex items-center justify-between gap-1 font-bold">
                              <span className="truncate">{file.fileName}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-60" />
                            </div>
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
                                    compact
                                  />
                                );
                              }
                              return file.lines.slice(0, focusedMonitor === 'left' ? 8 : 5).map((ln) => (
                                <div
                                  key={`${file.tabId}_${ln.lineNum}`}
                                  className="truncate opacity-80"
                                  style={{
                                    color:
                                      ln.tone === 'danger' || ln.tone === 'remove'
                                        ? colors.danger
                                        : colors.secondary,
                                  }}
                                >
                                  {maskCodeSecrets(ln.text, privacy)}
                                </div>
                              ));
                            })()}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* CENTER MONITOR: Clickable anywhere! Enlarged view adds clickable Events + Code Guard Issues */}
        {showMonitor('center') && (
          <section
            onClick={() => {
              if (!focusedMonitor) toggleFocus('center');
            }}
            data-monitor-id="center"
            className={`flex min-h-0 flex-col overflow-hidden rounded-xl border transition-all duration-300 ${
              focusedMonitor ? 'col-span-1' : 'cursor-pointer lg:col-span-4'
            }`}
            style={monitorFrameStyle('center')}
          >
            <header
              onClick={(e) => {
                e.stopPropagation();
                toggleFocus('center');
              }}
              className="flex shrink-0 cursor-pointer items-center justify-between border-b px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider"
              style={{ borderColor: colors.border, color: colors.primary }}
              title={focusedMonitor === 'center' ? t('cinemaMultiWallRestore') : t('cinemaMultiWallEnlarge')}
            >
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5" />
                <span>{t('cinemaMultiWallCenterTitle')}</span>
              </span>
              <span className="flex items-center gap-1 opacity-80">
                {focusedMonitor === 'center' ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    <span>{t('cinemaMultiWallRestore')}</span>
                  </>
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
              </span>
            </header>

            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2.5">
              {/* Top mini active file strip */}
              <div className="flex shrink-0 flex-wrap items-center gap-1 overflow-hidden">
                {allFiles.slice(0, focusedMonitor === 'center' ? 10 : 4).map((f) => (
                  <button
                    key={f.tabId}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openFile(f.filePath, f.lines[0]?.lineNum ?? 1);
                    }}
                    className="truncate rounded border px-1.5 py-0.5 font-mono text-[9px] hover:brightness-125"
                    style={{
                      borderColor: f.hasSecurityError ? colors.danger : colors.border,
                      color: f.hasSecurityError ? colors.danger : colors.secondary,
                    }}
                  >
                    {f.fileName}
                  </button>
                ))}
              </div>

              {focusedMonitor === 'center' ? (
                <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
                  {/* Focused left summary column */}
                  <div className="flex min-h-0 flex-col gap-2.5 lg:col-span-5">
                    <div className="flex flex-col items-center justify-center rounded-lg border py-3" style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.28)' }}>
                      <PixelSkullMini
                        large
                        color={guardErrors > 0 ? colors.danger : colors.primary}
                        glow={guardErrors > 0 ? colors.danger : colors.glow}
                      />
                      <div
                        className="mt-2 rounded-full border px-3 py-0.5 font-mono text-[10px] font-bold tracking-widest"
                        style={{
                          borderColor: guardErrors > 0 ? colors.danger : colors.primary,
                          color: guardErrors > 0 ? colors.danger : colors.primary,
                        }}
                      >
                        {metrics.statusTag} · {metrics.linesPerSec.toFixed(1)} L/S
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
                      {[
                        { label: 'OPS/S', value: metrics.opsPerSec.toFixed(1), color: colors.secondary },
                        { label: 'FILES', value: String(allFiles.length), color: colors.primary },
                        { label: 'ERR', value: String(guardErrors), color: guardErrors > 0 ? colors.danger : colors.secondary },
                        { label: 'WARN', value: String(guardWarnings), color: guardWarnings > 0 ? colors.warning : colors.secondary },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="rounded border px-1.5 py-2"
                          style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.28)' }}
                        >
                          <div className="text-[9px] opacity-65" style={{ color: colors.secondary }}>
                            {stat.label}
                          </div>
                          <div className="text-sm font-bold tabular-nums" style={{ color: stat.color }}>
                            {stat.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div
                      className="flex h-24 shrink-0 items-end gap-0.5 rounded border px-2 py-2"
                      style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.32)' }}
                    >
                      {waveform.map((count, idx) => (
                        <div
                          key={idx}
                          className="flex-1 rounded-t-sm transition-all duration-300"
                          style={{
                            height: `${Math.max(8, Math.round((count / maxWave) * 100))}%`,
                            backgroundColor:
                              guardErrors > 0 && idx >= waveform.length - 4 ? colors.danger : colors.primary,
                            opacity: count === 0 ? 0.25 : 0.92,
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Focused right interactive lists: Live Events + Code Guard Issues */}
                  <div className="grid min-h-0 flex-1 grid-rows-2 gap-2.5 lg:col-span-7">
                    <div
                      className="flex min-h-0 flex-col overflow-hidden rounded-lg border"
                      style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.3)' }}
                    >
                      <div
                        className="flex shrink-0 items-center justify-between border-b px-2.5 py-1 font-mono text-[10px] font-bold"
                        style={{ borderColor: colors.border, color: colors.primary }}
                      >
                        <span>{t('cinemaMultiWallEventsTitle')}</span>
                        <span className="opacity-70">{streamLines.length}</span>
                      </div>
                      <div dir="ltr" className="min-h-0 flex-1 overflow-y-auto p-2 font-mono text-[10px]">
                        {streamLines.map((line) => {
                          const fp = eventFileById.get(line.id);
                          return (
                            <button
                              key={line.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (fp) openFile(fp, 1);
                              }}
                              className={`flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left ${
                                fp ? 'cursor-pointer hover:bg-white/10' : 'cursor-default'
                              }`}
                            >
                              <span style={{ color: colors.muted }}>[{line.hex}]</span>
                              <span className="font-bold" style={{ color: colors.primary }}>
                                {line.agent}
                              </span>
                              <span style={{ color: colors.secondary }}>{line.eventType}</span>
                              <span className="truncate opacity-80" style={{ color: colors.secondary }}>
                                {line.detail}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      className="flex min-h-0 flex-col overflow-hidden rounded-lg border"
                      style={{ borderColor: guardErrors > 0 ? colors.danger : colors.border, backgroundColor: 'rgba(0,0,0,0.3)' }}
                    >
                      <div
                        className="flex shrink-0 items-center justify-between border-b px-2.5 py-1 font-mono text-[10px] font-bold"
                        style={{
                          borderColor: guardErrors > 0 ? colors.danger : colors.border,
                          color: guardErrors > 0 ? colors.danger : colors.primary,
                        }}
                      >
                        <span className="flex items-center gap-1.5">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>{t('cinemaGuardIssuesTitle')}</span>
                        </span>
                        <span>{guardIssuesList.length}</span>
                      </div>
                      <div className="min-h-0 flex-1 overflow-y-auto p-2 font-mono text-[10px]">
                        {guardIssuesList.length === 0 ? (
                          <div className="py-4 text-center opacity-70" style={{ color: colors.secondary }}>
                            {t('cinemaNoGuardIssues')}
                          </div>
                        ) : (
                          guardIssuesList.map((iss) => {
                            const issColor =
                              iss.severity === 'error'
                                ? colors.danger
                                : iss.severity === 'warning'
                                  ? colors.warning
                                  : colors.secondary;
                            return (
                              <button
                                key={iss.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openFile(iss.filePath, iss.line || 1);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-start hover:bg-white/10"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold" style={{ color: issColor }}>
                                    {language === 'ar' ? iss.titleAr : iss.titleEn}
                                  </div>
                                  <div dir="ltr" className="truncate text-[9px] opacity-75" style={{ color: colors.secondary }}>
                                    {iss.relativePath}:{iss.line}
                                  </div>
                                </div>
                                <ExternalLink className="h-3 w-3 shrink-0 opacity-70" style={{ color: issColor }} />
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Compact center overview */}
                  <div className="flex shrink-0 flex-col items-center justify-center py-1">
                    <PixelSkullMini
                      color={guardErrors > 0 ? colors.danger : colors.primary}
                      glow={guardErrors > 0 ? colors.danger : colors.glow}
                    />
                    <div
                      className="mt-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold tracking-widest"
                      style={{
                        borderColor: guardErrors > 0 ? colors.danger : colors.primary,
                        color: guardErrors > 0 ? colors.danger : colors.primary,
                      }}
                    >
                      {metrics.statusTag} · {metrics.linesPerSec.toFixed(1)} L/S
                    </div>
                  </div>

                  <div className="grid shrink-0 grid-cols-4 gap-1.5 text-center font-mono">
                    {[
                      { label: 'OPS/S', value: metrics.opsPerSec.toFixed(1), color: colors.secondary },
                      { label: 'FILES', value: String(allFiles.length), color: colors.primary },
                      { label: 'ERR', value: String(guardErrors), color: guardErrors > 0 ? colors.danger : colors.secondary },
                      { label: 'WARN', value: String(guardWarnings), color: guardWarnings > 0 ? colors.warning : colors.secondary },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded border px-1 py-1"
                        style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.28)' }}
                      >
                        <div className="text-[8px] opacity-65" style={{ color: colors.secondary }}>
                          {stat.label}
                        </div>
                        <div className="text-[11px] font-bold tabular-nums" style={{ color: stat.color }}>
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div
                    className="flex h-12 shrink-0 items-end gap-0.5 rounded border px-1.5 py-1"
                    style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.32)' }}
                  >
                    {waveform.map((count, idx) => (
                      <div
                        key={idx}
                        className="flex-1 rounded-t-sm transition-all duration-300"
                        style={{
                          height: `${Math.max(8, Math.round((count / maxWave) * 100))}%`,
                          backgroundColor: guardErrors > 0 && idx >= waveform.length - 4 ? colors.danger : colors.primary,
                          opacity: count === 0 ? 0.25 : 0.9,
                        }}
                      />
                    ))}
                  </div>

                  <div
                    dir="ltr"
                    className="cinema-stream-col relative min-h-0 flex-1 overflow-hidden rounded border p-1.5 font-mono text-[9px]"
                    style={{ borderColor: colors.border, backgroundColor: 'rgba(0,0,0,0.3)' }}
                  >
                    <div
                      className="cinema-stream-track flex flex-col gap-0.5"
                      style={{ animationDuration: `${tickerDuration}s` }}
                    >
                      {[0, 1].map((dup) => (
                        <div key={`mwc_${dup}`} className="flex flex-col gap-0.5">
                          {streamLines.map((line) => (
                            <div key={`mwc_${dup}_${line.id}`} className="truncate">
                              <span style={{ color: colors.muted }}>[{line.hex}] </span>
                              <span className="font-bold" style={{ color: colors.primary }}>
                                {line.agent}
                              </span>
                              <span style={{ color: colors.secondary }}> {line.eventType} </span>
                              <span className="opacity-75" style={{ color: colors.secondary }}>
                                {line.detail}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* RIGHT MONITOR: Clickable anywhere! Real Live Terminal Stream */}
        {showMonitor('right') && (
          <section
            onClick={() => {
              if (!focusedMonitor) toggleFocus('right');
            }}
            data-monitor-id="right"
            className={`flex min-h-0 flex-col overflow-hidden rounded-xl border transition-all duration-300 ${
              focusedMonitor ? 'col-span-1' : 'cursor-pointer lg:col-span-4'
            }`}
            style={monitorFrameStyle('right')}
          >
            <header
              onClick={(e) => {
                e.stopPropagation();
                toggleFocus('right');
              }}
              className="flex shrink-0 cursor-pointer items-center justify-between border-b px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider"
              style={{ borderColor: colors.border, color: colors.primary }}
              title={focusedMonitor === 'right' ? t('cinemaMultiWallRestore') : t('cinemaMultiWallEnlarge')}
            >
              <span className="flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" />
                <span>{t('cinemaMultiWallRightTitle')}</span>
                <span className="opacity-65">({terminalLines.length})</span>
              </span>
              <span className="flex items-center gap-1 opacity-80">
                {focusedMonitor === 'right' ? (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    <span>{t('cinemaMultiWallRestore')}</span>
                  </>
                ) : (
                  <Maximize2 className="h-3 w-3" />
                )}
              </span>
            </header>

            <div
              dir="ltr"
              className="min-h-0 flex-1 overflow-y-auto p-2 font-mono text-[10px] leading-[1.4]"
              style={{ backgroundColor: colors.isLight ? 'rgba(0,0,0,0.03)' : 'rgba(0,0,0,0.35)' }}
            >
              {terminalLines.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center opacity-70" style={{ color: colors.secondary }}>
                  {t('cinemaMultiWallNoTerminal')}
                </div>
              ) : (
                terminalLines.slice(-160).map((line) => (
                  <div
                    key={line.id}
                    className={`break-all whitespace-pre-wrap ${
                      line.stream === 'cmd' ? 'mt-1 font-bold' : ''
                    }`}
                    style={{
                      color:
                        line.stream === 'stderr'
                          ? colors.danger
                          : line.stream === 'cmd'
                            ? colors.secondary
                            : colors.primary,
                    }}
                  >
                    {maskCodeSecrets(line.text, privacy)}
                  </div>
                ))
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
