import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardSeverity,
  DeepCheckInstallStreamEvent,
  DeepCheckReport,
  DeepCheckToolId,
  DeepCheckToolRunResult,
  DeepCheckToolStatus,
} from '../../shared/types/ipc.ts';
import { stripAnsiCodes } from './cliInstaller.ts';
import { isUnsafeWorkspaceRoot } from './fileSnapshotCache.ts';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'target',
  '.dart_tool',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.nuxt',
  'coverage',
  'release',
  'vendor',
  'bin',
  'obj',
]);

const MAX_SCAN_DEPTH = 5;
const MAX_LISTED_FILES_PER_EXT = 150;
const MAX_ISSUES_PER_TOOL = 120;
const TOOL_TIMEOUT_MS = 60_000;
const VERSION_TIMEOUT_MS = 8_000;
const MAX_BUFFER_CHARS = 4 * 1024 * 1024;

interface WorkspaceScanSummary {
  root: string;
  hasPackageJson: boolean;
  packageJsonHasEslint: boolean;
  tsconfigFiles: string[];
  hasEslintConfig: boolean;
  hasPubspec: boolean;
  hasGoMod: boolean;
  hasCargoToml: boolean;
  hasDotnetProject: boolean;
  hasPyprojectRuff: boolean;
  hasMypyConfig: boolean;
  hasComposerJson: boolean;
  hasGemfile: boolean;
  pyFiles: string[];
  phpFiles: string[];
  rbFiles: string[];
  shFiles: string[];
}

interface BinaryProbeResult {
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
}

interface ToolDefinition {
  id: DeepCheckToolId;
  name: string;
  language: string;
  binaryNames: string[];
  versionArgs: string[];
  checkCommandLabel: string;
  docsUrl: string;
  localBinRelative?: string[];
  extraSearchDirs?: () => string[];
  isApplicable: (ws: WorkspaceScanSummary) => { ok: boolean; reason: string };
  getInstallCommand: (ws: WorkspaceScanSummary) => string | null;
  run: (
    ws: WorkspaceScanSummary,
    binaryPath: string
  ) => Promise<{ exitCode: number | null; issues: CodeGuardIssue[]; summary: string; errored?: boolean }>;
}

function toRelPosix(workspacePath: string, rawPath: string): { filePath: string; relativePath: string } {
  const root = resolve(workspacePath);
  const abs = resolve(root, rawPath.trim());
  const rel = relative(root, abs).replace(/\\/g, '/') || '.';
  return { filePath: abs, relativePath: rel };
}

function makeDeepIssue(params: {
  toolId: DeepCheckToolId;
  toolName: string;
  workspacePath: string;
  rawFilePath: string;
  line: number;
  severity: CodeGuardSeverity;
  category?: CodeGuardCategory;
  code?: string;
  message: string;
  snippet?: string;
}): CodeGuardIssue {
  const { filePath, relativePath } = toRelPosix(params.workspacePath, params.rawFilePath);
  const cleanMsg = params.message.trim().slice(0, 420);
  const safeLine = Math.max(1, Number.isFinite(params.line) ? Math.floor(params.line) : 1);
  const codeSuffix = params.code ? ` (${params.code})` : '';
  const idCode = params.code ? `:${params.code}` : '';
  return {
    id: `deep:${params.toolId}:${relativePath}:${safeLine}${idCode}`,
    ruleId: 'deep-check',
    category: params.category ?? (params.severity === 'error' ? 'reliability' : 'hygiene'),
    severity: params.severity,
    filePath,
    relativePath,
    line: safeLine,
    titleEn: `${params.toolName}${codeSuffix}`,
    titleAr: `${params.toolName}${codeSuffix}`,
    detailEn: cleanMsg,
    detailAr: cleanMsg,
    snippet: params.snippet,
    source: 'deep',
    toolId: params.toolId,
    toolName: params.toolName,
    diagnosticCode: params.code,
  };
}

/**
 * Parses `tsc --noEmit --pretty false` diagnostics (`file(line,col): error TSxxxx: msg`
 * and `file:line:col - error TSxxxx: msg`).
 */
export function parseTscOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const seen = new Set<string>();
  const reParen = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/;
  const reColon = /^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+(TS\d+):\s+(.+)$/;

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(reParen) ?? line.match(reColon);
    if (!m) continue;
    const [, fp, lineStr, , sev, code, msg] = m;
    const iss = makeDeepIssue({
      toolId: 'typescript',
      toolName: 'TypeScript (tsc)',
      workspacePath,
      rawFilePath: fp!,
      line: Number(lineStr),
      severity: sev === 'warning' ? 'warning' : 'error',
      code,
      message: msg!,
    });
    if (!seen.has(iss.id)) {
      seen.add(iss.id);
      issues.push(iss);
      if (issues.length >= MAX_ISSUES_PER_TOOL) break;
    }
  }
  return issues;
}

/** Parses `eslint --format json` output safely. */
export function parseEslintJson(output: string, workspacePath: string): CodeGuardIssue[] {
  const start = output.indexOf('[');
  if (start < 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.slice(start));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const issues: CodeGuardIssue[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as {
      filePath?: string;
      messages?: Array<{ ruleId?: string | null; severity?: number; message?: string; line?: number }>;
    };
    if (!rec.filePath || !Array.isArray(rec.messages)) continue;
    for (const msg of rec.messages) {
      if (!msg?.message) continue;
      issues.push(
        makeDeepIssue({
          toolId: 'eslint',
          toolName: 'ESLint',
          workspacePath,
          rawFilePath: rec.filePath,
          line: msg.line ?? 1,
          severity: msg.severity === 2 ? 'error' : 'warning',
          category: msg.severity === 2 ? 'reliability' : 'hygiene',
          code: msg.ruleId ?? undefined,
          message: msg.message,
        })
      );
      if (issues.length >= MAX_ISSUES_PER_TOOL) return issues;
    }
  }
  return issues;
}

