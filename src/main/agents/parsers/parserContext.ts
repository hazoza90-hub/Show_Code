import { basename, dirname, resolve } from 'node:path';
import type { AgentKind, ShowCodeEventInput } from '../../../shared/types/events.ts';
import { computeLineEdits } from '../../../shared/lib/diffEngine.ts';
import type { FileSnapshotCache } from '../fileSnapshotCache.ts';
import {
  detectProjectRoot,
  guessLanguageFromPath,
  isExternalDependencyOrCachePath,
  isInternalAgentPath,
  isUnsafeWorkspaceRoot,
  safeReadTextFile,
} from '../fileSnapshotCache.ts';

export interface ParserHelpers {
  cache: FileSnapshotCache;
  readFile: (filePath: string) => string | null;
  activeWorkspace?: string | null;
}

export function createDefaultParserHelpers(
  cache: FileSnapshotCache,
  activeWorkspace?: string | null
): ParserHelpers {
  return {
    cache,
    readFile: safeReadTextFile,
    activeWorkspace,
  };
}

export function shouldIgnoreToolFile(
  filePath: string,
  activeWorkspace?: string | null
): boolean {
  if (!filePath) return true;
  if (!isInternalAgentPath(filePath)) return false;
  if (!activeWorkspace) return true;
  const normFile = resolve(filePath).toLowerCase();
  const normWs = resolve(activeWorkspace).toLowerCase();
  return !normFile.startsWith(normWs);
}

export function resolveToolPath(
  rawPath: string,
  cwd?: string | null
): string {
  if (!rawPath) return '';
  if (/^[A-Za-z]:[/\\]/.test(rawPath) || rawPath.startsWith('/')) {
    return resolve(rawPath);
  }
  return cwd ? resolve(cwd, rawPath) : resolve(rawPath);
}

/**
 * Resolves a safe workspace root for a file path so status/telemetry events
 * remain bound to the file's real project instead of inheriting another project.
 */
export function resolveWorkspaceForFile(filePath: string): string | undefined {
  if (!filePath || isInternalAgentPath(filePath) || isExternalDependencyOrCachePath(filePath)) {
    return undefined;
  }
  const detected = detectProjectRoot(filePath);
  if (detected && !isUnsafeWorkspaceRoot(detected) && !isExternalDependencyOrCachePath(detected)) {
    return resolve(detected);
  }
  const parentDir = dirname(resolve(filePath));
  if (!isUnsafeWorkspaceRoot(parentDir) && !isExternalDependencyOrCachePath(parentDir)) {
    return parentDir;
  }
  return undefined;
}

export function resolveSafeWorkspaceDir(dirPath?: string | null): string | undefined {
  if (!dirPath) return undefined;
  const resolved = resolve(dirPath);
  if (isUnsafeWorkspaceRoot(resolved) || isExternalDependencyOrCachePath(resolved)) {
    return undefined;
  }
  return detectedProjectOrDir(resolved);
}

function detectedProjectOrDir(resolvedDir: string): string {
  const detected = detectProjectRoot(resolvedDir);
  if (detected && !isUnsafeWorkspaceRoot(detected) && !isExternalDependencyOrCachePath(detected)) {
    return resolve(detected);
  }
  return resolvedDir;
}

export function countLineDiff(
  oldText: string,
  newText: string
): { linesAdded: number; linesRemoved: number } {
  const ops = computeLineEdits(oldText, newText);
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const op of ops) {
    linesAdded += op.addedLines.length;
    linesRemoved += op.removedLines.length;
  }
  return { linesAdded, linesRemoved };
}

export function languageFor(filePath: string): string {
  return guessLanguageFromPath(filePath);
}

export function cleanPromptSnippet(raw: string, maxLen = 72): string {
  const clean = raw
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '')
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/<\/?CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function normalizeUnixTimestampMs(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return Date.now();
  return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
}

export function parseSqliteSessionLocator(
  locator: string
): { dbPath: string; sessionId: string } | null {
  if (!locator.startsWith('sqlite::')) return null;
  const rest = locator.slice('sqlite::'.length);
  const sep = rest.lastIndexOf('::');
  if (sep <= 0) return null;
  return {
    dbPath: rest.slice(0, sep),
    sessionId: rest.slice(sep + 2),
  };
}

