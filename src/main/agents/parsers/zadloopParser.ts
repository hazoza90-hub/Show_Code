import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type {
  CliChatSessionTranscript,
  CliChatTranscriptMessage,
  DiscoveredSession,
  SessionLoadMode,
  SessionTurnSummary,
} from '../../../shared/types/ipc.ts';
import {
  cleanPromptSnippet,
  mapGenericToolToEvents,
  normalizeUnixTimestampMs,
  type ParserHelpers,
} from './parserContext.ts';

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const LIVE_THRESHOLD_MS = 90_000;

export function resolveZadLoopSessionsRoot(): string | null {
  const appData = process.env.APPDATA;
  const home = homedir();
  const candidates = [
    appData ? join(appData, 'ZadLoop', 'harness', 'sessions') : '',
    join(home, '.zadloop', 'harness', 'sessions'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

/**
 * Decodes concatenated multi-frame ZSTD JSONL chunks (used by ZadLoop `session.v4.jsonl.zstd`).
 * Skips any trailing incomplete frame gracefully and returns `consumedBytes` for incremental tailing.
 */
export function decodeZstdFramesFromBuffer(buf: Buffer): {
  entries: Record<string, unknown>[];
  consumedBytes: number;
} {
  const offsets: number[] = [];
  let idx = 0;
  while ((idx = buf.indexOf(ZSTD_MAGIC, idx)) !== -1) {
    offsets.push(idx);
    idx += 4;
  }
  if (offsets.length === 0) {
    return { entries: [], consumedBytes: 0 };
  }

  const entries: Record<string, unknown>[] = [];
  let consumedBytes = offsets[0];

  for (let i = 0; i < offsets.length; i++) {
    const start = offsets[i];
    const end = offsets[i + 1] ?? buf.length;
    const isLast = i === offsets.length - 1;
    const slice = buf.subarray(start, end);
    try {
      const text = zstdDecompressSync(slice).toString('utf8');
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const parsedInFrame: Record<string, unknown>[] = [];
      let allLinesValid = lines.length > 0;

      for (const trimmed of lines) {
        if (!trimmed.startsWith('{')) {
          allLinesValid = false;
          continue;
        }
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') {
            parsedInFrame.push(parsed as Record<string, unknown>);
          } else {
            allLinesValid = false;
          }
        } catch {
          allLinesValid = false;
        }
      }

      if (isLast && !allLinesValid) {
        // Incomplete trailing frame while writer is flushing: do not consume bytes yet
        consumedBytes = start;
        break;
      }

      entries.push(...parsedInFrame);
      consumedBytes = end;
    } catch {
      if (isLast) {
        consumedBytes = start;
        break;
      }
    }
  }

  return { entries, consumedBytes };
}

const MAX_ZADLOOP_FILE_BYTES = 16 * 1024 * 1024;

export function decodeZadLoopSessionFile(filePath: string): Record<string, unknown>[] {
  if (!filePath || !existsSync(filePath)) return [];
  try {
    const st = statSync(filePath);
    if (st.size <= 0 || st.size > MAX_ZADLOOP_FILE_BYTES) {
      return [];
    }
    const buf = readFileSync(filePath);
    if (filePath.endsWith('.zstd') || buf.subarray(0, 4).equals(ZSTD_MAGIC)) {
      return decodeZstdFramesFromBuffer(buf).entries;
    }
    const text = buf.toString('utf8');
    const entries: Record<string, unknown>[] = [];
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('{')) continue;
      try {
        const parsed = JSON.parse(t);
        if (parsed && typeof parsed === 'object') entries.push(parsed as Record<string, unknown>);
      } catch {
        // Ignore
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function extractZadLoopTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const b of content) {
    if (b && typeof b === 'object' && typeof (b as Record<string, unknown>).text === 'string') {
      parts.push(String((b as Record<string, unknown>).text));
    }
  }
  return parts.join('\n').trim();
}

export interface ZadLoopParseState {
  cwd: string | null;
  model?: string;
}

export function parseZadLoopEntry(
  entry: Record<string, unknown>,
  state: ZadLoopParseState,
  helpers: ParserHelpers,
  toolOutputsByCallId?: Map<string, string>
): ShowCodeEventInput[] {
  const type = typeof entry.type === 'string' ? entry.type : '';
  const data =
    entry.data && typeof entry.data === 'object'
      ? (entry.data as Record<string, unknown>)
      : {};
  const ts = normalizeUnixTimestampMs(entry.time ?? entry.createdAt);

  if (type === 'session') {
    if (typeof entry.cwd === 'string' && entry.cwd.trim()) {
      state.cwd = resolve(entry.cwd);
      return [
        {
          type: 'workspace:detected',
          agent: 'zadloop',
          timestamp: ts,
          workspacePath: state.cwd,
        },
      ];
    }
    return [];
  }

  if (type === 'subagent/descriptor') {
    if (typeof data.agentModel === 'string' && data.agentModel) {
      state.model = data.agentModel;
    }
    return [];
  }

  if (type === 'user/message') {
    const rawText = extractZadLoopTextFromContent(data.content);
    const promptSummary = cleanPromptSnippet(rawText, 72);
    if (!promptSummary) return [];
    return [
      {
        type: 'turn:start',
        agent: 'zadloop',
        timestamp: ts,
        workspacePath: state.cwd ?? undefined,
        promptSummary,
        fullText: rawText,
      },
    ];
  }

  if (type === 'assistant/message') {
    const msg =
      data.message && typeof data.message === 'object'
        ? (data.message as Record<string, unknown>)
        : {};
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    const events: ShowCodeEventInput[] = [];
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
        events.push({
          type: 'agent:status',
          agent: 'zadloop',
          status: 'thinking',
          model: state.model,
          timestamp: ts,
          workspacePath: state.cwd ?? undefined,
          message: cleanPromptSnippet(b.text, 100) || 'Responding',
          fullText: b.text,
        });
      } else if (b.type === 'reasoning' && typeof b.text === 'string' && b.text.trim()) {
        events.push({
          type: 'agent:status',
          agent: 'zadloop',
          status: 'thinking',
          model: state.model,
          timestamp: ts,
          workspacePath: state.cwd ?? undefined,
          message: 'Thinking...',
          thinking: b.text,
        });
      }
    }
    return events;
  }

  if (type === 'tool/call') {
    const toolName = typeof data.name === 'string' ? data.name : '';
    const callId = typeof data.callId === 'string' ? data.callId : undefined;
    let input: Record<string, unknown> = {};
    if (typeof data.arguments === 'string') {
      try {
        const parsed = JSON.parse(data.arguments);
        if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>;
      } catch {
        // Ignore partial arguments
      }
    } else if (data.arguments && typeof data.arguments === 'object') {
      input = data.arguments as Record<string, unknown>;
    }
    const outputText = callId ? toolOutputsByCallId?.get(callId) : undefined;
    return mapGenericToolToEvents({
      agent: 'zadloop',
      toolName,
      input,
      outputText,
      cwd: state.cwd,
      model: state.model,
      timestamp: ts,
      callId,
      helpers,
    });
  }

  return [];
}

