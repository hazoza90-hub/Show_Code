import {
  closeSync,
  openSync,
  readSync,
  statSync,
  watch,
  type FSWatcher,
} from 'node:fs';
import { basename } from 'node:path';
import type {
  CliAgentId,
  CliChatSessionTranscript,
  CliChatTranscriptMessage,
  SessionTurnSummary,
} from '../../shared/types/ipc.ts';

export interface JsonlTailerOptions {
  startAtEnd?: boolean;
  pollIntervalMs?: number;
}

/**
 * Incremental byte-offset JSONL tailer using fs.watch + a lightweight stat heartbeat
 * so appended lines on Windows NTFS are delivered in ~10-150ms without re-reading old history.
 */
export class JsonlTailer {
  private readonly filePath: string;
  private readonly onLine: (obj: unknown, rawLine: string) => void;
  private readonly startAtEnd: boolean;
  private readonly pollIntervalMs: number;

  private byteOffset = 0;
  private remainder = '';
  private watcher: FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private reading = false;
  private stopped = true;

  constructor(
    filePath: string,
    onLine: (obj: unknown, rawLine: string) => void,
    options: JsonlTailerOptions = {}
  ) {
    this.filePath = filePath;
    this.onLine = onLine;
    this.startAtEnd = options.startAtEnd ?? true;
    this.pollIntervalMs = options.pollIntervalMs ?? 150;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;

    try {
      const st = statSync(this.filePath);
      this.byteOffset = this.startAtEnd ? st.size : 0;
    } catch {
      this.byteOffset = 0;
    }

    if (!this.startAtEnd) {
      this.readNewBytes();
    }

    try {
      this.watcher = watch(this.filePath, () => {
        this.readNewBytes();
      });
      this.watcher.on('error', () => {
        // Keep polling fallback active if watch fails
      });
    } catch {
      // Fallback to poll timer only
    }

    this.pollTimer = setInterval(() => {
      this.readNewBytes();
    }, this.pollIntervalMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // Ignore
      }
      this.watcher = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /**
   * Synchronously reads any newly appended bytes since the last byteOffset.
   */
  readNewBytes(): void {
    if (this.stopped || this.reading) return;
    this.reading = true;

    try {
      let size = 0;
      try {
        size = statSync(this.filePath).size;
      } catch {
        return;
      }

      if (size < this.byteOffset) {
        this.byteOffset = 0;
        this.remainder = '';
      }
      if (size === this.byteOffset) return;

      const delta = size - this.byteOffset;
      const buffer = Buffer.allocUnsafe(delta);
      let fd: number | null = null;
      let bytesRead = 0;
      try {
        fd = openSync(this.filePath, 'r');
        bytesRead = readSync(fd, buffer, 0, delta, this.byteOffset);
      } finally {
        if (fd !== null) {
          closeSync(fd);
        }
      }

      if (bytesRead <= 0) return;
      this.byteOffset += bytesRead;

      const chunk = this.remainder + buffer.subarray(0, bytesRead).toString('utf-8');
      const lines = chunk.split('\n');
      this.remainder = lines.pop() ?? '';

      for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        try {
          const parsed: unknown = JSON.parse(trimmed);
          this.onLine(parsed, trimmed);
        } catch {
          // Ignore malformed/incomplete JSON line safely
        }
      }
    } finally {
      this.reading = false;
    }
  }
}

export interface ExtractedTurnsResult {
  entries: unknown[];
  totalTurns: number;
  loadedTurns: number;
  hasMoreTurns: boolean;
}

/**
 * Reads up to `maxTailBytes` (or 16MB for full sessions) from the end of a JSONL session
 * file and slices from the start of the most recent `turnCount` turns (or `'all'`).
 */
