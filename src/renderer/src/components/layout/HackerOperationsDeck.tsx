import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FolderTree, TerminalSquare, Activity } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { THEMES } from '../../styles/themes';
import {
  buildHackerDirectoryItems,
  buildHackerProcessRows,
  buildRealStreamLines,
  computeLiveHackerMetrics,
  computeSessionTotals,
  getHackerIntensityPreset,
  pushSparklineSample,
  type HackerStatusTag,
} from '../../lib/hackerTelemetry';

function getStatusAccent(tag: HackerStatusTag): string {
  switch (tag) {
    case 'ALERT':
      return '#EF4444';
    case 'WRITE':
      return 'var(--edit-add)';
    case 'EXEC':
      return '#F59E0B';
    case 'READ':
      return 'var(--read-glow)';
    case 'IDLE':
    default:
      return 'var(--accent)';
  }
}

function getStatusLabel(
  tag: HackerStatusTag,
  t: (k: keyof typeof import('../../i18n/translations').translations.en) => string
): string {
  switch (tag) {
    case 'ALERT':
      return t('hackerStatusAlert');
    case 'WRITE':
      return t('hackerStatusWrite');
    case 'EXEC':
      return t('hackerStatusExec');
    case 'READ':
      return t('hackerStatusRead');
    case 'IDLE':
    default:
      return t('hackerStatusIdle');
  }
}