/** Parses `dart analyze --format=machine` and falls back to human output. */
export function parseDartAnalyzeOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const lines = output.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length >= 8 && /^(ERROR|WARNING|INFO)$/.test(parts[0]!)) {
      const sevRaw = parts[0]!;
      const code = parts[2]!;
      const fp = parts[3]!;
      const lineNum = Number(parts[4]);
      const msg = parts.slice(7).join('|');
      issues.push(
        makeDeepIssue({
          toolId: 'dart',
          toolName: 'Dart Analyze',
          workspacePath,
          rawFilePath: fp,
          line: lineNum,
          severity: sevRaw === 'ERROR' ? 'error' : sevRaw === 'WARNING' ? 'warning' : 'info',
          code,
          message: msg,
        })
      );
      if (issues.length >= MAX_ISSUES_PER_TOOL) return issues;
      continue;
    }
    const human = line.match(/^(error|warning|info)\s*-\s*(.+?)\s*-\s*(.+?):(\d+):(\d+)\s*-\s*([a-z0-9_]+)$/i);
    if (human) {
      const [, sevRaw, msg, fp, lineStr, , code] = human;
      const sevLower = sevRaw!.toLowerCase();
      issues.push(
        makeDeepIssue({
          toolId: 'dart',
          toolName: 'Dart Analyze',
          workspacePath,
          rawFilePath: fp!,
          line: Number(lineStr),
          severity: sevLower === 'error' ? 'error' : sevLower === 'warning' ? 'warning' : 'info',
          code,
          message: msg!,
        })
      );
      if (issues.length >= MAX_ISSUES_PER_TOOL) return issues;
    }
  }
  return issues;
}