export function extractRecentTurnsJsonlLines(
  filePath: string,
  isTurnStartEntry: (obj: unknown) => boolean,
  turnCount: number | 'all' = 3,
  maxTailBytes = 6_000_000
): ExtractedTurnsResult {
  let size = 0;
  try {
    size = statSync(filePath).size;
  } catch {
    return { entries: [], totalTurns: 0, loadedTurns: 0, hasMoreTurns: false };
  }
  if (size <= 0) {
    return { entries: [], totalTurns: 0, loadedTurns: 0, hasMoreTurns: false };
  }

  const effectiveMaxBytes = turnCount === 'all' ? 16_000_000 : maxTailBytes;
  const readLen = Math.min(size, effectiveMaxBytes);
  const startOffset = size - readLen;
  const buffer = Buffer.allocUnsafe(readLen);

  let fd: number | null = null;
  let bytesRead = 0;
  try {
    fd = openSync(filePath, 'r');
    bytesRead = readSync(fd, buffer, 0, readLen, startOffset);
  } catch {
    return { entries: [], totalTurns: 0, loadedTurns: 0, hasMoreTurns: false };
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }

  if (bytesRead <= 0) {
    return { entries: [], totalTurns: 0, loadedTurns: 0, hasMoreTurns: false };
  }

  const rawText = buffer.subarray(0, bytesRead).toString('utf-8');
  const lines = rawText.split('\n');
  if (startOffset > 0 && lines.length > 0) {
    lines.shift();
  }

  const parsed: unknown[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      parsed.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed line safely
    }
  }

  if (parsed.length === 0) {
    return { entries: [], totalTurns: 0, loadedTurns: 0, hasMoreTurns: false };
  }

  const turnIndices: number[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    if (isTurnStartEntry(parsed[i])) {
      turnIndices.push(i);
    }
  }

  if (turnIndices.length === 0) {
    return {
      entries: turnCount === 'all' ? parsed : parsed.slice(-120),
      totalTurns: 1,
      loadedTurns: 1,
      hasMoreTurns: turnCount !== 'all' && parsed.length > 120,
    };
  }

  if (turnCount === 'all') {
    return {
      entries: parsed,
      totalTurns: turnIndices.length,
      loadedTurns: turnIndices.length,
      hasMoreTurns: false,
    };
  }

  const safeCount = Math.max(1, turnCount);
  const startTurnPos = Math.max(0, turnIndices.length - safeCount);
  const sliceIdx = turnIndices[startTurnPos];
  const loadedTurns = turnIndices.length - startTurnPos;

  return {
    entries: parsed.slice(sliceIdx),
    totalTurns: turnIndices.length,
    loadedTurns,
    hasMoreTurns: startTurnPos > 0 || startOffset > 0,
  };
}

/**
 * Reads up to the last `maxTailBytes` of a JSONL session file and slices from the
 * most recent user prompt/turn boundary onward so mid-session attaches hydrate the
 * active turn without replaying stale old history.
 */
export function extractLastTurnJsonlLines(
  filePath: string,
  isTurnStartEntry: (obj: unknown) => boolean,
  maxTailBytes = 2_000_000
): unknown[] {
  return extractRecentTurnsJsonlLines(filePath, isTurnStartEntry, 1, maxTailBytes).entries;
}

function readParsedJsonlEntries(filePath: string, maxBytes: number): unknown[] {
  let size = 0;
  try {
    size = statSync(filePath).size;
  } catch {
    return [];
  }
  if (size <= 0) return [];

  const readLen = Math.min(size, maxBytes);
  const startOffset = size - readLen;
  const buffer = Buffer.allocUnsafe(readLen);

  let fd: number | null = null;
  let bytesRead = 0;
  try {
    fd = openSync(filePath, 'r');
    bytesRead = readSync(fd, buffer, 0, readLen, startOffset);
  } catch {
    return [];
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }

  if (bytesRead <= 0) return [];
  const rawText = buffer.subarray(0, bytesRead).toString('utf-8');
  const lines = rawText.split('\n');
  if (startOffset > 0 && lines.length > 0) {
    lines.shift();
  }

  const parsed: unknown[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      parsed.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed line safely
    }
  }
  return parsed;
}

/**
 * Extracts chronological 1-based summaries of every user turn in a JSONL log.
 */
export function extractSessionTurnSummaries(
  filePath: string,
  isTurnStartEntry: (obj: unknown) => boolean,
  extractPrompt: (obj: unknown) => string,
  maxBytes = 12_000_000
): SessionTurnSummary[] {
  const parsed = readParsedJsonlEntries(filePath, maxBytes);
  if (parsed.length === 0) return [];

  const turns: SessionTurnSummary[] = [];
  let turnIndex = 0;
  for (const entry of parsed) {
    if (!isTurnStartEntry(entry)) continue;
    turnIndex += 1;
    const rawPrompt = extractPrompt(entry).replace(/\s+/g, ' ').trim();
    const promptSummary =
      rawPrompt.length <= 84 ? rawPrompt : `${rawPrompt.slice(0, 83).trimEnd()}…`;
    const rec = entry as Record<string, unknown>;
    let ts: number | undefined;
    if (typeof rec.timestamp === 'number') {
      ts = rec.timestamp;
    } else if (typeof rec.timestamp === 'string') {
      const d = Date.parse(rec.timestamp);
      if (Number.isFinite(d)) ts = d;
    }
    turns.push({
      turnIndex,
      promptSummary: promptSummary || `Turn #${turnIndex}`,
      timestamp: ts,
    });
  }
  return turns;
}

