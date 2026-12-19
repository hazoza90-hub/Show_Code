import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import {
  countLineDiff,
  languageFor,
  resolveSafeWorkspaceDir,
  resolveToolPath,
  resolveWorkspaceForFile,
  shouldIgnoreToolFile,
  type ParserHelpers,
} from './parserContext.ts';

/**
 * Antigravity encodes tool_calls[].args values as JSON-serialized strings
 * (e.g. Path: "\"c:/projectapps/show_code/package.json\"").
 */
export function decodeAgArg<T = unknown>(val: unknown): T {
  if (typeof val !== 'string') return val as T;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    /^-?\d+(\.\d+)?$/.test(trimmed)
  ) {
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return val as T;
    }
  }
  return val as T;
}

function decodeAgArgsMap(
  rawArgs: Record<string, unknown> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!rawArgs) return out;
  for (const [k, v] of Object.entries(rawArgs)) {
    out[k] = decodeAgArg(v);
  }
  return out;
}

function humanizeModel(model?: string): string | undefined {
  if (!model) return undefined;
  return model
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function applyStringEdit(
  baseText: string,
  target: string,
  replacement: string
): string {
  if (!target) return baseText;
  if (baseText.includes(target)) {
    return baseText.split(target).join(replacement);
  }
  return baseText;
}

export function isAntigravityTurnStart(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  return (entry as Record<string, unknown>).type === 'USER_INPUT';
}

function cleanUserPromptSummary(raw: string): string {
  const withoutMeta = raw.replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '');
  const inner = withoutMeta
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/\r?\n+/g, ' ')
    .trim();
  return inner.slice(0, 120);
}

function cleanUserPromptFull(raw: string): string {
  const withoutMeta = raw.replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '');
  return withoutMeta.replace(/<\/?USER_REQUEST>/gi, '').trim().slice(0, 12000);
}

