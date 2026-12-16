import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FileCode2,
  FilePlus2,
  FolderGit2,
  FolderSearch,
  GitCompare,
  ScanSearch,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { ShowCodeEvent } from '../../../../shared/types/events';
import type { FileXrayAnalysis } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import { buildUnifiedDiffRows, type UnifiedDiffRow } from '../../lib/unifiedDiff';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { CodeXrayCard } from '../editor/CodeXrayCard';

interface EventDetailModalProps {
  event: ShowCodeEvent | null;
  onClose: () => void;
}

function buildCompactHunkRows(oldText: string, newText: string): UnifiedDiffRow[] {
  const all = buildUnifiedDiffRows(oldText, newText);
  const changedIndices: number[] = [];
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].kind !== 'context') changedIndices.push(i);
  }
  if (changedIndices.length === 0) return all.slice(0, 80);

  const keep = new Set<number>();
  for (const idx of changedIndices) {
    for (let k = Math.max(0, idx - 3); k <= Math.min(all.length - 1, idx + 3); k += 1) {
      keep.add(k);
    }
  }
  return all.filter((_, i) => keep.has(i));
}

function getHeaderIcon(type: ShowCodeEvent['type']) {
  switch (type) {
    case 'file:open':
    case 'file:read':
      return Eye;
    case 'file:edit:start':
    case 'file:edit:apply':
      return FileCode2;
    case 'file:create':
      return FilePlus2;
    case 'file:delete':
      return Trash2;
    case 'terminal:run':
    case 'terminal:output':
      return Terminal;
    case 'agent:search':
      return Search;
    case 'workspace:detected':
    case 'workspace:external-read':
      return FolderSearch;
    default:
      return Sparkles;
  }
}

