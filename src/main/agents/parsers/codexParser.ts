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

interface ApplyPatchOp {
  kind: 'add' | 'update' | 'delete';
  filePath: string;
  bodyLines: string[];
}

export function parseApplyPatchBlocks(patchText: string): ApplyPatchOp[] {
  const ops: ApplyPatchOp[] = [];
  const lines = patchText.replace(/\r\n/g, '\n').split('\n');
  let current: ApplyPatchOp | null = null;

  for (const line of lines) {
    if (line.startsWith('*** Add File: ')) {
      if (current) ops.push(current);
      current = {
        kind: 'add',
        filePath: line.slice('*** Add File: '.length).trim(),
        bodyLines: [],
      };
    } else if (line.startsWith('*** Update File: ')) {
      if (current) ops.push(current);
      current = {
        kind: 'update',
        filePath: line.slice('*** Update File: '.length).trim(),
        bodyLines: [],
      };
    } else if (line.startsWith('*** Delete File: ')) {
      if (current) ops.push(current);
      current = {
        kind: 'delete',
        filePath: line.slice('*** Delete File: '.length).trim(),
        bodyLines: [],
      };
    } else if (line.startsWith('*** End Patch')) {
      if (current) ops.push(current);
      current = null;
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) ops.push(current);
  return ops;
}

function reconstructPatchedText(
  oldText: string,
  bodyLines: string[]
): string {
  const result = oldText ? oldText.replace(/\r\n/g, '\n').split('\n') : [];
  let i = 0;

  while (i < bodyLines.length) {
    if (!bodyLines[i].startsWith('@@')) {
      i += 1;
      continue;
    }
    i += 1;
    const hunkOld: string[] = [];
    const hunkNew: string[] = [];
    while (i < bodyLines.length && !bodyLines[i].startsWith('@@')) {
      const l = bodyLines[i];
      if (l.startsWith(' ')) {
        hunkOld.push(l.slice(1));
        hunkNew.push(l.slice(1));
      } else if (l.startsWith('-')) {
        hunkOld.push(l.slice(1));
      } else if (l.startsWith('+')) {
        hunkNew.push(l.slice(1));
      }
      i += 1;
    }

    if (hunkOld.length > 0) {
      const idx = result.findIndex((_, pos) =>
        hunkOld.every((line, offset) => result[pos + offset] === line)
      );
      if (idx >= 0) {
        result.splice(idx, hunkOld.length, ...hunkNew);
      }
    } else if (hunkNew.length > 0) {
      result.push(...hunkNew);
    }
  }

  return result.join('\n');
}

export function isCodexTurnStart(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const rec = entry as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type : '';
  const payload = (rec.payload as Record<string, unknown>) ?? {};
  if (type === 'event_msg' && payload.type === 'user_message') return true;
  if (type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
    return true;
  }
  return false;
}

export function parseCodexJsonlLine(
  entry: unknown,
  helpers: ParserHelpers
): ShowCodeEventInput[] {
  if (!entry || typeof entry !== 'object') return [];
  const rec = entry as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type : '';
  const payload = (rec.payload as Record<string, unknown>) ?? {};
  const events: ShowCodeEventInput[] = [];

  if (type === 'session_meta') {
    const cwd = typeof payload.cwd === 'string' ? payload.cwd : '';
    if (cwd) {
      events.push({
        type: 'workspace:detected',
        agent: 'codex',
        workspacePath: cwd,
      });
    }
    return events;
  }

  if (type === 'response_item') {
    const itemType = typeof payload.type === 'string' ? payload.type : '';

    if (itemType === 'message' && payload.role === 'user') {
      const contentArr = Array.isArray(payload.content)
        ? (payload.content as Array<Record<string, unknown>>)
        : [];
      const firstText =
        typeof payload.content === 'string'
          ? payload.content
          : contentArr.find((c) => typeof c.text === 'string')?.text;
      const fullText = typeof firstText === 'string' ? firstText.trim() : '';
      events.push({
        type: 'turn:start',
        agent: 'codex',
        promptSummary: fullText
          ? fullText.split(/\r?\n/)[0].slice(0, 120)
          : undefined,
        fullText: fullText ? fullText.slice(0, 12000) : undefined,
      });
      return events;
    }

    if (itemType === 'reasoning') {
      const summaryArr = Array.isArray(payload.summary)
        ? (payload.summary as Array<Record<string, unknown>>)
        : [];
      const summaryText = summaryArr
        .map((s) => (typeof s.text === 'string' ? s.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();
      events.push({
        type: 'agent:status',
        agent: 'codex',
        status: 'thinking',
        message: summaryText
          ? summaryText.split(/\r?\n/)[0].slice(0, 120)
          : 'Reasoning...',
        fullText: summaryText ? summaryText.slice(0, 12000) : undefined,
        thinking: summaryText ? summaryText.slice(0, 12000) : undefined,
      });
      return events;
    }

    if (itemType === 'function_call' || itemType === 'custom_tool_call') {
      const name = String(payload.name ?? '');
      let args: Record<string, unknown> = {};
      if (typeof payload.arguments === 'string') {
        try {
          args = JSON.parse(payload.arguments) as Record<string, unknown>;
        } catch {
          args = {};
        }
      } else if (payload.arguments && typeof payload.arguments === 'object') {
        args = payload.arguments as Record<string, unknown>;
      }

      const rawInput =
        typeof payload.input === 'string'
          ? payload.input
          : typeof args.patch === 'string'
            ? args.patch
            : '';

      if (name === 'apply_patch' && rawInput) {
        const patchOps = parseApplyPatchBlocks(rawInput);
        for (const op of patchOps) {
          const filePath = resolveToolPath(op.filePath, helpers.activeWorkspace);
          if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) continue;

          if (op.kind === 'delete') {
            helpers.cache.delete(filePath);
            events.push({
              type: 'file:delete',
              agent: 'codex',
              filePath,
            });
          } else if (op.kind === 'add') {
            const diskText = helpers.readFile(filePath);
            const fallbackText = op.bodyLines
              .filter((l) => l.startsWith('+'))
              .map((l) => l.slice(1))
              .join('\n');
            const content = diskText ?? fallbackText;
            const fileWorkspace = resolveWorkspaceForFile(filePath);
            helpers.cache.set(filePath, content);
            events.push({
              type: 'agent:status',
              agent: 'codex',
              status: 'editing',
              workspacePath: fileWorkspace,
              message: `Creating ${filePath.split(/[/\\]/).pop()}`,
            });
            events.push({
              type: 'file:create',
              agent: 'codex',
              workspacePath: fileWorkspace,
              filePath,
              content,
              language: languageFor(filePath),
            });
          } else {
            const prevCached = helpers.cache.get(filePath);
            const diskText = helpers.readFile(filePath);
            const oldContent = prevCached ?? diskText ?? '';
            let newContent = diskText ?? oldContent;
            if (prevCached === undefined || diskText === null || diskText === prevCached) {
              newContent = reconstructPatchedText(oldContent, op.bodyLines);
            }
            const fileWorkspace = resolveWorkspaceForFile(filePath);
            helpers.cache.set(filePath, newContent);
            const diff = countLineDiff(oldContent, newContent);
            events.push({
              type: 'agent:status',
              agent: 'codex',
              status: 'editing',
              workspacePath: fileWorkspace,
              message: `Editing ${filePath.split(/[/\\]/).pop()}`,
            });
            events.push({
              type: 'file:open',
              agent: 'codex',
              workspacePath: fileWorkspace,
              filePath,
              content: oldContent,
              language: languageFor(filePath),
              mode: 'edit',
            });
            if (oldContent !== newContent) {
              events.push({
                type: 'file:edit:apply',
                agent: 'codex',
                workspacePath: fileWorkspace,
                filePath,
                oldContent,
                newContent,
                linesAdded: diff.linesAdded,
                linesRemoved: diff.linesRemoved,
              });
            }
          }
        }
        return events;
      }

      if (
        name === 'shell_command' ||
        name === 'exec_command' ||
        name === 'shell'
      ) {
        const command = String(args.command ?? args.cmd ?? '');
        if (command) {
          const cmdCwd = typeof args.workdir === 'string' ? args.workdir : undefined;
          const cmdWorkspace = resolveSafeWorkspaceDir(cmdCwd);
          events.push({
            type: 'agent:status',
            agent: 'codex',
            status: 'running',
            workspacePath: cmdWorkspace,
            message: command,
          });
          events.push({
            type: 'terminal:run',
            agent: 'codex',
            workspacePath: cmdWorkspace,
            command,
            cwd: cmdCwd,
            sessionId: `cx_${Date.now()}`,
          });
        }
        return events;
      }

      if (name === 'read_file' || name === 'view_file') {
        const rawPath = String(args.path ?? args.file_path ?? '');
        const filePath = resolveToolPath(rawPath, helpers.activeWorkspace);
        if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];
        const content = helpers.readFile(filePath);
        if (content === null) return [];
        helpers.cache.set(filePath, content);
        const lineCount = content ? content.split(/\r?\n/).length : 1;
        const startLine = Number(args.offset ?? args.start_line ?? 1) || 1;
        const endLine = Number(args.limit ?? args.end_line ?? lineCount) || lineCount;
        const fileWorkspace = resolveWorkspaceForFile(filePath);
        events.push({
          type: 'agent:status',
          agent: 'codex',
          status: 'reading',
          workspacePath: fileWorkspace,
          message: `Reading ${filePath.split(/[/\\]/).pop()}`,
        });
        events.push({
          type: 'file:open',
          agent: 'codex',
          workspacePath: fileWorkspace,
          filePath,
          content,
          language: languageFor(filePath),
          mode: 'read',
          lineRange: { start: startLine, end: endLine },
        });
        events.push({
          type: 'file:read',
          agent: 'codex',
          filePath,
          content,
          lineStart: startLine,
          lineEnd: endLine,
        });
        return events;
      }
    }

    if (itemType === 'function_call_output') {
      const output = typeof payload.output === 'string' ? payload.output.trim() : '';
      if (output) {
        events.push({
          type: 'terminal:output',
          agent: 'codex',
          sessionId: `cx_out_${Date.now()}`,
          chunk: output.slice(0, 2000),
          stream: 'stdout',
        });
      }
      return events;
    }
  }

  if (type === 'event_msg') {
    const msgType = typeof payload.type === 'string' ? payload.type : '';
    if (msgType === 'user_message') {
      const msg = typeof payload.message === 'string' ? payload.message.trim() : '';
      events.push({
        type: 'turn:start',
        agent: 'codex',
        promptSummary: msg ? msg.split(/\r?\n/)[0].slice(0, 120) : undefined,
        fullText: msg ? msg.slice(0, 12000) : undefined,
      });
      return events;
    }
    if (msgType === 'turn_complete' || msgType === 'task_complete') {
      events.push({
        type: 'agent:status',
        agent: 'codex',
        status: 'idle',
        message: 'Codex turn complete',
      });
    }
  }

  return events;
}
