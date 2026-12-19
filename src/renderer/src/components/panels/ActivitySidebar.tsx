import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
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
import {
  classifyTimelineEvent,
  collapseTimelineBursts,
  getTimelineCategoryAccent,
  type TimelineBurstEntry,
  type TimelineCategoryFilter,
} from '../../lib/timelineBurst';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { AgentRobotAvatar } from '../editor/AgentRobotAvatar';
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

const INITIAL_VISIBLE_EVENTS = 60;
const VISIBLE_EVENTS_STEP = 60;

function formatEventTime(ts: number): string {
  const d = new Date(ts);
  const hh = d.getHours();
  const mm = d.getMinutes();
  const ss = d.getSeconds();
  return `${hh < 10 ? '0' : ''}${hh}:${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`;
}

interface FlatEventRowProps {
  burst: TimelineBurstEntry;
  isInlineExpanded: boolean;
  isBurstExpanded: boolean;
  timelineDetailView: 'modal' | 'inline';
  privacyMasking: boolean;
  expandLabel: string;
  openFileLabel: string;
  openDiffLabel: string;
  burstLabel: string;
  onClickEvent: (event: ShowCodeEvent) => void;
  onToggleBurst: (key: string) => void;
  onOpenModal: (event: ShowCodeEvent) => void;
  onOpenFile: (filePath: string) => void;
  onOpenDiff: (filePath: string) => void;
}

