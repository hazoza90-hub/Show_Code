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

export function resolveOpenCodeDbPaths(): string[] {
  const home = homedir();
  const xdg = process.env.XDG_DATA_HOME;
  const localAppData = process.env.LOCALAPPDATA;
  const appData = process.env.APPDATA;
  const candidates = [
    xdg ? join(xdg, 'opencode', 'opencode.db') : '',
    join(home, '.local', 'share', 'opencode', 'opencode.db'),
    localAppData ? join(localAppData, 'opencode', 'opencode.db') : '',
    appData ? join(appData, 'opencode', 'opencode.db') : '',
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

export function resolveZCodeDbPaths(): string[] {
  const home = homedir();
  const appData = process.env.APPDATA;
  const candidates = [
    join(home, '.zcode', 'cli', 'db', 'db.sqlite'),
    appData ? join(appData, 'zcode', 'cli', 'db', 'db.sqlite') : '',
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

export function makeSqliteSessionLocator(dbPath: string, rawSessionId: string): string {
  return `sqlite::${dbPath}::${rawSessionId}`;
}

export function discoverSqliteOpenCodeSessions(
  agent: 'opencode' | 'zcode',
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
        'SELECT id, directory, title, time_created, time_updated FROM session ORDER BY time_updated DESC LIMIT ?'
      )
      .all(scanLimit) as Array<{
      id?: string;
      directory?: string;
      title?: string;
      time_created?: number;
      time_updated?: number;
    }>;

    const filterKey = workspaceFilter ? normalizeWs(workspaceFilter) : null;
    const results: DiscoveredSession[] = [];

    for (const row of rows) {
      if (!row.id) continue;
      const ws = row.directory ? resolve(row.directory) : null;
      if (filterKey && (!ws || normalizeWs(ws) !== filterKey)) {
        continue;
      }
      const lastActiveAt = normalizeUnixTimestampMs(row.time_updated ?? row.time_created);
      results.push({
        id: `${agent}:${row.id}`,
        agent,
        sessionFilePath: makeSqliteSessionLocator(dbPath, row.id),
        workspacePath: ws,
        workspaceName: ws ? basename(ws) : agent === 'opencode' ? 'OpenCode' : 'ZCode',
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

interface JoinedPartRow {
  partId: string;
  messageId: string;
  partCreated: number;
  partData: string;
  msgData: string;
  msgCreated: number;
}

const MAX_PARTS_SINGLE_TURN = 800;
const MAX_PARTS_RECENT_TURNS = 1200;
const MAX_PARTS_FULL_LOAD = 2500;
const MAX_TRANSCRIPT_MESSAGES = 120;
const MAX_TRANSCRIPT_PARTS = 600;
const MAX_POLL_PARTS = 200;

function queryPartsForMessageIds(
  db: DatabaseSync,
  msgIds: string[],
  limit: number
): JoinedPartRow[] {
  if (msgIds.length === 0) return [];
  const collected: Array<JoinedPartRow & { rowId: number }> = [];
  const chunkSize = 250;
  for (let i = 0; i < msgIds.length; i += chunkSize) {
    const chunk = msgIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT p.rowid AS rowId, p.id AS partId, p.message_id AS messageId, p.time_created AS partCreated,
                p.data AS partData, m.data AS msgData, m.time_created AS msgCreated
         FROM part p
         JOIN message m ON m.id = p.message_id
         WHERE p.message_id IN (${placeholders})
         ORDER BY p.time_created DESC, p.rowid DESC
         LIMIT ?`
      )
      .all(...chunk, limit) as unknown as Array<JoinedPartRow & { rowId: number }>;
    collected.push(...rows);
  }
  collected.sort((a, b) => a.partCreated - b.partCreated || a.rowId - b.rowId);
  return collected.length > limit ? collected.slice(-limit) : collected;
}

function queryRecentSessionParts(
  db: DatabaseSync,
  rawSessionId: string,
  limit: number
): JoinedPartRow[] {
  const rows = db
    .prepare(
      `SELECT p.rowid AS rowId, p.id AS partId, p.message_id AS messageId, p.time_created AS partCreated,
              p.data AS partData, m.data AS msgData, m.time_created AS msgCreated
       FROM part p
       JOIN message m ON m.id = p.message_id
       WHERE p.session_id = ?
       ORDER BY p.time_created DESC, p.rowid DESC
       LIMIT ?`
    )
    .all(rawSessionId, limit) as unknown as Array<JoinedPartRow & { rowId: number }>;
  return rows.reverse();
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function extractMsgRoleAndModel(msgDataRaw: string): {
  role: string;
  model?: string;
  cwd?: string;
} {
  const msg = parseJsonSafe(msgDataRaw);
  if (!msg) return { role: 'assistant' };
  const role = typeof msg.role === 'string' ? msg.role : 'assistant';
  let model: string | undefined;
  if (typeof msg.modelID === 'string' && msg.modelID) {
    model = msg.modelID;
  } else if (msg.model && typeof msg.model === 'object') {
    const m = msg.model as Record<string, unknown>;
    if (typeof m.modelID === 'string' && m.modelID) model = m.modelID;
    else if (typeof m.modelId === 'string' && m.modelId) model = m.modelId;
  }
  let cwd: string | undefined;
  if (msg.path && typeof msg.path === 'object') {
    const p = msg.path as Record<string, unknown>;
    if (typeof p.cwd === 'string' && p.cwd) cwd = p.cwd;
  }
  return { role, model, cwd };
}

export function parseOpenCodePartToEvents(params: {
  agent: 'opencode' | 'zcode';
  partDataJson: string;
  msgDataJson: string;
  workspacePath: string | null;
  timestamp: number;
  helpers: ParserHelpers;
}): ShowCodeEventInput[] {
  const { agent, partDataJson, msgDataJson, workspacePath, timestamp, helpers } = params;
  const part = parseJsonSafe(partDataJson);
  if (!part) return [];

  const { role, model, cwd } = extractMsgRoleAndModel(msgDataJson);
  const effectiveCwd = cwd ?? workspacePath;
  const pType = typeof part.type === 'string' ? part.type : '';

  if (pType === 'text') {
    const text = typeof part.text === 'string' ? part.text.trim() : '';
    if (!text) return [];
    if (role === 'user') {
      const promptSummary = cleanPromptSnippet(text, 72);
      if (!promptSummary) return [];
      return [
        {
          type: 'turn:start',
          agent,
          timestamp,
          workspacePath: effectiveCwd ?? undefined,
          promptSummary,
          fullText: text,
        },
      ];
    }
    return [
      {
        type: 'agent:status',
        agent,
        status: 'thinking',
        model,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        message: cleanPromptSnippet(text, 100) || 'Responding',
        fullText: text,
      },
    ];
  }

  if (pType === 'reasoning') {
    const text = typeof part.text === 'string' ? part.text.trim() : '';
    if (!text) return [];
    return [
      {
        type: 'agent:status',
        agent,
        status: 'thinking',
        model,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        message: 'Thinking...',
        thinking: text,
      },
    ];
  }

  if (pType === 'tool') {
    const toolName = typeof part.tool === 'string' ? part.tool : '';
    const state =
      part.state && typeof part.state === 'object'
        ? (part.state as Record<string, unknown>)
        : {};
    const input =
      state.input && typeof state.input === 'object'
        ? (state.input as Record<string, unknown>)
        : {};
    const outputText = typeof state.output === 'string' ? state.output : undefined;
    const callId = typeof part.callID === 'string' ? part.callID : undefined;

    return mapGenericToolToEvents({
      agent,
      toolName,
      input,
      outputText,
      cwd: effectiveCwd,
      model,
      timestamp,
      callId,
      helpers,
    });
  }

  return [];
}

function extractTurnStartUserText(db: DatabaseSync, msgId: string): string | null {
  const parts = db
    .prepare(
      'SELECT data FROM part WHERE message_id = ? ORDER BY time_created ASC, rowid ASC LIMIT 6'
    )
    .all(msgId) as Array<{ data?: string }>;
  for (const p of parts) {
    if (!p.data) continue;
    const parsed = parseJsonSafe(p.data);
    if (parsed?.type === 'text' && typeof parsed.text === 'string') {
      const summary = cleanPromptSnippet(parsed.text, 72);
      if (summary) return summary;
    }
  }
  return null;
}

export function listOpenCodeSessionTurns(
  dbPath: string,
  rawSessionId: string
): SessionTurnSummary[] {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return [];
  try {
    const msgs = db
      .prepare(
        'SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created ASC, id ASC'
      )
      .all(rawSessionId) as Array<{ id: string; time_created: number; data: string }>;
    const turns: SessionTurnSummary[] = [];
    for (const m of msgs) {
      const { role } = extractMsgRoleAndModel(m.data);
      if (role !== 'user') continue;
      const summary = extractTurnStartUserText(db, m.id);
      if (!summary) continue;
      turns.push({
        turnIndex: turns.length + 1,
        promptSummary: summary,
        timestamp: normalizeUnixTimestampMs(m.time_created),
      });
    }
    return turns;
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export function loadOpenCodeSessionEvents(
  agent: 'opencode' | 'zcode',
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
  if (!db) {
    return { events: [], totalTurns: 0, loadedTurns: 0, workspacePath: null };
  }
  try {
    const sessRow = db
      .prepare('SELECT directory FROM session WHERE id = ? LIMIT 1')
      .get(rawSessionId) as { directory?: string } | undefined;
    const workspacePath = sessRow?.directory ? resolve(sessRow.directory) : null;

    const msgs = db
      .prepare(
        'SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created ASC, id ASC'
      )
      .all(rawSessionId) as Array<{ id: string; time_created: number; data: string }>;

    const msgTurns: number[] = [];
    let turnCounter = 0;
    for (const m of msgs) {
      const { role } = extractMsgRoleAndModel(m.data);
      if (role === 'user' && extractTurnStartUserText(db, m.id)) {
        turnCounter += 1;
      }
      msgTurns.push(turnCounter);
    }

    const totalTurns = turnCounter;
    let targetRows: JoinedPartRow[];
    let loadedTurns = totalTurns;

    if (mode === 'single-turn' && turnIndex && turnIndex >= 1 && totalTurns > 0) {
      const selectedMsgIds = msgs.filter((_, idx) => msgTurns[idx] === turnIndex).map((m) => m.id);
      targetRows = queryPartsForMessageIds(db, selectedMsgIds, MAX_PARTS_SINGLE_TURN);
      loadedTurns = turnIndex <= totalTurns ? 1 : 0;
    } else if (mode === 'last-3-turns' && totalTurns > 3) {
      const minTurn = totalTurns - 2;
      const selectedMsgIds = msgs.filter((_, idx) => msgTurns[idx] >= minTurn).map((m) => m.id);
      targetRows = queryPartsForMessageIds(db, selectedMsgIds, MAX_PARTS_RECENT_TURNS);
      loadedTurns = 3;
    } else {
      const cap = mode === 'full' ? MAX_PARTS_FULL_LOAD : MAX_PARTS_RECENT_TURNS;
      targetRows = queryRecentSessionParts(db, rawSessionId, cap);
    }

    const events: ShowCodeEventInput[] = [];
    for (const row of targetRows) {
      const parsed = parseOpenCodePartToEvents({
        agent,
        partDataJson: row.partData,
        msgDataJson: row.msgData,
        workspacePath,
        timestamp: normalizeUnixTimestampMs(row.partCreated),
        helpers,
      });
      events.push(...parsed);
    }

    return { events, totalTurns, loadedTurns, workspacePath };
  } catch {
    return { events: [], totalTurns: 0, loadedTurns: 0, workspacePath: null };
  } finally {
    db.close();
  }
}

export function extractOpenCodeChatTranscript(
  agent: 'opencode' | 'zcode',
  dbPath: string,
  rawSessionId: string
): CliChatSessionTranscript | null {
  const db = openReadOnlySqlite(dbPath);
  if (!db) return null;
  try {
    const sessRow = db
      .prepare('SELECT directory, title FROM session WHERE id = ? LIMIT 1')
      .get(rawSessionId) as { directory?: string; title?: string } | undefined;
    if (!sessRow) return null;

    const recentMsgs = (
      db
        .prepare(
          'SELECT id FROM message WHERE session_id = ? ORDER BY time_created DESC, id DESC LIMIT ?'
        )
        .all(rawSessionId, MAX_TRANSCRIPT_MESSAGES) as Array<{ id: string }>
    ).reverse();

    const rows = queryPartsForMessageIds(
      db,
      recentMsgs.map((m) => m.id),
      MAX_TRANSCRIPT_PARTS
    );
    const messages: CliChatTranscriptMessage[] = [];
    const byMsgId = new Map<string, CliChatTranscriptMessage>();

    for (const r of rows) {
      const { role } = extractMsgRoleAndModel(r.msgData);
      const normalizedRole: 'user' | 'assistant' = role === 'user' ? 'user' : 'assistant';
      const part = parseJsonSafe(r.partData);
      if (!part) continue;

      let entry = byMsgId.get(r.messageId);
      if (!entry) {
        entry = {
          role: normalizedRole,
          text: '',
          tools: [],
          timestamp: normalizeUnixTimestampMs(r.msgCreated),
        };
        byMsgId.set(r.messageId, entry);
        messages.push(entry);
      }

      if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        entry.text = entry.text ? `${entry.text}\n${part.text}` : part.text;
      } else if (part.type === 'reasoning' && typeof part.text === 'string' && part.text.trim()) {
        entry.thinking = entry.thinking ? `${entry.thinking}\n${part.text}` : part.text;
      } else if (part.type === 'tool' && typeof part.tool === 'string') {
        const state = (part.state as Record<string, unknown>) ?? {};
        const input = (state.input as Record<string, unknown>) ?? {};
        const target =
          (typeof input.file_path === 'string' && input.file_path) ||
          (typeof input.path === 'string' && input.path) ||
          (typeof input.command === 'string' && input.command.slice(0, 50)) ||
          '';
        const shortTarget = target ? target.split(/[/\\]/).pop() ?? target : '';
        entry.tools?.push(shortTarget ? `${part.tool}: ${shortTarget}` : part.tool);
      }
    }

    const filtered = messages.filter(
      (m) => m.text.trim().length > 0 || (m.tools && m.tools.length > 0)
    );
    const ws = sessRow.directory ? resolve(sessRow.directory) : null;
    const firstUser = filtered.find((m) => m.role === 'user');
    return {
      sessionId: `${agent}:${rawSessionId}`,
      cliResumeId: rawSessionId,
      agent: agent === 'opencode' ? 'opencode' : 'zcode',
      title: cleanPromptSnippet(firstUser?.text ?? sessRow.title ?? rawSessionId, 60) || rawSessionId,
      workspacePath: ws,
      messages: filtered.map((m) => ({
        ...m,
        tools: m.tools && m.tools.length > 0 ? m.tools : undefined,
      })),
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function pollOpenCodeIncrementalParts(params: {
  agent: 'opencode' | 'zcode';
  dbPath: string;
  pinnedRawSessionId: string | null;
  sinceRowId: number;
  activeSessionId: string | null;
  helpers: ParserHelpers;
}): {
  activeSessionId: string | null;
  nextSinceRowId: number;
  maxActivityTs: number;
  events: ShowCodeEventInput[];
} {
  const { agent, dbPath, pinnedRawSessionId, sinceRowId, activeSessionId, helpers } = params;
  const db = openReadOnlySqlite(dbPath);
  if (!db) {
    return { activeSessionId, nextSinceRowId: sinceRowId, maxActivityTs: 0, events: [] };
  }
  try {
    let targetSessionId = pinnedRawSessionId;
    let maxActivityTs = 0;
    let workspacePath: string | null = null;

    if (targetSessionId) {
      const s = db
        .prepare('SELECT id, directory, time_updated FROM session WHERE id = ? LIMIT 1')
        .get(targetSessionId) as
        | { id?: string; directory?: string; time_updated?: number }
        | undefined;
      if (s) {
        workspacePath = s.directory ? resolve(s.directory) : null;
        maxActivityTs = normalizeUnixTimestampMs(s.time_updated);
      }
    } else {
      const latest = db
        .prepare('SELECT id, directory, time_updated FROM session ORDER BY time_updated DESC LIMIT 1')
        .get() as { id?: string; directory?: string; time_updated?: number } | undefined;
      if (!latest?.id) {
        return { activeSessionId: null, nextSinceRowId: 0, maxActivityTs: 0, events: [] };
      }
      targetSessionId = latest.id;
      workspacePath = latest.directory ? resolve(latest.directory) : null;
      maxActivityTs = normalizeUnixTimestampMs(latest.time_updated);
    }

    // If attaching to a new/switched session, advance cursor to current max rowid without dumping full history
    if (targetSessionId !== activeSessionId) {
      const row = db
        .prepare('SELECT COALESCE(MAX(rowid), 0) AS maxId FROM part WHERE session_id = ?')
        .get(targetSessionId) as { maxId?: number } | undefined;
      return {
        activeSessionId: targetSessionId,
        nextSinceRowId: Number(row?.maxId ?? 0),
        maxActivityTs,
        events: [],
      };
    }

    const rows = db
      .prepare(
        `SELECT p.rowid AS rowId, p.id AS partId, p.time_created AS partCreated,
                p.data AS partData, m.data AS msgData
         FROM part p
         JOIN message m ON m.id = p.message_id
         WHERE p.session_id = ? AND p.rowid > ?
         ORDER BY p.rowid ASC
         LIMIT ?`
      )
      .all(targetSessionId, sinceRowId, MAX_POLL_PARTS) as Array<{
      rowId: number;
      partId: string;
      partCreated: number;
      partData: string;
      msgData: string;
    }>;

    let nextRowId = sinceRowId;
    const events: ShowCodeEventInput[] = [];
    for (const r of rows) {
      if (r.rowId > nextRowId) nextRowId = r.rowId;
      const ts = normalizeUnixTimestampMs(r.partCreated);
      if (ts > maxActivityTs) maxActivityTs = ts;
      events.push(
        ...parseOpenCodePartToEvents({
          agent,
          partDataJson: r.partData,
          msgDataJson: r.msgData,
          workspacePath,
          timestamp: ts,
          helpers,
        })
      );
    }

    return {
      activeSessionId: targetSessionId,
      nextSinceRowId: nextRowId,
      maxActivityTs,
      events,
    };
  } catch {
    return { activeSessionId, nextSinceRowId: sinceRowId, maxActivityTs: 0, events: [] };
  } finally {
    db.close();
  }
}
