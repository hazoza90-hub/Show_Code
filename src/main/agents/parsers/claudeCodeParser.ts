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

function applyClaudeEdits(
  baseText: string,
  edits: Array<{ old_string?: string; new_string?: string; replace_all?: boolean }>
): string {
  let result = baseText;
  for (const e of edits) {
    if (typeof e.old_string !== 'string' || typeof e.new_string !== 'string') {
      continue;
    }
    if (e.replace_all) {
      result = result.split(e.old_string).join(e.new_string);
    } else if (result.includes(e.old_string)) {
      result = result.replace(e.old_string, e.new_string);
    }
  }
  return result;
}

function mapClaudeToolUse(
  toolName: string,
  input: Record<string, unknown>,
  cwd: string | undefined,
  model: string | undefined,
  helpers: ParserHelpers,
  isPreHook = false
): ShowCodeEventInput[] {
  const events: ShowCodeEventInput[] = [];
  const effectiveCwd = cwd ?? helpers.activeWorkspace;

  if (toolName === 'Read') {
    const filePath = resolveToolPath(String(input.file_path ?? ''), effectiveCwd);
    if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];
    const content = helpers.readFile(filePath);
    if (content === null) return [];
    helpers.cache.set(filePath, content);

    const totalLines = content ? content.split(/\r?\n/).length : 1;
    const offset = Number(input.offset ?? 1) || 1;
    const limit = Number(input.limit ?? totalLines) || totalLines;
    const endLine = Math.min(totalLines, offset + limit - 1);

    const fileWorkspace = resolveWorkspaceForFile(filePath);

    events.push({
      type: 'agent:status',
      agent: 'claude-code',
      status: 'reading',
      model,
      workspacePath: fileWorkspace,
      message: `Reading ${filePath.split(/[/\\]/).pop()}`,
    });
    events.push({
      type: 'file:open',
      agent: 'claude-code',
      workspacePath: fileWorkspace,
      filePath,
      content,
      language: languageFor(filePath),
      mode: 'read',
      lineRange: { start: offset, end: endLine },
    });
    events.push({
      type: 'file:read',
      agent: 'claude-code',
      workspacePath: fileWorkspace,
      filePath,
      content,
      lineStart: offset,
      lineEnd: endLine,
    });
    return events;
  }

  if (toolName === 'Edit' || toolName === 'MultiEdit') {
    const filePath = resolveToolPath(String(input.file_path ?? ''), effectiveCwd);
    if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];

    if (isPreHook) {
      const fileWorkspace = resolveWorkspaceForFile(filePath);
      events.push({
        type: 'agent:status',
        agent: 'claude-code',
        status: 'editing',
        model,
        workspacePath: fileWorkspace,
        message: `Editing ${filePath.split(/[/\\]/).pop()}`,
      });
      events.push({
        type: 'file:edit:start',
        agent: 'claude-code',
        workspacePath: fileWorkspace,
        filePath,
        lineStart: 1,
        lineEnd: 1,
      });
      return events;
    }

    const prevCached = helpers.cache.get(filePath);
    const diskText = helpers.readFile(filePath);
    const editsList = Array.isArray(input.edits)
      ? (input.edits as Array<{
          old_string?: string;
          new_string?: string;
          replace_all?: boolean;
        }>)
      : [
          {
            old_string:
              typeof input.old_string === 'string' ? input.old_string : undefined,
            new_string:
              typeof input.new_string === 'string' ? input.new_string : undefined,
            replace_all: Boolean(input.replace_all),
          },
        ];

    let oldContent = prevCached ?? diskText ?? '';
    let newContent = diskText ?? oldContent;
    if (prevCached === undefined || diskText === null || diskText === prevCached) {
      const patched = applyClaudeEdits(oldContent, editsList);
      if (patched !== oldContent) {
        newContent = patched;
      } else if (prevCached === undefined && diskText !== null) {
        const reverseList = [...editsList]
          .reverse()
          .filter(
            (e) =>
              typeof e.old_string === 'string' &&
              typeof e.new_string === 'string' &&
              e.new_string.length > 0 &&
              e.old_string !== e.new_string
          )
          .map((e) => ({
            old_string: e.new_string,
            new_string: e.old_string,
            replace_all: e.replace_all,
          }));
        const reversed = applyClaudeEdits(diskText, reverseList);
        if (reversed !== diskText) {
          oldContent = reversed;
          newContent = diskText;
        }
      }
    }

    if (!oldContent && !newContent) return [];
    helpers.cache.set(filePath, newContent);

    const fileWorkspace = resolveWorkspaceForFile(filePath);

    events.push({
      type: 'agent:status',
      agent: 'claude-code',
      status: 'editing',
      model,
      workspacePath: fileWorkspace,
      message: `Edited ${filePath.split(/[/\\]/).pop()}`,
    });
    events.push({
      type: 'file:open',
      agent: 'claude-code',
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
        agent: 'claude-code',
        workspacePath: fileWorkspace,
        filePath,
        oldContent,
        newContent,
        linesAdded: diff.linesAdded,
        linesRemoved: diff.linesRemoved,
      });
    }
    return events;
  }

  if (toolName === 'Write') {
    const filePath = resolveToolPath(String(input.file_path ?? ''), effectiveCwd);
    if (shouldIgnoreToolFile(filePath, helpers.activeWorkspace)) return [];

    const fileWorkspace = resolveWorkspaceForFile(filePath);

    if (isPreHook) {
      events.push({
        type: 'agent:status',
        agent: 'claude-code',
        status: 'editing',
        model,
        workspacePath: fileWorkspace,
        message: `Writing ${filePath.split(/[/\\]/).pop()}`,
      });
      return events;
    }

    const prevCached = helpers.cache.get(filePath);
    const diskText = helpers.readFile(filePath);
    const newContent =
      diskText ?? (typeof input.content === 'string' ? input.content : '');
    helpers.cache.set(filePath, newContent);

    events.push({
      type: 'agent:status',
      agent: 'claude-code',
      status: 'editing',
      model,
      workspacePath: fileWorkspace,
      message: `Writing ${filePath.split(/[/\\]/).pop()}`,
    });

    if (prevCached !== undefined && prevCached !== newContent) {
      const diff = countLineDiff(prevCached, newContent);
      events.push({
        type: 'file:edit:apply',
        agent: 'claude-code',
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
        agent: 'claude-code',
        workspacePath: fileWorkspace,
        filePath,
        content: newContent,
        language: languageFor(filePath),
      });
    }
    return events;
  }

  if (toolName === 'Bash') {
    const command = String(input.command ?? '');
    if (!command) return [];
    const sessionId = `cc_${Date.now()}`;
    const cmdWorkspace = resolveSafeWorkspaceDir(effectiveCwd);
    events.push({
      type: 'agent:status',
      agent: 'claude-code',
      status: 'running',
      model,
      workspacePath: cmdWorkspace,
      message: String(input.description ?? command),
    });
    events.push({
      type: 'terminal:run',
      agent: 'claude-code',
      workspacePath: cmdWorkspace,
      command,
      cwd: effectiveCwd ?? undefined,
      sessionId,
    });
    return events;
  }

  if (toolName === 'Grep' || toolName === 'Glob') {
    const query = String(input.pattern ?? '');
    if (query) {
      events.push({
        type: 'agent:search',
        agent: 'claude-code',
        query,
      });
    }
  }

  return events;
}