/**
 * Extracts only the entries belonging to a single 1-based turn index.
 */
export function extractSingleTurnJsonlLines(
  filePath: string,
  isTurnStartEntry: (obj: unknown) => boolean,
  targetTurnIndex: number,
  maxBytes = 12_000_000
): { entries: unknown[]; totalTurns: number } {
  const parsed = readParsedJsonlEntries(filePath, maxBytes);
  if (parsed.length === 0) return { entries: [], totalTurns: 0 };

  const turnIndices: number[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    if (isTurnStartEntry(parsed[i])) {
      turnIndices.push(i);
    }
  }

  const totalTurns = turnIndices.length;
  if (totalTurns === 0 || targetTurnIndex < 1 || targetTurnIndex > totalTurns) {
    return { entries: [], totalTurns };
  }

  const startIdx = turnIndices[targetTurnIndex - 1];
  const endIdx = targetTurnIndex < totalTurns ? turnIndices[targetTurnIndex] : parsed.length;
  return {
    entries: parsed.slice(startIdx, endIdx),
    totalTurns,
  };
}

function cleanTranscriptPromptText(raw: string): string {
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '')
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .trim();
}

function parseEntryTimestampMs(rec: Record<string, unknown>, fallback: number): number {
  if (typeof rec.timestamp === 'number' && Number.isFinite(rec.timestamp)) {
    return rec.timestamp;
  }
  if (typeof rec.timestamp === 'string') {
    const d = Date.parse(rec.timestamp);
    if (Number.isFinite(d)) return d;
  }
  return fallback;
}

/**
 * Extracts a clean user/assistant chat transcript and CLI resume session ID
 * from Antigravity, Claude Code, or Codex JSONL session logs.
 */