export function parseAntigravityLine(
  entry: unknown,
  helpers: ParserHelpers
): ShowCodeEventInput[] {
  if (!entry || typeof entry !== 'object') return [];
  const rec = entry as Record<string, unknown>;
  const events: ShowCodeEventInput[] = [];
  const type = typeof rec.type === 'string' ? rec.type : '';
  const model = humanizeModel(
    typeof rec.model === 'string' ? rec.model : undefined
  );

  if (type === 'USER_INPUT') {
    const raw = typeof rec.content === 'string' ? rec.content : '';
    const promptSummary = cleanUserPromptSummary(raw);
    const fullText = cleanUserPromptFull(raw);
    events.push({
      type: 'turn:start',
      agent: 'antigravity',
      promptSummary: promptSummary || undefined,
      fullText: fullText || undefined,
    });
    return events;
  }

  if (type === 'PLANNER_RESPONSE') {
    const toolCalls = Array.isArray(rec.tool_calls)
      ? (rec.tool_calls as Array<{ name?: string; args?: Record<string, unknown> }>)
      : [];
    const thinking = typeof rec.thinking === 'string' ? rec.thinking.trim() : '';
    const content = typeof rec.content === 'string' ? rec.content.trim() : '';

    if (toolCalls.length === 0) {
      if (content) {
        const summaryLine = content.split(/\r?\n/)[0].slice(0, 120);
        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'idle',
          model,
          message: summaryLine,
          fullText: content.slice(0, 16000),
          thinking: thinking ? thinking.slice(0, 12000) : undefined,
        });
      } else if (thinking) {
        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'thinking',
          model,
          message: thinking.split(/\r?\n/)[0].slice(0, 120),
          fullText: thinking.slice(0, 12000),
          thinking: thinking.slice(0, 12000),
        });
      }
      return events;
    }

    for (const call of toolCalls) {
      const name = call.name ?? '';
      const args = decodeAgArgsMap(call.args);

      if (name === 'update_focus') {
        const focus = String(args.focus ?? '');
        if (focus) {
          events.push({
            type: 'agent:status',
            agent: 'antigravity',
            status: 'thinking',
            model,
            message: focus,
          });
        }
        continue;
      }

      if (name === 'read_file' || name === 'view_file') {
        const rawPath = String(args.Path ?? args.AbsolutePath ?? '');
        const filePath = resolveToolPath(rawPath, helpers.activeWorkspace);
        if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) continue;

        const diskText = helpers.readFile(filePath);
        if (diskText === null) continue;
        helpers.cache.set(filePath, diskText);

        const lineCount = diskText ? diskText.split(/\r?\n/).length : 1;
        const startLine = Number(args.StartLine ?? 1) || 1;
        const endLine = Number(args.EndLine ?? lineCount) || lineCount;

        const fileWorkspace = resolveWorkspaceForFile(filePath);

        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'reading',
          model,
          workspacePath: fileWorkspace,
          message: `Reading ${filePath.split(/[/\\]/).pop()}`,
        });
        events.push({
          type: 'file:open',
          agent: 'antigravity',
          workspacePath: fileWorkspace,
          filePath,
          content: diskText,
          language: languageFor(filePath),
          mode: 'read',
          lineRange: { start: startLine, end: endLine },
        });
        events.push({
          type: 'file:read',
          agent: 'antigravity',
          workspacePath: fileWorkspace,
          filePath,
          content: diskText,
          lineStart: startLine,
          lineEnd: endLine,
        });
        continue;
      }

      if (name === 'write_file' || name === 'write_to_file') {
        const rawPath = String(args.Path ?? args.TargetFile ?? '');
        const filePath = resolveToolPath(rawPath, helpers.activeWorkspace);
        if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) continue;

        const prevCached = helpers.cache.get(filePath);
        const diskText = helpers.readFile(filePath);
        const argContent =
          typeof args.Content === 'string'
            ? args.Content
            : typeof args.CodeContent === 'string'
              ? args.CodeContent
              : '';
        const newContent = diskText ?? argContent;
        const overwrite = Boolean(args.Overwrite);

        helpers.cache.set(filePath, newContent);

        const fileWorkspace = resolveWorkspaceForFile(filePath);

        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'editing',
          model,
          workspacePath: fileWorkspace,
          message: `${prevCached !== undefined && overwrite ? 'Rewriting' : 'Creating'} ${filePath.split(/[/\\]/).pop()}`,
        });

        if (prevCached !== undefined && prevCached !== newContent) {
          const diff = countLineDiff(prevCached, newContent);
          events.push({
            type: 'file:edit:apply',
            agent: 'antigravity',
            workspacePath: fileWorkspace,
            filePath,
            oldContent: prevCached,
            newContent,
            linesAdded: diff.linesAdded,
            linesRemoved: diff.linesRemoved,
          });
        } else {
          events.push({
            type: 'file:create',
            agent: 'antigravity',
            workspacePath: fileWorkspace,
            filePath,
            content: newContent,
            language: languageFor(filePath),
          });
        }
        continue;
      }

      if (
        name === 'edit_file' ||
        name === 'replace_file_content' ||
        name === 'multi_replace_file_content'
      ) {
        const rawPath = String(args.Path ?? args.TargetFile ?? '');
        const filePath = resolveToolPath(rawPath, helpers.activeWorkspace);
        if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) continue;

        const prevCached = helpers.cache.get(filePath);
        const diskText = helpers.readFile(filePath);

        let oldContent = prevCached ?? diskText ?? '';
        let newContent = diskText ?? oldContent;

        // If disk hasn't changed relative to cache yet (or in pure unit tests), reconstruct from Target/Replacement.
        // If disk ALREADY reflects Replacement during mid-session hydration (prevCached === undefined),
        // reverse-apply Replacement -> Target to recover the original oldContent accurately.
        if (
          typeof args.Target === 'string' &&
          typeof args.Replacement === 'string' &&
          (prevCached === undefined || diskText === null || diskText === prevCached)
        ) {
          const patched = applyStringEdit(
            oldContent,
            args.Target,
            args.Replacement
          );
          if (patched !== oldContent) {
            newContent = patched;
          } else if (
            prevCached === undefined &&
            diskText !== null &&
            args.Replacement.length > 0 &&
            args.Target !== args.Replacement &&
            diskText.includes(args.Replacement)
          ) {
            oldContent = applyStringEdit(diskText, args.Replacement, args.Target);
            newContent = diskText;
          }
        } else if (
          Array.isArray(args.Edits) &&
          (prevCached === undefined || diskText === null || diskText === prevCached)
        ) {
          const edits = args.Edits as Array<{
            Target?: string;
            Replacement?: string;
          }>;
          let working = oldContent;
          for (const edit of edits) {
            if (typeof edit.Target === 'string' && typeof edit.Replacement === 'string') {
              working = applyStringEdit(working, edit.Target, edit.Replacement);
            }
          }
          if (working !== oldContent) {
            newContent = working;
          } else if (prevCached === undefined && diskText !== null) {
            let reversed = diskText;
            for (let idx = edits.length - 1; idx >= 0; idx -= 1) {
              const edit = edits[idx];
              if (
                typeof edit.Target === 'string' &&
                typeof edit.Replacement === 'string' &&
                edit.Replacement.length > 0 &&
                edit.Target !== edit.Replacement
              ) {
                reversed = applyStringEdit(reversed, edit.Replacement, edit.Target);
              }
            }
            if (reversed !== diskText) {
              oldContent = reversed;
              newContent = diskText;
            }
          }
        }

        if (!oldContent && !newContent) continue;
        helpers.cache.set(filePath, newContent);

        const fileWorkspace = resolveWorkspaceForFile(filePath);

        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'editing',
          model,
          workspacePath: fileWorkspace,
          message: `Editing ${filePath.split(/[/\\]/).pop()}`,
        });

        events.push({
          type: 'file:open',
          agent: 'antigravity',
          workspacePath: fileWorkspace,
          filePath,
          content: oldContent,
          language: languageFor(filePath),
          mode: 'edit',
        });

        if (oldContent !== newContent) {
          const diff = countLineDiff(oldContent, newContent);
          events.push({
            type: 'file:edit:apply',
            agent: 'antigravity',
            workspacePath: fileWorkspace,
            filePath,
            oldContent,
            newContent,
            linesAdded: diff.linesAdded,
            linesRemoved: diff.linesRemoved,
          });
        }
        continue;
      }

      if (name === 'run_command') {
        const command = String(args.CommandLine ?? '');
        if (!command) continue;
        const summary = String(args.toolSummary ?? command);
        const sessionId = `ag_${rec.step_index ?? Date.now()}`;
        const cmdCwd = typeof args.Cwd === 'string' ? args.Cwd : undefined;
        const cmdWorkspace = resolveSafeWorkspaceDir(cmdCwd);
        events.push({
          type: 'agent:status',
          agent: 'antigravity',
          status: 'running',
          model,
          workspacePath: cmdWorkspace,
          message: summary,
        });
        events.push({
          type: 'terminal:run',
          agent: 'antigravity',
          workspacePath: cmdWorkspace,
          command,
          cwd: cmdCwd,
          sessionId,
        });
        continue;
      }

      if (name === 'grep_search' || name === 'find_by_name' || name === 'search_web') {
        const query = String(args.Query ?? args.Pattern ?? args.query ?? '');
        if (query) {
          events.push({
            type: 'agent:search',
            agent: 'antigravity',
            query,
          });
        }
      }
    }
    return events;
  }

  if (type === 'GENERIC') {
    const content = typeof rec.content === 'string' ? rec.content : '';
    const marker = 'Command output:\n';
    const idx = content.indexOf(marker);
    if (idx >= 0) {
      const output = content.slice(idx + marker.length).trim();
      if (output) {
        events.push({
          type: 'terminal:output',
          agent: 'antigravity',
          sessionId: `ag_out_${rec.step_index ?? Date.now()}`,
          chunk: output.slice(0, 2000),
          stream: content.includes('Command exited with code 0')
            ? 'stdout'
            : 'stderr',
        });
      }
    }
  }

  return events;
}
