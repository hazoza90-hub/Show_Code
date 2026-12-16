import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { DiscoveredSession } from '../../shared/types/ipc.ts';
export {
  filterSessions,
  groupSessionsByAgent,
  groupSessionsByProject,
} from '../../shared/lib/sessionGrouping.ts';
import { resolveAntigravityLogFile } from './adapters/antigravityAdapter.ts';
import {
  detectProjectRoot,
  isExternalDependencyOrCachePath,
  isInternalAgentPath,
} from './fileSnapshotCache.ts';
import { decodeAgArg } from './parsers/antigravityParser.ts';

import {
  discoverHermesSessions,
  resolveHermesDbPaths,
} from './parsers/hermesParser.ts';
import {
  discoverSqliteOpenCodeSessions,
  resolveOpenCodeDbPaths,
  resolveZCodeDbPaths,
} from './parsers/opencodeSqliteParser.ts';
import { discoverZadLoopSessions } from './parsers/zadloopParser.ts';
import { discoverLocalRecordedSessions } from './localSessionRecorder.ts';

export interface SessionDiscoveryRoots {
  antigravityRoot?: string;
  claudeRoot?: string;
  codexRoot?: string;
  opencodeDbPath?: string;
  zcodeDbPath?: string;
  hermesDbPath?: string;
  zadloopRoot?: string;
  localSessionsRoot?: string;
}

interface CachedSessionMeta {
  mtimeMs: number;
  workspace: string | null;
  title?: string;
}

const LIVE_THRESHOLD_MS = 90_000;
const CHUNK_BYTES = 131_072;
const sessionMetaCache = new Map<string, CachedSessionMeta>();

function cleanSnippet(raw: string, maxLen = 72): string | undefined {
  const clean = raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/<\/?CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return undefined;
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizeWsPath(p: string): string {
  const resolved = resolve(p).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getCachedMeta(
  filePath: string,
  mtimeMs: number,
  extractor: (fp: string) => { workspace: string | null; title?: string }
): { workspace: string | null; title?: string } {
  const cached = sessionMetaCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) {
    return { workspace: cached.workspace, title: cached.title };
  }
  const meta = extractor(filePath);
  if (sessionMetaCache.size > 400) {
    sessionMetaCache.clear();
  }
  sessionMetaCache.set(filePath, {
    mtimeMs,
    workspace: meta.workspace,
    title: meta.title,
  });
  return meta;
}

function readTailChunk(filePath: string, maxBytes = CHUNK_BYTES): string {
  try {
    const size = statSync(filePath).size;
    if (size === 0) return '';
    const start = Math.max(0, size - maxBytes);
    const len = size - start;
    const buf = Buffer.allocUnsafe(len);
    const fd = openSync(filePath, 'r');
    try {
      const read = readSync(fd, buf, 0, len, start);
      return buf.subarray(0, read).toString('utf-8');
    } finally {
      closeSync(fd);
    }
  } catch {
    return '';
  }
}

function readHeadChunk(filePath: string, maxBytes = 16_384): string {
  try {
    const size = statSync(filePath).size;
    if (size === 0) return '';
    const len = Math.min(size, maxBytes);
    const buf = Buffer.allocUnsafe(len);
    const fd = openSync(filePath, 'r');
    try {
      const read = readSync(fd, buf, 0, len, 0);
      return buf.subarray(0, read).toString('utf-8');
    } finally {
      closeSync(fd);
    }
  } catch {
    return '';
  }
}

function extractAntigravityMeta(filePath: string): {
  workspace: string | null;
  title?: string;
} {
  let workspace: string | null = null;
  let title: string | undefined;

  const scanLines = (lines: string[], reverse: boolean) => {
    const ordered = reverse ? [...lines].reverse() : lines;
    for (const line of ordered) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const obj = JSON.parse(trimmed) as {
          type?: string;
          content?: string;
          tool_calls?: Array<{ args?: Record<string, unknown> }>;
        };

        if (!title && obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
          title = cleanSnippet(obj.content);
        }

        if (!workspace && obj.type === 'PLANNER_RESPONSE' && Array.isArray(obj.tool_calls)) {
          for (const call of obj.tool_calls) {
            const raw =
              call.args?.Path ??
              call.args?.AbsolutePath ??
              call.args?.TargetFile ??
              call.args?.Cwd ??
              call.args?.DirectoryPath ??
              call.args?.SearchPath ??
              call.args?.TargetDirectory ??
              call.args?.ScriptPath;
            if (!raw) continue;
            const decoded = String(decodeAgArg(raw));
            if (
              decoded &&
              !isInternalAgentPath(decoded) &&
              !isExternalDependencyOrCachePath(decoded)
            ) {
              if (call.args?.Cwd || call.args?.DirectoryPath || call.args?.SearchPath) {
                const root = detectProjectRoot(decoded) ?? decoded;
                if (root) {
                  workspace = root;
                  break;
                }
              }
              const root = detectProjectRoot(decoded);
              if (root) {
                workspace = root;
                break;
              }
            }
          }
        }

        if (workspace && title) break;
      } catch {
        // Skip truncated edge lines
      }
    }
  };

  const tail = readTailChunk(filePath, CHUNK_BYTES);
  if (tail) {
    scanLines(tail.split('\n'), true);
  }

  if (!workspace || !title) {
    const head = readHeadChunk(filePath, 65_536);
    if (head) {
      scanLines(head.split('\n'), false);
    }
  }

  return { workspace, title };
}