const FlatEventRow = memo(function FlatEventRow({
  burst,
  isInlineExpanded,
  isBurstExpanded,
  timelineDetailView,
  privacyMasking,
  expandLabel,
  openFileLabel,
  openDiffLabel,
  burstLabel,
  onClickEvent,
  onToggleBurst,
  onOpenModal,
  onOpenFile,
  onOpenDiff,
}: FlatEventRowProps) {
  const event = burst.primary;
  const accent = getTimelineCategoryAccent(burst.category);
  const Icon = getEventIcon(event.type);
  const time = formatEventTime(event.timestamp);
  const filePath = 'filePath' in event ? event.filePath : undefined;
  const fileName = filePath ? filePath.split(/[/\\]/).pop() ?? filePath : '';
  const hasDiffChange =
    isInlineExpanded &&
    Boolean(filePath) &&
    event.type === 'file:edit:apply' &&
    Boolean(useAppStore.getState().fileChanges[filePath!]);

  const inlineSummary = isInlineExpanded
    ? event.type === 'file:edit:apply'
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
                  : filePath || ''
    : '';

  const showDiffPills = event.type === 'file:edit:apply';
  const showNewPill = event.type === 'file:create';
  const showDelPill = event.type === 'file:delete';

  return (
    <div className="relative ps-4">
      {/* Vertical Timeline Rail */}
      <span
        aria-hidden
        className="pointer-events-none absolute start-1.5 top-0 bottom-0 w-px"
        style={{ backgroundColor: 'var(--border)', opacity: 0.65 }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute start-[2.5px] top-3 h-2 w-2 rounded-full"
        style={{
          backgroundColor: accent,
          boxShadow:
            burst.category === 'edits' || burst.category === 'thinking'
              ? `0 0 8px ${accent}`
              : 'none',
        }}
      />

      <div
        className="rounded-lg border transition-colors"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: isInlineExpanded || isBurstExpanded ? accent : 'var(--border)',
        }}
      >
        <div className="flex w-full items-start gap-2 p-2 text-start text-xs">
          <button
            type="button"
            onClick={() => onClickEvent(event)}
            className="flex min-w-0 flex-1 items-start gap-2 text-start transition-colors hover:opacity-90"
          >
            <Icon
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              style={{ color: accent }}
            />
            <div className="min-w-0 flex-1">
              <div
                dir="ltr"
                className="flex items-center gap-1.5 truncate font-mono text-[11px]"
                style={{ color: 'var(--text-primary)' }}
              >
                {showDiffPills ? (
                  <>
                    <span className="truncate font-semibold">{maskPath(fileName, privacyMasking)}</span>
                    <span
                      className="shrink-0 rounded px-1 py-0 text-[9px] font-bold"
                      style={{ backgroundColor: 'rgba(16, 185, 129, 0.16)', color: 'var(--edit-add)' }}
                    >
                      +{event.linesAdded}
                    </span>
                    <span
                      className="shrink-0 rounded px-1 py-0 text-[9px] font-bold"
                      style={{ backgroundColor: 'rgba(239, 68, 68, 0.16)', color: 'var(--edit-remove)' }}
                    >
                      -{event.linesRemoved}
                    </span>
                  </>
                ) : showNewPill ? (
                  <>
                    <span
                      className="shrink-0 rounded px-1 py-0 text-[9px] font-bold"
                      style={{ backgroundColor: 'rgba(16, 185, 129, 0.18)', color: 'var(--edit-add)' }}
                    >
                      NEW
                    </span>
                    <span className="truncate font-semibold">{maskPath(fileName, privacyMasking)}</span>
                  </>
                ) : showDelPill ? (
                  <>
                    <span
                      className="shrink-0 rounded px-1 py-0 text-[9px] font-bold"
                      style={{ backgroundColor: 'rgba(239, 68, 68, 0.18)', color: 'var(--edit-remove)' }}
                    >
                      DEL
                    </span>
                    <span className="truncate">{maskPath(fileName, privacyMasking)}</span>
                  </>
                ) : (
                  <span className="truncate">
                    {maskCodeSecrets(maskPath(describeEvent(event), privacyMasking), privacyMasking)}
                  </span>
                )}
              </div>
              <div
                className="mt-0.5 flex items-center gap-1 text-[10px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>{time}</span>
                <span>·</span>
                <AgentLogo agent={event.agent} className="h-3 w-3 shrink-0" />
                <span className="truncate">{getAgentDisplayName(event.agent)}</span>
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {burst.items.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleBurst(burst.key);
                }}
                className="rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold transition-colors hover:opacity-90"
                style={{
                  backgroundColor: isBurstExpanded ? accent : 'var(--bg-app)',
                  borderColor: accent,
                  color: isBurstExpanded ? '#0b0e14' : accent,
                }}
                title={`${burst.items.length} ${burstLabel}`}
              >
                ×{burst.items.length}
              </button>
            )}
            {timelineDetailView === 'inline' && (
              <button
                type="button"
                onClick={() => onClickEvent(event)}
                className="mt-0.5 shrink-0 opacity-65 hover:opacity-100"
              >
                {isInlineExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {isBurstExpanded && burst.items.length > 1 && (
          <div
            className="max-h-40 space-y-1 overflow-y-auto border-t p-1.5"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
            }}
          >
            {burst.items.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onOpenModal(child)}
                className="flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-start text-[10px] hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <span
                  dir="ltr"
                  className="min-w-0 flex-1 truncate font-mono"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {maskCodeSecrets(maskPath(describeEvent(child), privacyMasking), privacyMasking)}
                </span>
                <span className="shrink-0 font-mono text-[9px]" style={{ color: 'var(--text-muted)' }}>
                  {formatEventTime(child.timestamp)}
                </span>
              </button>
            ))}
          </div>
        )}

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
                onClick={() => onOpenModal(event)}
                className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent)',
                  borderColor: 'var(--accent)',
                  color: '#ffffff',
                }}
              >
                <Maximize2 className="h-2.5 w-2.5" />
                <span>{expandLabel}</span>
              </button>
              {filePath && (
                <button
                  type="button"
                  onClick={() => onOpenFile(filePath)}
                  className="rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {openFileLabel}
                </button>
              )}
              {filePath && hasDiffChange && (
                <button
                  type="button"
                  onClick={() => onOpenDiff(filePath)}
                  className="rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  {openDiffLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

interface TurnEventsRailProps {
  events: ShowCodeEvent[];
  timelineDetailView: 'modal' | 'inline';
  privacyMasking: boolean;
  labels: {
    all: string;
    edits: string;
    reads: string;
    thinking: string;
    shell: string;
    expand: string;
    openFile: string;
    openDiff: string;
    burst: string;
    empty: string;
  };
  onClickEvent: (event: ShowCodeEvent) => void;
  onOpenModal: (event: ShowCodeEvent) => void;
  onOpenFile: (filePath: string) => void;
  onOpenDiff: (filePath: string) => void;
}

const TurnEventsRail = memo(function TurnEventsRail({
  events,
  timelineDetailView,
  privacyMasking,
  labels,
  onClickEvent,
  onOpenModal,
  onOpenFile,
  onOpenDiff,
}: TurnEventsRailProps) {
  const [filter, setFilter] = useState<TimelineCategoryFilter>('all');
  const [expandedBurst, setExpandedBurst] = useState<string | null>(null);
  const [expandedInline, setExpandedInline] = useState<string | null>(null);

  const counts = useMemo(() => {
    const out = { all: events.length, edits: 0, reads: 0, thinking: 0, shell: 0 };
    for (const ev of events) out[classifyTimelineEvent(ev)] += 1;
    return out;
  }, [events]);

  const bursts = useMemo(() => {
    const list =
      filter === 'all' ? events : events.filter((ev) => classifyTimelineEvent(ev) === filter);
    return collapseTimelineBursts(list);
  }, [events, filter]);

  const handleToggleBurst = useCallback((key: string) => {
    setExpandedBurst((prev) => (prev === key ? null : key));
  }, []);

  const handleRowClick = useCallback(
    (ev: ShowCodeEvent) => {
      if (timelineDetailView === 'inline') {
        setExpandedInline((prev) => (prev === ev.id ? null : ev.id));
      } else {
        onClickEvent(ev);
      }
    },
    [timelineDetailView, onClickEvent]
  );

  return (
    <div className="space-y-1.5">
      {events.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pb-0.5">
          {(
            [
              { id: 'all', label: labels.all, count: counts.all, color: 'var(--accent)' },
              { id: 'edits', label: labels.edits, count: counts.edits, color: getTimelineCategoryAccent('edits') },
              { id: 'reads', label: labels.reads, count: counts.reads, color: getTimelineCategoryAccent('reads') },
              { id: 'thinking', label: labels.thinking, count: counts.thinking, color: getTimelineCategoryAccent('thinking') },
              { id: 'shell', label: labels.shell, count: counts.shell, color: getTimelineCategoryAccent('shell') },
            ] as Array<{ id: TimelineCategoryFilter; label: string; count: number; color: string }>
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-bold transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  borderColor: active ? pill.color : 'var(--border)',
                  color: active ? pill.color : 'var(--text-muted)',
                }}
              >
                <span>{pill.label}</span>
                <span className="font-mono opacity-80">{pill.count}</span>
              </button>
            );
          })}
        </div>
      )}

      {bursts.length === 0 ? (
        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {labels.empty}
        </div>
      ) : (
        <div className="max-h-72 space-y-1.5 overflow-y-auto">
          {bursts.map((burst) => (
            <FlatEventRow
              key={burst.key}
              burst={burst}
              isInlineExpanded={
                timelineDetailView === 'inline' && expandedInline === burst.primary.id
              }
              isBurstExpanded={expandedBurst === burst.key}
              timelineDetailView={timelineDetailView}
              privacyMasking={privacyMasking}
              expandLabel={labels.expand}
              openFileLabel={labels.openFile}
              openDiffLabel={labels.openDiff}
              burstLabel={labels.burst}
              onClickEvent={handleRowClick}
              onToggleBurst={handleToggleBurst}
              onOpenModal={onOpenModal}
              onOpenFile={onOpenFile}
              onOpenDiff={onOpenDiff}
            />
          ))}
        </div>
      )}
    </div>
  );
});