/** Parses `ruff check --output-format json .`. */
export function parseRuffJson(output: string, workspacePath: string): CodeGuardIssue[] {
  const start = output.indexOf('[');
  if (start < 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.slice(start));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const issues: CodeGuardIssue[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as {
      filename?: string;
      code?: string;
      message?: string;
      location?: { row?: number };
    };
    if (!rec.filename || !rec.message) continue;
    const code = rec.code ?? undefined;
    const isErr = Boolean(code && /^(E9|F821|F822|F823|F831|PLE)/.test(code));
    issues.push(
      makeDeepIssue({
        toolId: 'python-ruff',
        toolName: 'Ruff (Python)',
        workspacePath,
        rawFilePath: rec.filename,
        line: rec.location?.row ?? 1,
        severity: isErr ? 'error' : 'warning',
        code,
        message: rec.message,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Parses our read-only Python `ast.parse` JSON output. */
export function parsePythonSyntaxJson(output: string, workspacePath: string): CodeGuardIssue[] {
  const start = output.indexOf('[');
  if (start < 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.slice(start));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const issues: CodeGuardIssue[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { file?: string; line?: number; msg?: string; type?: string };
    if (!rec.file || !rec.msg) continue;
    issues.push(
      makeDeepIssue({
        toolId: 'python-syntax',
        toolName: 'Python Syntax',
        workspacePath,
        rawFilePath: rec.file,
        line: rec.line ?? 1,
        severity: 'error',
        category: 'reliability',
        code: rec.type ?? 'SyntaxError',
        message: rec.msg,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Parses `mypy --no-color-output --show-error-codes --no-error-summary .`. */
export function parseMypyOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const re = /^(.+?):(\d+):(?:\d+:)?\s*(error|warning|note):\s*(.+?)(?:\s+\[([a-z0-9-]+)\])?$/i;
  for (const rawLine of output.split(/\r?\n/)) {
    const m = rawLine.trim().match(re);
    if (!m) continue;
    const [, fp, lineStr, sevRaw, msg, code] = m;
    const sevLower = sevRaw!.toLowerCase();
    issues.push(
      makeDeepIssue({
        toolId: 'python-mypy',
        toolName: 'Mypy (Python)',
        workspacePath,
        rawFilePath: fp!,
        line: Number(lineStr),
        severity: sevLower === 'error' ? 'error' : sevLower === 'warning' ? 'warning' : 'info',
        code,
        message: msg!,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Parses `go vet ./...` diagnostics (`file.go:line:col: message`). */
export function parseGoVetOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const re = /^([^\s:]+\.go):(\d+)(?::(\d+))?:\s+(.+)$/;
  for (const rawLine of output.split(/\r?\n/)) {
    const m = rawLine.trim().match(re);
    if (!m) continue;
    const [, fp, lineStr, , msg] = m;
    issues.push(
      makeDeepIssue({
        toolId: 'go',
        toolName: 'Go Vet',
        workspacePath,
        rawFilePath: fp!,
        line: Number(lineStr),
        severity: 'warning',
        category: 'reliability',
        code: 'go-vet',
        message: msg!,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Parses `cargo check --message-format=short --color=never`. */
export function parseCargoShortOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const re = /^(.+?\.rs):(\d+):(\d+):\s+(error|warning)(?:\[([^\]]+)\])?:\s+(.+)$/;
  for (const rawLine of output.split(/\r?\n/)) {
    const m = rawLine.trim().match(re);
    if (!m) continue;
    const [, fp, lineStr, , sev, code, msg] = m;
    issues.push(
      makeDeepIssue({
        toolId: 'rust',
        toolName: 'Rust (cargo check)',
        workspacePath,
        rawFilePath: fp!,
        line: Number(lineStr),
        severity: sev === 'error' ? 'error' : 'warning',
        code,
        message: msg!,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Parses `dotnet build --no-restore --nologo -clp:NoSummary` output. */
export function parseDotnetOutput(output: string, workspacePath: string): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const seen = new Set<string>();
  const re = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+([A-Z]+\d+):\s+(.+?)(?:\s+\[.+\])?$/;
  for (const rawLine of output.split(/\r?\n/)) {
    const m = rawLine.trim().match(re);
    if (!m) continue;
    const [, fp, lineStr, , sev, code, msg] = m;
    const iss = makeDeepIssue({
      toolId: 'dotnet',
      toolName: '.NET Build',
      workspacePath,
      rawFilePath: fp!,
      line: Number(lineStr),
      severity: sev === 'error' ? 'error' : 'warning',
      code,
      message: msg!,
    });
    if (!seen.has(iss.id)) {
      seen.add(iss.id);
      issues.push(iss);
      if (issues.length >= MAX_ISSUES_PER_TOOL) break;
    }
  }
  return issues;
}

/** Parses `php -l <file>` syntax lint output. */
export function parsePhpLintOutput(
  output: string,
  filePath: string,
  workspacePath: string
): CodeGuardIssue[] {
  const re = /(Parse error|Fatal error):\s*(.+?)\s+in\s+.+?\s+on line\s+(\d+)/i;
  const m = output.match(re);
  if (!m) return [];
  return [
    makeDeepIssue({
      toolId: 'php',
      toolName: 'PHP Lint',
      workspacePath,
      rawFilePath: filePath,
      line: Number(m[3]),
      severity: 'error',
      category: 'reliability',
      code: m[1]!.replace(/\s+/g, '-'),
      message: m[2]!,
    }),
  ];
}

/** Parses `ruby -c <file>` syntax check output. */
export function parseRubyCheckOutput(
  output: string,
  filePath: string,
  workspacePath: string
): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const re = /^(.+?):(\d+):\s*(warning:\s*.+|syntax error.*)$/i;
  for (const rawLine of output.split(/\r?\n/)) {
    const m = rawLine.trim().match(re);
    if (!m) continue;
    const isWarn = /^warning:/i.test(m[3]!);
    issues.push(
      makeDeepIssue({
        toolId: 'ruby',
        toolName: 'Ruby Check',
        workspacePath,
        rawFilePath: filePath,
        line: Number(m[2]),
        severity: isWarn ? 'warning' : 'error',
        category: isWarn ? 'hygiene' : 'reliability',
        code: isWarn ? 'ruby-warning' : 'syntax-error',
        message: m[3]!,
      })
    );
  }
  return issues;
}

/** Parses `shellcheck -f json <files...>` output. */
export function parseShellCheckJson(output: string, workspacePath: string): CodeGuardIssue[] {
  const start = output.indexOf('[');
  if (start < 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.slice(start));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const issues: CodeGuardIssue[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { file?: string; line?: number; level?: string; code?: number; message?: string };
    if (!rec.file || !rec.message) continue;
    const level = (rec.level ?? '').toLowerCase();
    issues.push(
      makeDeepIssue({
        toolId: 'shellcheck',
        toolName: 'ShellCheck',
        workspacePath,
        rawFilePath: rec.file,
        line: rec.line ?? 1,
        severity: level === 'error' ? 'error' : level === 'warning' ? 'warning' : 'info',
        code: rec.code ? `SC${rec.code}` : undefined,
        message: rec.message,
      })
    );
    if (issues.length >= MAX_ISSUES_PER_TOOL) break;
  }
  return issues;
}

/** Resolves referenced TypeScript configs when root `tsconfig.json` uses `"files": []` project references. */
export function resolveTsconfigTargets(workspacePath: string): string[] {
  const rootCfg = join(workspacePath, 'tsconfig.json');
  if (!existsSync(rootCfg)) return [];
  try {
    const raw = readFileSync(rootCfg, 'utf-8');
    // Strip simple line/block comments before JSON.parse
    const cleaned = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const parsed = JSON.parse(cleaned) as {
      files?: unknown[];
      include?: unknown[];
      references?: Array<{ path?: string }>;
    };
    const emptyFiles = Array.isArray(parsed.files) && parsed.files.length === 0 && !parsed.include;
    if (emptyFiles && Array.isArray(parsed.references) && parsed.references.length > 0) {
      const targets: string[] = [];
      for (const ref of parsed.references) {
        if (!ref?.path) continue;
        const candidate = resolve(workspacePath, ref.path);
        const cfgFile = candidate.endsWith('.json') ? candidate : join(candidate, 'tsconfig.json');
        if (existsSync(cfgFile)) {
          targets.push(cfgFile);
        }
      }
      if (targets.length > 0) return targets;
    }
  } catch {
    // Fallback to root tsconfig.json
  }
  return [rootCfg];
}

function scanWorkspaceSummary(workspacePath: string): WorkspaceScanSummary {
  const root = resolve(workspacePath);
  const summary: WorkspaceScanSummary = {
    root,
    hasPackageJson: existsSync(join(root, 'package.json')),
    packageJsonHasEslint: false,
    tsconfigFiles: [],
    hasEslintConfig: false,
    hasPubspec: existsSync(join(root, 'pubspec.yaml')),
    hasGoMod: existsSync(join(root, 'go.mod')),
    hasCargoToml: existsSync(join(root, 'Cargo.toml')),
    hasDotnetProject: false,
    hasPyprojectRuff: false,
    hasMypyConfig: existsSync(join(root, 'mypy.ini')) || existsSync(join(root, '.mypy.ini')),
    hasComposerJson: existsSync(join(root, 'composer.json')),
    hasGemfile: existsSync(join(root, 'Gemfile')),
    pyFiles: [],
    phpFiles: [],
    rbFiles: [],
    shFiles: [],
  };

  if (existsSync(join(root, 'tsconfig.json'))) {
    summary.tsconfigFiles = resolveTsconfigTargets(root);
  }

  const eslintConfigs = [
    'eslint.config.js',
    'eslint.config.mjs',
    'eslint.config.cjs',
    'eslint.config.ts',
    '.eslintrc',
    '.eslintrc.js',
    '.eslintrc.cjs',
    '.eslintrc.json',
    '.eslintrc.yml',
    '.eslintrc.yaml',
  ];
  summary.hasEslintConfig = eslintConfigs.some((name) => existsSync(join(root, name)));

  if (summary.hasPackageJson) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as {
        eslintConfig?: unknown;
      };
      if (pkg.eslintConfig) summary.packageJsonHasEslint = true;
    } catch {
      // Ignore malformed package.json
    }
  }

  const ruffConfigs = ['ruff.toml', '.ruff.toml'];
  if (ruffConfigs.some((name) => existsSync(join(root, name)))) {
    summary.hasPyprojectRuff = true;
  }
  const pyprojectPath = join(root, 'pyproject.toml');
  if (existsSync(pyprojectPath)) {
    try {
      const raw = readFileSync(pyprojectPath, 'utf-8');
      if (/\[tool\.ruff\b/i.test(raw)) summary.hasPyprojectRuff = true;
      if (/\[tool\.mypy\b/i.test(raw)) summary.hasMypyConfig = true;
    } catch {
      // Ignore
    }
  }
  const setupCfgPath = join(root, 'setup.cfg');
  if (!summary.hasMypyConfig && existsSync(setupCfgPath)) {
    try {
      const raw = readFileSync(setupCfgPath, 'utf-8');
      if (/\[mypy\b/i.test(raw)) summary.hasMypyConfig = true;
    } catch {
      // Ignore
    }
  }

  const walk = (dir: string, depth: number): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const name = entry.name;
      const full = join(dir, name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(name.toLowerCase())) continue;
        walk(full, depth + 1);
        continue;
      }
      const lower = name.toLowerCase();
      if (depth <= 2 && (lower.endsWith('.sln') || lower.endsWith('.csproj'))) {
        summary.hasDotnetProject = true;
      }
      if (lower.endsWith('.py') && summary.pyFiles.length < MAX_LISTED_FILES_PER_EXT) {
        summary.pyFiles.push(full);
      } else if (lower.endsWith('.php') && summary.phpFiles.length < MAX_LISTED_FILES_PER_EXT) {
        summary.phpFiles.push(full);
      } else if (lower.endsWith('.rb') && summary.rbFiles.length < MAX_LISTED_FILES_PER_EXT) {
        summary.rbFiles.push(full);
      } else if ((lower.endsWith('.sh') || lower.endsWith('.bash')) && summary.shFiles.length < MAX_LISTED_FILES_PER_EXT) {
        summary.shFiles.push(full);
      }
    }
  };
  walk(root, 0);
  return summary;
}

function runCommandCapture(
  binaryPath: string,
  args: string[],
  cwd: string,
  timeoutMs = TOOL_TIMEOUT_MS
): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; spawnError?: string }> {
  return new Promise((resolvePromise) => {
    const isWin = process.platform === 'win32';
    const needsCmdShim = isWin && /\.(cmd|bat)$/i.test(binaryPath);
    let child: ChildProcess;
    try {
      child = needsCmdShim
        ? spawn('cmd.exe', ['/d', '/s', '/c', binaryPath, ...args], {
            cwd,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env,
          })
        : spawn(binaryPath, args, {
            cwd,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: process.env,
          });
    } catch (err) {
      resolvePromise({
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        spawnError: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    let stdout = '';
    let stderr = '';
    let finished = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      if (finished) return;
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_BUFFER_CHARS) stdout += chunk.toString('utf-8');
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_BUFFER_CHARS) stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolvePromise({
        exitCode: null,
        stdout,
        stderr,
        timedOut: false,
        spawnError: err.message,
      });
    });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolvePromise({ exitCode: code, stdout, stderr, timedOut });
    });
  });
}

function selectPreferredWindowsBinary(candidates: string[]): string | null {
  const clean = candidates.map((c) => c.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  const preferredOrder = ['.exe', '.cmd', '.bat', '.com'];
  for (const ext of preferredOrder) {
    const match = clean.find((p) => p.toLowerCase().endsWith(ext) && existsSync(p));
    if (match) return match;
  }
  return clean.find((p) => existsSync(p)) ?? clean[0] ?? null;
}

async function resolveBinaryPath(def: ToolDefinition, workspacePath: string): Promise<string | null> {
  const isWin = process.platform === 'win32';

  // 1) Local project node_modules/.bin (for TypeScript / ESLint)
  if (def.localBinRelative) {
    for (const rel of def.localBinRelative) {
      const full = join(workspacePath, ...rel.split('/'));
      if (isWin) {
        if (existsSync(`${full}.cmd`)) return `${full}.cmd`;
        if (existsSync(`${full}.exe`)) return `${full}.exe`;
      }
      if (existsSync(full)) return full;
    }
  }

  // 2) System PATH lookup via where.exe / which
  for (const binName of def.binaryNames) {
    const locator = isWin ? 'where.exe' : 'which';
    const res = await runCommandCapture(locator, [binName], workspacePath, 5_000);
    if (res.exitCode === 0 && res.stdout.trim()) {
      const lines = res.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const picked = isWin ? selectPreferredWindowsBinary(lines) : lines[0] ?? null;
      if (picked) return picked;
    }
  }

  // 3) Common toolchain install directories (catches fresh installs before Electron PATH reload)
  const extraDirs = def.extraSearchDirs?.() ?? [];
  for (const dir of extraDirs) {
    if (!dir || !existsSync(dir)) continue;
    for (const binName of def.binaryNames) {
      const exts = isWin ? ['.exe', '.cmd', '.bat', ''] : [''];
      for (const ext of exts) {
        const candidate = join(dir, `${binName}${ext}`);
        if (existsSync(candidate)) return candidate;
      }
    }
  }

  return null;
}

async function probeToolBinary(def: ToolDefinition, workspacePath: string): Promise<BinaryProbeResult> {
  const bin = await resolveBinaryPath(def, workspacePath);
  if (!bin) return { installed: false, resolvedPath: null, version: null };
  const res = await runCommandCapture(bin, def.versionArgs, workspacePath, VERSION_TIMEOUT_MS);
  if (res.spawnError || res.timedOut) {
    return { installed: false, resolvedPath: bin, version: null };
  }
  const raw = stripAnsiCodes(`${res.stdout}\n${res.stderr}`).trim();
  const firstLine = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? null;
  if (res.exitCode === 0 || (firstLine && /\d+\.\d+/.test(firstLine))) {
    return { installed: true, resolvedPath: bin, version: firstLine ? firstLine.slice(0, 80) : 'detected' };
  }
  return { installed: false, resolvedPath: bin, version: null };
}

function wingetInstall(id: string): string | null {
  if (process.platform === 'win32') {
    return `winget install --id ${id} -e --accept-source-agreements --accept-package-agreements`;
  }
  return null;
}

function commonWinDirs(subdirs: string[]): string[] {
  const home = homedir();
  const localApp = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
  const progFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
  return [
    join(localApp, 'Microsoft', 'WinGet', 'Links'),
    ...subdirs.flatMap((s) => [join(home, s), join(localApp, s), join(progFiles, s)]),
  ];
}

function buildToolDefinitions(): ToolDefinition[] {
  const isWin = process.platform === 'win32';
  const pyPipCmd = (pkg: string) =>
    isWin ? `python -m pip install --upgrade ${pkg}` : `python3 -m pip install --upgrade ${pkg}`;

  return [
    {
      id: 'typescript',
      name: 'TypeScript (tsc)',
      language: 'TypeScript',
      binaryNames: ['tsc'],
      localBinRelative: ['node_modules/.bin/tsc'],
      versionArgs: ['-v'],
      checkCommandLabel: 'tsc --noEmit --pretty false',
      docsUrl: 'https://www.typescriptlang.org/download',
      isApplicable: (ws) => ({
        ok: ws.tsconfigFiles.length > 0,
        reason: ws.tsconfigFiles.length > 0 ? `${ws.tsconfigFiles.length} tsconfig` : '',
      }),
      getInstallCommand: (ws) =>
        ws.hasPackageJson ? 'npm install -D typescript' : 'npm install -g typescript',
      run: async (ws, bin) => {
        const allIssues: CodeGuardIssue[] = [];
        let lastCode: number | null = 0;
        let errored = false;
        for (const cfg of ws.tsconfigFiles) {
          const res = await runCommandCapture(bin, ['--noEmit', '--pretty', 'false', '-p', cfg], ws.root);
          if (res.spawnError || res.timedOut) {
            errored = true;
            return {
              exitCode: res.exitCode,
              issues: allIssues,
              summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
              errored: true,
            };
          }
          lastCode = res.exitCode;
          const parsed = parseTscOutput(`${res.stdout}\n${res.stderr}`, ws.root);
          allIssues.push(...parsed);
          if (allIssues.length >= MAX_ISSUES_PER_TOOL) break;
        }
        return {
          exitCode: lastCode,
          issues: allIssues.slice(0, MAX_ISSUES_PER_TOOL),
          summary:
            allIssues.length > 0
              ? `${allIssues.length} diagnostic(s) across ${ws.tsconfigFiles.length} tsconfig`
              : errored
                ? 'Failed'
                : `Clean (${ws.tsconfigFiles.length} tsconfig)`,
          errored,
        };
      },
    },
    {
      id: 'eslint',
      name: 'ESLint',
      language: 'JavaScript / TypeScript',
      binaryNames: ['eslint'],
      localBinRelative: ['node_modules/.bin/eslint'],
      versionArgs: ['-v'],
      checkCommandLabel: 'eslint . --format json',
      docsUrl: 'https://eslint.org/docs/latest/use/getting-started',
      isApplicable: (ws) => ({
        ok: ws.hasEslintConfig || ws.packageJsonHasEslint,
        reason: ws.hasEslintConfig ? 'eslint config' : ws.packageJsonHasEslint ? 'package.json' : '',
      }),
      getInstallCommand: (ws) =>
        ws.hasPackageJson ? 'npm install -D eslint' : 'npm install -g eslint',
      run: async (ws, bin) => {
        const res = await runCommandCapture(bin, ['.', '--format', 'json'], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseEslintJson(res.stdout, ws.root);
        if (issues.length === 0 && res.exitCode !== 0 && res.exitCode !== 1) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: (res.stderr.trim() || `ESLint exited with code ${res.exitCode}`).slice(0, 160),
            errored: true,
          };
        }
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} lint issue(s)` : 'Clean',
        };
      },
    },
    {
      id: 'dart',
      name: 'Dart Analyze',
      language: 'Dart / Flutter',
      binaryNames: ['dart'],
      versionArgs: ['--version'],
      checkCommandLabel: 'dart analyze --format=machine',
      docsUrl: 'https://dart.dev/get-dart',
      extraSearchDirs: () => commonWinDirs(['src\\flutter\\bin', 'flutter\\bin', 'dart-sdk\\bin']),
      isApplicable: (ws) => ({ ok: ws.hasPubspec, reason: ws.hasPubspec ? 'pubspec.yaml' : '' }),
      getInstallCommand: () =>
        isWin ? wingetInstall('Google.DartSDK') : process.platform === 'darwin' ? 'brew install dart-sdk' : null,
      run: async (ws, bin) => {
        const res = await runCommandCapture(bin, ['analyze', '--format=machine'], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseDartAnalyzeOutput(`${res.stdout}\n${res.stderr}`, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} diagnostic(s)` : 'Clean',
        };
      },
    },
    {
      id: 'python-ruff',
      name: 'Ruff (Python)',
      language: 'Python',
      binaryNames: ['ruff'],
      versionArgs: ['--version'],
      checkCommandLabel: 'ruff check --output-format json .',
      docsUrl: 'https://docs.astral.sh/ruff/installation/',
      extraSearchDirs: () => commonWinDirs(['.cargo\\bin', 'Programs\\Python\\Python314\\Scripts', 'Programs\\Python\\Python313\\Scripts', 'Programs\\Python\\Python312\\Scripts']),
      isApplicable: (ws) => ({
        ok: ws.pyFiles.length > 0 || ws.hasPyprojectRuff,
        reason: ws.hasPyprojectRuff ? 'ruff config' : `${ws.pyFiles.length} .py file(s)`,
      }),
      getInstallCommand: () => pyPipCmd('ruff'),
      run: async (ws, bin) => {
        const res = await runCommandCapture(bin, ['check', '--output-format', 'json', '.'], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseRuffJson(res.stdout, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} lint issue(s)` : 'Clean',
        };
      },
    },
    {
      id: 'python-syntax',
      name: 'Python Syntax (AST)',
      language: 'Python',
      binaryNames: isWin ? ['python', 'py'] : ['python3', 'python'],
      versionArgs: ['--version'],
      checkCommandLabel: 'python -c ast.parse(...)',
      docsUrl: 'https://www.python.org/downloads/',
      isApplicable: (ws) => ({
        ok: ws.pyFiles.length > 0,
        reason: ws.pyFiles.length > 0 ? `${ws.pyFiles.length} .py file(s)` : '',
      }),
      getInstallCommand: () =>
        isWin ? wingetInstall('Python.Python.3.12') : process.platform === 'darwin' ? 'brew install python' : null,
      run: async (ws, bin) => {
        const script = [
          'import ast, json, sys',
          'errs = []',
          'for p in sys.argv[1:]:',
          '  try:',
          '    with open(p, "r", encoding="utf-8", errors="replace") as f:',
          '      ast.parse(f.read(), filename=p)',
          '  except SyntaxError as e:',
          '    errs.append({"file": p, "line": e.lineno or 1, "msg": e.msg, "type": type(e).__name__})',
          '  except Exception:',
          '    pass',
          'print(json.dumps(errs))',
        ].join('\n');
        const res = await runCommandCapture(bin, ['-c', script, ...ws.pyFiles], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parsePythonSyntaxJson(res.stdout, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary:
            issues.length > 0
              ? `${issues.length} syntax error(s)`
              : `Clean (${ws.pyFiles.length} .py files)`,
        };
      },
    },
    {
      id: 'python-mypy',
      name: 'Mypy (Python)',
      language: 'Python',
      binaryNames: ['mypy'],
      versionArgs: ['--version'],
      checkCommandLabel: 'mypy --show-error-codes --no-error-summary .',
      docsUrl: 'https://mypy.readthedocs.io/en/stable/getting_started.html',
      extraSearchDirs: () => commonWinDirs(['Programs\\Python\\Python314\\Scripts', 'Programs\\Python\\Python313\\Scripts', 'Programs\\Python\\Python312\\Scripts']),
      isApplicable: (ws) => ({ ok: ws.hasMypyConfig, reason: ws.hasMypyConfig ? 'mypy config' : '' }),
      getInstallCommand: () => pyPipCmd('mypy'),
      run: async (ws, bin) => {
        const res = await runCommandCapture(
          bin,
          ['--no-color-output', '--show-error-codes', '--no-error-summary', '.'],
          ws.root
        );
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseMypyOutput(`${res.stdout}\n${res.stderr}`, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} type issue(s)` : 'Clean',
        };
      },
    },
    {
      id: 'go',
      name: 'Go Vet',
      language: 'Go',
      binaryNames: ['go'],
      versionArgs: ['version'],
      checkCommandLabel: 'go vet ./...',
      docsUrl: 'https://go.dev/dl/',
      extraSearchDirs: () => commonWinDirs(['Go\\bin']),
      isApplicable: (ws) => ({ ok: ws.hasGoMod, reason: ws.hasGoMod ? 'go.mod' : '' }),
      getInstallCommand: () =>
        isWin ? wingetInstall('GoLang.Go') : process.platform === 'darwin' ? 'brew install go' : null,
      run: async (ws, bin) => {
        const res = await runCommandCapture(bin, ['vet', './...'], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseGoVetOutput(`${res.stdout}\n${res.stderr}`, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} vet issue(s)` : 'Clean',
        };
      },
    },
    {
      id: 'rust',
      name: 'Rust (cargo check)',
      language: 'Rust',
      binaryNames: ['cargo'],
      versionArgs: ['--version'],
      checkCommandLabel: 'cargo check --message-format=short',
      docsUrl: 'https://rustup.rs/',
      extraSearchDirs: () => commonWinDirs(['.cargo\\bin']),
      isApplicable: (ws) => ({ ok: ws.hasCargoToml, reason: ws.hasCargoToml ? 'Cargo.toml' : '' }),
      getInstallCommand: () =>
        isWin ? wingetInstall('Rustlang.Rustup') : process.platform === 'darwin' ? 'brew install rustup-init' : null,
      run: async (ws, bin) => {
        const res = await runCommandCapture(
          bin,
          ['check', '--message-format=short', '--color=never'],
          ws.root
        );
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseCargoShortOutput(`${res.stdout}\n${res.stderr}`, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} diagnostic(s)` : 'Clean',
        };
      },
    },
    {
      id: 'dotnet',
      name: '.NET Build',
      language: 'C# / .NET',
      binaryNames: ['dotnet'],
      versionArgs: ['--version'],
      checkCommandLabel: 'dotnet build --no-restore --nologo -clp:NoSummary',
      docsUrl: 'https://dotnet.microsoft.com/download',
      extraSearchDirs: () => commonWinDirs(['dotnet']),
      isApplicable: (ws) => ({ ok: ws.hasDotnetProject, reason: ws.hasDotnetProject ? '.sln / .csproj' : '' }),
      getInstallCommand: () =>
        isWin ? wingetInstall('Microsoft.DotNet.SDK.8') : process.platform === 'darwin' ? 'brew install --cask dotnet-sdk' : null,
      run: async (ws, bin) => {
        const res = await runCommandCapture(
          bin,
          ['build', '--no-restore', '--nologo', '-clp:NoSummary'],
          ws.root
        );
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseDotnetOutput(`${res.stdout}\n${res.stderr}`, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary: issues.length > 0 ? `${issues.length} diagnostic(s)` : 'Clean',
        };
      },
    },
    {
      id: 'php',
      name: 'PHP Lint',
      language: 'PHP',
      binaryNames: ['php'],
      versionArgs: ['-v'],
      checkCommandLabel: 'php -l <files>',
      docsUrl: 'https://www.php.net/downloads.php',
      extraSearchDirs: () => commonWinDirs(['php']),
      isApplicable: (ws) => ({
        ok: ws.phpFiles.length > 0 || ws.hasComposerJson,
        reason: ws.phpFiles.length > 0 ? `${ws.phpFiles.length} .php file(s)` : 'composer.json',
      }),
      getInstallCommand: () =>
        isWin ? wingetInstall('PHP.PHP.8.3') : process.platform === 'darwin' ? 'brew install php' : null,
      run: async (ws, bin) => {
        const allIssues: CodeGuardIssue[] = [];
        for (const fp of ws.phpFiles) {
          const res = await runCommandCapture(bin, ['-l', fp], ws.root, 12_000);
          if (res.exitCode !== 0) {
            allIssues.push(...parsePhpLintOutput(`${res.stdout}\n${res.stderr}`, fp, ws.root));
            if (allIssues.length >= MAX_ISSUES_PER_TOOL) break;
          }
        }
        return {
          exitCode: allIssues.length > 0 ? 1 : 0,
          issues: allIssues,
          summary:
            allIssues.length > 0
              ? `${allIssues.length} syntax error(s)`
              : `Clean (${ws.phpFiles.length} .php files)`,
        };
      },
    },
    {
      id: 'ruby',
      name: 'Ruby Check',
      language: 'Ruby',
      binaryNames: ['ruby'],
      versionArgs: ['-v'],
      checkCommandLabel: 'ruby -c <files>',
      docsUrl: 'https://www.ruby-lang.org/en/downloads/',
      extraSearchDirs: () => commonWinDirs(['Ruby33-x64\\bin', 'Ruby32-x64\\bin']),
      isApplicable: (ws) => ({
        ok: ws.rbFiles.length > 0 || ws.hasGemfile,
        reason: ws.rbFiles.length > 0 ? `${ws.rbFiles.length} .rb file(s)` : 'Gemfile',
      }),
      getInstallCommand: () =>
        isWin ? wingetInstall('RubyInstallerTeam.Ruby.3.3') : process.platform === 'darwin' ? 'brew install ruby' : null,
      run: async (ws, bin) => {
        const allIssues: CodeGuardIssue[] = [];
        for (const fp of ws.rbFiles) {
          const res = await runCommandCapture(bin, ['-c', fp], ws.root, 12_000);
          if (res.exitCode !== 0 || /warning:/i.test(res.stderr)) {
            allIssues.push(...parseRubyCheckOutput(`${res.stdout}\n${res.stderr}`, fp, ws.root));
            if (allIssues.length >= MAX_ISSUES_PER_TOOL) break;
          }
        }
        return {
          exitCode: allIssues.some((i) => i.severity === 'error') ? 1 : 0,
          issues: allIssues,
          summary:
            allIssues.length > 0
              ? `${allIssues.length} issue(s)`
              : `Clean (${ws.rbFiles.length} .rb files)`,
        };
      },
    },
    {
      id: 'shellcheck',
      name: 'ShellCheck',
      language: 'Shell (sh / bash)',
      binaryNames: ['shellcheck'],
      versionArgs: ['--version'],
      checkCommandLabel: 'shellcheck -f json <files>',
      docsUrl: 'https://www.shellcheck.net/',
      isApplicable: (ws) => ({
        ok: ws.shFiles.length > 0,
        reason: ws.shFiles.length > 0 ? `${ws.shFiles.length} .sh file(s)` : '',
      }),
      getInstallCommand: () =>
        isWin ? wingetInstall('koalaman.shellcheck') : process.platform === 'darwin' ? 'brew install shellcheck' : null,
      run: async (ws, bin) => {
        if (ws.shFiles.length === 0) {
          return { exitCode: 0, issues: [], summary: 'No shell files' };
        }
        const res = await runCommandCapture(bin, ['-f', 'json', ...ws.shFiles], ws.root);
        if (res.spawnError || res.timedOut) {
          return {
            exitCode: res.exitCode,
            issues: [],
            summary: res.timedOut ? 'Timed out' : res.spawnError ?? 'Execution failed',
            errored: true,
          };
        }
        const issues = parseShellCheckJson(res.stdout, ws.root);
        return {
          exitCode: res.exitCode,
          issues,
          summary:
            issues.length > 0
              ? `${issues.length} shell issue(s)`
              : `Clean (${ws.shFiles.length} .sh files)`,
        };
      },
    },
  ];
}

const TOOL_DEFINITIONS = buildToolDefinitions();

export async function detectDeepCheckTools(workspacePath: string): Promise<DeepCheckToolStatus[]> {
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
    return [];
  }
  const ws = scanWorkspaceSummary(workspacePath);
  const statuses: DeepCheckToolStatus[] = [];

  for (const def of TOOL_DEFINITIONS) {
    const app = def.isApplicable(ws);
    if (!app.ok) continue;
    const probe = await probeToolBinary(def, ws.root);
    const installCmd = def.getInstallCommand(ws);
    statuses.push({
      id: def.id,
      name: def.name,
      language: def.language,
      applicable: true,
      reason: app.reason,
      installed: probe.installed,
      resolvedPath: probe.resolvedPath,
      version: probe.version,
      checkCommandLabel: def.checkCommandLabel,
      installCommand: installCmd,
      docsUrl: def.docsUrl,
      canAutoInstall: Boolean(installCmd),
    });
  }
  return statuses;
}

export async function runDeepChecksForWorkspace(
  workspacePath: string,
  targetToolIds?: DeepCheckToolId[]
): Promise<DeepCheckReport | null> {
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
    return null;
  }
  const ws = scanWorkspaceSummary(workspacePath);
  const tools = await detectDeepCheckTools(ws.root);
  const filterSet = targetToolIds && targetToolIds.length > 0 ? new Set(targetToolIds) : null;

  const results: DeepCheckToolRunResult[] = [];
  const allIssues: CodeGuardIssue[] = [];

  for (const tool of tools) {
    if (filterSet && !filterSet.has(tool.id)) continue;
    const def = TOOL_DEFINITIONS.find((d) => d.id === tool.id);
    if (!def) continue;

    if (!tool.installed || !tool.resolvedPath) {
      results.push({
        toolId: tool.id,
        toolName: tool.name,
        status: 'missing',
        durationMs: 0,
        exitCode: null,
        issueCount: 0,
        summary: `Not installed — run: ${tool.installCommand ?? tool.docsUrl}`,
        issues: [],
      });
      continue;
    }

    const started = Date.now();
    const runOut = await def.run(ws, tool.resolvedPath);
    const durationMs = Date.now() - started;

    const status: DeepCheckToolRunResult['status'] = runOut.errored
      ? 'error'
      : runOut.issues.length > 0
        ? 'issues'
        : 'passed';

    results.push({
      toolId: tool.id,
      toolName: tool.name,
      status,
      durationMs,
      exitCode: runOut.exitCode,
      issueCount: runOut.issues.length,
      summary: runOut.summary,
      issues: runOut.issues,
    });
    allIssues.push(...runOut.issues);
  }

  const sevRank: Record<CodeGuardSeverity, number> = { error: 0, warning: 1, info: 2 };
  allIssues.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  return {
    workspacePath: ws.root,
    tools,
    results,
    issues: allIssues,
    generatedAt: Date.now(),
  };
}

class DeepToolInstaller {
  private readonly active = new Map<DeepCheckToolId, ChildProcess>();
  private readonly listeners = new Set<(event: DeepCheckInstallStreamEvent) => void>();

  onEvent(cb: (event: DeepCheckInstallStreamEvent) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit(evt: DeepCheckInstallStreamEvent): void {
    for (const cb of this.listeners) cb(evt);
  }

  async startInstall(workspacePath: string, toolId: DeepCheckToolId): Promise<void> {
    this.cancelInstall(toolId, false);
    const def = TOOL_DEFINITIONS.find((d) => d.id === toolId);
    if (!def || !workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
      this.emit({ toolId, kind: 'stderr', text: 'Invalid workspace or unknown tool.' });
      this.emit({ toolId, kind: 'done', exitCode: 1, verified: false });
      return;
    }

    const ws = scanWorkspaceSummary(workspacePath);
    const installCmd = def.getInstallCommand(ws);
    if (!installCmd) {
      this.emit({
        toolId,
        kind: 'stderr',
        text: `No automated installer configured for this platform. Open: ${def.docsUrl}`,
      });
      this.emit({ toolId, kind: 'done', exitCode: 1, verified: false });
      return;
    }

    this.emit({ toolId, kind: 'status', text: `$ ${installCmd}` });

    const isWin = process.platform === 'win32';
    const cmdBin = isWin ? 'powershell.exe' : 'sh';
    const args = isWin
      ? [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `& { $ProgressPreference = 'Continue'; ${installCmd}; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE } }`,
        ]
      : ['-c', installCmd];

    let proc: ChildProcess;
    try {
      proc = spawn(cmdBin, args, {
        cwd: ws.root,
        windowsHide: true,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      this.emit({
        toolId,
        kind: 'stderr',
        text: err instanceof Error ? err.message : String(err),
      });
      this.emit({ toolId, kind: 'done', exitCode: 1, verified: false });
      return;
    }

    this.active.set(toolId, proc);

    const forwardChunk = (kind: 'stdout' | 'stderr', buf: Buffer) => {
      const cleaned = stripAnsiCodes(buf.toString('utf-8')).trim();
      if (!cleaned) return;
      for (const line of cleaned.split(/\n/)) {
        if (line.trim()) this.emit({ toolId, kind, text: line });
      }
    };

    proc.stdout?.on('data', (d) => forwardChunk('stdout', d));
    proc.stderr?.on('data', (d) => forwardChunk('stderr', d));

    proc.on('error', (err) => {
      if (this.active.get(toolId) !== proc) return;
      this.active.delete(toolId);
      this.emit({ toolId, kind: 'stderr', text: err.message });
      this.emit({ toolId, kind: 'done', exitCode: 1, verified: false });
    });

    proc.on('close', (code) => {
      if (this.active.get(toolId) !== proc) return;
      this.active.delete(toolId);
      void (async () => {
        // Real post-install verification: re-probe executable AND version on disk!
        this.emit({ toolId, kind: 'status', text: 'Verifying installation on disk...' });
        const probe = await probeToolBinary(def, ws.root);
        const verified = Boolean(probe.installed && probe.version);
        if (verified) {
          this.emit({
            toolId,
            kind: 'status',
            text: `Verified: ${probe.version} (${probe.resolvedPath})`,
          });
        } else {
          this.emit({
            toolId,
            kind: 'stderr',
            text:
              code === 0
                ? 'Installer exited 0, but the binary was not detected yet. Click Re-check or restart ShowCode so PATH refreshes.'
                : `Installation failed (exit code ${code ?? 'unknown'}) and tool is still unavailable.`,
          });
        }
        this.emit({
          toolId,
          kind: 'done',
          exitCode: code ?? 1,
          verified,
          version: probe.version,
          resolvedPath: probe.resolvedPath,
        });
      })();
    });
  }

  cancelInstall(toolId: DeepCheckToolId, emitDone = true): void {
    const proc = this.active.get(toolId);
    if (!proc) return;
    this.active.delete(toolId);
    try {
      if (process.platform === 'win32' && proc.pid) {
        spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      }
      proc.kill();
    } catch {
      // Ignore
    }
    if (emitDone) {
      this.emit({ toolId, kind: 'done', cancelled: true, verified: false });
    }
  }
}

export const deepToolInstaller = new DeepToolInstaller();