export function EventDetailModal({ event, onClose }: EventDetailModalProps) {
  const { t, isRtl } = useTranslation();
  const privacyMasking = useAppStore((s) => s.settings.studio.privacyMasking);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const xrayEnabled = useAppStore((s) => s.xrayEnabled);
  const xrayHoverEnabled = useAppStore((s) => s.settings.xrayHoverEnabled);
  const displayMode = useAppStore((s) => s.settings.displayMode);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const tabs = useAppStore((s) => s.tabs);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const openFileWithReadRange = useAppStore((s) => s.openFileWithReadRange);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);
  const openProjectGraph = useAppStore((s) => s.openProjectGraph);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const [copied, setCopied] = useState(false);
  const [diskContent, setDiskContent] = useState<string | null>(null);
  const [modalInspectedLine, setModalInspectedLine] = useState<number | null>(null);
  const [modalXrayAnalysis, setModalXrayAnalysis] = useState<FileXrayAnalysis | null>(null);
  const [modalXrayLoading, setModalXrayLoading] = useState(false);

  const eventFilePath = event && 'filePath' in event ? event.filePath : undefined;

  useEffect(() => {
    setModalInspectedLine(null);
    setModalXrayAnalysis(null);
    setDiskContent(null);
  }, [event?.id]);

  // Load full file from disk when needed so read-range context and Code X-Ray have full source lines
  useEffect(() => {
    if (!eventFilePath || !window.showcode?.readFileForView) return;
    const existingTab = tabs.find((tb) => tb.filePath === eventFilePath);
    if (existingTab?.content) return;
    let cancelled = false;
    void window.showcode
      .readFileForView(eventFilePath)
      .then((res) => {
        if (!cancelled && res?.content) {
          setDiskContent(res.content);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventFilePath, tabs]);

  const resolvedSourceForXray = (() => {
    if (!event || !eventFilePath) return '';
    if (event.type === 'file:edit:apply') return event.newContent;
    if (event.type === 'file:create') return event.content;
    const tabContent = tabs.find((tb) => tb.filePath === eventFilePath)?.content;
    if (tabContent) return tabContent;
    if (diskContent) return diskContent;
    if ('content' in event && typeof event.content === 'string') return event.content;
    return '';
  })();

  useEffect(() => {
    if (
      modalInspectedLine === null ||
      !eventFilePath ||
      !resolvedSourceForXray ||
      !window.showcode?.inspectFileXray
    ) {
      return;
    }
    let cancelled = false;
    setModalXrayLoading(true);
    void window.showcode
      .inspectFileXray(workspacePath, eventFilePath, resolvedSourceForXray)
      .then((res) => {
        if (!cancelled && res) {
          setModalXrayAnalysis(res);
          setModalXrayLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setModalXrayLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [modalInspectedLine, eventFilePath, resolvedSourceForXray, workspacePath]);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  if (!event) return null;

  const Icon = getHeaderIcon(event.type);
  const timeStr = new Date(event.timestamp).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const filePath = eventFilePath;
  const maskedFilePath = filePath ? maskPath(filePath, privacyMasking) : null;
  const hasTabOpen = filePath ? tabs.some((tab) => tab.filePath === filePath) : false;
  const hasChange = filePath ? Boolean(fileChanges[filePath]) : false;

  const readRangeStart =
    event.type === 'file:read'
      ? event.lineStart
      : event.type === 'file:open'
        ? event.lineRange?.start
        : undefined;
  const readRangeEnd =
    event.type === 'file:read'
      ? event.lineEnd
      : event.type === 'file:open'
        ? event.lineRange?.end
        : undefined;
  const defaultFocusLine =
    modalInspectedLine ?? readRangeStart ?? 1;

  const isCodeFileEvent =
    Boolean(filePath) &&
    (event.type === 'file:read' ||
      event.type === 'file:open' ||
      event.type === 'file:edit:apply' ||
      event.type === 'file:create');

  const handleOpenFile = () => {
    if (!filePath) return;
    if (readRangeStart !== undefined && readRangeEnd !== undefined) {
      void openFileWithReadRange(filePath, readRangeStart, readRangeEnd, false);
    } else if (hasTabOpen) {
      if (displayMode === 'terminal-grid') {
        void updateSettings({ displayMode: 'review' });
      }
      setActiveTab(filePath, true);
    } else {
      if (displayMode === 'terminal-grid') {
        void updateSettings({ displayMode: 'review' });
      }
      void openFileFromDisk(filePath);
    }
    onClose();
  };

  const handleOpenAndXrayInEditor = () => {
    if (!filePath) return;
    if (readRangeStart !== undefined && readRangeEnd !== undefined) {
      void openFileWithReadRange(filePath, readRangeStart, readRangeEnd, true);
    } else {
      if (displayMode === 'terminal-grid') {
        void updateSettings({ displayMode: 'review' });
      }
      useAppStore.getState().setXrayEnabled(true);
      void jumpToFileLine(filePath, defaultFocusLine);
    }
    onClose();
  };

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const showEmbeddedXray = isCodeFileEvent && modalInspectedLine !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[86vh] w-full flex-col overflow-hidden rounded-2xl border shadow-2xl transition-all ${
          showEmbeddedXray ? 'max-w-6xl' : 'max-w-3xl'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--accent)',
          boxShadow: '0 18px 50px rgba(0, 0, 0, 0.55), 0 0 24px var(--accent-glow)',
        }}
      >
        {/* Modal Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent)',
              }}
            >
              <Icon className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {t('eventDetailTitle')}
                </span>
                <span
                  dir="ltr"
                  className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    color: 'var(--accent)',
                  }}
                >
                  {event.type}
                </span>
              </div>
              <div
                className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <AgentLogo agent={event.agent} className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {getAgentDisplayName(event.agent)}
                </span>
                <span>·</span>
                <span dir="ltr" className="font-mono">
                  {timeStr}
                </span>
                {event.type === 'agent:status' && event.model && (
                  <>
                    <span>·</span>
                    <span dir="ltr" className="font-mono" style={{ color: 'var(--accent)' }}>
                      {event.model}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap shrink-0 items-center gap-1.5">
            {isCodeFileEvent && resolvedSourceForXray && (
              <button
                type="button"
                onClick={() =>
                  setModalInspectedLine((prev) =>
                    prev === null ? readRangeStart ?? 1 : null
                  )
                }
                className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: showEmbeddedXray ? 'var(--accent)' : 'var(--bg-surface)',
                  borderColor: showEmbeddedXray ? 'var(--accent)' : 'var(--border)',
                  color: showEmbeddedXray ? '#ffffff' : 'var(--text-primary)',
                }}
              >
                <ScanSearch
                  className="h-3.5 w-3.5"
                  style={{ color: showEmbeddedXray ? '#ffffff' : 'var(--accent)' }}
                />
                <span>{t('eventXrayBtn')}</span>
              </button>
            )}
            {filePath && (
              <button
                type="button"
                onClick={handleOpenFile}
                className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <FileCode2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{t('eventDetailOpenFileBtn')}</span>
              </button>
            )}
            {isCodeFileEvent && (
              <button
                type="button"
                onClick={handleOpenAndXrayInEditor}
                className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--read-glow)',
                }}
              >
                <ScanSearch className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('eventOpenWithXrayBtn')}</span>
              </button>
            )}
            {filePath && hasChange && event.type === 'file:edit:apply' && (
              <button
                type="button"
                onClick={() => {
                  openChangeInDiff(filePath);
                  onClose();
                }}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <GitCompare className="h-3.5 w-3.5" />
                <span>{t('eventDetailOpenDiffBtn')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border p-1.5 opacity-75 transition-opacity hover:opacity-100"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
              aria-label={t('settingsClose')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* File Path Subheader */}
        {maskedFilePath && (
          <div
            dir="ltr"
            className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 font-mono text-xs"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="truncate">{maskedFilePath}</span>
            <button
              type="button"
              onClick={() => copyText(maskedFilePath)}
              className="shrink-0 opacity-75 hover:opacity-100"
              title={t('actionCopyPath')}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--edit-add)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        )}

        {/* Modal Body (+ Optional Side-by-Side Embedded Code X-Ray Card) */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 lg:flex-row">
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            {isCodeFileEvent && resolvedSourceForXray && !showEmbeddedXray && (
              <div
                className="mb-2 flex items-center gap-1.5 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <ScanSearch className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{t('eventClickLineToXray')}</span>
              </div>
            )}
            {event.type === 'file:edit:apply' ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span style={{ color: 'var(--edit-add)' }}>+{event.linesAdded}</span>
                  <span style={{ color: 'var(--edit-remove)' }}>-{event.linesRemoved}</span>
                </div>
                {(() => {
                  const oldMasked = maskCodeSecrets(event.oldContent, privacyMasking);
                  const newMasked = maskCodeSecrets(event.newContent, privacyMasking);
                  const rows = buildCompactHunkRows(oldMasked, newMasked);
                  if (rows.length === 0) {
                    return (
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t('eventDetailNoChanges')}
                      </div>
                    );
                  }
                  return (
                    <div
                      dir="ltr"
                      className="overflow-x-auto rounded-xl border font-mono text-xs leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      {rows.map((row, idx) => {
                        const targetLine = row.newLineNum ?? row.oldLineNum ?? 1;
                        const isInspected = modalInspectedLine === targetLine;
                        const bg = isInspected
                          ? 'rgba(99, 102, 241, 0.22)'
                          : row.kind === 'removed'
                            ? 'rgba(239, 68, 68, 0.16)'
                            : row.kind === 'added'
                              ? 'rgba(16, 185, 129, 0.14)'
                              : 'transparent';
                        const fg =
                          row.kind === 'removed'
                            ? 'var(--edit-remove)'
                            : row.kind === 'added'
                              ? 'var(--edit-add)'
                              : 'var(--text-primary)';
                        const prefix =
                          row.kind === 'removed' ? '-' : row.kind === 'added' ? '+' : ' ';
                        return (
                          <div
                            key={idx}
                            onClick={() => setModalInspectedLine(targetLine)}
                            className="flex cursor-pointer items-start px-2.5 py-0.5 hover:bg-white/[0.04]"
                            style={{ backgroundColor: bg }}
                          >
                            <span
                              className="w-8 shrink-0 select-none text-right text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {row.oldLineNum ?? ''}
                            </span>
                            <span
                              className="me-2 w-8 shrink-0 select-none text-right text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {row.newLineNum ?? ''}
                            </span>
                            <span className="me-2 select-none font-bold" style={{ color: fg }}>
                              {prefix}
                            </span>
                            <span
                              className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                              style={{ color: fg }}
                            >
                              {row.text}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            ) : event.type === 'file:create' ? (
              <div
                dir="ltr"
                className="overflow-x-auto rounded-xl border font-mono text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                {maskCodeSecrets(event.content, privacyMasking)
                  .split('\n')
                  .map((line, i) => {
                    const lineNum = i + 1;
                    const isInspected = modalInspectedLine === lineNum;
                    return (
                      <div
                        key={lineNum}
                        onClick={() => setModalInspectedLine(lineNum)}
                        className="flex cursor-pointer items-start px-2.5 py-0.5 hover:bg-white/[0.04]"
                        style={{
                          backgroundColor: isInspected
                            ? 'rgba(99, 102, 241, 0.22)'
                            : 'rgba(16, 185, 129, 0.06)',
                        }}
                      >
                        <span
                          className="me-3 w-8 shrink-0 select-none text-right text-[10px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {lineNum}
                        </span>
                        <span
                          className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {line}
                        </span>
                      </div>
                    );
                  })}
              </div>
            ) : event.type === 'file:read' || event.type === 'file:open' ? (
              (() => {
                const rangeStart = readRangeStart;
                const rangeEnd = readRangeEnd;
                const rawContent = resolvedSourceForXray;
                const lines = maskCodeSecrets(rawContent, privacyMasking).split('\n');
                const hasExplicitRange =
                  rangeStart !== undefined &&
                  rangeEnd !== undefined &&
                  rangeStart > 0 &&
                  rangeEnd >= rangeStart;
                const contextPad = hasExplicitRange ? 5 : 0;
                const viewStartIdx = hasExplicitRange
                  ? Math.max(0, rangeStart - 1 - contextPad)
                  : 0;
                const viewEndIdx = hasExplicitRange
                  ? Math.min(lines.length, rangeEnd + contextPad)
                  : Math.min(lines.length, 160);
                const slice = lines.slice(viewStartIdx, viewEndIdx);

                return (
                  <div className="space-y-2">
                    {hasExplicitRange && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'rgba(6, 182, 212, 0.14)',
                            borderColor: 'var(--read-glow)',
                            color: 'var(--read-glow)',
                          }}
                        >
                          <span>{t('eventReadRangeBadge')}:</span>
                          <span dir="ltr" className="font-mono font-bold">
                            L{rangeStart} – L{rangeEnd}
                          </span>
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {t('eventContextLabel')}
                        </span>
                      </div>
                    )}
                    {rawContent ? (
                      <div
                        dir="ltr"
                        className="overflow-x-auto rounded-xl border font-mono text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        {slice.map((line, i) => {
                          const absLineNum = viewStartIdx + i + 1;
                          const inReadRange =
                            hasExplicitRange &&
                            absLineNum >= rangeStart! &&
                            absLineNum <= rangeEnd!;
                          const isContextLine = hasExplicitRange && !inReadRange;
                          const isInspected = modalInspectedLine === absLineNum;
                          return (
                            <div
                              key={absLineNum}
                              onClick={() => setModalInspectedLine(absLineNum)}
                              className={`flex cursor-pointer items-start px-2.5 py-0.5 transition-colors hover:bg-white/[0.05] ${
                                isContextLine && !isInspected ? 'opacity-50' : ''
                              }`}
                              style={{
                                backgroundColor: isInspected
                                  ? 'rgba(99, 102, 241, 0.22)'
                                  : inReadRange
                                    ? 'rgba(6, 182, 212, 0.14)'
                                    : 'transparent',
                                borderLeft: isInspected
                                  ? '3px solid var(--accent)'
                                  : inReadRange
                                    ? '3px solid var(--read-glow)'
                                    : '3px solid transparent',
                              }}
                            >
                              <span
                                className="me-3 w-8 shrink-0 select-none text-right text-[10px]"
                                style={{
                                  color: inReadRange
                                    ? 'var(--read-glow)'
                                    : 'var(--text-muted)',
                                  fontWeight: inReadRange ? 700 : 400,
                                }}
                              >
                                {absLineNum}
                              </span>
                              <span
                                className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {line}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {maskedFilePath}
                      </div>
                    )}
                  </div>
                );
              })()
            ) : event.type === 'terminal:run' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Command
                </span>
                <button
                  type="button"
                  onClick={() => copyText(event.command)}
                  className="flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{t('eventDetailCopyCmd')}</span>
                </button>
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-xl border p-3 font-mono text-xs whitespace-pre-wrap break-words"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--accent)',
                }}
              >
                $ {maskCodeSecrets(event.command, privacyMasking)}
              </pre>
              {event.cwd && (
                <div
                  dir="ltr"
                  className="font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  cwd: {maskPath(event.cwd, privacyMasking)}
                </div>
              )}
            </div>
          ) : event.type === 'terminal:output' ? (
            <pre
              dir="ltr"
              className="overflow-x-auto rounded-xl border p-3 font-mono text-xs whitespace-pre-wrap break-words"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color:
                  event.stream === 'stderr'
                    ? 'var(--edit-remove)'
                    : 'var(--text-primary)',
              }}
            >
              {maskCodeSecrets(event.chunk, privacyMasking)}
            </pre>
          ) : event.type === 'agent:status' ? (
            <div className="space-y-3">
              {event.thinking &&
                event.thinking !== (event.fullText || event.message) && (
                  <div
                    className="space-y-1 rounded-xl border p-3"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--accent)' }}
                    >
                      {t('eventDetailThinking')}
                    </div>
                    <div
                      className="max-h-48 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap break-words"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {maskCodeSecrets(
                        maskPath(event.thinking, privacyMasking),
                        privacyMasking
                      )}
                    </div>
                  </div>
                )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {t('eventDetailResponse')}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(event.fullText || event.message || event.status)}
                    className="flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{t('eventDetailCopyCmd')}</span>
                  </button>
                </div>
                <div
                  className="rounded-xl border p-3.5 text-xs leading-relaxed whitespace-pre-wrap break-words"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {maskCodeSecrets(
                    maskPath(event.fullText || event.message || event.status, privacyMasking),
                    privacyMasking
                  )}
                </div>
              </div>
            </div>
          ) : event.type === 'turn:start' ? (
            <div className="space-y-2">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => copyText(event.fullText || event.promptSummary || 'New turn')}
                  className="flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{t('eventDetailCopyCmd')}</span>
                </button>
              </div>
              <div
                className="rounded-xl border p-3.5 text-xs leading-relaxed whitespace-pre-wrap break-words"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                {maskCodeSecrets(
                  maskPath(event.fullText || event.promptSummary || 'New turn', privacyMasking),
                  privacyMasking
                )}
              </div>
            </div>
          ) : event.type === 'agent:search' ? (
            <div
              dir="ltr"
              className="rounded-xl border p-3 font-mono text-xs"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--accent)',
              }}
            >
              {maskCodeSecrets(event.query, privacyMasking)}
            </div>
          ) : event.type === 'workspace:external-read' ? (
            <div className="space-y-3">
              <div
                dir="ltr"
                className="rounded-xl border p-3 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                {maskPath(event.externalWorkspacePath, privacyMasking)}
              </div>
              <button
                type="button"
                onClick={() => {
                  void window.showcode
                    ?.selectWorkspace(event.externalWorkspacePath)
                    .then(() => {
                      if (event.filePath) return openFileFromDisk(event.filePath);
                      return undefined;
                    });
                  onClose();
                }}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <FolderGit2 className="h-3.5 w-3.5" />
                <span>{t('externalReadSwitchBtn')}</span>
              </button>
            </div>
          ) : (
            <div
              dir="ltr"
              className="rounded-xl border p-3 font-mono text-xs"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              {maskCodeSecrets(maskPath(JSON.stringify(event, null, 2), privacyMasking), privacyMasking)}
            </div>
          )}
          </div>

          {showEmbeddedXray && modalInspectedLine !== null && (
            <div className="h-[420px] shrink-0 lg:h-auto lg:w-[370px]">
              <CodeXrayCard
                embedded
                analysis={modalXrayAnalysis}
                loading={modalXrayLoading}
                inspectedLine={modalInspectedLine}
                xrayEnabled={xrayEnabled}
                hoverEnabled={xrayHoverEnabled}
                pinned={false}
                onTogglePin={() => {}}
                onClose={() => setModalInspectedLine(null)}
                onJumpToLocation={(targetFp, targetLine) => {
                  if (displayMode === 'terminal-grid') {
                    void updateSettings({ displayMode: 'review' });
                  }
                  void jumpToFileLine(targetFp, targetLine);
                  onClose();
                }}
                onOpenProjectGraph={(fp) => {
                  if (displayMode === 'terminal-grid') {
                    void updateSettings({ displayMode: 'review' });
                  }
                  openProjectGraph(fp);
                  onClose();
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