export function ActivitySidebar({ widthPx }: { widthPx?: number } = {}) {
  const { t } = useTranslation();
  const events = useAppStore((s) => s.events);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const showStatusCard = useAppStore((s) => s.settings.panels.statusCard);
  const showTimeline = useAppStore((s) => s.settings.panels.timeline);
  const timelineDetailView = useAppStore((s) => s.settings.timelineDetailView);
  const privacyMasking = useAppStore((s) => s.settings.studio.privacyMasking);
  const agentPresence = useAppStore((s) => s.settings.agentPresence);
  const hackerModeEnabled = useAppStore((s) => s.settings.hackerMode.enabled);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const loadedSessionMeta = useAppStore((s) => s.loadedSessionMeta);
  const selectedSessionId = useAppStore((s) => s.selectedSessionId);
  const workspaceSessions = useAppStore((s) => s.workspaceSessions);
  const loadingSessionHistory = useAppStore((s) => s.loadingSessionHistory);
  const loadProjectSession = useAppStore((s) => s.loadProjectSession);
  const replayCurrentSession = useAppStore((s) => s.replayCurrentSession);
  const setActivityCollapsed = useAppStore((s) => s.setActivityCollapsed);
  const toggleReasoningFlow = useAppStore((s) => s.toggleReasoningFlow);
  const reasoningFlowOpen = useAppStore((s) => s.reasoningFlowOpen);

  const [selectedModalEvent, setSelectedModalEvent] = useState<ShowCodeEvent | null>(null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [expandedBurstKey, setExpandedBurstKey] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>('all');
  const [visibleEventCount, setVisibleEventCount] = useState(INITIAL_VISIBLE_EVENTS);
  const [viewMode, setViewMode] = useState<'flat' | 'grouped'>('flat');
  const [sessionTurns, setSessionTurns] = useState<SessionTurnSummary[]>([]);
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [expandedTurnIndex, setExpandedTurnIndex] = useState<number | null>(null);
  const [turnEventsCache, setTurnEventsCache] = useState<Record<string, ShowCodeEvent[]>>({});
  const [loadingTurnIndex, setLoadingTurnIndex] = useState<number | null>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [elapsedTick, setElapsedTick] = useState(() => Date.now());

  const activeSessionId =
    loadedSessionMeta?.sessionId ?? selectedSessionId ?? workspaceSessions[0]?.id ?? null;

  useEffect(() => {
    setVisibleEventCount(INITIAL_VISIBLE_EVENTS);
  }, [workspacePath, activeSessionId, categoryFilter]);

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
    if (viewMode !== 'grouped' || activeSessionId) return [];
    return groupEventsByTurn(events).slice().reverse();
  }, [viewMode, activeSessionId, events]);

  const categoryCounts = useMemo(() => {
    const counts = { all: events.length, edits: 0, reads: 0, thinking: 0, shell: 0 };
    for (const ev of events) {
      counts[classifyTimelineEvent(ev)] += 1;
    }
    return counts;
  }, [events]);

  const collapsedBursts = useMemo(() => {
    const filtered =
      categoryFilter === 'all'
        ? events
        : events.filter((ev) => classifyTimelineEvent(ev) === categoryFilter);
    return collapseTimelineBursts(filtered);
  }, [events, categoryFilter]);

  const displayedBursts = useMemo(
    () =>
      collapsedBursts.length > visibleEventCount
        ? collapsedBursts.slice(0, visibleEventCount)
        : collapsedBursts,
    [collapsedBursts, visibleEventCount]
  );

  useEffect(() => {
    if (agentStatus.status === 'idle') return;
    setElapsedTick(Date.now());
    const id = setInterval(() => setElapsedTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [agentStatus.status]);

  const cardTelemetry = useMemo(() => {
    let taskText = '';
    let turnStartedAt: number | null = null;
    let latestThought = '';
    let readCount = 0;
    let editCount = 0;
    let cmdCount = 0;
    let latestThoughtTs: number | null = null;
    const recentFiles: Array<{ filePath: string; fileName: string; kind: 'read' | 'edit' }> = [];
    const seenRecent = new Set<string>();
    let sawTurnStart = false;

    for (const ev of events) {
      if (!latestThought && ev.type === 'agent:status') {
        const raw = (ev.thinking || ev.fullText || '').trim();
        if (raw) {
          const lines = raw
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          latestThought = lines.slice(-4).join('\n');
          latestThoughtTs = ev.timestamp;
        }
      }
      if (!sawTurnStart) {
        if (ev.type === 'file:read' || ev.type === 'file:open') {
          readCount += 1;
          const key = ev.filePath.toLowerCase();
          if (!seenRecent.has(key) && recentFiles.length < 4) {
            seenRecent.add(key);
            recentFiles.push({
              filePath: ev.filePath,
              fileName: ev.filePath.split(/[/\\]/).pop() || ev.filePath,
              kind: 'read',
            });
          }
        } else if (
          ev.type === 'file:edit:apply' ||
          ev.type === 'file:create' ||
          ev.type === 'file:delete'
        ) {
          editCount += 1;
          const key = ev.filePath.toLowerCase();
          if (!seenRecent.has(key) && recentFiles.length < 4) {
            seenRecent.add(key);
            recentFiles.push({
              filePath: ev.filePath,
              fileName: ev.filePath.split(/[/\\]/).pop() || ev.filePath,
              kind: 'edit',
            });
          }
        } else if (ev.type === 'terminal:run') cmdCount += 1;
        else if (ev.type === 'turn:start') {
          sawTurnStart = true;
          turnStartedAt = ev.timestamp;
          taskText = (ev.promptSummary || ev.fullText || '').trim();
        }
      }
      if (sawTurnStart && latestThought) break;
    }

    const effectiveTask = taskText || agentStatus.message || '';
    const elapsedSec =
      agentStatus.status !== 'idle' && turnStartedAt !== null
        ? Math.max(0, Math.floor((elapsedTick - turnStartedAt) / 1000))
        : 0;

    return {
      effectiveTask,
      latestThought,
      latestThoughtTs,
      recentFiles,
      readCount,
      editCount,
      cmdCount,
      elapsedSec,
    };
  }, [events, agentStatus.message, agentStatus.status, elapsedTick]);

  const handleToggleBurst = useCallback((key: string) => {
    setExpandedBurstKey((prev) => (prev === key ? null : key));
  }, []);

  const handleClickEvent = useCallback(
    (event: ShowCodeEvent) => {
      if (timelineDetailView === 'inline') {
        setExpandedEventId((prev) => (prev === event.id ? null : event.id));
      } else {
        setSelectedModalEvent(event);
      }
    },
    [timelineDetailView]
  );

  const handleOpenModal = useCallback((event: ShowCodeEvent) => {
    setSelectedModalEvent(event);
  }, []);

  const handleOpenFile = useCallback(
    (filePath: string) => {
      if (useAppStore.getState().tabs.some((tb) => tb.filePath === filePath)) {
        setActiveTab(filePath, true);
      } else {
        void openFileFromDisk(filePath);
      }
    },
    [setActiveTab, openFileFromDisk]
  );

  const handleOpenDiff = useCallback(
    (filePath: string) => {
      openChangeInDiff(filePath);
    },
    [openChangeInDiff]
  );

  const handleTimelineScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      if (viewMode !== 'flat' || visibleEventCount >= collapsedBursts.length) return;
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
        setVisibleEventCount((prev) =>
          Math.min(collapsedBursts.length, prev + VISIBLE_EVENTS_STEP)
        );
      }
    },
    [viewMode, visibleEventCount, collapsedBursts.length]
  );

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
      {/* Agent Status / Thinking Card (100% theme-reactive, single-click expand, visual flow node) */}
      {showStatusCard && (
        <div
          className="border-b p-2.5"
          style={{ borderColor: 'var(--border)' }}
        >
          <div
            data-mother-robot-anchor={
              (agentPresence?.enabled ?? false) &&
              (agentPresence?.style ?? 'robot-swarm') === 'robot-swarm'
                ? undefined
                : 'true'
            }
            className="overflow-hidden rounded-xl border transition-all"
            style={{
              background:
                'linear-gradient(160deg, color-mix(in srgb, var(--accent) 14%, var(--bg-surface)) 0%, var(--bg-elevated) 55%, var(--bg-surface) 100%)',
              borderColor:
                agentStatus.status !== 'idle' || reasoningFlowOpen
                  ? 'var(--accent)'
                  : 'var(--border)',
              boxShadow:
                agentStatus.status !== 'idle' || reasoningFlowOpen
                  ? '0 0 20px var(--accent-glow)'
                  : '0 4px 12px rgba(0, 0, 0, 0.2)',
            }}
          >
            {/* Top Header Row (single click expands/collapses all details) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setDetailsExpanded((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDetailsExpanded((prev) => !prev);
                }
              }}
              className="cursor-pointer p-2.5 transition-colors hover:bg-white/[0.025]"
            >
              <div className="mb-1.5 flex items-center justify-between gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor:
                      agentStatus.status !== 'idle'
                        ? 'color-mix(in srgb, var(--edit-add) 16%, transparent)'
                        : 'var(--bg-app)',
                    borderColor:
                      agentStatus.status !== 'idle' ? 'var(--edit-add)' : 'var(--border)',
                    color:
                      agentStatus.status !== 'idle'
                        ? 'var(--edit-add)'
                        : 'var(--text-secondary)',
                  }}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      agentStatus.status !== 'idle' ? 'live-dot-pulse' : ''
                    }`}
                    style={{
                      backgroundColor:
                        agentStatus.status !== 'idle'
                          ? 'var(--edit-add)'
                          : 'var(--text-muted)',
                    }}
                  />
                  {statusLabels[agentStatus.status]}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {cardTelemetry.elapsedSec > 0 && (
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {cardTelemetry.elapsedSec}s
                    </span>
                  )}
                  <span
                    className="rounded p-0.5 opacity-80"
                    style={{ color: 'var(--accent)' }}
                    title={detailsExpanded ? t('agentCardDetailsCollapse') : t('agentCardDetailsExpand')}
                  >
                    {detailsExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivityCollapsed(true);
                    }}
                    className="rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
                    style={{ color: 'var(--text-secondary)' }}
                    title={t('panelCollapseRight')}
                    aria-label={t('panelCollapseRight')}
                  >
                    <PanelRightClose className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Identity Row + Integrated Mother Robot */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--accent)',
                    }}
                  >
                    <AgentLogo agent={agentStatus.agent} className="h-4.5 w-4.5 shrink-0" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-xs font-bold uppercase tracking-wide"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {agentStatus.model || getAgentDisplayName(agentStatus.agent)}
                    </div>
                    <div
                      className="truncate text-[10px]"
                      style={{ color: 'var(--accent)' }}
                    >
                      {getAgentDisplayName(agentStatus.agent)}
                    </div>
                  </div>
                </div>

                {(agentPresence?.enabled ?? false) &&
                  (agentPresence?.style ?? 'robot-swarm') === 'robot-swarm' &&
                  !hackerModeEnabled && (
                    <div
                      data-mother-robot-anchor="true"
                      className="shrink-0 pe-1 pt-1.5"
                    >
                      <AgentRobotAvatar
                        agent={agentStatus.agent}
                        size="mother"
                        working={agentStatus.status !== 'idle'}
                      />
                    </div>
                  )}
              </div>

              {cardTelemetry.effectiveTask && (
                <p
                  className="mt-1.5 line-clamp-2 text-[11px] leading-snug"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {cardTelemetry.effectiveTask}
                </p>
              )}

              {/* Theme-Reactive Activity Bar + Real Counts + Reasoning Flow Toggle */}
              <div className="mt-2">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-app)' }}
                >
                  <div
                    className={`h-full rounded-full ${
                      agentStatus.status !== 'idle' ? 'hacker-bar-active w-3/4' : 'w-full opacity-45'
                    }`}
                    style={{
                      background:
                        'linear-gradient(90deg, var(--accent) 0%, var(--read-glow) 55%, var(--edit-add) 100%)',
                    }}
                  />
                </div>
                <div
                  className="mt-1.5 flex items-center justify-between gap-1.5 text-[9.5px] font-mono"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span className="truncate">
                    <strong style={{ color: 'var(--edit-add)' }}>{cardTelemetry.editCount}</strong>{' '}
                    {t('timelineFilterEdits')} ·{' '}
                    <strong style={{ color: 'var(--read-glow)' }}>{cardTelemetry.readCount}</strong>{' '}
                    {t('timelineFilterReads')} ·{' '}
                    <strong style={{ color: '#f59e0b' }}>{cardTelemetry.cmdCount}</strong>{' '}
                    {t('timelineFilterShell')}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleReasoningFlow();
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-sans text-[9.5px] font-semibold transition-all hover:brightness-110"
                    style={{
                      backgroundColor: reasoningFlowOpen
                        ? 'var(--accent)'
                        : 'color-mix(in srgb, var(--accent) 16%, transparent)',
                      borderColor: 'var(--accent)',
                      color: reasoningFlowOpen ? '#ffffff' : 'var(--accent)',
                    }}
                  >
                    <Brain className="h-2.5 w-2.5" />
                    <span>
                      {reasoningFlowOpen ? t('reasoningFlowHideHint') : t('statusCardClickHint')}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Single-Click Expanded Details: Connected Step Timeline + Reasoning Flow Node */}
            {detailsExpanded && (
              <div
                className="space-y-2.5 border-t px-2.5 py-2.5"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--bg-app)',
                }}
              >
                {/* Execution Steps Rail (matching mockup hierarchy) */}
                <div>
                  <div
                    className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <List className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                    <span>{t('agentCardStepsLabel')}</span>
                  </div>
                  <div className="relative space-y-1.5 ps-4">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute start-[5px] top-2 bottom-2 w-px"
                      style={{ backgroundColor: 'var(--border)' }}
                    />
                    {[
                      {
                        label: t('agentCardStepRead'),
                        count: cardTelemetry.readCount,
                        color: 'var(--read-glow)',
                        active: agentStatus.status === 'reading' || agentStatus.status === 'searching',
                        done: cardTelemetry.readCount > 0 && agentStatus.status !== 'reading' && agentStatus.status !== 'searching',
                      },
                      {
                        label: t('agentCardStepEdit'),
                        count: cardTelemetry.editCount,
                        color: 'var(--edit-add)',
                        active: agentStatus.status === 'editing' || agentStatus.status === 'fixing',
                        done: cardTelemetry.editCount > 0 && agentStatus.status !== 'editing' && agentStatus.status !== 'fixing',
                      },
                      {
                        label: t('agentCardStepCmd'),
                        count: cardTelemetry.cmdCount,
                        color: '#f59e0b',
                        active: agentStatus.status === 'running',
                        done: cardTelemetry.cmdCount > 0 && agentStatus.status !== 'running',
                      },
                    ].map((step) => (
                      <div key={step.label} className="relative flex items-center justify-between gap-2 text-[10px]">
                        <span
                          className="absolute -start-[14px] flex h-3 w-3 items-center justify-center rounded-full"
                          style={{ backgroundColor: 'var(--bg-app)' }}
                        >
                          {step.done ? (
                            <CheckCircle2 className="h-3 w-3" style={{ color: step.color }} />
                          ) : (
                            <span
                              className={`h-2 w-2 rounded-full ${step.active ? 'live-dot-pulse' : ''}`}
                              style={{
                                backgroundColor: step.active ? step.color : 'var(--border)',
                                boxShadow: step.active ? `0 0 8px ${step.color}` : 'none',
                              }}
                            />
                          )}
                        </span>
                        <span
                          className="truncate font-medium"
                          style={{
                            color: step.active || step.done ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          {step.label}
                        </span>
                        <span
                          className="shrink-0 rounded border px-1.5 py-0 font-mono text-[9.5px] font-bold"
                          style={{
                            borderColor: 'var(--border)',
                            backgroundColor: 'var(--bg-surface)',
                            color: step.count > 0 || step.active ? step.color : 'var(--text-muted)',
                          }}
                        >
                          {step.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mini Reasoning Flow Node Card (same visual language as ReasoningFlowView) */}
                <div
                  className="overflow-hidden rounded-lg border"
                  style={{
                    borderColor: 'var(--accent)',
                    backgroundColor: 'var(--bg-surface)',
                    boxShadow: 'inset 3px 0 0 var(--accent)',
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-2 py-1 text-[9.5px]"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'color-mix(in srgb, var(--accent) 12%, var(--bg-surface))',
                    }}
                  >
                    <span className="inline-flex items-center gap-1 font-bold" style={{ color: 'var(--accent)' }}>
                      <Brain className="h-3 w-3" />
                      <span>{t('agentCardReasoningLabel')}</span>
                    </span>
                    {cardTelemetry.latestThoughtTs !== null && (
                      <span className="font-mono text-[9px]" style={{ color: 'var(--text-muted)' }}>
                        {formatEventTime(cardTelemetry.latestThoughtTs)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 p-2">
                    <p
                      dir="auto"
                      className="line-clamp-4 whitespace-pre-wrap text-[10px] leading-relaxed"
                      style={{
                        color: cardTelemetry.latestThought
                          ? 'var(--text-primary)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {cardTelemetry.latestThought || t('agentCardNoThought')}
                    </p>
                    {cardTelemetry.recentFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {cardTelemetry.recentFiles.map((f) => (
                          <button
                            key={f.filePath}
                            type="button"
                            onClick={() => void openFileFromDisk(f.filePath)}
                            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] hover:opacity-85"
                            style={{
                              backgroundColor: 'var(--bg-app)',
                              borderColor: f.kind === 'edit' ? 'var(--edit-add)' : 'var(--read-glow)',
                              color: f.kind === 'edit' ? 'var(--edit-add)' : 'var(--read-glow)',
                            }}
                            title={maskPath(f.filePath, privacyMasking)}
                          >
                            <span className="max-w-[115px] truncate">{f.fileName}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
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

          {!loadedSessionMeta && !loadingSessionHistory && events.length > 0 && (
            <div
              className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[10px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <span className="truncate opacity-80" style={{ color: 'var(--text-secondary)' }}>
                {events.length} {t('timelineEventsLabel')}
              </span>
              <button
                type="button"
                onClick={replayCurrentSession}
                className="inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-90"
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
          )}

          <div
            onScroll={handleTimelineScroll}
            className="flex-1 space-y-1.5 overflow-y-auto p-2"
          >
            {viewMode === 'flat' && events.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1 pb-1">
                {(
                  [
                    { id: 'all', label: t('timelineFilterAll'), count: categoryCounts.all, color: 'var(--accent)' },
                    { id: 'edits', label: t('timelineFilterEdits'), count: categoryCounts.edits, color: getTimelineCategoryAccent('edits') },
                    { id: 'reads', label: t('timelineFilterReads'), count: categoryCounts.reads, color: getTimelineCategoryAccent('reads') },
                    { id: 'thinking', label: t('timelineFilterThinking'), count: categoryCounts.thinking, color: getTimelineCategoryAccent('thinking') },
                    { id: 'shell', label: t('timelineFilterShell'), count: categoryCounts.shell, color: getTimelineCategoryAccent('shell') },
                  ] as Array<{ id: TimelineCategoryFilter; label: string; count: number; color: string }>
                ).map((pill) => {
                  const active = categoryFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setCategoryFilter(pill.id)}
                      className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-bold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                        borderColor: active ? pill.color : 'var(--border)',
                        color: active ? pill.color : 'var(--text-muted)',
                      }}
                    >
                      <span>{pill.label}</span>
                      <span className="font-mono opacity-80">{pill.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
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
                                {formatEventTime(turn.timestamp).slice(0, 5)}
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
                              <TurnEventsRail
                                events={childEvents}
                                timelineDetailView={timelineDetailView}
                                privacyMasking={privacyMasking}
                                labels={{
                                  all: t('timelineFilterAll'),
                                  edits: t('timelineFilterEdits'),
                                  reads: t('timelineFilterReads'),
                                  thinking: t('timelineFilterThinking'),
                                  shell: t('timelineFilterShell'),
                                  expand: t('eventDetailExpandBtn'),
                                  openFile: t('eventDetailOpenFileBtn'),
                                  openDiff: t('eventDetailOpenDiffBtn'),
                                  burst: t('timelineBurstItems'),
                                  empty: t('timelineTurnEventsEmpty'),
                                }}
                                onClickEvent={handleClickEvent}
                                onOpenModal={handleOpenModal}
                                onOpenFile={handleOpenFile}
                                onOpenDiff={handleOpenDiff}
                              />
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
                          className="border-t p-2"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <TurnEventsRail
                            events={bucket.events}
                            timelineDetailView={timelineDetailView}
                            privacyMasking={privacyMasking}
                            labels={{
                              all: t('timelineFilterAll'),
                              edits: t('timelineFilterEdits'),
                              reads: t('timelineFilterReads'),
                              thinking: t('timelineFilterThinking'),
                              shell: t('timelineFilterShell'),
                              expand: t('eventDetailExpandBtn'),
                              openFile: t('eventDetailOpenFileBtn'),
                              openDiff: t('eventDetailOpenDiffBtn'),
                              burst: t('timelineBurstItems'),
                              empty: t('timelineTurnEventsEmpty'),
                            }}
                            onClickEvent={handleClickEvent}
                            onOpenModal={handleOpenModal}
                            onOpenFile={handleOpenFile}
                            onOpenDiff={handleOpenDiff}
                          />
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
            ) : displayedBursts.length === 0 ? (
              <p className="p-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t('emptyTimeline')}
              </p>
            ) : (
              <>
                {displayedBursts.map((burst) => (
                  <FlatEventRow
                    key={burst.key}
                    burst={burst}
                    isInlineExpanded={
                      timelineDetailView === 'inline' && expandedEventId === burst.primary.id
                    }
                    isBurstExpanded={expandedBurstKey === burst.key}
                    timelineDetailView={timelineDetailView}
                    privacyMasking={privacyMasking}
                    expandLabel={t('eventDetailExpandBtn')}
                    openFileLabel={t('eventDetailOpenFileBtn')}
                    openDiffLabel={t('eventDetailOpenDiffBtn')}
                    burstLabel={t('timelineBurstItems')}
                    onClickEvent={handleClickEvent}
                    onToggleBurst={handleToggleBurst}
                    onOpenModal={handleOpenModal}
                    onOpenFile={handleOpenFile}
                    onOpenDiff={handleOpenDiff}
                  />
                ))}
                {visibleEventCount < collapsedBursts.length && (
                  <button
                    type="button"
                    onClick={() =>
                      setVisibleEventCount((prev) =>
                        Math.min(collapsedBursts.length, prev + VISIBLE_EVENTS_STEP)
                      )
                    }
                    className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--accent)',
                    }}
                  >
                    {t('timelineShowMore')} ({collapsedBursts.length - visibleEventCount})
                  </button>
                )}
              </>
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