export function isClaudeTurnStart(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const rec = entry as Record<string, unknown>;
  if (rec.type !== 'user') return false;
  const message = rec.message as Record<string, unknown> | undefined;
  if (!message) return false;
  if (typeof message.content === 'string') {
    return message.content.trim().length > 0;
  }
  if (Array.isArray(message.content)) {
    const blocks = message.content as Array<Record<string, unknown>>;
    if (blocks.some((b) => b.type === 'tool_result')) return false;
    return blocks.some(
      (b) =>
        b.type === 'text' &&
        typeof b.text === 'string' &&
        b.text.trim().length > 0
    );
  }
  return false;
}

export function parseClaudeJsonlLine(
  entry: unknown,
  helpers: ParserHelpers
): ShowCodeEventInput[] {
  if (!entry || typeof entry !== 'object') return [];
  const rec = entry as Record<string, unknown>;
  const type = typeof rec.type === 'string' ? rec.type : '';
  const cwd = typeof rec.cwd === 'string' ? rec.cwd : undefined;
  const events: ShowCodeEventInput[] = [];

  if (type === 'assistant') {
    const message = rec.message as Record<string, unknown> | undefined;
    const model =
      typeof message?.model === 'string' ? message.model : undefined;
    const blocks = Array.isArray(message?.content)
      ? (message.content as Array<Record<string, unknown>>)
      : [];

    for (const block of blocks) {
      if (block.type === 'thinking') {
        const rawThink =
          typeof block.thinking === 'string' ? block.thinking.trim() : '';
        events.push({
          type: 'agent:status',
          agent: 'claude-code',
          status: 'thinking',
          model,
          message: rawThink
            ? rawThink.split(/\r?\n/)[0].slice(0, 120)
            : 'Thinking...',
          fullText: rawThink ? rawThink.slice(0, 12000) : undefined,
          thinking: rawThink ? rawThink.slice(0, 12000) : undefined,
        });
      } else if (block.type === 'tool_use') {
        const toolName = String(block.name ?? '');
        const input = (block.input as Record<string, unknown>) ?? {};
        events.push(
          ...mapClaudeToolUse(toolName, input, cwd, model, helpers, false)
        );
      } else if (
        block.type === 'text' &&
        typeof block.text === 'string' &&
        block.text.trim().length > 0 &&
        !blocks.some((b) => b.type === 'tool_use')
      ) {
        const txt = block.text.trim();
        events.push({
          type: 'agent:status',
          agent: 'claude-code',
          status: 'idle',
          model,
          message: txt.split(/\r?\n/)[0].slice(0, 120),
          fullText: txt.slice(0, 16000),
        });
      }
    }
    return events;
  }

  if (type === 'user') {
    const message = rec.message as Record<string, unknown> | undefined;
    if (typeof message?.content === 'string' && message.content.trim()) {
      const full = message.content.trim();
      events.push({
        type: 'turn:start',
        agent: 'claude-code',
        promptSummary: full.split(/\r?\n/)[0].slice(0, 120),
        fullText: full.slice(0, 12000),
      });
      return events;
    }

    const blocks = Array.isArray(message?.content)
      ? (message.content as Array<Record<string, unknown>>)
      : [];
    if (blocks.length > 0 && !blocks.some((b) => b.type === 'tool_result')) {
      const textBlock = blocks.find(
        (b) => b.type === 'text' && typeof b.text === 'string' && b.text.trim()
      );
      if (textBlock && typeof textBlock.text === 'string') {
        const full = textBlock.text.trim();
        events.push({
          type: 'turn:start',
          agent: 'claude-code',
          promptSummary: full.split(/\r?\n/)[0].slice(0, 120),
          fullText: full.slice(0, 12000),
        });
        return events;
      }
    }

    for (const block of blocks) {
      if (block.type === 'tool_result' && typeof block.content === 'string') {
        const trimmed = block.content.trim();
        if (trimmed && !trimmed.includes('cat -n') && trimmed.length < 4000) {
          events.push({
            type: 'terminal:output',
            agent: 'claude-code',
            sessionId: `cc_out_${Date.now()}`,
            chunk: trimmed.slice(0, 2000),
            stream: block.is_error ? 'stderr' : 'stdout',
          });
        }
      }
    }
  }

  return events;
}

