import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import type {
  CliAgentId,
  CliAuthStatus,
  CliChatSendRequest,
  CliChatStreamEvent,
  CliLoginResult,
  CliModelOption,
} from '../../shared/types/ipc.ts';
import { checkCliTools } from './conptyManager.ts';

export interface ParsedCliStreamItems {
  sessionId?: string;
  model?: string;
  events: Array<{
    kind: 'text' | 'thinking' | 'tool';
    text: string;
  }>;
  resultText?: string;
  isErrorResult?: boolean;
}

/**
 * Parses `agy models` TSV lines (`<id>\t<Display Label>`) cleanly without guessing.
 */
export function parseAgyModelsOutput(raw: string): CliModelOption[] {
  const out: CliModelOption[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^fetching\b/i.test(trimmed)) continue;
    const tabIdx = trimmed.indexOf('\t');
    if (tabIdx > 0) {
      const id = trimmed.slice(0, tabIdx).trim();
      const label = trimmed.slice(tabIdx + 1).trim() || id;
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push({ id, label });
      }
    } else if (/^[a-z0-9._-]+$/i.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push({ id: trimmed, label: trimmed });
    }
  }
  return out;
}

/**
 * Parses a single JSON line from `claude -p --output-format stream-json --verbose`,
 * `agy -p --output-format stream-json`, or Codex `--json` output safely.
 */
export function parseClaudeStreamJsonLine(rawLine: string): ParsedCliStreamItems {
  const trimmed = rawLine.trim();
  const out: ParsedCliStreamItems = { events: [] };
  if (!trimmed.startsWith('{')) return out;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return out;
  }

  if (typeof obj.session_id === 'string' && obj.session_id) {
    out.sessionId = obj.session_id;
  } else if (typeof obj.conversation_id === 'string' && obj.conversation_id) {
    out.sessionId = obj.conversation_id;
  } else if (typeof obj.thread_id === 'string' && obj.thread_id) {
    out.sessionId = obj.thread_id;
  }

  if (typeof obj.model === 'string' && obj.model) {
    out.model = obj.model;
  } else if (
    obj.message &&
    typeof obj.message === 'object' &&
    typeof (obj.message as Record<string, unknown>).model === 'string'
  ) {
    out.model = String((obj.message as Record<string, unknown>).model);
  }

  const type = typeof obj.type === 'string' ? obj.type : '';

  if (type === 'assistant' && obj.message && typeof obj.message === 'object') {
    const msg = obj.message as { content?: unknown };
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          out.events.push({ kind: 'text', text: b.text });
        } else if (b.type === 'thinking' && typeof b.thinking === 'string' && b.thinking.trim()) {
          out.events.push({ kind: 'thinking', text: b.thinking });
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
          out.events.push({
            kind: 'tool',
            text: shortTarget ? `${b.name}: ${shortTarget}` : b.name,
          });
        }
      }
    }
  } else if (type === 'result') {
    if (typeof obj.result === 'string' && obj.result.trim()) {
      out.resultText = obj.result;
      out.isErrorResult = Boolean(obj.is_error);
    }
  } else if (type === 'item.completed' && obj.item && typeof obj.item === 'object') {
    // Codex --json format support
    const item = obj.item as Record<string, unknown>;
    if (typeof item.text === 'string' && item.text.trim()) {
      if (item.type === 'reasoning') {
        out.events.push({ kind: 'thinking', text: item.text });
      } else {
        out.events.push({ kind: 'text', text: item.text });
      }
    }
  }

  return out;
}

/**
 * Safely parses `claude auth status` JSON output without guessing fields.
 */
export function parseClaudeAuthStatusJson(raw: string): {
  loggedIn: boolean;
  authMethod?: string;
  email?: string;
} | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    if (typeof parsed.loggedIn !== 'boolean') return null;
    return {
      loggedIn: parsed.loggedIn,
      authMethod: typeof parsed.authMethod === 'string' ? parsed.authMethod : undefined,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
    };
  } catch {
    return null;
  }
}