function applyStringEdits(
  baseText: string,
  edits: Array<{ oldStr?: string; newStr?: string; replaceAll?: boolean }>
): string {
  let result = baseText;
  for (const e of edits) {
    if (typeof e.oldStr !== 'string' || typeof e.newStr !== 'string') continue;
    if (e.replaceAll) {
      result = result.split(e.oldStr).join(e.newStr);
    } else if (result.includes(e.oldStr)) {
      result = result.replace(e.oldStr, e.newStr);
    }
  }
  return result;
}

/**
 * Shared normalized tool mapper for OpenCode, ZCode, Hermes Agent, and ZadLoop.
 */
export function mapGenericToolToEvents(params: {
  agent: AgentKind;
  toolName: string;
  input: Record<string, unknown>;
  outputText?: string;
  cwd?: string | null;
  model?: string;
  timestamp?: number;
  callId?: string;
  helpers: ParserHelpers;
}): ShowCodeEventInput[] {
  const { agent, toolName, input, outputText, cwd, model, timestamp, callId, helpers } = params;
  const events: ShowCodeEventInput[] = [];
  const effectiveCwd = cwd ?? helpers.activeWorkspace;
  const nameLower = (toolName || '').trim().toLowerCase();

  const rawPath = String(
    input.file_path ??
      input.filePath ??
      input.path ??
      input.target_file ??
      input.TargetFile ??
      ''
  );

  // 1. Read
  if (nameLower === 'read' || nameLower === 'read_file' || nameLower === 'view_file') {
    const filePath = resolveToolPath(rawPath, effectiveCwd);
    if (!filePath || shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];
    const content = helpers.readFile(filePath);
    if (content === null) return [];
    helpers.cache.set(filePath, content);

    const totalLines = content ? content.split(/\r?\n/).length : 1;
    const offset = Math.max(1, Number(input.offset ?? input.start_line ?? input.StartLine ?? 1) || 1);
    const limitVal = Number(input.limit ?? 0);
    const endLineInput = Number(input.end_line ?? input.EndLine ?? 0);
    const endLine =
      endLineInput >= offset
        ? Math.min(totalLines, endLineInput)
        : limitVal > 0
          ? Math.min(totalLines, offset + limitVal - 1)
          : totalLines;

    events.push({
      type: 'agent:status',
      agent,
      status: 'reading',
      model,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      message: `Reading ${basename(filePath)}`,
    });
    events.push({
      type: 'file:open',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      filePath,
      content,
      language: languageFor(filePath),
      mode: 'read',
      lineRange: { start: offset, end: endLine },
    });
    events.push({
      type: 'file:read',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      filePath,
      content,
      lineStart: offset,
      lineEnd: endLine,
    });
    return events;
  }

  // 2. Edit / MultiEdit / Patch
  if (
    nameLower === 'edit' ||
    nameLower === 'multiedit' ||
    nameLower === 'edit_file' ||
    nameLower === 'replace_file_content' ||
    nameLower === 'patch'
  ) {
    const filePath = resolveToolPath(rawPath, effectiveCwd);
    if (!filePath || shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];

    const prevCached = helpers.cache.get(filePath);
    const diskText = helpers.readFile(filePath);
    const editsList = Array.isArray(input.edits)
      ? (input.edits as Array<Record<string, unknown>>).map((e) => ({
          oldStr: typeof e.old_string === 'string' ? e.old_string : typeof e.oldString === 'string' ? e.oldString : undefined,
          newStr: typeof e.new_string === 'string' ? e.new_string : typeof e.newString === 'string' ? e.newString : undefined,
          replaceAll: Boolean(e.replace_all ?? e.replaceAll),
        }))
      : [
          {
            oldStr:
              typeof input.old_string === 'string'
                ? input.old_string
                : typeof input.oldString === 'string'
                  ? input.oldString
                  : typeof input.old_text === 'string'
                    ? input.old_text
                    : undefined,
            newStr:
              typeof input.new_string === 'string'
                ? input.new_string
                : typeof input.newString === 'string'
                  ? input.newString
                  : typeof input.new_text === 'string'
                    ? input.new_text
                    : undefined,
            replaceAll: Boolean(input.replace_all ?? input.replaceAll),
          },
        ];

    const oldContent = prevCached ?? diskText ?? '';
    let newContent = diskText ?? oldContent;
    if (prevCached === undefined || diskText === null || diskText === prevCached) {
      const simulated = applyStringEdits(oldContent, editsList);
      if (simulated !== oldContent || diskText === null) {
        newContent = simulated;
      }
    }

    if (oldContent === newContent && editsList.every((e) => !e.newStr)) {
      return [];
    }

    helpers.cache.set(filePath, newContent);
    const { linesAdded, linesRemoved } = countLineDiff(oldContent, newContent);

    events.push({
      type: 'agent:status',
      agent,
      status: 'editing',
      model,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      message: `Editing ${basename(filePath)}`,
    });
    events.push({
      type: 'file:open',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      filePath,
      content: oldContent,
      language: languageFor(filePath),
      mode: 'edit',
    });
    events.push({
      type: 'file:edit:apply',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      filePath,
      oldContent,
      newContent,
      linesAdded,
      linesRemoved,
    });
    return events;
  }

  // 3. Write / Create
  if (nameLower === 'write' || nameLower === 'write_file' || nameLower === 'write_to_file') {
    const filePath = resolveToolPath(rawPath, effectiveCwd);
    if (!filePath || shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];

    const prevCached = helpers.cache.get(filePath);
    const diskText = helpers.readFile(filePath);
    const nextContent =
      typeof input.content === 'string'
        ? input.content
        : typeof input.text === 'string'
          ? input.text
          : diskText ?? '';
    const priorContent = prevCached ?? '';
    helpers.cache.set(filePath, nextContent);

    if (prevCached !== undefined && priorContent !== nextContent) {
      const { linesAdded, linesRemoved } = countLineDiff(priorContent, nextContent);
      events.push({
        type: 'agent:status',
        agent,
        status: 'editing',
        model,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        message: `Rewriting ${basename(filePath)}`,
      });
      events.push({
        type: 'file:open',
        agent,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        filePath,
        content: priorContent,
        language: languageFor(filePath),
        mode: 'edit',
      });
      events.push({
        type: 'file:edit:apply',
        agent,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        filePath,
        oldContent: priorContent,
        newContent: nextContent,
        linesAdded,
        linesRemoved,
      });
      return events;
    }

    events.push({
      type: 'agent:status',
      agent,
      status: 'editing',
      model,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      message: `Writing ${basename(filePath)}`,
    });
    events.push({
      type: 'file:create',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      filePath,
      content: nextContent,
      language: languageFor(filePath),
    });
    return events;
  }

  // 4. Shell / Terminal
  if (
    nameLower === 'bash' ||
    nameLower === 'shell' ||
    nameLower === 'terminal' ||
    nameLower === 'run_command' ||
    nameLower === 'execute_command'
  ) {
    const command = String(input.command ?? input.cmd ?? '');
    if (!command.trim()) return [];
    const sessionId = callId || `${agent}-term`;
    events.push({
      type: 'agent:status',
      agent,
      status: 'running',
      model,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      message: `Running ${command.slice(0, 60)}`,
    });
    events.push({
      type: 'terminal:run',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      command,
      cwd: (typeof input.cwd === 'string' && input.cwd) || (effectiveCwd ?? undefined),
      sessionId,
    });
    if (outputText && outputText.trim()) {
      events.push({
        type: 'terminal:output',
        agent,
        timestamp,
        workspacePath: effectiveCwd ?? undefined,
        sessionId,
        chunk: outputText.slice(0, 12_000),
        stream: 'stdout',
      });
    }
    return events;
  }

  // 5. Search / Grep / Glob
  if (
    nameLower === 'grep' ||
    nameLower === 'glob' ||
    nameLower === 'search' ||
    nameLower === 'find_by_name' ||
    nameLower === 'grep_search' ||
    nameLower === 'list'
  ) {
    const query = String(input.pattern ?? input.query ?? input.path ?? rawPath ?? '');
    if (!query.trim()) return [];
    events.push({
      type: 'agent:search',
      agent,
      timestamp,
      workspacePath: effectiveCwd ?? undefined,
      query,
    });
    return events;
  }

  return events;
}
