import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const LIVE_THRESHOLD_MS = 90_000;

export function resolveHermesDbPaths(): string[] {
  const home = homedir();
  const localAppData = process.env.LOCALAPPDATA;
  const appData = process.env.APPDATA;
  const candidates = [
    localAppData ? join(localAppData, 'hermes', 'state.db') : '',
    join(home, '.hermes', 'state.db'),
    appData ? join(appData, 'hermes', 'state.db') : '',
  ].filter(Boolean);

  const seen = new Set<string>();
  const existing: string[] = [];
  for (const c of candidates) {
    const key = process.platform === 'win32' ? c.toLowerCase() : c;
    if (!seen.has(key) && existsSync(c)) {
      seen.add(key);
      existing.push(c);
    }
  }
  return existing;
}

function openReadOnlySqlite(dbPath: string): DatabaseSync | null {
  if (!dbPath || !existsSync(dbPath)) return null;
  try {
    return new DatabaseSync(dbPath, { open: true, readOnly: true });
  } catch {
    return null;
  }
}

function normalizeWs(p: string): string {
  const resolved = resolve(p).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInternalHermesBanner(text: string): boolean {
  const t = text.trim();
  return t.startsWith('[System:') || t.startsWith('<system');
}

export function discoverHermesSessions(
  dbPath: string,
  limit = 60,
  workspaceFilter?: string,
  now = Date.now()
): DiscoveredSession[] {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return [];

  try {
    const scanLimit = workspaceFilter ? Math.max(limit * 5, 300) : limit;
    const rows = db
      .prepare(
        `SELECT id, source, model, started_at, ended_at, cwd, git_repo_root, title
         FROM sessions
         ORDER BY COALESCE(ended_at, started_at) DESC
         LIMIT ?`
      )
      .all(scanLimit) as Array<{
      id?: string;
      source?: string;
      model?: string | null;
      started_at?: number | null;
      ended_at?: number | null;
      cwd?: string | null;
      git_repo_root?: string | null;
      title?: string | null;
    }>;

    const filterKey = workspaceFilter ? normalizeWs(workspaceFilter) : null;
    const results: DiscoveredSession[] = [];

    for (const row of rows) {
      if (!row.id) continue;
      const rawWs = row.cwd || row.git_repo_root || null;
      const ws = rawWs ? resolve(rawWs) : null;
      if (filterKey && (!ws || normalizeWs(ws) !== filterKey)) {
        continue;
      }
      const lastActiveAt = normalizeUnixTimestampMs(row.ended_at ?? row.started_at);
      results.push({
        id: `hermes:${row.id}`,
        agent: 'hermes',
        sessionFilePath: `sqlite::${dbPath}::${row.id}`,
        workspacePath: ws,
        workspaceName: ws ? basename(ws) : 'Hermes Agent',
        title: row.title ? cleanPromptSnippet(row.title) : undefined,
        lastActiveAt,
        isLive: now - lastActiveAt < LIVE_THRESHOLD_MS,
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch {
    return [];
  } finally {
    db.close();
  }
}

interface HermesMessageRow {
  id: number;
  role: string;
  content: string | null;
  tool_call_id?: string | null;
  tool_calls?: string | null;
  tool_name?: string | null;
  timestamp?: number | null;
  created_at?: number | null;
}

function parseToolCallsJson(raw: string | null | undefined): Array<{
  id?: string;
  name: string;
  input: Record<string, unknown>;
}> {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: Array<{ id?: string; name: string; input: Record<string, unknown> }> = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const fn =
        rec.function && typeof rec.function === 'object'
          ? (rec.function as Record<string, unknown>)
          : rec;
      const name = typeof fn.name === 'string' ? fn.name : '';
      if (!name) continue;
      let input: Record<string, unknown> = {};
      const rawArgs = fn.arguments ?? fn.input;
      if (typeof rawArgs === 'string') {
        try {
          const parsed = JSON.parse(rawArgs);
          if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>;
        } catch {
          // Ignore invalid JSON arguments
        }
      } else if (rawArgs && typeof rawArgs === 'object') {
        input = rawArgs as Record<string, unknown>;
      }
      out.push({
        id: typeof rec.id === 'string' ? rec.id : undefined,
        name,
        input,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function parseHermesMessageRowToEvents(
  row: HermesMessageRow,
  workspacePath: string | null,
  model: string | undefined,
  helpers: ParserHelpers,
  toolOutputsByCallId?: Map<string, string>
): ShowCodeEventInput[] {
  const ts = normalizeUnixTimestampMs(row.timestamp ?? row.created_at);
  const events: ShowCodeEventInput[] = [];
  const text = typeof row.content === 'string' ? row.content.trim() : '';

  if (row.role === 'user') {
    if (!text || isInternalHermesBanner(text)) return [];
    const promptSummary = cleanPromptSnippet(text, 72);
    if (!promptSummary) return [];
    events.push({
      type: 'turn:start',
      agent: 'hermes',
      timestamp: ts,
      workspacePath: workspacePath ?? undefined,
      promptSummary,
      fullText: text,
    });
    return events;
  }

  if (row.role === 'assistant') {
    if (text) {
      events.push({
        type: 'agent:status',
        agent: 'hermes',
        status: 'thinking',
        model,
        timestamp: ts,
        workspacePath: workspacePath ?? undefined,
        message: cleanPromptSnippet(text, 100) || 'Responding',
        fullText: text,
      });
    }
    const calls = parseToolCallsJson(row.tool_calls);
    for (const c of calls) {
      const outputText = c.id ? toolOutputsByCallId?.get(c.id) : undefined;
      events.push(
        ...mapGenericToolToEvents({
          agent: 'hermes',
          toolName: c.name,
          input: c.input,
          outputText,
          cwd: workspacePath,
          model,
          timestamp: ts,
          callId: c.id,
          helpers,
        })
      );
    }
    return events;
  }

  return [];
}

const MAX_HERMES_MESSAGES = 1500;
const MAX_HERMES_TRANSCRIPT_MESSAGES = 200;
const MAX_HERMES_POLL_MESSAGES = 200;

function queryHermesMessages(
  db: DatabaseSync,
  rawSessionId: string,
  limit = MAX_HERMES_MESSAGES
): HermesMessageRow[] {
  const rows = db
    .prepare(
      'SELECT id, role, content, tool_call_id, tool_calls, tool_name FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?'
    )
    .all(rawSessionId, limit) as unknown as HermesMessageRow[];
  return rows.reverse();
}

export function listHermesSessionTurns(
  dbPath: string,
  rawSessionId: string
): SessionTurnSummary[] {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return [];
  try {
    const sess = db
      .prepare('SELECT started_at FROM sessions WHERE id = ? LIMIT 1')
      .get(rawSessionId) as { started_at?: number } | undefined;
    const baseTs = normalizeUnixTimestampMs(sess?.started_at);
    const rows = queryHermesMessages(db, rawSessionId);
    const turns: SessionTurnSummary[] = [];
    for (const row of rows) {
      if (row.role !== 'user' || !row.content) continue;
      if (isInternalHermesBanner(row.content)) continue;
      const summary = cleanPromptSnippet(row.content, 72);
      if (!summary) continue;
      turns.push({
        turnIndex: turns.length + 1,
        promptSummary: summary,
        timestamp: baseTs,
      });
    }
    return turns;
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export function loadHermesSessionEvents(
  dbPath: string,
  rawSessionId: string,
  mode: SessionLoadMode,
  helpers: ParserHelpers,
  turnIndex?: number
): {
  events: ShowCodeEventInput[];
  totalTurns: number;
  loadedTurns: number;
  workspacePath: string | null;
} {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return { events: [], totalTurns: 0, loadedTurns: 0, workspacePath: null };
  try {
    const sess = db
      .prepare('SELECT cwd, git_repo_root, model, started_at FROM sessions WHERE id = ? LIMIT 1')
      .get(rawSessionId) as
      | { cwd?: string | null; git_repo_root?: string | null; model?: string | null; started_at?: number }
      | undefined;
    const rawWs = sess?.cwd || sess?.git_repo_root || null;
    const workspacePath = rawWs ? resolve(rawWs) : null;
    const model = sess?.model ?? undefined;
    const baseTs = normalizeUnixTimestampMs(sess?.started_at);

    const rows = queryHermesMessages(db, rawSessionId);
    const toolOutputs = new Map<string, string>();
    for (const r of rows) {
      if (r.role === 'tool' && r.tool_call_id && typeof r.content === 'string') {
        toolOutputs.set(r.tool_call_id, r.content);
      }
    }

    const rowTurns: number[] = [];
    let turnCounter = 0;
    for (const r of rows) {
      if (r.role === 'user' && r.content && !isInternalHermesBanner(r.content) && cleanPromptSnippet(r.content)) {
        turnCounter += 1;
      }
      rowTurns.push(turnCounter);
    }

    const totalTurns = turnCounter;
    let targetRows = rows;
    let loadedTurns = totalTurns;

    if (mode === 'single-turn' && turnIndex && turnIndex >= 1 && totalTurns > 0) {
      targetRows = rows.filter((_, i) => rowTurns[i] === turnIndex);
      loadedTurns = turnIndex <= totalTurns ? 1 : 0;
    } else if (mode === 'last-3-turns' && totalTurns > 3) {
      const minTurn = totalTurns - 2;
      targetRows = rows.filter((_, i) => rowTurns[i] >= minTurn);
      loadedTurns = 3;
    }

    const events: ShowCodeEventInput[] = [];
    for (let i = 0; i < targetRows.length; i++) {
      const r = { ...targetRows[i], timestamp: baseTs + i };
      events.push(...parseHermesMessageRowToEvents(r, workspacePath, model, helpers, toolOutputs));
    }
    return { events, totalTurns, loadedTurns, workspacePath };
  } catch {
    return { events: [], totalTurns: 0, loadedTurns: 0, workspacePath: null };
  } finally {
    db.close();
  }
}

export function extractHermesChatTranscript(
  dbPath: string,
  rawSessionId: string
): CliChatSessionTranscript | null {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return null;
  try {
    const sess = db
      .prepare('SELECT cwd, git_repo_root, title, started_at FROM sessions WHERE id = ? LIMIT 1')
      .get(rawSessionId) as
      | { cwd?: string | null; git_repo_root?: string | null; title?: string | null; started_at?: number }
      | undefined;
    if (!sess) return null;

    const rawWs = sess.cwd || sess.git_repo_root || null;
    const ws = rawWs ? resolve(rawWs) : null;
    const baseTs = normalizeUnixTimestampMs(sess.started_at);
    const rows = queryHermesMessages(db, rawSessionId, MAX_HERMES_TRANSCRIPT_MESSAGES);

    const messages: CliChatTranscriptMessage[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.role === 'user' && r.content && !isInternalHermesBanner(r.content)) {
        messages.push({
          role: 'user',
          text: r.content.trim(),
          timestamp: baseTs + i,
        });
      } else if (r.role === 'assistant') {
        const calls = parseToolCallsJson(r.tool_calls).map((c) => c.name);
        const text = (r.content ?? '').trim();
        if (text || calls.length > 0) {
          messages.push({
            role: 'assistant',
            text,
            tools: calls.length > 0 ? calls : undefined,
            timestamp: baseTs + i,
          });
        }
      }
    }

    const firstUser = messages.find((m) => m.role === 'user');
    return {
      sessionId: `hermes:${rawSessionId}`,
      cliResumeId: rawSessionId,
      agent: 'hermes',
      title: cleanPromptSnippet(firstUser?.text ?? sess.title ?? rawSessionId, 60) || rawSessionId,
      workspacePath: ws,
      messages,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function pollHermesIncrementalMessages(params: {
  dbPath: string;
  pinnedRawSessionId: string | null;
  sinceMessageId: number;
  activeSessionId: string | null;
  helpers: ParserHelpers;
}): {
  activeSessionId: string | null;
  nextSinceMessageId: number;
  maxActivityTs: number;
  events: ShowCodeEventInput[];
} {
  const { dbPath, pinnedRawSessionId, sinceMessageId, activeSessionId, helpers } = params;
  const db = openReadOnlySqlite(dbPath);
  if (!db) {
    return { activeSessionId, nextSinceMessageId: sinceMessageId, maxActivityTs: 0, events: [] };
  }
  try {
    let targetId = pinnedRawSessionId;
    let workspacePath: string | null = null;
    let model: string | undefined;
    let maxActivityTs = 0;

    if (targetId) {
      const s = db
        .prepare('SELECT id, cwd, git_repo_root, model, started_at, ended_at FROM sessions WHERE id = ? LIMIT 1')
        .get(targetId) as
        | { id?: string; cwd?: string | null; git_repo_root?: string | null; model?: string | null; started_at?: number; ended_at?: number }
        | undefined;
      if (s) {
        const rawWs = s.cwd || s.git_repo_root || null;
        workspacePath = rawWs ? resolve(rawWs) : null;
        model = s.model ?? undefined;
        maxActivityTs = normalizeUnixTimestampMs(s.ended_at ?? s.started_at);
      }
    } else {
      const latest = db
        .prepare('SELECT id, cwd, git_repo_root, model, started_at, ended_at FROM sessions ORDER BY COALESCE(ended_at, started_at) DESC LIMIT 1')
        .get() as
        | { id?: string; cwd?: string | null; git_repo_root?: string | null; model?: string | null; started_at?: number; ended_at?: number }
        | undefined;
      if (!latest?.id) {
        return { activeSessionId: null, nextSinceMessageId: 0, maxActivityTs: 0, events: [] };
      }
      targetId = latest.id;
      const rawWs = latest.cwd || latest.git_repo_root || null;
      workspacePath = rawWs ? resolve(rawWs) : null;
      model = latest.model ?? undefined;
      maxActivityTs = normalizeUnixTimestampMs(latest.ended_at ?? latest.started_at);
    }

    if (targetId !== activeSessionId) {
      const row = db
        .prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM messages WHERE session_id = ?')
        .get(targetId) as { maxId?: number } | undefined;
      return {
        activeSessionId: targetId,
        nextSinceMessageId: Number(row?.maxId ?? 0),
        maxActivityTs,
        events: [],
      };
    }

    const rows = db
      .prepare(
        'SELECT id, role, content, tool_call_id, tool_calls, tool_name FROM messages WHERE session_id = ? AND id > ? ORDER BY id ASC LIMIT ?'
      )
      .all(targetId, sinceMessageId, MAX_HERMES_POLL_MESSAGES) as unknown as HermesMessageRow[];

    let nextId = sinceMessageId;
    const events: ShowCodeEventInput[] = [];
    for (const r of rows) {
      if (r.id > nextId) nextId = r.id;
      events.push(...parseHermesMessageRowToEvents(r, workspacePath, model, helpers));
    }

    return {
      activeSessionId: targetId,
      nextSinceMessageId: nextId,
      maxActivityTs: events.length > 0 ? Date.now() : maxActivityTs,
      events,
    };
  } catch {
    return { activeSessionId, nextSinceMessageId: sinceMessageId, maxActivityTs: 0, events: [] };
  } finally {
    db.close();
  }
}