interface ZadLoopMetaCacheEntry {
  mtimeMs: number;
  workspace: string | null;
  title?: string;
  sessionId: string;
}
const zadLoopMetaCache = new Map<string, ZadLoopMetaCacheEntry>();

function readZadLoopHeaderMeta(filePath: string, mtimeMs: number): ZadLoopMetaCacheEntry {
  const cached = zadLoopMetaCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) return cached;

  const entries = decodeZadLoopSessionFile(filePath);
  let workspace: string | null = null;
  let title: string | undefined;
  let sessionId = basename(join(filePath, '..'));

  for (const e of entries) {
    if (e.type === 'session') {
      if (typeof e.id === 'string' && e.id) sessionId = e.id;
      if (typeof e.cwd === 'string' && e.cwd) workspace = resolve(e.cwd);
    } else if (e.type === 'session/title') {
      const data = e.data as Record<string, unknown> | undefined;
      if (data && typeof data.title === 'string' && !title) {
        title = cleanPromptSnippet(data.title);
      }
    } else if (e.type === 'user/message' && !title) {
      const data = e.data as Record<string, unknown> | undefined;
      const snippet = cleanPromptSnippet(extractZadLoopTextFromContent(data?.content));
      if (snippet) title = snippet;
    }
    if (workspace && title) break;
  }

  if (zadLoopMetaCache.size > 300) zadLoopMetaCache.clear();
  const meta = { mtimeMs, workspace, title, sessionId };
  zadLoopMetaCache.set(filePath, meta);
  return meta;
}