export function extractSessionChatTranscriptFromFile(
  filePath: string,
  agent: 'antigravity' | 'claude-code' | 'codex',
  sessionId: string,
  fallbackTitle: string,
  workspacePath: string | null,
  maxBytes = 8_000_000
): CliChatSessionTranscript {
  const cliAgent: CliAgentId =
    agent === 'claude-code' ? 'claude' : agent === 'codex' ? 'codex' : 'agy';
  const parsed = readParsedJsonlEntries(filePath, maxBytes);
  const messages: CliChatTranscriptMessage[] = [];
  let cliResumeId: string | null = null;
  let seqTs = Date.now() - parsed.length * 10;

  if (agent === 'claude-code') {
    const fileStem = basename(filePath, '.jsonl');
    if (fileStem) cliResumeId = fileStem;

    for (const raw of parsed) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      seqTs += 1;
      const ts = parseEntryTimestampMs(rec, seqTs);
      if (typeof rec.sessionId === 'string' && rec.sessionId) {
        cliResumeId = rec.sessionId;
      } else if (typeof rec.session_id === 'string' && rec.session_id) {
        cliResumeId = rec.session_id;
      }

      if (rec.type === 'user' && !rec.isMeta) {
        const msg = (rec.message as Record<string, unknown>) ?? {};
        let text = '';
        if (typeof msg.content === 'string') {
          text = msg.content;
        } else if (Array.isArray(msg.content)) {
          const texts: string[] = [];
          for (const block of msg.content) {
            if (
              block &&
              typeof block === 'object' &&
              (block as Record<string, unknown>).type === 'text' &&
              typeof (block as Record<string, unknown>).text === 'string'
            ) {
              texts.push(String((block as Record<string, unknown>).text));
            }
          }
          text = texts.join('\n').trim();
        }
        const cleaned = cleanTranscriptPromptText(text);
        if (cleaned) {
          messages.push({ role: 'user', text: cleaned, timestamp: ts });
        }
      } else if (rec.type === 'assistant') {
        const msg = (rec.message as Record<string, unknown>) ?? {};
        const content = msg.content;
        const textParts: string[] = [];
        const thinkingParts: string[] = [];
        const tools: string[] = [];

        if (typeof content === 'string') {
          textParts.push(content);
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
              textParts.push(b.text.trim());
            } else if (
              b.type === 'thinking' &&
              typeof b.thinking === 'string' &&
              b.thinking.trim()
            ) {
              thinkingParts.push(b.thinking.trim());
            } else if (b.type === 'tool_use' && typeof b.name === 'string') {
              const input = (b.input as Record<string, unknown>) ?? {};
              const target =
                (typeof input.file_path === 'string' && input.file_path) ||
                (typeof input.path === 'string' && input.path) ||
                (typeof input.command === 'string' && input.command.slice(0, 60)) ||
                '';
              const shortTarget = target
                ? target.split(/[/\\]/).pop() ?? target
                : '';
              tools.push(shortTarget ? `${b.name}: ${shortTarget}` : b.name);
            }
          }
        }

        const text = textParts.join('\n').trim();
        const thinking = thinkingParts.join('\n').trim();
        if (text || thinking || tools.length > 0) {
          messages.push({
            role: 'assistant',
            text,
            ...(thinking ? { thinking } : {}),
            ...(tools.length > 0 ? { tools } : {}),
            timestamp: ts,
          });
        }
      }
    }
  } else if (agent === 'codex') {
    const fileStem = basename(filePath, '.jsonl');
    const uuidMatch = fileStem.match(/([0-9a-f]{8}-[0-9a-f-]{27,})$/i);
    if (uuidMatch) cliResumeId = uuidMatch[1];

    for (const raw of parsed) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      seqTs += 1;
      const ts = parseEntryTimestampMs(rec, seqTs);
      const payload = (rec.payload as Record<string, unknown>) ?? {};

      if (rec.type === 'session_meta' && typeof payload.id === 'string' && payload.id) {
        cliResumeId = payload.id;
      } else if (rec.type === 'event_msg' && payload.type === 'user_message') {
        const msgText = typeof payload.message === 'string' ? payload.message.trim() : '';
        if (msgText) {
          messages.push({ role: 'user', text: msgText, timestamp: ts });
        }
      } else if (rec.type === 'event_msg' && payload.type === 'agent_message') {
        const msgText = typeof payload.message === 'string' ? payload.message.trim() : '';
        if (msgText) {
          messages.push({ role: 'assistant', text: msgText, timestamp: ts });
        }
      } else if (
        rec.type === 'response_item' &&
        (payload.role === 'user' || payload.role === 'assistant')
      ) {
        const role = payload.role === 'user' ? 'user' : 'assistant';
        const parts: string[] = [];
        if (typeof payload.content === 'string') {
          parts.push(payload.content);
        } else if (Array.isArray(payload.content)) {
          for (const c of payload.content) {
            if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
              parts.push(String((c as Record<string, unknown>).text));
            }
          }
        }
        const combined = parts.join('\n').trim();
        if (combined && !combined.startsWith('<INSTRUCTIONS>')) {
          messages.push({ role, text: combined, timestamp: ts });
        }
      }
    }
  } else {
    // Antigravity JSONL
    const stem = basename(filePath, '.jsonl');
    if (stem) cliResumeId = stem;

    for (const raw of parsed) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      seqTs += 1;
      const ts = parseEntryTimestampMs(rec, seqTs);

      if (rec.type === 'USER_INPUT' && typeof rec.content === 'string') {
        const cleaned = cleanTranscriptPromptText(rec.content);
        if (cleaned) {
          messages.push({ role: 'user', text: cleaned, timestamp: ts });
        }
      } else if (rec.type === 'PLANNER_RESPONSE') {
        const text = typeof rec.response === 'string' ? rec.response.trim() : '';
        const thinking = typeof rec.thinking === 'string' ? rec.thinking.trim() : '';
        const tools: string[] = [];
        if (Array.isArray(rec.tool_calls)) {
          for (const call of rec.tool_calls) {
            if (!call || typeof call !== 'object') continue;
            const c = call as Record<string, unknown>;
            if (typeof c.name === 'string') {
              tools.push(c.name);
            }
          }
        }
        if (text || thinking || tools.length > 0) {
          messages.push({
            role: 'assistant',
            text,
            ...(thinking ? { thinking } : {}),
            ...(tools.length > 0 ? { tools } : {}),
            timestamp: ts,
          });
        }
      }
    }
  }

  const deduped: CliChatTranscriptMessage[] = [];
  for (const m of messages) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.role === m.role && prev.text === m.text && !m.thinking && !m.tools?.length) {
      continue;
    }
    deduped.push(m);
  }

  return {
    sessionId,
    cliResumeId,
    agent: cliAgent,
    title: fallbackTitle,
    workspacePath,
    messages: deduped.slice(-60),
  };
}
