import type { ShowCodeEvent } from '../../../shared/types/events';

export interface GroupedTurnBucket {
  turnIndex: number;
  promptSummary: string;
  timestamp: number;
  events: ShowCodeEvent[];
}

/**
 * Groups a flat event stream into turn buckets using `turn:start` boundaries.
 * Returns chronological ascending groups so callers can reverse for newest-first display.
 */
export function groupEventsByTurn(events: ShowCodeEvent[]): GroupedTurnBucket[] {
  if (events.length === 0) return [];

  const chronological = [...events].sort((a, b) => a.timestamp - b.timestamp);
  const buckets: GroupedTurnBucket[] = [];
  let current: GroupedTurnBucket | null = null;
  let seq = 0;

  for (const evt of chronological) {
    if (evt.type === 'turn:start') {
      seq += 1;
      const summary =
        evt.promptSummary || evt.fullText || `Request #${seq}`;
      current = {
        turnIndex: seq,
        promptSummary: summary.replace(/\s+/g, ' ').trim(),
        timestamp: evt.timestamp,
        events: [evt],
      };
      buckets.push(current);
      continue;
    }

    if (!current) {
      seq += 1;
      current = {
        turnIndex: seq,
        promptSummary: `Request #${seq}`,
        timestamp: evt.timestamp,
        events: [],
      };
      buckets.push(current);
    }
    current.events.push(evt);
  }

  return buckets;
}