const SteppedMatrixSparkline = memo(function SteppedMatrixSparkline({
  samples,
  maxBars,
  peakValue,
}: {
  samples: number[];
  maxBars: number;
  peakValue: number;
}) {
  const padded = useMemo(() => {
    const out = samples.slice(-maxBars);
    if (out.length < maxBars) {
      return [...new Array<number>(maxBars - out.length).fill(0), ...out];
    }
    return out;
  }, [samples, maxBars]);

  const ceiling = Math.max(4, peakValue, ...padded);

  return (
    <div
      dir="ltr"
      aria-hidden="true"
      className="hacker-sparkline-grid flex h-9 items-end gap-[2px] border px-1.5 py-1"
      style={{
        borderColor: 'var(--border)',
        backgroundColor: 'rgba(0, 0, 0, 0.35)',
        minWidth: `${maxBars * 5 + 12}px`,
      }}
    >
      {padded.map((val, idx) => {
        const blocks = val <= 0 ? 0 : Math.max(1, Math.min(6, Math.ceil((val / ceiling) * 6)));
        return (
          <div key={idx} className="flex h-full w-[3px] flex-col justify-end gap-[1px]">
            {Array.from({ length: blocks }).map((_, bIdx) => (
              <span
                key={bIdx}
                className="block h-[3px] w-full"
                style={{
                  backgroundColor:
                    bIdx === blocks - 1 ? 'var(--text-primary)' : 'var(--accent)',
                  opacity: bIdx === blocks - 1 ? 0.95 : 0.72,
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
});

export function HackerTransferHud() {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const events = useAppStore((s) => s.events);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const touchedFilesCount = useAppStore((s) => Object.keys(s.touchedFilesSet).length);
  const activeTabsCount = useAppStore((s) =>
    s.tabs.reduce((count, tab) => count + (tab.animationQueue.length > 0 ? 1 : 0), 0)
  );
  const securityErrorCount = useAppStore((s) => (s.codeGuardLiveAlert?.isSecurityError ? 1 : 0));
  const hackerDeckOpen = useAppStore((s) => s.hackerDeckOpen);
  const toggleHackerDeckOpen = useAppStore((s) => s.toggleHackerDeckOpen);

  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);
  const intensity = settings.hackerMode.intensity ?? 'medium';
  const preset = getHackerIntensityPreset(intensity);
  const isVisible = isHackerVisualActive && preset.showTopHud;

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [sparkline, setSparkline] = useState<number[]>([]);
  const [peakLines, setPeakLines] = useState(0);
  const [peakOps, setPeakOps] = useState(0);
  const lastWorkspaceRef = useRef<string | null>(workspacePath);

  useEffect(() => {
    if (!isVisible) return;
    setNowTick(Date.now());
    const id = setInterval(() => {
      setNowTick(Date.now());
    }, 500);
    return () => clearInterval(id);
  }, [isVisible]);

  useEffect(() => {
    if (lastWorkspaceRef.current !== workspacePath || events.length === 0) {
      lastWorkspaceRef.current = workspacePath;
      setPeakLines(0);
      setPeakOps(0);
      setSparkline([]);
    }
  }, [workspacePath, events.length]);

  const metrics = useMemo(() => {
    if (!isVisible) return null;
    return computeLiveHackerMetrics(events, activeTabsCount, securityErrorCount, nowTick);
  }, [isVisible, events, activeTabsCount, securityErrorCount, nowTick]);

  const totals = useMemo(() => {
    if (!isVisible) return null;
    return computeSessionTotals(events, touchedFilesCount);
  }, [isVisible, events, touchedFilesCount]);

  useEffect(() => {
    if (!isVisible || !metrics) return;
    setPeakLines((prev) => (metrics.linesPerSec > prev ? metrics.linesPerSec : prev));
    setPeakOps((prev) => (metrics.opsPerSec > prev ? metrics.opsPerSec : prev));
    const speedSignal = Number((metrics.linesPerSec + metrics.opsPerSec * 2).toFixed(2));
    setSparkline((prev) => pushSparklineSample(prev, speedSignal, preset.sparklineBars));
  }, [isVisible, nowTick, metrics, preset.sparklineBars]);

  if (!isVisible || !metrics || !totals) {
    return null;
  }

  const statusColor = getStatusAccent(metrics.statusTag);

  return (
    <div
      className="hacker-panel-frame relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 font-mono text-[11px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: metrics.statusTag === 'ALERT' ? 'rgba(239,68,68,0.65)' : 'var(--border)',
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className="inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-bold tracking-wider"
          style={{
            backgroundColor:
              metrics.statusTag === 'ALERT' ? 'rgba(239,68,68,0.18)' : 'var(--bg-elevated)',
            borderColor: statusColor,
            color: statusColor,
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full live-dot-pulse"
            style={{ backgroundColor: statusColor }}
          />
          {getStatusLabel(metrics.statusTag, t)}
        </span>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {t('hackerHudLinesPerSec')}:
          </span>
          <strong style={{ color: 'var(--accent)' }}>{metrics.linesPerSec.toFixed(1)}</strong>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {t('hackerHudOpsPerSec')}:
          </span>
          <strong style={{ color: 'var(--text-primary)' }}>{metrics.opsPerSec.toFixed(1)}</strong>
        </div>

        <div className="hidden sm:flex items-center gap-1.5">
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {t('hackerHudPeak')}:
          </span>
          <strong style={{ color: 'var(--read-glow)' }}>
            {peakLines.toFixed(1)} / {peakOps.toFixed(1)}
          </strong>
        </div>

        {!preset.compactHud && (
          <div className="hidden md:flex items-center gap-2 border-s ps-3" style={{ borderColor: 'var(--border)' }}>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {t('hackerHudTotal')}:
            </span>
            <span style={{ color: 'var(--edit-add)' }}>+{totals.totalLinesAdded}</span>
            <span style={{ color: 'var(--edit-remove)' }}>-{totals.totalLinesRemoved}</span>
            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              · {totals.totalOps} {t('hackerHudOps')}
            </span>
            <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              · {totals.totalFiles} {t('hackerHudFiles')}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        {preset.showSparkline && (
          <>
            <span
              className="hidden lg:inline text-[9px] font-bold uppercase tracking-widest"
              style={{ color: 'var(--accent)' }}
            >
              {t('hackerPanelTransfer')}
            </span>
            <SteppedMatrixSparkline
              samples={sparkline}
              maxBars={preset.sparklineBars}
              peakValue={Math.max(peakLines + peakOps * 2, 4)}
            />
          </>
        )}
        {preset.showOpsDeck && (
          <button
            type="button"
            onClick={toggleHackerDeckOpen}
            className="inline-flex shrink-0 items-center gap-1 border px-2 py-1 text-[10px] font-semibold transition-colors hover:brightness-110"
            style={{
              backgroundColor: hackerDeckOpen ? 'var(--accent)' : 'var(--bg-elevated)',
              borderColor: hackerDeckOpen ? 'var(--accent)' : 'var(--border)',
              color: hackerDeckOpen ? '#041109' : 'var(--text-primary)',
            }}
            title={t('hackerDeckTitle')}
          >
            {hackerDeckOpen ? (
              <ChevronUp className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronDown className="h-3 w-3 shrink-0" />
            )}
            <span>{hackerDeckOpen ? t('hackerDeckCollapse') : t('hackerDeckExpand')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function HackerOpsDeck() {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const events = useAppStore((s) => s.events);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const terminalLines = useAppStore((s) => s.terminalLines);
  const touchedFilesSet = useAppStore((s) => s.touchedFilesSet);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const hackerDeckOpen = useAppStore((s) => s.hackerDeckOpen);

  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);
  const intensity = settings.hackerMode.intensity ?? 'medium';
  const rainMode = settings.hackerMode.rainMode ?? 'side-panel';
  const preset = getHackerIntensityPreset(intensity);
  const showCompiler = preset.showCompilerStream && rainMode === 'side-panel';

  const activeFilePath = useMemo(() => {
    const active = tabs.find((tab) => tab.id === activeTabId);
    return active?.filePath ?? null;
  }, [tabs, activeTabId]);

  const directoryItems = useMemo(() => {
    if (!isHackerVisualActive || !preset.showOpsDeck) return [];
    return buildHackerDirectoryItems(Object.keys(touchedFilesSet), activeFilePath, 8);
  }, [isHackerVisualActive, preset.showOpsDeck, touchedFilesSet, activeFilePath]);

  const processRows = useMemo(() => {
    if (!isHackerVisualActive || !preset.showOpsDeck) return [];
    return buildHackerProcessRows(tabs, terminalLines, 6);
  }, [isHackerVisualActive, preset.showOpsDeck, tabs, terminalLines]);

  const streamLines = useMemo(() => {
    if (!isHackerVisualActive || !showCompiler) return [];
    return buildRealStreamLines(events, 12);
  }, [isHackerVisualActive, showCompiler, events]);

  if (!isHackerVisualActive || !preset.showOpsDeck || !hackerDeckOpen) {
    return null;
  }

  return (
    <div
      className="relative z-10 shrink-0 border-b px-2.5 py-1.5 font-mono"
      style={{
        backgroundColor: 'var(--bg-app)',
        borderColor: 'var(--border)',
      }}
    >
      <div
        className={`grid grid-cols-1 gap-2 ${
          showCompiler ? 'md:grid-cols-3' : 'md:grid-cols-2'
        }`}
      >
          {/* Directory Panel (100% real touched session files) */}
          <div
            className="hacker-panel-frame flex h-[116px] flex-col overflow-hidden border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div
              className="flex shrink-0 items-center justify-between px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
              style={{ backgroundColor: 'var(--accent)', color: '#041109' }}
            >
              <span className="flex items-center gap-1">
                <FolderTree className="h-3 w-3" />
                {t('hackerPanelDirectory')}
              </span>
              <span>{directoryItems.length}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5 text-[10px]">
              {directoryItems.length === 0 ? (
                <div className="opacity-60" style={{ color: 'var(--text-muted)' }}>
                  —
                </div>
              ) : (
                directoryItems.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => void openFileFromDisk(item.path)}
                    className="flex w-full items-center justify-between gap-2 px-1 py-0.5 text-start hover:bg-white/[0.06]"
                    style={{
                      backgroundColor: item.isActive ? 'var(--bg-elevated)' : 'transparent',
                      color: item.isActive ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                    title={item.path}
                  >
                    <span className="truncate">{item.name}</span>
                    {item.folder && (
                      <span className="shrink-0 text-[9px] opacity-60" style={{ color: 'var(--text-muted)' }}>
                        {item.folder}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Processes / Scripts Panel (100% real tabs & terminal commands) */}
          <div
            className="hacker-panel-frame flex h-[116px] flex-col overflow-hidden border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
          >
            <div
              className="flex shrink-0 items-center justify-between px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
              style={{ backgroundColor: 'var(--accent)', color: '#041109' }}
            >
              <span className="flex items-center gap-1">
                <Activity className="h-3 w-3" />
                {t('hackerPanelProcesses')}
              </span>
              <span>{processRows.length}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5 text-[10px]">
              {processRows.length === 0 ? (
                <div className="opacity-60" style={{ color: 'var(--text-muted)' }}>
                  —
                </div>
              ) : (
                processRows.map((row) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto_44px] items-center gap-1.5 border-b py-0.5 last:border-b-0"
                    style={{ borderColor: 'rgba(255,255,255,0.06)' }}
                  >
                    <span className="truncate" style={{ color: 'var(--text-primary)' }} title={row.label}>
                      {row.label}
                    </span>
                    <span
                      className="shrink-0 text-[9px] font-semibold"
                      style={{
                        color:
                          row.kind === 'EDIT'
                            ? 'var(--edit-add)'
                            : row.kind === 'EXEC'
                              ? '#F59E0B'
                              : 'var(--read-glow)',
                      }}
                    >
                      {row.kind === 'EDIT' && (row.added > 0 || row.removed > 0)
                        ? `+${row.added}/-${row.removed}`
                        : row.kind}
                    </span>
                    <div
                      className="h-2 overflow-hidden border"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'rgba(0,0,0,0.4)' }}
                    >
                      <div
                        className={`h-full ${row.status === 'ACTIVE' ? 'hacker-bar-active' : ''}`}
                        style={{
                          width: row.progressPct !== null ? `${row.progressPct}%` : '62%',
                          backgroundColor:
                            row.status === 'ACTIVE' ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Compiler / Real Event Stream Panel (only when rainMode === 'side-panel') */}
          {showCompiler && (
            <div
              className="hacker-panel-frame flex h-[116px] flex-col overflow-hidden border"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
            >
              <div
                className="flex shrink-0 items-center justify-between px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                style={{ backgroundColor: 'var(--accent)', color: '#041109' }}
              >
                <span className="flex items-center gap-1">
                  <TerminalSquare className="h-3 w-3" />
                  {t('hackerPanelStream')}
                </span>
                <span>{events.length}</span>
              </div>
              <div dir="ltr" className="min-h-0 flex-1 overflow-y-auto p-1.5 text-[9.5px] leading-snug">
                {streamLines.map((line) => (
                  <div key={line.id} className="flex items-center gap-1.5 truncate">
                    <span style={{ color: 'var(--text-muted)' }}>[{line.hex}]</span>
                    <span className="shrink-0 font-bold" style={{ color: 'var(--accent)' }}>
                      {line.agent}
                    </span>
                    <span className="shrink-0 opacity-80" style={{ color: 'var(--read-glow)' }}>
                      {line.eventType}
                    </span>
                    <span className="truncate opacity-85" style={{ color: 'var(--text-secondary)' }}>
                      {line.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
    </div>
  );
}
