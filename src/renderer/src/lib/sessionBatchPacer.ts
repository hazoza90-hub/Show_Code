import type { ShowCodeEvent } from '../../../shared/types/events';

/**
 * Splits a hydrated session event batch into smooth, frame-friendly chunks
 * while keeping contiguous events for the same file atomic and attaching
 * trailing status events (such as final `idle`) to the final chunk.
 */
export function splitHydratedRevealChunks(
  events: ShowCodeEvent[],
  targetSteps = 6
): ShowCodeEvent[][] {
  if (events.length === 0) return [];
  if (events.length <= 12 || targetSteps <= 1) return [events];

  // Peel off trailing agent:status events so they always land in the final chunk
  let bodyEnd = events.length;
  while (bodyEnd > 0 && events[bodyEnd - 1]?.type === 'agent:status') {
    bodyEnd -= 1;
  }
  const body = events.slice(0, bodyEnd);
  const trailingStatus = events.slice(bodyEnd);

  if (body.length === 0) {
    return [events];
  }

  // Group contiguous events sharing the same filePath so file open + edit/read stay atomic
  const groups: ShowCodeEvent[][] = [];
  let currentGroup: ShowCodeEvent[] = [];
  let currentFileKey: string | null = null;

  for (const evt of body) {
    const fileKey = 'filePath' in evt && evt.filePath ? evt.filePath : null;
    if (currentGroup.length === 0) {
      currentGroup.push(evt);
      currentFileKey = fileKey;
    } else if (fileKey !== null && fileKey === currentFileKey) {
      currentGroup.push(evt);
    } else {
      groups.push(currentGroup);
      currentGroup = [evt];
      currentFileKey = fileKey;
    }
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  const chunkCount = Math.min(targetSteps, groups.length);
  if (chunkCount <= 1) {
    return [events];
  }

  const totalBodyEvents = body.length;
  const targetSize = Math.ceil(totalBodyEvents / chunkCount);
  const chunks: ShowCodeEvent[][] = [];
  let bucket: ShowCodeEvent[] = [];

  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i]!;
    const remainingGroups = groups.length - i;
    const remainingSlots = chunkCount - chunks.length;

    if (
      bucket.length > 0 &&
      remainingSlots > 1 &&
      (bucket.length + group.length > targetSize || remainingGroups < remainingSlots)
    ) {
      chunks.push(bucket);
      bucket = [];
    }

    for (const evt of group) {
      bucket.push(evt);
    }
  }

  if (bucket.length > 0) {
    chunks.push(bucket);
  }

  if (trailingStatus.length > 0) {
    const last = chunks[chunks.length - 1];
    if (last) {
      for (const evt of trailingStatus) {
        last.push(evt);
      }
    } else {
      chunks.push(trailingStatus);
    }
  }

  return chunks;
}