function extractClaudeMeta(filePath: string): {
  workspace: string | null;
  title?: string;
} {
  const head = readHeadChunk(filePath, 16_384);
  const tail = readTailChunk(filePath, 49_152);
  let workspace: string | null = null;
  let title: string | undefined;

  for (const line of head.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as { cwd?: string };
      if (!workspace && typeof obj.cwd === 'string' && obj.cwd.length > 0) {
        workspace = obj.cwd;
      }
      if (workspace) break;
    } catch {
      // Ignore partial edge lines
    }
  }

  for (const line of tail.split('\n').reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as {
        type?: string;
        cwd?: string;
        message?: { content?: unknown };
      };
      if (!workspace && typeof obj.cwd === 'string' && obj.cwd.length > 0) {
        workspace = obj.cwd;
      }
      if (!title && obj.type === 'user' && obj.message) {
        if (typeof obj.message.content === 'string') {
          title = cleanSnippet(obj.message.content);
        } else if (Array.isArray(obj.message.content)) {
          for (const block of obj.message.content) {
            if (
              block &&
              typeof block === 'object' &&
              (block as Record<string, unknown>).type === 'text' &&
              typeof (block as Record<string, unknown>).text === 'string'
            ) {
              title = cleanSnippet((block as Record<string, unknown>).text as string);
              if (title) break;
            }
          }
        }
      }
      if (workspace && title) break;
    } catch {
      // Ignore partial lines
    }
  }

  return { workspace, title };
}

function extractCodexMeta(filePath: string): {
  workspace: string | null;
  title?: string;
} {
  const head = readHeadChunk(filePath, 49_152);
  const tail = readTailChunk(filePath, 65_536);
  let workspace: string | null = null;
  let title: string | undefined;

  for (const line of head.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as {
        type?: string;
        cwd?: string;
        payload?: { cwd?: string };
      };
      if (obj.type === 'session_meta' && typeof obj.payload?.cwd === 'string') {
        workspace = obj.payload.cwd;
        break;
      }
      if (!workspace && typeof obj.cwd === 'string' && obj.cwd.length > 0) {
        workspace = obj.cwd;
      }
    } catch {
      // Ignore
    }
  }

  for (const line of tail.split('\n').reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as {
        type?: string;
        payload?: { type?: string; message?: string; role?: string; content?: unknown };
      };
      if (obj.type === 'event_msg' && obj.payload?.type === 'user_message' && typeof obj.payload.message === 'string') {
        title = cleanSnippet(obj.payload.message);
        if (title) break;
      }
      if (
        obj.type === 'response_item' &&
        obj.payload?.type === 'message' &&
        obj.payload.role === 'user'
      ) {
        const content = obj.payload.content;
        if (typeof content === 'string') {
          title = cleanSnippet(content);
        } else if (Array.isArray(content)) {
          for (const item of content) {
            if (
              item &&
              typeof item === 'object' &&
              typeof (item as Record<string, unknown>).text === 'string'
            ) {
              title = cleanSnippet((item as Record<string, unknown>).text as string);
              if (title) break;
            }
          }
        }
        if (title) break;
      }
    } catch {
      // Ignore
    }
  }

  return { workspace, title };
}

function folderDisplayName(
  workspacePath: string | null,
  fallbackLabel: string
): string {
  if (!workspacePath) return fallbackLabel;
  return basename(workspacePath) || workspacePath;
}