function runQuickCommand(
  bin: string,
  args: string[],
  timeoutMs = 5000
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const useShell =
      process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(bin);
    let settled = false;
    let stdout = '';
    let stderr = '';
    let timer: NodeJS.Timeout | null = null;

    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr });
    };

    try {
      const proc = spawn(bin, args, {
        cwd: homedir(),
        windowsHide: true,
        shell: useShell,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          // Ignore
        }
        finish(1);
      }, timeoutMs);

      proc.stdout?.setEncoding('utf-8');
      proc.stdout?.on('data', (chunk: string) => {
        stdout += chunk;
      });
      proc.stderr?.setEncoding('utf-8');
      proc.stderr?.on('data', (chunk: string) => {
        stderr += chunk;
      });
      proc.on('close', (code) => finish(code ?? 0));
      proc.on('error', (err) => {
        stderr += err.message;
        finish(1);
      });
    } catch (err) {
      stderr = err instanceof Error ? err.message : String(err);
      finish(1);
    }
  });
}

export interface CliChatInvocation {
  args: string[];
  useShell: boolean;
  stdinPrompt: string | null;
}

/**
 * Builds safe spawn arguments and stdin payload so multi-word / Arabic prompts
 * never split on Windows `cmd.exe` wrappers (`codex.cmd` / `claude.cmd`).
 */
export function buildCliChatInvocation(
  req: CliChatSendRequest,
  bin: string
): CliChatInvocation {
  const useShell =
    process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(bin);

  if (req.agent === 'codex') {
    if (req.sessionId) {
      return {
        args: [
          'exec',
          'resume',
          '--json',
          '--skip-git-repo-check',
          ...(req.model ? ['--model', req.model] : []),
          req.sessionId,
          '-',
        ],
        useShell,
        stdinPrompt: req.prompt,
      };
    }

    return {
      args: [
        'exec',
        '--json',
        '--skip-git-repo-check',
        ...(req.model ? ['--model', req.model] : []),
        ...(req.mode === 'plan'
          ? ['--sandbox', 'read-only']
          : req.mode === 'auto'
            ? ['--approve-for-me']
            : []),
        '-',
      ],
      useShell,
      stdinPrompt: req.prompt,
    };
  }

  if (req.agent === 'claude') {
    const modeArgs =
      req.mode === 'plan'
        ? ['--permission-mode', 'plan']
        : req.mode === 'auto'
          ? ['--permission-mode', 'acceptEdits']
          : [];
    if (useShell) {
      return {
        args: [
          '-p',
          '--output-format',
          'stream-json',
          '--verbose',
          ...(req.sessionId ? ['--resume', req.sessionId] : []),
          ...(req.model ? ['--model', req.model] : []),
          ...modeArgs,
        ],
        useShell,
        stdinPrompt: req.prompt,
      };
    }
    return {
      args: [
        '-p',
        req.prompt,
        '--output-format',
        'stream-json',
        '--verbose',
        ...(req.sessionId ? ['--resume', req.sessionId] : []),
        ...(req.model ? ['--model', req.model] : []),
        ...modeArgs,
      ],
      useShell,
      stdinPrompt: null,
    };
  }

  // Antigravity CLI (`agy`)
  return {
    args: [
      '-p',
      req.prompt,
      '--output-format',
      'stream-json',
      ...(req.sessionId ? ['--conversation', req.sessionId] : []),
      ...(req.model ? ['--model', req.model] : []),
      ...(req.mode === 'plan'
        ? ['--mode', 'plan']
        : req.mode === 'auto'
          ? ['--mode', 'accept-edits']
          : []),
    ],
    useShell,
    stdinPrompt: null,
  };
}

class CliChatRunner {
  private readonly active = new Map<string, ChildProcess>();
  private readonly listeners = new Set<(event: CliChatStreamEvent) => void>();