export function parseClaudeHookPayload(
  payload: unknown,
  helpers: ParserHelpers
): ShowCodeEventInput[] {
  if (!payload || typeof payload !== 'object') return [];
  const rec = payload as Record<string, unknown>;
  const hookName = String(rec.hook_event_name ?? '');
  const toolName = String(rec.tool_name ?? '');
  const toolInput = (rec.tool_input as Record<string, unknown>) ?? {};
  const cwd = typeof rec.cwd === 'string' ? rec.cwd : undefined;

  if (hookName === 'Stop') {
    return [
      {
        type: 'agent:status',
        agent: 'claude-code',
        status: 'idle',
        message: 'Task complete',
      },
    ];
  }

  if (hookName === 'PreToolUse') {
    return mapClaudeToolUse(
      toolName,
      toolInput,
      cwd,
      undefined,
      helpers,
      true
    );
  }

  if (hookName === 'PostToolUse') {
    const events = mapClaudeToolUse(
      toolName,
      toolInput,
      cwd,
      undefined,
      helpers,
      false
    );

    if (toolName === 'Bash' && rec.tool_response && typeof rec.tool_response === 'object') {
      const resp = rec.tool_response as Record<string, unknown>;
      const out = String(resp.stdout ?? resp.stderr ?? '').trim();
      if (out) {
        events.push({
          type: 'terminal:output',
          agent: 'claude-code',
          sessionId: `cc_hook_${Date.now()}`,
          chunk: out.slice(0, 2000),
          stream: resp.stderr ? 'stderr' : 'stdout',
        });
      }
    }
    return events;
  }

  return [];
}
