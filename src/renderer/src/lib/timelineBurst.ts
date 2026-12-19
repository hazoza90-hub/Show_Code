import type { ShowCodeEvent } from '../../../shared/types/events';

export type TimelineCategoryFilter = 'all' | 'edits' | 'reads' | 'thinking' | 'shell';
export type TimelineEventCategory = Exclude<TimelineCategoryFilter, 'all'>;

export interface TimelineBurstEntry {
  key: string;
  primary: ShowCodeEvent;
  items: ShowCodeEvent[];
  category: TimelineEventCategory;
}

export function classifyTimelineEvent(event: ShowCodeEvent): TimelineEventCategory {
  switch (event.type) {
    case 'file:edit:apply':
    case 'file:edit:start':
    case 'file:create':
    case 'file:delete':
      return 'edits';
    case 'file:open':
    case 'file:read':
    case 'file:cursor':
    case 'file:close':
    case 'workspace:external-read':
      return 'reads';
    case 'terminal:run':
    case 'terminal:output':
      return 'shell';
    case 'agent:status':
    case 'turn:start':
    case 'agent:search':
    case 'workspace:detected':
    case 'workspace:activity-prompt':
    default:
      return 'thinking';
  }
}

export function getTimelineCategoryAccent(category: TimelineEventCategory): string {
  switch (category) {
    case 'edits':
      return 'var(--edit-add)';
    case 'reads':
      return '#38bdf8';
    case 'thinking':
      return '#a855f7';
    case 'shell':
      return '#f59e0b';
  }
}

function getBurstMergeKey(event: ShowCodeEvent): string | null {
  if (event.type === 'terminal:output') {
    return `term_out|${event.agent}`;
  }
  if (
    event.type === 'file:read' ||
    event.type === 'file:cursor' ||
    (event.type === 'file:open' && event.mode === 'read')
  ) {
    return `read|${event.agent}|${event.filePath.toLowerCase()}`;
  }
  if (event.type === 'agent:status') {
    return `status|${event.agent}|${event.status}|${event.message ?? ''}`;
  }
  return null;
}

/**
 * Collapses consecutive repetitive events (terminal output bursts, repeated reads
 * of the same file, identical status updates) while keeping distinct edits, creates,
 * deletes, turns, and commands uncollapsed in exact chronological order.
 */
export function collapseTimelineBursts(events: ShowCodeEvent[]): TimelineBurstEntry[] {
  const out: TimelineBurstEntry[] = [];
  let prevMergeKey: string | null = null;

  for (const event of events) {
    const mergeKey = getBurstMergeKey(event);
    const prev = out[out.length - 1];
    if (mergeKey !== null && mergeKey === prevMergeKey && prev) {
      prev.items.push(event);
      continue;
    }
    prevMergeKey = mergeKey;
    out.push({
      key: event.id,
      primary: event,
      items: [event],
      category: classifyTimelineEvent(event),
    });
  }

  return out;
}