function scanSessionsAcrossAgents(
  maxPerAgent: number,
  now = Date.now(),
  roots?: SessionDiscoveryRoots
): DiscoveredSession[] {
  const sessions: DiscoveredSession[] = [];

  // 1. Antigravity
  const agRoot = roots?.antigravityRoot ?? join(homedir(), '.gemini', 'antigravity', 'brain');
  if (existsSync(agRoot)) {
    try {
      const dirs = readdirSync(agRoot, { withFileTypes: true });
      const candidates: Array<{ convId: string; filePath: string; mtimeMs: number }> = [];
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const file = resolveAntigravityLogFile(join(agRoot, d.name));
        if (!file) continue;
        try {
          const st = statSync(file);
          candidates.push({ convId: d.name, filePath: file, mtimeMs: st.mtimeMs });
        } catch {
          // Ignore
        }
      }
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const c of candidates.slice(0, maxPerAgent)) {
        const meta = getCachedMeta(c.filePath, c.mtimeMs, extractAntigravityMeta);
        sessions.push({
          id: `antigravity:${c.convId}`,
          agent: 'antigravity',
          sessionFilePath: c.filePath,
          workspacePath: meta.workspace,
          workspaceName: folderDisplayName(meta.workspace, `Session ${c.convId.slice(0, 6)}`),
          title: meta.title,
          lastActiveAt: c.mtimeMs,
          isLive: now - c.mtimeMs <= LIVE_THRESHOLD_MS,
        });
      }
    } catch {
      // Ignore
    }
  }

  // 2. Claude Code
  const ccRoot = roots?.claudeRoot ?? join(homedir(), '.claude', 'projects');
  if (existsSync(ccRoot)) {
    try {
      const projDirs = readdirSync(ccRoot, { withFileTypes: true });
      const candidates: Array<{ id: string; filePath: string; mtimeMs: number }> = [];
      for (const proj of projDirs) {
        if (!proj.isDirectory()) continue;
        const dirPath = join(ccRoot, proj.name);
        try {
          for (const f of readdirSync(dirPath, { withFileTypes: true })) {
            if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
            const full = join(dirPath, f.name);
            const st = statSync(full);
            candidates.push({
              id: `${proj.name}/${f.name}`,
              filePath: full,
              mtimeMs: st.mtimeMs,
            });
          }
        } catch {
          // Ignore
        }
      }
      candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const c of candidates.slice(0, maxPerAgent)) {
        const meta = getCachedMeta(c.filePath, c.mtimeMs, extractClaudeMeta);
        sessions.push({
          id: `claude-code:${c.id}`,
          agent: 'claude-code',
          sessionFilePath: c.filePath,
          workspacePath: meta.workspace,
          workspaceName: folderDisplayName(meta.workspace, c.id.slice(0, 10)),
          title: meta.title,
          lastActiveAt: c.mtimeMs,
          isLive: now - c.mtimeMs <= LIVE_THRESHOLD_MS,
        });
      }
    } catch {
      // Ignore
    }
  }

  // 3. Codex (.jsonl sessions)
  const cxRoot = roots?.codexRoot ?? join(homedir(), '.codex', 'sessions');
  if (existsSync(cxRoot)) {
    const candidates: Array<{ name: string; filePath: string; mtimeMs: number }> = [];
    const walk = (dir: string, depth: number): void => {
      if (depth > 4) return;
      try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full, depth + 1);
          } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
            const st = statSync(full);
            candidates.push({
              name: entry.name,
              filePath: full,
              mtimeMs: st.mtimeMs,
            });
          }
        }
      } catch {
        // Ignore
      }
    };
    walk(cxRoot, 0);
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const c of candidates.slice(0, maxPerAgent)) {
      const meta = getCachedMeta(c.filePath, c.mtimeMs, extractCodexMeta);
      sessions.push({
        id: `codex:${c.name}`,
        agent: 'codex',
        sessionFilePath: c.filePath,
        workspacePath: meta.workspace,
        workspaceName: folderDisplayName(meta.workspace, c.name.slice(0, 12)),
        title: meta.title,
        lastActiveAt: c.mtimeMs,
        isLive: now - c.mtimeMs <= LIVE_THRESHOLD_MS,
      });
    }
  }

  // 4. OpenCode (SQLite)
  const ocDbs = roots?.opencodeDbPath ? [roots.opencodeDbPath] : resolveOpenCodeDbPaths();
  for (const dbPath of ocDbs) {
    sessions.push(...discoverSqliteOpenCodeSessions('opencode', dbPath, maxPerAgent, undefined, now));
  }

  // 5. Hermes Agent (SQLite state.db)
  const hermesDbs = roots?.hermesDbPath ? [roots.hermesDbPath] : resolveHermesDbPaths();
  for (const dbPath of hermesDbs) {
    sessions.push(...discoverHermesSessions(dbPath, maxPerAgent, undefined, now));
  }

  // 6. ZadLoop (.v4.jsonl.zstd sessions)
  sessions.push(...discoverZadLoopSessions(roots?.zadloopRoot, undefined, now, maxPerAgent));

  // 7. ZCode (SQLite db.sqlite)
  const zcodeDbs = roots?.zcodeDbPath ? [roots.zcodeDbPath] : resolveZCodeDbPaths();
  for (const dbPath of zcodeDbs) {
    sessions.push(...discoverSqliteOpenCodeSessions('zcode', dbPath, maxPerAgent, undefined, now));
  }

  // 8. Local Recorded Sessions (VS Code Live Bridge & Universal FS)
  sessions.push(...discoverLocalRecordedSessions(roots?.localSessionsRoot, undefined, now, maxPerAgent));

  return sessions.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

export function discoverAllSessions(
  now = Date.now(),
  roots?: SessionDiscoveryRoots
): DiscoveredSession[] {
  return scanSessionsAcrossAgents(15, now, roots);
}

export function discoverSessionsForWorkspace(
  workspacePath: string,
  now = Date.now(),
  roots?: SessionDiscoveryRoots
): DiscoveredSession[] {
  if (!workspacePath) return [];
  const targetNorm = normalizeWsPath(workspacePath);
  const all = scanSessionsAcrossAgents(60, now, roots);
  return all.filter(
    (s) => s.workspacePath && normalizeWsPath(s.workspacePath) === targetNorm
  );
}
