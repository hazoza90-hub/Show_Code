import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  FileCode2,
  FilePlus2,
  FolderSearch,
  Layers,
  List,
  Loader2,
  Maximize2,
  PanelRightClose,
  Play,
  Search,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { AgentStatusState, ShowCodeEvent } from '../../../../shared/types/events';
import type { SessionTurnSummary } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import { groupEventsByTurn } from '../../lib/turnGrouping';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { EventDetailModal } from './EventDetailModal';

function getEventIcon(type: ShowCodeEvent['type']) {
  switch (type) {
    case 'file:open':
    case 'file:read':
    case 'file:cursor':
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
    case 'workspace:activity-prompt':
      return FolderSearch;
    case 'turn:start':
    default:
      return Sparkles;
  }
}

function describeEvent(event: ShowCodeEvent): string {
  switch (event.type) {
    case 'workspace:detected':
      return `Workspace: ${event.workspacePath.split(/[/\\]/).pop()}`;
    case 'workspace:external-read':
      return `External Read (${event.externalWorkspaceName}): ${event.filePath.split(/[/\\]/).pop()}`;
    case 'workspace:activity-prompt':
      return `Activity (${event.targetWorkspaceName})`;
    case 'agent:status':
      return event.message || event.status;
    case 'file:open':
      return `Open (${event.mode}): ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:read':
      return `Read L${event.lineStart}-${event.lineEnd}: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:cursor':
      return `Cursor L${event.line}: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:edit:start':
      return `Edit start: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:edit:apply':
      return `Applied +${event.linesAdded}/-${event.linesRemoved}: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:create':
      return `Created: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:delete':
      return `Deleted: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'file:close':
      return `Closed: ${event.filePath.split(/[/\\]/).pop()}`;
    case 'terminal:run':
      return `$ ${event.command}`;
    case 'terminal:output':
      return event.exitCode !== undefined
        ? `Command exited (${event.exitCode})`
        : 'Terminal output';
    case 'agent:search':
      return `Search: ${event.query}`;
    case 'turn:start':
      return event.promptSummary
        ? `Turn: ${event.promptSummary}`
        : 'New prompt turn';
  }
}

export function ActivitySidebar({ widthPx }: { widthPx?: number } = {}) {
  const { t } = useTranslation();
  const events = useAppStore((s) => s.events);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const showStatusCard = useAppStore((s) => s.settings.panels.statusCard);
  const showTimeline = useAppStore((s) => s.settings.panels.timeline);
  const timelineDetailView = useAppStore((s) => s.settings.timelineDetailView);
  const privacyMasking = useAppStore((s) => s.settings.studio.privacyMasking);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const tabs = useAppStore((s) => s.tabs);
  const loadedSessionMeta = useAppStore((s) => s.loadedSessionMeta);
  const selectedSessionId = useAppStore((s) => s.selectedSessionId);
  const workspaceSessions = useAppStore((s) => s.workspaceSessions);
  const loadingSessionHistory = useAppStore((s) => s.loadingSessionHistory);
  const loadProjectSession = useAppStore((s) => s.loadProjectSession);
  const setActivityCollapsed = useAppStore((s) => s.setActivityCollapsed);

  const [selectedModalEvent, setSelectedModalEvent] = useState<ShowCodeEvent | null>(null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'flat' | 'grouped'>('flat');
  const [sessionTurns, setSessionTurns] = useState<SessionTurnSummary[]>([]);
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [expandedTurnIndex, setExpandedTurnIndex] = useState<number | null>(null);
  const [turnEventsCache, setTurnEventsCache] = useState<Record<string, ShowCodeEvent[]>>({});
  const [loadingTurnIndex, setLoadingTurnIndex] = useState<number | null>(null);

  const activeSessionId =
    loadedSessionMeta?.sessionId ?? selectedSessionId ?? workspaceSessions[0]?.id ?? null;

  useEffect(() => {
    if (viewMode !== 'grouped' || !activeSessionId || !window.showcode?.listSessionTurns) {
      return;
    }
    let cancelled = false;
    setLoadingTurns(true);
    void window.showcode
      .listSessionTurns(activeSessionId)
      .then((turns) => {
        if (!cancelled) {
          setSessionTurns(turns);
          setLoadingTurns(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingTurns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, activeSessionId, events.length]);

  const fallbackTurnBuckets = useMemo(() => {
    return groupEventsByTurn(events).slice().reverse();
  }, [events]);

  const handleToggleTurnCard = async (turnIndex: number) => {
    if (expandedTurnIndex === turnIndex) {
      setExpandedTurnIndex(null);
      return;
    }
    setExpandedTurnIndex(turnIndex);
    if (!activeSessionId || !window.showcode?.getSessionTurnEvents) return;
    const cacheKey = `${activeSessionId}:${turnIndex}`;
    if (turnEventsCache[cacheKey]) return;

    setLoadingTurnIndex(turnIndex);
    try {
      const evts = await window.showcode.getSessionTurnEvents(activeSessionId, turnIndex);
      setTurnEventsCache((prev) => ({ ...prev, [cacheKey]: evts }));
    } finally {
      setLoadingTurnIndex(null);
    }
  };

  if (!showStatusCard && !showTimeline) {
    return null;
  }

  const statusLabels: Record<AgentStatusState, string> = {
    idle: t('statusIdle'),
    thinking: t('statusThinking'),
    reading: t('statusReading'),
    searching: t('statusSearching'),
    editing: t('statusEditing'),
    running: t('statusRunning'),
    fixing: t('statusFixing'),
  };

  return (
    <aside
      className="flex h-full shrink-0 flex-col border-s"
      style={{
        width: widthPx ? `${widthPx}px` : '288px',
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Agent Status / Thinking Card */}
      {showStatusCard && (
        <div
          className="border-b p-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor:
                agentStatus.status !== 'idle' ? 'var(--accent)' : 'var(--border)',
              boxShadow:
                agentStatus.status !== 'idle' ? '0 0 16px var(--accent-glow)' : 'none',
            }}
          >
            <div className="mb-1.5 flex items-center justify-between gap-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <AgentLogo agent={agentStatus.agent} className="h-4 w-4 shrink-0" />
                <span className="truncate text-xs font-bold uppercase tracking-wider">
                  {getAgentDisplayName(agentStatus.agent)}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {agentStatus.model && (
                  <span
                    className="max-w-[110px] truncate rounded px-1.5 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {agentStatus.model}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setActivityCollapsed(true)}
                  className="rounded p-1 opacity-70 transition-opacity hover:opacity-100"
                  style={{ color: 'var(--text-secondary)' }}
                  title={t('panelCollapseRight')}
                  aria-label={t('panelCollapseRight')}
                >
                  <PanelRightClose className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div
              className="text-xs font-semibold"
              style={{ color: 'var(--accent)' }}
            >
              {statusLabels[agentStatus.status]}
            </div>
            {agentStatus.message && (
              <p
                className="mt-1 line-clamp-2 text-[11px] leading-snug"
                style={{ color: 'var(--text-secondary)' }}
              >
                {agentStatus.message}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Activity Timeline */}
      {showTimeline && (
        <>
          <div
            className="flex h-9 shrink-0 items-center justify-between gap-1 border-b px-2.5 text-[11px] font-semibold tracking-wider uppercase"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="truncate">{t('timelineTitle')}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <div
                className="flex items-center rounded border p-0.5 text-[9px] font-bold normal-case tracking-normal"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('flat')}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors"
                  style={{
                    backgroundColor: viewMode === 'flat' ? 'var(--accent)' : 'transparent',
                    color: viewMode === 'flat' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                  title={t('timelineFlatMode')}
                >
                  <List className="h-2.5 w-2.5" />
                  <span>{t('timelineFlatMode')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grouped')}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors"
                  style={{
                    backgroundColor: viewMode === 'grouped' ? 'var(--accent)' : 'transparent',
                    color: viewMode === 'grouped' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                  title={t('timelineGroupedMode')}
                >
                  <Layers className="h-2.5 w-2.5" />
                  <span>{t('timelineGroupedMode')}</span>
                </button>
              </div>

              {!showStatusCard && (
                <button
                  type="button"
                  onClick={() => setActivityCollapsed(true)}
                  className="rounded p-1 opacity-70 transition-opacity hover:opacity-100"
                  style={{ color: 'var(--text-secondary)' }}
                  title={t('panelCollapseRight')}
                  aria-label={t('panelCollapseRight')}
                >
                  <PanelRightClose className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {((loadedSessionMeta && loadedSessionMeta.ok) || loadingSessionHistory) && (
            <div
              className="space-y-1.5 border-b px-3 py-2 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              {loadingSessionHistory ? (
                <div style={{ color: 'var(--accent)' }}>{t('sessionLoadingHistory')}</div>
              ) : loadedSessionMeta ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {loadedSessionMeta.mode === 'full'
                        ? t('sessionLoadedFull').replace(
                            '{total}',
                            String(loadedSessionMeta.totalTurns)
                          )
                        : loadedSessionMeta.mode === 'single-turn' &&
                            loadedSessionMeta.loadedTurnIndex !== undefined
                          ? t('sessionLoadedSingleTurn')
                              .replace('{turn}', String(loadedSessionMeta.loadedTurnIndex))
                              .replace('{total}', String(loadedSessionMeta.totalTurns))
                          : t('sessionLoadedPartial')
                              .replace('{loaded}', String(loadedSessionMeta.loadedTurns))
                              .replace('{total}', String(loadedSessionMeta.totalTurns))}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {loadedSessionMeta.hasMoreTurns &&
                      loadedSessionMeta.mode !== 'full' && (
                        <button
                          type="button"
                          onClick={() =>
                            void loadProjectSession(
                              loadedSessionMeta.sessionId,
                              'full',
                              false
                            )
                          }
                          className="rounded border px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent)',
                          }}
                        >
                          {t('sessionLoadFullBtn')}
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() =>
                        void loadProjectSession(
                          loadedSessionMeta.sessionId,
                          loadedSessionMeta.mode,
                          true,
                          loadedSessionMeta.loadedTurnIndex
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Play className="h-2.5 w-2.5" style={{ color: 'var(--edit-add)' }} />
                      <span>{t('sessionReplayLiveBtn')}</span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          )}

          <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
            {viewMode === 'grouped' ? (
              activeSessionId ? (
                loadingTurns && sessionTurns.length === 0 ? (
                  <div className="flex items-center gap-2 p-2 text-xs" style={{ color: 'var(--accent)' }}>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('sessionLoadingHistory')}</span>
                  </div>
                ) : sessionTurns.length === 0 ? (
                  <p className="p-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t('timelineNoTurnsYet')}
                  </p>
                ) : (
                  [...sessionTurns].reverse().map((turn) => {
                    const isOpen = expandedTurnIndex === turn.turnIndex;
                    const cacheKey = `${activeSessionId}:${turn.turnIndex}`;
                    const childEvents = turnEventsCache[cacheKey] ?? [];
                    const isTurnBusy = loadingTurnIndex === turn.turnIndex;
                    return (
                      <div
                        key={turn.turnIndex}
                        className="rounded-lg border transition-colors"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: isOpen ? 'var(--accent)' : 'var(--border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => void handleToggleTurnCard(turn.turnIndex)}
                          className="flex w-full items-start gap-1.5 p-2 text-start text-xs hover:opacity-90"
                        >
                          {isOpen ? (
                            <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                          ) : (
                            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                          )}
                          <span
                            className="mt-0.5 shrink-0 rounded px-1 py-0.2 font-mono text-[9px] font-bold"
                            style={{
                              backgroundColor: 'var(--bg-app)',
                              color: 'var(--accent)',
                            }}
                          >
                            #{turn.turnIndex}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className="line-clamp-2 text-[11px] font-medium leading-snug"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {maskPath(turn.promptSummary, privacyMasking)}
                            </div>
                            {turn.timestamp && (
                              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                {new Date(turn.timestamp).toLocaleTimeString([], {
                                  hour12: false,
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div
                            className="space-y-1.5 border-t p-2"
                            style={{
                              backgroundColor: 'var(--bg-app)',
                              borderColor: 'var(--border)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void loadProjectSession(
                                    activeSessionId,
                                    'single-turn',
                                    false,
                                    turn.turnIndex
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--accent)',
                                  borderColor: 'var(--accent)',
                                  color: '#ffffff',
                                }}
                              >
                                <Play className="h-2.5 w-2.5" />
                                <span>{t('timelineLoadTurnBtn')}</span>
                              </button>
                            </div>

                            {isTurnBusy ? (
                              <div className="flex items-center gap-1.5 py-1 text-[11px]" style={{ color: 'var(--accent)' }}>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                <span>{t('sessionLoadingHistory')}</span>
                              </div>
                            ) : childEvents.length === 0 ? (
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                {t('timelineTurnEventsEmpty')}
                              </div>
                            ) : (
                              <div className="max-h-60 space-y-1 overflow-y-auto">
                                {childEvents.map((ev) => {
                                  const EvIcon = getEventIcon(ev.type);
                                  return (
                                    <button
                                      key={ev.id}
                                      type="button"
                                      onClick={() => setSelectedModalEvent(ev)}
                                      className="flex w-full items-center gap-1.5 rounded border px-2 py-1 text-start text-[10px] hover:opacity-90"
                                      style={{
                                        backgroundColor: 'var(--bg-surface)',
                                        borderColor: 'var(--border)',
                                      }}
                                    >
                                      <EvIcon className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
                                      <span
                                        dir="ltr"
                                        className="min-w-0 flex-1 truncate font-mono"
                                        style={{ color: 'var(--text-primary)' }}
                                      >
                                        {maskCodeSecrets(maskPath(describeEvent(ev), privacyMasking), privacyMasking)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : fallbackTurnBuckets.length === 0 ? (
                <p className="p-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t('timelineNoTurnsYet')}
                </p>
              ) : (
                fallbackTurnBuckets.map((bucket) => {
                  const isOpen = expandedTurnIndex === bucket.turnIndex;
                  return (
                    <div
                      key={bucket.turnIndex}
                      className="rounded-lg border transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: isOpen ? 'var(--accent)' : 'var(--border)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTurnIndex((prev) =>
                            prev === bucket.turnIndex ? null : bucket.turnIndex
                          )
                        }
                        className="flex w-full items-start gap-1.5 p-2 text-start text-xs hover:opacity-90"
                      >
                        {isOpen ? (
                          <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                        ) : (
                          <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        )}
                        <span
                          className="mt-0.5 shrink-0 rounded px-1 py-0.2 font-mono text-[9px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            color: 'var(--accent)',
                          }}
                        >
                          #{bucket.turnIndex}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            {maskPath(bucket.promptSummary, privacyMasking)}
                          </div>
                          <div className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {bucket.events.length} events
                          </div>
                        </div>
                      </button>

                      {isOpen && (
                        <div
                          className="max-h-60 space-y-1 overflow-y-auto border-t p-2"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          {bucket.events.map((ev) => {
                            const EvIcon = getEventIcon(ev.type);
                            return (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => setSelectedModalEvent(ev)}
                                className="flex w-full items-center gap-1.5 rounded border px-2 py-1 text-start text-[10px] hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--bg-surface)',
                                  borderColor: 'var(--border)',
                                }}
                              >
                                <EvIcon className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
                                <span
                                  dir="ltr"
                                  className="min-w-0 flex-1 truncate font-mono"
                                  style={{ color: 'var(--text-primary)' }}
                                >
                                  {maskCodeSecrets(maskPath(describeEvent(ev), privacyMasking), privacyMasking)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )
            ) : events.length === 0 ? (
              <p className="p-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t('emptyTimeline')}
              </p>
            ) : (
              events.map((event) => {
                const Icon = getEventIcon(event.type);
                const time = new Date(event.timestamp).toLocaleTimeString([], {
                  hour12: false,
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                });
                const filePath = 'filePath' in event ? event.filePath : undefined;
                const isInlineExpanded =
                  timelineDetailView === 'inline' && expandedEventId === event.id;

                const handleEventClick = () => {
                  if (timelineDetailView === 'inline') {
                    setExpandedEventId((prev) => (prev === event.id ? null : event.id));
                  } else {
                    setSelectedModalEvent(event);
                  }
                };

                const inlineSummary =
                  event.type === 'file:edit:apply'
                    ? `+${event.linesAdded} / -${event.linesRemoved}`
                    : event.type === 'file:read'
                      ? `L${event.lineStart} - L${event.lineEnd}`
                      : event.type === 'terminal:run'
                        ? `$ ${event.command}`
                        : event.type === 'terminal:output'
                          ? event.chunk
                          : event.type === 'agent:status'
                            ? event.fullText || event.message || event.status
                            : event.type === 'turn:start'
                              ? event.fullText || event.promptSummary || ''
                              : event.type === 'agent:search'
                                ? event.query
                                : filePath || '';

                return (
                  <div
                    key={event.id}
                    className="rounded-lg border transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: isInlineExpanded ? 'var(--accent)' : 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={handleEventClick}
                      className="flex w-full items-start gap-2 p-2 text-start text-xs transition-colors hover:opacity-90"
                    >
                      <Icon
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--accent)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          dir="ltr"
                          className="truncate font-mono text-[11px]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {maskCodeSecrets(maskPath(describeEvent(event), privacyMasking), privacyMasking)}
                        </div>
                        <div
                          className="mt-0.5 flex items-center gap-1 text-[10px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span>{time}</span>
                          <span>·</span>
                          <AgentLogo agent={event.agent} className="h-3 w-3 shrink-0" />
                          <span>{getAgentDisplayName(event.agent)}</span>
                        </div>
                      </div>
                      {timelineDetailView === 'inline' && (
                        <span className="mt-0.5 shrink-0 opacity-65">
                          {isInlineExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </span>
                      )}
                    </button>

                    {isInlineExpanded && (
                      <div
                        className="space-y-2 border-t px-2.5 py-2 text-[11px]"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        {inlineSummary && (
                          <div
                            className="max-h-32 overflow-y-auto font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-words"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {maskCodeSecrets(maskPath(inlineSummary, privacyMasking), privacyMasking)}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedModalEvent(event)}
                            className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                            style={{
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                              color: '#ffffff',
                            }}
                          >
                            <Maximize2 className="h-2.5 w-2.5" />
                            <span>{t('eventDetailExpandBtn')}</span>
                          </button>
                          {filePath && (
                            <button
                              type="button"
                              onClick={() => {
                                if (tabs.some((tb) => tb.filePath === filePath)) {
                                  setActiveTab(filePath, true);
                                } else {
                                  void openFileFromDisk(filePath);
                                }
                              }}
                              className="rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {t('eventDetailOpenFileBtn')}
                            </button>
                          )}
                          {filePath && fileChanges[filePath] && event.type === 'file:edit:apply' && (
                            <button
                              type="button"
                              onClick={() => openChangeInDiff(filePath)}
                              className="rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border)',
                                color: 'var(--accent)',
                              }}
                            >
                              {t('eventDetailOpenDiffBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      <EventDetailModal
        event={selectedModalEvent}
        onClose={() => setSelectedModalEvent(null)}
      />
    </aside>
  );
}