export function findZadLoopSessionFiles(rootDir?: string): Array<{ filePath: string; mtimeMs: number }> {
  const root = rootDir ?? resolveZadLoopSessionsRoot();
  if (!root || !existsSync(root)) return [];

  const files: Array<{ filePath: string; mtimeMs: number }> = [];
  const stack = [root];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let dirEntries;
    try {
      dirEntries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of dirEntries) {
      const full = join(cur, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === '_id-locks') continue;
        stack.push(full);
      } else if (ent.isFile() && /^session\.v\d+\.jsonl(\.zstd)?$/i.test(ent.name)) {
        try {
          const st = statSync(full);
          if (st.size > 0) files.push({ filePath: full, mtimeMs: st.mtimeMs });
        } catch {
          // Ignore
        }
      }
    }
  }
  return files.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function normalizeWs(p: string): string {
  const resolved = resolve(p).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function discoverZadLoopSessions(
  rootDir?: string,
  workspaceFilter?: string,
  now = Date.now(),
  limit = 40
): DiscoveredSession[] {
  const files = findZadLoopSessionFiles(rootDir);
  const filterKey = workspaceFilter ? normalizeWs(workspaceFilter) : null;
  const results: DiscoveredSession[] = [];

  for (const f of files.slice(0, limit * 3)) {
    const meta = readZadLoopHeaderMeta(f.filePath, f.mtimeMs);
    if (filterKey && (!meta.workspace || normalizeWs(meta.workspace) !== filterKey)) {
      continue;
    }
    results.push({
      id: `zadloop:${meta.sessionId}`,
      agent: 'zadloop',
      sessionFilePath: f.filePath,
      workspacePath: meta.workspace,
      workspaceName: meta.workspace ? basename(meta.workspace) : 'ZadLoop',
      title: meta.title,
      lastActiveAt: f.mtimeMs,
      isLive: now - f.mtimeMs < LIVE_THRESHOLD_MS,
    });
    if (results.length >= limit) break;
  }
  return results;
}

export function listZadLoopSessionTurns(filePath: string): SessionTurnSummary[] {
  const entries = decodeZadLoopSessionFile(filePath);
  const turns: SessionTurnSummary[] = [];
  for (const e of entries) {
    if (e.type !== 'user/message') continue;
    const data = (e.data as Record<string, unknown>) ?? {};
    const summary = cleanPromptSnippet(extractZadLoopTextFromContent(data.content), 72);
    if (!summary) continue;
    turns.push({
      turnIndex: turns.length + 1,
      promptSummary: summary,
      timestamp: normalizeUnixTimestampMs(e.time),
    });
  }
  return turns;
}

export function loadZadLoopSessionEvents(
  filePath: string,
  mode: SessionLoadMode,
  helpers: ParserHelpers,
  turnIndex?: number
): {
  events: ShowCodeEventInput[];
  totalTurns: number;
  loadedTurns: number;
  workspacePath: string | null;
} {
  const entries = decodeZadLoopSessionFile(filePath);
  const state: ZadLoopParseState = { cwd: null };
  const toolOutputs = new Map<string, string>();

  for (const e of entries) {
    if (e.type === 'session' && typeof e.cwd === 'string' && e.cwd) {
      state.cwd = resolve(e.cwd);
    } else if (e.type === 'tool/result') {
      const data = (e.data as Record<string, unknown>) ?? {};
      const msg = (data.message as Record<string, unknown>) ?? {};
      const callId = typeof msg.toolCallId === 'string' ? msg.toolCallId : '';
      const out = extractZadLoopTextFromContent(msg.content);
      if (callId && out) toolOutputs.set(callId, out);
    }
  }

  const entryTurn: number[] = [];
  let turnCounter = 0;
  for (const e of entries) {
    if (e.type === 'user/message') {
      const data = (e.data as Record<string, unknown>) ?? {};
      if (cleanPromptSnippet(extractZadLoopTextFromContent(data.content))) {
        turnCounter += 1;
      }
    }
    entryTurn.push(turnCounter);
  }

  const totalTurns = turnCounter;
  let target = entries;
  let loadedTurns = totalTurns;

  if (mode === 'single-turn' && turnIndex && turnIndex >= 1 && totalTurns > 0) {
    target = entries.filter((_, i) => entryTurn[i] === turnIndex);
    loadedTurns = turnIndex <= totalTurns ? 1 : 0;
  } else if (mode === 'last-3-turns' && totalTurns > 3) {
    const minTurn = totalTurns - 2;
    target = entries.filter((_, i) => entryTurn[i] >= minTurn);
    loadedTurns = 3;
  }

  const events: ShowCodeEventInput[] = [];
  for (const e of target) {
    events.push(...parseZadLoopEntry(e, state, helpers, toolOutputs));
  }
  return { events, totalTurns, loadedTurns, workspacePath: state.cwd };
}

export function extractZadLoopChatTranscript(
  filePath: string
): CliChatSessionTranscript | null {
  const entries = decodeZadLoopSessionFile(filePath);
  if (entries.length === 0) return null;
  let sessionId = basename(join(filePath, '..'));
  let ws: string | null = null;
  let title: string | undefined;
  const messages: CliChatTranscriptMessage[] = [];

  for (const e of entries) {
    const ts = normalizeUnixTimestampMs(e.time ?? e.createdAt);
    if (e.type === 'session') {
      if (typeof e.id === 'string') sessionId = e.id;
      if (typeof e.cwd === 'string' && e.cwd) ws = resolve(e.cwd);
    } else if (e.type === 'session/title') {
      const d = (e.data as Record<string, unknown>) ?? {};
      if (typeof d.title === 'string') title = cleanPromptSnippet(d.title, 60);
    } else if (e.type === 'user/message') {
      const d = (e.data as Record<string, unknown>) ?? {};
      const txt = extractZadLoopTextFromContent(d.content).trim();
      if (txt && !txt.startsWith('<system-reminder>')) {
        messages.push({ role: 'user', text: txt, timestamp: ts });
      }
    } else if (e.type === 'assistant/message') {
      const d = (e.data as Record<string, unknown>) ?? {};
      const msg = (d.message as Record<string, unknown>) ?? {};
      const blocks = Array.isArray(msg.content) ? msg.content : [];
      const texts: string[] = [];
      const thinkings: string[] = [];
      const tools: string[] = [];
      for (const b of blocks) {
        if (!b || typeof b !== 'object') continue;
        const rec = b as Record<string, unknown>;
        if (rec.type === 'text' && typeof rec.text === 'string' && rec.text.trim()) {
          texts.push(rec.text.trim());
        } else if (rec.type === 'reasoning' && typeof rec.text === 'string' && rec.text.trim()) {
          thinkings.push(rec.text.trim());
        } else if (rec.type === 'tool-call' && typeof rec.name === 'string') {
          tools.push(rec.name);
        }
      }
      if (texts.length > 0 || tools.length > 0) {
        messages.push({
          role: 'assistant',
          text: texts.join('\n'),
          thinking: thinkings.length > 0 ? thinkings.join('\n') : undefined,
          tools: tools.length > 0 ? tools : undefined,
          timestamp: ts,
        });
      }
    }
  }

  return {
    sessionId: `zadloop:${sessionId}`,
    cliResumeId: null,
    agent: 'zadloop',
    title: title || cleanPromptSnippet(messages[0]?.text ?? sessionId, 60) || sessionId,
    workspacePath: ws,
    messages,
  };
}