  onEvent(cb: (event: CliChatStreamEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(evt: CliChatStreamEvent): void {
    for (const cb of this.listeners) {
      cb(evt);
    }
  }

  async send(req: CliChatSendRequest): Promise<void> {
    this.cancel(req.requestId);

    const tools = await checkCliTools();
    const tool = tools.find((t) => t.id === req.agent);
    if (!tool || !tool.installed) {
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'error',
        text: `CLI tool "${req.agent}" is not installed on this machine.`,
      });
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'done',
        exitCode: 127,
      });
      return;
    }

    const bin = tool.resolvedPath ?? tool.command;
    const cwd = req.cwd && existsSync(req.cwd) ? req.cwd : homedir();
    const inv = buildCliChatInvocation(req, bin);

    let proc: ChildProcess;
    try {
      proc = spawn(bin, inv.args, {
        cwd,
        windowsHide: true,
        shell: inv.useShell,
        stdio: [inv.stdinPrompt !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
      if (inv.stdinPrompt !== null && proc.stdin) {
        proc.stdin.write(inv.stdinPrompt, 'utf-8');
        proc.stdin.end();
      }
    } catch (err) {
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'done',
        exitCode: 1,
      });
      return;
    }

    this.active.set(req.requestId, proc);

    let lineBuffer = '';
    let streamedAssistantText = false;
    let errText = '';

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('{')) {
        const parsed = parseClaudeStreamJsonLine(trimmed);
        if (parsed.sessionId || parsed.model) {
          this.emit({
            requestId: req.requestId,
            agent: req.agent,
            kind: 'session',
            sessionId: parsed.sessionId,
            model: parsed.model,
          });
        }
        for (const item of parsed.events) {
          if (item.kind === 'text') streamedAssistantText = true;
          this.emit({
            requestId: req.requestId,
            agent: req.agent,
            kind: item.kind,
            text: item.text,
          });
        }
        if (parsed.resultText && !streamedAssistantText) {
          streamedAssistantText = true;
          this.emit({
            requestId: req.requestId,
            agent: req.agent,
            kind: parsed.isErrorResult ? 'error' : 'text',
            text: parsed.resultText,
          });
        }
        return;
      }

      // Plain CLI text fallback (e.g. agy or non-JSON lines)
      streamedAssistantText = true;
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'text',
        text: trimmed,
      });
    };

    proc.stdout?.setEncoding('utf-8');
    proc.stdout?.on('data', (chunk: string) => {
      lineBuffer += chunk;
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';
      for (const l of lines) {
        handleLine(l);
      }
    });

    proc.stderr?.setEncoding('utf-8');
    proc.stderr?.on('data', (chunk: string) => {
      errText += chunk;
    });

    proc.on('close', (code) => {
      if (this.active.get(req.requestId) === proc) {
        this.active.delete(req.requestId);
      }
      if (lineBuffer.trim()) {
        handleLine(lineBuffer);
        lineBuffer = '';
      }
      if ((code ?? 0) !== 0 && errText.trim() && !streamedAssistantText) {
        this.emit({
          requestId: req.requestId,
          agent: req.agent,
          kind: 'error',
          text: errText.trim(),
        });
      }
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'done',
        exitCode: code ?? 0,
      });
    });

    proc.on('error', (err) => {
      if (this.active.get(req.requestId) === proc) {
        this.active.delete(req.requestId);
      }
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'error',
        text: err.message,
      });
      this.emit({
        requestId: req.requestId,
        agent: req.agent,
        kind: 'done',
        exitCode: 1,
      });
    });
  }

  cancel(requestId: string): void {
    const proc = this.active.get(requestId);
    if (!proc) return;
    this.active.delete(requestId);
    try {
      proc.kill();
    } catch {
      // Ignore already exited processes
    }
  }

  cancelAll(): void {
    for (const id of [...this.active.keys()]) {
      this.cancel(id);
    }
  }

  async checkAuthStatus(agent: CliAgentId): Promise<CliAuthStatus> {
    const tools = await checkCliTools();
    const tool = tools.find((t) => t.id === agent);
    if (!tool || !tool.installed) {
      return {
        agent,
        installed: false,
        loggedIn: false,
        message: 'CLI tool is not installed.',
      };
    }

    const bin = tool.resolvedPath ?? tool.command;
    if (agent === 'claude') {
      const res = await runQuickCommand(bin, ['auth', 'status'], 6000);
      const parsed = parseClaudeAuthStatusJson(res.stdout);
      if (parsed) {
        return {
          agent,
          installed: true,
          loggedIn: parsed.loggedIn,
          authMethod: parsed.authMethod,
          email: parsed.email,
        };
      }
      const combined = `${res.stdout}\n${res.stderr}`.trim();
      const unauth = /not logged in|please run \/login|unauthenticated/i.test(combined);
      return {
        agent,
        installed: true,
        loggedIn: res.code === 0 && !unauth,
        message: combined || undefined,
      };
    }

    if (agent === 'codex') {
      const res = await runQuickCommand(bin, ['login', 'status'], 6000);
      const combined = `${res.stdout}\n${res.stderr}`.trim();
      const unauth = /not logged in|logged out|please login|unauthorized/i.test(combined);
      return {
        agent,
        installed: true,
        loggedIn: res.code === 0 && !unauth,
        message: combined || undefined,
      };
    }

    const res = await runQuickCommand(bin, ['login', '--status'], 6000);
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    const unauth = /not logged in|logged out|unauthenticated|please login|sign in/i.test(
      combined
    );
    return {
      agent,
      installed: true,
      loggedIn: res.code === 0 && !unauth,
      message: combined || undefined,
    };
  }

  async loginAgent(agent: CliAgentId): Promise<CliLoginResult> {
    const tools = await checkCliTools();
    const tool = tools.find((t) => t.id === agent);
    if (!tool || !tool.installed) {
      return {
        ok: false,
        agent,
        loggedIn: false,
        message: `CLI tool "${agent}" is not installed.`,
      };
    }

    const bin = tool.resolvedPath ?? tool.command;
    const args = agent === 'claude' ? ['auth', 'login'] : ['login'];
    const res = await runQuickCommand(bin, args, 120_000);
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    const urlMatch = combined.match(/https:\/\/[^\s"'<>]+/i);
    const status = await this.checkAuthStatus(agent);

    return {
      ok: status.loggedIn,
      agent,
      loggedIn: status.loggedIn,
      message:
        combined ||
        (status.loggedIn
          ? 'Signed in successfully.'
          : 'Login command finished without an active session.'),
      authUrl: urlMatch?.[0],
    };
  }

  async listModels(agent: CliAgentId): Promise<CliModelOption[]> {
    if (agent === 'claude') {
      return [
        { id: 'sonnet', label: 'Claude Sonnet (Latest Alias)' },
        { id: 'opus', label: 'Claude Opus (Latest Alias)' },
        { id: 'fable', label: 'Claude Fable (Latest Alias)' },
      ];
    }
    if (agent === 'codex') {
      return [
        { id: 'gpt-5-codex', label: 'GPT-5 Codex' },
        { id: 'o3', label: 'OpenAI o3' },
        { id: 'o4-mini', label: 'OpenAI o4-mini' },
      ];
    }

    const tools = await checkCliTools();
    const tool = tools.find((t) => t.id === 'agy');
    if (!tool || !tool.installed || tool.broken) {
      return [];
    }
    const bin = tool.resolvedPath ?? tool.command;
    const res = await runQuickCommand(bin, ['models'], 8000);
    return parseAgyModelsOutput(res.stdout);
  }
}

export const cliChatRunner = new CliChatRunner();
