import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { basename, join, relative, resolve } from 'node:path';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardReport,
  CodeGuardSeverity,
  ProjectAnalysis,
} from '../../shared/types/ipc.ts';
import type {
  CodeGuardIgnoredEntry,
  CodeGuardRuleId,
  CodeGuardSettings,
} from '../../shared/types/settings.ts';
import {
  detectBrokenLocalImports,
  detectHallucinatedDependencies,
  detectReactHooksViolations,
  detectSilentTestSkips,
  isTestFilePath,
} from './codeGuardAiRules.ts';
import {
  detectDuplicateCodeBlocks,
  detectMissingCleanup,
  detectSqlInjectionConcat,
  detectUnsafeHtmlInjection,
} from './codeGuardBatch2Rules.ts';
import { DEFAULT_SETTINGS } from '../../shared/constants/defaults.ts';
import {
  guessLanguageFromPath,
  isUnsafeWorkspaceRoot,
  safeReadTextFile,
} from './fileSnapshotCache.ts';
import {
  analyzeWorkspaceProject,
  analyzeWorkspaceProjectAsync,
} from './projectAnalyzer.ts';

export const PROJECT_RULES_FILENAME = '.showcode-rules.json';

const ALL_RULE_IDS = new Set<CodeGuardRuleId>([
  'hardcoded-secret',
  'env-not-gitignored',
  'hardcoded-machine-path',
  'dangerous-eval-exec',
  'empty-catch',
  'ai-placeholder',
  'type-safety-bypass',
  'debug-leftover',
  'hallucinated-dependency',
  'react-hooks-violation',
  'broken-local-import',
  'silent-test-skip',
  'missing-cleanup',
  'sql-injection-concat',
  'unsafe-html-injection',
  'duplicate-code-block',
  'max-file-lines',
  'max-function-lines',
  'max-nesting-depth',
  'max-parameters',
  'circular-dependency',
  'high-fan-out',
  'missing-gitignore',
  'missing-readme',
  'missing-lockfile',
  'missing-tests',
  'orphan-file',
  'deep-check',
]);

const CODE_EXTENSIONS_LANGS = new Set([
  'typescript',
  'javascript',
  'python',
  'dart',
  'rust',
  'go',
  'java',
  'kotlin',
  'csharp',
  'cpp',
  'c',
  'php',
  'swift',
  'ruby',
]);

const GENERIC_DEMO_USERS = new Set([
  'dev',
  'user',
  'username',
  'alice',
  'bob',
  'test',
  'demo',
  'example',
  'yourname',
  'your_name',
  'me',
  'name',
  'someone',
]);

const NON_COMMENT_PATH_REGEX =
  /(['"`])((?:[A-Za-z]:\\{1,2}Users\\{1,2}[A-Za-z0-9._-]+\\{1,2}|\/(?:Users|home)\/[A-Za-z0-9._-]+\/)[^'"`]+)\1/;

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'OpenAI Key', regex: /\bsk-(?:proj-|live-|svcacct-)?[A-Za-z0-9_-]{24,}\b/ },
  { label: 'Anthropic Key', regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { label: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: 'GitHub Token', regex: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { label: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    label: 'Private Key Block',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
];

function normalizeConfig(
  base: CodeGuardSettings,
  override?: Partial<CodeGuardSettings> | null
): CodeGuardSettings {
  const merged = { ...base, ...(override ?? {}) };
  const clampNum = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  };
  const warnLines = clampNum(merged.maxFileLinesWarn, base.maxFileLinesWarn, 100, 5000);
  const errorLines = clampNum(
    merged.maxFileLinesError,
    base.maxFileLinesError,
    warnLines + 50,
    10000
  );
  const disabledRaw = Array.isArray(merged.disabledRules) ? merged.disabledRules : [];
  const disabledRules = disabledRaw.filter((r): r is CodeGuardRuleId =>
    ALL_RULE_IDS.has(r as CodeGuardRuleId)
  );
  return {
    enabled: typeof merged.enabled === 'boolean' ? merged.enabled : base.enabled,
    autoScanOnOpen:
      typeof merged.autoScanOnOpen === 'boolean'
        ? merged.autoScanOnOpen
        : base.autoScanOnOpen,
    respectGitignore:
      typeof merged.respectGitignore === 'boolean'
        ? merged.respectGitignore
        : base.respectGitignore,
    liveScanEnabled:
      typeof merged.liveScanEnabled === 'boolean'
        ? merged.liveScanEnabled
        : base.liveScanEnabled,
    liveAlertMode:
      merged.liveAlertMode === 'toast-all' ? 'toast-all' : 'quiet-security-only',
    promptLanguage: merged.promptLanguage === 'ar' ? 'ar' : 'en',
    excludeMetaAndGenerated:
      typeof merged.excludeMetaAndGenerated === 'boolean'
        ? merged.excludeMetaAndGenerated
        : base.excludeMetaAndGenerated,
    maxFileLinesWarn: warnLines,
    maxFileLinesError: errorLines,
    maxFunctionLines: clampNum(merged.maxFunctionLines, base.maxFunctionLines, 15, 500),
    maxNestingDepth: clampNum(merged.maxNestingDepth, base.maxNestingDepth, 2, 15),
    maxParameters: clampNum(merged.maxParameters, base.maxParameters, 2, 20),
    maxFanOut: clampNum(merged.maxFanOut, base.maxFanOut, 3, 100),
    maxDuplicateLines: clampNum(merged.maxDuplicateLines, base.maxDuplicateLines, 10, 200),
    disabledRules,
  };
}

function normalizeIgnoredIssues(raw: unknown): CodeGuardIgnoredEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CodeGuardIgnoredEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { ruleId?: unknown; relativePath?: unknown };
    if (
      typeof obj.ruleId !== 'string' ||
      !ALL_RULE_IDS.has(obj.ruleId as CodeGuardRuleId) ||
      typeof obj.relativePath !== 'string'
    ) {
      continue;
    }
    const rel = obj.relativePath.replace(/\\/g, '/').trim();
    if (!rel) continue;
    const key = `${obj.ruleId}|${rel.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ruleId: obj.ruleId as CodeGuardRuleId, relativePath: rel });
  }
  return out;
}

function isIssueIgnored(
  ruleId: CodeGuardRuleId,
  relativePath: string,
  ignoredIssues: CodeGuardIgnoredEntry[]
): boolean {
  if (ignoredIssues.length === 0) return false;
  const relNorm = relativePath.replace(/\\/g, '/').trim().toLowerCase();
  return ignoredIssues.some(
    (entry) => entry.ruleId === ruleId && entry.relativePath.toLowerCase() === relNorm
  );
}

export function loadEffectiveCodeGuardConfig(
  workspacePath: string | null | undefined,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): {
  config: CodeGuardSettings;
  hasProjectRulesFile: boolean;
  projectRulesPath: string;
  ignoredIssues: CodeGuardIgnoredEntry[];
} {
  const base = normalizeConfig(DEFAULT_SETTINGS.codeGuard, baseSettings);
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath)) {
    return { config: base, hasProjectRulesFile: false, projectRulesPath: '', ignoredIssues: [] };
  }
  const resolvedRoot = resolve(workspacePath);
  const rulesPath = join(resolvedRoot, PROJECT_RULES_FILENAME);
  if (!existsSync(rulesPath)) {
    return {
      config: base,
      hasProjectRulesFile: false,
      projectRulesPath: rulesPath,
      ignoredIssues: [],
    };
  }
  try {
    const raw = readFileSync(rulesPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CodeGuardSettings> & {
      ignoredIssues?: unknown;
    };
    if (!parsed || typeof parsed !== 'object') {
      return {
        config: base,
        hasProjectRulesFile: false,
        projectRulesPath: rulesPath,
        ignoredIssues: [],
      };
    }
    return {
      config: normalizeConfig(base, parsed),
      hasProjectRulesFile: true,
      projectRulesPath: rulesPath,
      ignoredIssues: normalizeIgnoredIssues(parsed.ignoredIssues),
    };
  } catch {
    return {
      config: base,
      hasProjectRulesFile: false,
      projectRulesPath: rulesPath,
      ignoredIssues: [],
    };
  }
}

export function ignoreCodeGuardIssue(
  workspacePath: string,
  ruleId: CodeGuardRuleId,
  relativePath: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): { ok: boolean; filePath: string; message: string } {
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
    return { ok: false, filePath: '', message: 'Invalid workspace directory.' };
  }
  if (!ALL_RULE_IDS.has(ruleId)) {
    return { ok: false, filePath: '', message: 'Unknown rule ID.' };
  }
  const normRel = relativePath.replace(/\\/g, '/').trim();
  if (!normRel) {
    return { ok: false, filePath: '', message: 'Invalid relative path.' };
  }
  const initRes = initProjectRulesFile(workspacePath, baseSettings);
  if (!initRes.ok) {
    return { ok: false, filePath: '', message: initRes.message };
  }
  const rulesPath = initRes.filePath;
  try {
    const parsed = JSON.parse(readFileSync(rulesPath, 'utf-8')) as Record<string, unknown>;
    const existing = normalizeIgnoredIssues(parsed.ignoredIssues);
    if (!isIssueIgnored(ruleId, normRel, existing)) {
      existing.push({ ruleId, relativePath: normRel });
    }
    parsed.ignoredIssues = existing;
    writeFileSync(rulesPath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
    return { ok: true, filePath: rulesPath, message: `Ignored ${ruleId} in ${normRel}.` };
  } catch (err) {
    return {
      ok: false,
      filePath: rulesPath,
      message: err instanceof Error ? err.message : 'Failed to update rules file.',
    };
  }
}

export function unignoreCodeGuardIssue(
  workspacePath: string,
  ruleId: CodeGuardRuleId,
  relativePath: string
): { ok: boolean; filePath: string; message: string } {
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
    return { ok: false, filePath: '', message: 'Invalid workspace directory.' };
  }
  const rulesPath = join(resolve(workspacePath), PROJECT_RULES_FILENAME);
  if (!existsSync(rulesPath)) {
    return { ok: true, filePath: rulesPath, message: 'No rules file present.' };
  }
  const normRel = relativePath.replace(/\\/g, '/').trim().toLowerCase();
  try {
    const parsed = JSON.parse(readFileSync(rulesPath, 'utf-8')) as Record<string, unknown>;
    const existing = normalizeIgnoredIssues(parsed.ignoredIssues);
    const next = existing.filter(
      (entry) => !(entry.ruleId === ruleId && entry.relativePath.toLowerCase() === normRel)
    );
    parsed.ignoredIssues = next;
    writeFileSync(rulesPath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
    return { ok: true, filePath: rulesPath, message: `Restored ${ruleId} in ${relativePath}.` };
  } catch (err) {
    return {
      ok: false,
      filePath: rulesPath,
      message: err instanceof Error ? err.message : 'Failed to update rules file.',
    };
  }
}

export function initProjectRulesFile(
  workspacePath: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): { ok: boolean; filePath: string; created: boolean; message: string } {
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath) || !existsSync(workspacePath)) {
    return {
      ok: false,
      filePath: '',
      created: false,
      message: 'Invalid workspace directory.',
    };
  }
  const rulesPath = join(resolve(workspacePath), PROJECT_RULES_FILENAME);
  if (existsSync(rulesPath)) {
    return {
      ok: true,
      filePath: rulesPath,
      created: false,
      message: `${PROJECT_RULES_FILENAME} already exists.`,
    };
  }
  const cfg = normalizeConfig(DEFAULT_SETTINGS.codeGuard, baseSettings);
  const template = {
    autoScanOnOpen: cfg.autoScanOnOpen,
    respectGitignore: cfg.respectGitignore,
    excludeMetaAndGenerated: cfg.excludeMetaAndGenerated,
    maxFileLinesWarn: cfg.maxFileLinesWarn,
    maxFileLinesError: cfg.maxFileLinesError,
    maxFunctionLines: cfg.maxFunctionLines,
    maxNestingDepth: cfg.maxNestingDepth,
    maxParameters: cfg.maxParameters,
    maxFanOut: cfg.maxFanOut,
    maxDuplicateLines: cfg.maxDuplicateLines,
    disabledRules: cfg.disabledRules,
    ignoredIssues: [] as CodeGuardIgnoredEntry[],
  };
  try {
    writeFileSync(rulesPath, JSON.stringify(template, null, 2) + '\n', 'utf-8');
    return {
      ok: true,
      filePath: rulesPath,
      created: true,
      message: `Created ${PROJECT_RULES_FILENAME}.`,
    };
  } catch (err) {
    return {
      ok: false,
      filePath: rulesPath,
      created: false,
      message: err instanceof Error ? err.message : 'Failed to write rules file.',
    };
  }
}

export function isExcludedMetaOrGeneratedFile(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/').toLowerCase();
  const base = norm.split('/').pop() ?? norm;

  if (
    norm.includes('/i18n/') ||
    norm.includes('/l10n/') ||
    norm.includes('/locales/') ||
    norm.includes('/locale/') ||
    norm.includes('/languages/') ||
    norm.includes('/language/') ||
    base.includes('localizations') ||
    base.startsWith('translations.') ||
    base.endsWith('.arb')
  ) {
    return true;
  }

  if (
    norm.startsWith('tests/') ||
    norm.startsWith('test/') ||
    norm.includes('/tests/') ||
    norm.includes('/__tests__/') ||
    norm.startsWith('benchmarks/') ||
    norm.includes('/benchmarks/') ||
    norm.startsWith('evidence/') ||
    norm.includes('/evidence/') ||
    /\.(?:test|spec)\.[^.]+$/i.test(base) ||
    /_test\.[^.]+$/i.test(base) ||
    /^test_[^/]+\.py$/i.test(base)
  ) {
    return true;
  }

  if (
    /\.(?:g|freezed|gr|chopper|mocks)\.dart$/i.test(base) ||
    /\.(?:generated|gen)\.[^.]+$/i.test(base) ||
    base.startsWith('generatedpluginregistrant.') ||
    base.endsWith('.log') ||
    base.endsWith('.d.ts') ||
    base.endsWith('.min.js') ||
    base.endsWith('.min.css') ||
    base.endsWith('.lock') ||
    base === 'package-lock.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'yarn.lock' ||
    base.endsWith('.json') ||
    base.endsWith('.md') ||
    base.endsWith('.css') ||
    base.endsWith('.scss') ||
    base.endsWith('.svg') ||
    base.endsWith('.html')
  ) {
    return true;
  }

  return false;
}

function isCommentOnlyLine(line: string): boolean {
  const t = line.trim();
  return (
    t.startsWith('//') ||
    t.startsWith('#') ||
    t.startsWith('/*') ||
    t.startsWith('*') ||
    t.startsWith('*/')
  );
}

interface ClassifiedSource {
  codeOnly: string;
  codeWithComments: string;
  commentsOnly: string;
}

/**
 * Splits source text into 3 line-preserving channels in O(N):
 * - codeOnly: code only (strings, templates, regexes, comments replaced with spaces)
 * - codeWithComments: code + real comments (strings, templates, regexes replaced with spaces)
 * - commentsOnly: comments only (code, strings, templates, regexes replaced with spaces)
 */
function classifySourceText(source: string, language: string): ClassifiedSource {
  const n = source.length;
  const codeOnlyArr: string[] = [];
  const codeWithCommentsArr: string[] = [];
  const commentsOnlyArr: string[] = [];

  const pushChar = (ch: string, inCode: boolean, inComment: boolean) => {
    if (ch === '\n') {
      codeOnlyArr.push('\n');
      codeWithCommentsArr.push('\n');
      commentsOnlyArr.push('\n');
      return;
    }
    codeOnlyArr.push(inCode ? ch : ' ');
    codeWithCommentsArr.push(inCode || inComment ? ch : ' ');
    commentsOnlyArr.push(inComment ? ch : ' ');
  };

  if (language === 'python') {
    let i = 0;
    while (i < n) {
      const ch = source[i]!;
      if (ch === '#') {
        while (i < n && source[i] !== '\n') {
          pushChar(source[i]!, false, true);
          i += 1;
        }
        continue;
      }
      const next3 = source.slice(i, i + 3);
      if (next3 === '"""' || next3 === "'''") {
        for (let k = 0; k < 3; k += 1) {
          pushChar(source[i]!, false, false);
          i += 1;
        }
        while (i < n) {
          if (source[i] === '\\' && i + 1 < n) {
            pushChar(source[i]!, false, false);
            pushChar(source[i + 1]!, false, false);
            i += 2;
            continue;
          }
          if (source.slice(i, i + 3) === next3) {
            for (let k = 0; k < 3; k += 1) {
              pushChar(source[i]!, false, false);
              i += 1;
            }
            break;
          }
          pushChar(source[i]!, false, false);
          i += 1;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        const q = ch;
        pushChar(ch, false, false);
        i += 1;
        while (i < n) {
          const sc = source[i]!;
          if (sc === '\\' && i + 1 < n) {
            pushChar(sc, false, false);
            pushChar(source[i + 1]!, false, false);
            i += 2;
            continue;
          }
          pushChar(sc, false, false);
          i += 1;
          if (sc === q || sc === '\n') break;
        }
        continue;
      }
      pushChar(ch, true, false);
      i += 1;
    }

    return {
      codeOnly: codeOnlyArr.join(''),
      codeWithComments: codeWithCommentsArr.join(''),
      commentsOnly: commentsOnlyArr.join(''),
    };
  }

  let i = 0;
  let lastNonWs = '';
  let currentWord = '';
  let lastWord = '';

  const REGEX_PREV_WORDS = new Set([
    'return',
    'typeof',
    'case',
    'throw',
    'in',
    'of',
    'else',
    'await',
    'yield',
    'delete',
    'void',
  ]);

  const canStartRegex = () => {
    if (lastWord && REGEX_PREV_WORDS.has(lastWord)) return true;
    return (
      lastNonWs === '' ||
      '([{,;:=!&|?+-*%^~<>\n'.includes(lastNonWs)
    );
  };

  while (i < n) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      currentWord = '';
      while (i < n && source[i] !== '\n') {
        pushChar(source[i]!, false, true);
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      currentWord = '';
      pushChar(source[i]!, false, true);
      pushChar(source[i + 1]!, false, true);
      i += 2;
      while (i < n) {
        if (source[i] === '*' && source[i + 1] === '/') {
          pushChar('*', false, true);
          pushChar('/', false, true);
          i += 2;
          break;
        }
        pushChar(source[i]!, false, true);
        i += 1;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      currentWord = '';
      pushChar(ch, false, false);
      i += 1;
      while (i < n) {
        const sc = source[i]!;
        if (sc === '\\' && i + 1 < n) {
          pushChar(sc, false, false);
          pushChar(source[i + 1]!, false, false);
          i += 2;
          continue;
        }
        pushChar(sc, false, false);
        i += 1;
        if (sc === q) break;
        if (sc === '\n' && q !== '`') break;
      }
      lastNonWs = q;
      lastWord = '';
      continue;
    }

    if (
      ch === '/' &&
      next !== '/' &&
      next !== '*' &&
      (language === 'typescript' || language === 'javascript') &&
      canStartRegex()
    ) {
      // Same-line lookahead to confirm a real /regex/flags literal (not division)
      let scan = i + 1;
      let inClass = false;
      let foundEnd = -1;
      while (scan < n && source[scan] !== '\n') {
        const rc = source[scan]!;
        if (rc === '\\') {
          scan += 2;
          continue;
        }
        if (rc === '[') {
          inClass = true;
        } else if (rc === ']' && inClass) {
          inClass = false;
        } else if (rc === '/' && !inClass) {
          foundEnd = scan;
          break;
        }
        scan += 1;
      }
      if (foundEnd > i) {
        while (i <= foundEnd) {
          pushChar(source[i]!, false, false);
          i += 1;
        }
        while (i < n && /[a-z]/i.test(source[i]!)) {
          pushChar(source[i]!, false, false);
          i += 1;
        }
        currentWord = '';
        lastWord = '';
        lastNonWs = '/';
        continue;
      }
    }

    pushChar(ch, true, false);
    if (/[A-Za-z0-9_$]/.test(ch)) {
      currentWord += ch;
      lastNonWs = ch;
    } else {
      if (currentWord) {
        lastWord = currentWord;
        currentWord = '';
      }
      if (ch === '\n') {
        lastNonWs = '\n';
        lastWord = '';
      } else if (!/\s/.test(ch)) {
        lastNonWs = ch;
      }
    }
    i += 1;
  }

  return {
    codeOnly: codeOnlyArr.join(''),
    codeWithComments: codeWithCommentsArr.join(''),
    commentsOnly: commentsOnlyArr.join(''),
  };
}

function countParamsInsideParens(paramText: string): number {
  const trimmed = paramText.trim();
  if (!trimmed) return 0;

  let count = 1;
  let round = 0;
  let curly = 0;
  let square = 0;
  let angle = 0;
  let inString: string | null = null;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (inString) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inString = ch;
      continue;
    }
    if (ch === '(') round += 1;
    else if (ch === ')' && round > 0) round -= 1;
    else if (ch === '{') curly += 1;
    else if (ch === '}' && curly > 0) curly -= 1;
    else if (ch === '[') square += 1;
    else if (ch === ']' && square > 0) square -= 1;
    else if (ch === '<') angle += 1;
    else if (ch === '>' && angle > 0) angle -= 1;
    else if (
      ch === ',' &&
      round === 0 &&
      curly === 0 &&
      square === 0 &&
      angle === 0
    ) {
      // Ignore trailing comma before end
      if (trimmed.slice(i + 1).trim().length > 0) {
        count += 1;
      }
    }
  }
  return count;
}

function analyzePythonFunctionsAndNesting(
  lines: string[],
  maxFunctionLines: number,
  maxNestingDepth: number,
  maxParameters: number
): {
  longFunctions: Array<{ name: string; line: number; length: number; limit: number }>;
  deepNestings: Array<{ line: number; depth: number }>;
  tooManyParams: Array<{ name: string; line: number; count: number }>;
} {
  const longFunctions: Array<{ name: string; line: number; length: number; limit: number }> = [];
  const deepNestings: Array<{ line: number; depth: number }> = [];
  const tooManyParams: Array<{ name: string; line: number; count: number }> = [];

  const getIndent = (s: string) => {
    let n = 0;
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === ' ') n += 1;
      else if (s[i] === '\t') n += 4;
      else break;
    }
    return n;
  };

  const controlIndentStack: number[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = getIndent(raw);
    while (
      controlIndentStack.length > 0 &&
      indent <= controlIndentStack[controlIndentStack.length - 1]!
    ) {
      controlIndentStack.pop();
    }

    if (/^(?:if|elif|for|async\s+for|while|with|async\s+with|try|except|match)\b/.test(trimmed)) {
      controlIndentStack.push(indent);
      if (controlIndentStack.length > maxNestingDepth) {
        deepNestings.push({ line: i + 1, depth: controlIndentStack.length });
      }
    }

    const defMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)/);
    if (defMatch) {
      const fnName = defMatch[1]!;
      let parenChunk = defMatch[2] ?? '';
      let lookIdx = i;
      while (!parenChunk.includes('):') && lookIdx + 1 < Math.min(lines.length, i + 12)) {
        lookIdx += 1;
        parenChunk += ' ' + (lines[lookIdx]?.trim() ?? '');
      }
      const closeIdx = parenChunk.lastIndexOf(')');
      const innerParams = closeIdx >= 0 ? parenChunk.slice(0, closeIdx) : parenChunk;
      const rawParamCount = countParamsInsideParens(innerParams);
      const effectiveParams =
        innerParams.trim().startsWith('self') || innerParams.trim().startsWith('cls')
          ? Math.max(0, rawParamCount - 1)
          : rawParamCount;
      if (effectiveParams > maxParameters) {
        tooManyParams.push({ name: fnName, line: i + 1, count: effectiveParams });
      }

      let endIdx = i;
      for (let j = i + 1; j < lines.length; j += 1) {
        const nextLine = lines[j] ?? '';
        const nt = nextLine.trim();
        if (!nt || nt.startsWith('#')) continue;
        if (getIndent(nextLine) <= indent) break;
        endIdx = j;
      }
      const fnLen = endIdx - i + 1;
      if (fnLen > maxFunctionLines) {
        longFunctions.push({
          name: fnName,
          line: i + 1,
          length: fnLen,
          limit: maxFunctionLines,
        });
      }
    }
  }

  return { longFunctions, deepNestings, tooManyParams };
}

function analyzeBraceFunctionsAndNesting(
  codeOnlyLines: string[],
  maxFunctionLines: number,
  maxNestingDepth: number,
  maxParameters: number,
  language = ''
): {
  longFunctions: Array<{ name: string; line: number; length: number; limit: number }>;
  deepNestings: Array<{ line: number; depth: number }>;
  tooManyParams: Array<{ name: string; line: number; count: number }>;
} {
  const longFunctions: Array<{ name: string; line: number; length: number; limit: number }> = [];
  const deepNestings: Array<{ line: number; depth: number }> = [];
  const tooManyParams: Array<{ name: string; line: number; count: number }> = [];

  const SKIP_KEYWORDS = new Set([
    'if',
    'else',
    'for',
    'while',
    'switch',
    'when',
    'catch',
    'try',
    'finally',
    'do',
    'return',
    'throw',
    'new',
  ]);

  const CONTROL_BRACE_KEYWORDS = new Set([
    'if',
    'else',
    'for',
    'while',
    'do',
    'switch',
    'when',
    'try',
    'catch',
    'finally',
    'match',
    'loop',
  ]);

  const classifyOpeningBrace = (recent: string): boolean => {
    let idx = recent.length - 1;
    while (idx >= 0 && /\s/.test(recent[idx]!)) idx -= 1;
    if (idx < 0) return false;

    if (recent[idx] === ')') {
      let depth = 1;
      idx -= 1;
      while (idx >= 0 && depth > 0) {
        if (recent[idx] === ')') depth += 1;
        else if (recent[idx] === '(') depth -= 1;
        idx -= 1;
      }
      while (idx >= 0 && /\s/.test(recent[idx]!)) idx -= 1;
    }

    let wordEnd = idx + 1;
    while (idx >= 0 && /[A-Za-z0-9_$]/.test(recent[idx]!)) {
      idx -= 1;
    }
    const word = recent.slice(idx + 1, wordEnd);
    return CONTROL_BRACE_KEYWORDS.has(word);
  };

  type BraceKind = 'fn' | 'control' | 'other';
  const braceStack: BraceKind[] = [];
  let controlDepth = 0;
  let activeFunction: {
    name: string;
    startLine: number;
    entryBraceDepth: number;
    entryControlDepth: number;
    waitingBodyBrace: boolean;
    maxRelControlDepth: number;
    deepestLine: number;
  } | null = null;
  let recentCode = '';

  for (let i = 0; i < codeOnlyLines.length; i += 1) {
    const raw = codeOnlyLines[i] ?? '';
    const trimmed = raw.trim();

    if (!activeFunction && trimmed.length > 0) {
      let fnName: string | null = null;
      let paramText: string | null = null;

      const fnDecl = trimmed.match(
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|fun|fn|func)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\(([^)]*)\)/
      );
      const arrowDecl = trimmed.match(
        /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*(?::[^=>]+)?=>\s*\{/
      );
      const methodDecl = trimmed.match(
        /^(?:public\s+|private\s+|protected\s+|static\s+|async\s+|override\s+|Future<[^>]+>\s+|void\s+|bool\s+|int\s+|double\s+|String\s+|Widget\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)\s*(?:async\s*)?(?::\s*[^\{=]+)?\{/
      );

      if (
        fnDecl &&
        (trimmed.includes('{') || (codeOnlyLines[i + 1] ?? '').trim().startsWith('{'))
      ) {
        fnName = fnDecl[1]!;
        paramText = fnDecl[2] ?? '';
      } else if (arrowDecl) {
        fnName = arrowDecl[1]!;
        paramText = arrowDecl[2] ?? '';
      } else if (methodDecl && !SKIP_KEYWORDS.has(methodDecl[1]!)) {
        fnName = methodDecl[1]!;
        paramText = methodDecl[2] ?? '';
      }

      if (fnName) {
        if (paramText !== null) {
          const pCount = countParamsInsideParens(paramText);
          if (pCount > maxParameters) {
            tooManyParams.push({ name: fnName, line: i + 1, count: pCount });
          }
        }
        activeFunction = {
          name: fnName,
          startLine: i + 1,
          entryBraceDepth: braceStack.length,
          entryControlDepth: controlDepth,
          waitingBodyBrace: true,
          maxRelControlDepth: 0,
          deepestLine: i + 1,
        };
      }
    }

    for (let c = 0; c < raw.length; c += 1) {
      const ch = raw[c]!;
      if (ch === '{') {
        if (
          activeFunction &&
          activeFunction.waitingBodyBrace &&
          braceStack.length === activeFunction.entryBraceDepth
        ) {
          activeFunction.waitingBodyBrace = false;
          braceStack.push('fn');
        } else if (classifyOpeningBrace(recentCode)) {
          braceStack.push('control');
          controlDepth += 1;
          if (activeFunction) {
            const relCtrl = controlDepth - activeFunction.entryControlDepth;
            if (relCtrl > activeFunction.maxRelControlDepth) {
              activeFunction.maxRelControlDepth = relCtrl;
              activeFunction.deepestLine = i + 1;
            }
          }
        } else {
          braceStack.push('other');
        }
        recentCode += '{';
      } else if (ch === '}' && braceStack.length > 0) {
        const popped = braceStack.pop();
        if (popped === 'control' && controlDepth > 0) {
          controlDepth -= 1;
        }
        if (
          activeFunction &&
          !activeFunction.waitingBodyBrace &&
          braceStack.length <= activeFunction.entryBraceDepth
        ) {
          const fnLen = i + 1 - activeFunction.startLine + 1;
          const effectiveLimit =
            language === 'dart' && activeFunction.name === 'build'
              ? maxFunctionLines * 2
              : maxFunctionLines;
          if (fnLen > effectiveLimit) {
            longFunctions.push({
              name: activeFunction.name,
              line: activeFunction.startLine,
              length: fnLen,
              limit: effectiveLimit,
            });
          }
          if (activeFunction.maxRelControlDepth > maxNestingDepth) {
            deepNestings.push({
              line: activeFunction.deepestLine,
              depth: activeFunction.maxRelControlDepth,
            });
          }
          activeFunction = null;
        }
        recentCode += '}';
      } else {
        recentCode += ch;
      }

      if (recentCode.length > 220) {
        recentCode = recentCode.slice(-140);
      }
    }
    recentCode += '\n';
  }

  return { longFunctions, deepNestings, tooManyParams };
}

function makeIssue(
  ruleId: CodeGuardRuleId,
  category: CodeGuardCategory,
  severity: CodeGuardSeverity,
  filePath: string,
  relativePath: string,
  line: number,
  titleEn: string,
  titleAr: string,
  detailEn: string,
  detailAr: string,
  extra?: { snippet?: string; metricValue?: number; metricLimit?: number }
): CodeGuardIssue {
  return {
    id: `${ruleId}:${relativePath}:${line}`,
    ruleId,
    category,
    severity,
    filePath,
    relativePath,
    line: Math.max(1, line),
    titleEn,
    titleAr,
    detailEn,
    detailAr,
    ...extra,
  };
}

export function auditSingleFileContent(
  filePath: string,
  relativePath: string,
  content: string,
  config: CodeGuardSettings
): CodeGuardIssue[] {
  if (!config.enabled) return [];
  const disabled = new Set(config.disabledRules);
  const isDisabled = (r: CodeGuardRuleId) => disabled.has(r);
  const excludedMeta = isExcludedMetaOrGeneratedFile(relativePath);
  const isTestFile = isTestFilePath(relativePath);
  if (config.excludeMetaAndGenerated && excludedMeta) {
    if (isTestFile && !isDisabled('silent-test-skip')) {
      const normalizedTest = content.replace(/\r\n/g, '\n');
      const langTest = guessLanguageFromPath(filePath);
      const classifiedTest = classifySourceText(normalizedTest, langTest);
      return detectSilentTestSkips(
        filePath,
        relativePath,
        classifiedTest.codeOnly.split('\n'),
        normalizedTest.split('\n'),
        langTest
      );
    }
    return [];
  }

  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const lang = guessLanguageFromPath(filePath);
  const isCodeFile = CODE_EXTENSIONS_LANGS.has(lang);
  const classified = classifySourceText(normalized, lang);
  const codeOnlyLines = classified.codeOnly.split('\n');
  const commentsOnlyLines = classified.commentsOnly.split('\n');
  const issues: CodeGuardIssue[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const codeLine = codeOnlyLines[i] ?? '';
    const commentLine = commentsOnlyLines[i] ?? '';
    const lineNum = i + 1;
    const trimmed = line.trim();
    const isPureComment = codeLine.trim().length === 0 && commentLine.trim().length > 0;

    if (!isDisabled('hardcoded-secret')) {
      const lower = line.toLowerCase();
      const isFirebaseClientOptions = /(?:^|\/)firebase_options\.dart$/i.test(
        relativePath.replace(/\\/g, '/')
      );
      const looksPlaceholder =
        lower.includes('example') ||
        lower.includes('placeholder') ||
        lower.includes('xxxx') ||
        lower.includes('your_') ||
        lower.includes('process.env');
      if (!looksPlaceholder && !isPureComment && !isCommentOnlyLine(line)) {
        for (const pat of SECRET_PATTERNS) {
          if (pat.regex.test(line)) {
            if (isFirebaseClientOptions && pat.label === 'Google API Key') {
              issues.push(
                makeIssue(
                  'hardcoded-secret',
                  'security',
                  'info',
                  filePath,
                  relativePath,
                  lineNum,
                  'Firebase client API key (firebase_options.dart)',
                  'مفتاح Firebase العام (firebase_options.dart)',
                  'Firebase client keys are public identifiers by design, not private secrets. Verify your Firebase Security Rules and Google Cloud API key restrictions.',
                  'مفاتيح Firebase في تطبيقات العميل مُعرّفات عامة بطبيعتها وليست أسراراً خاصة. تأكد فقط من ضبط Firebase Security Rules وقيود المفتاح في Google Cloud.',
                  { snippet: trimmed.slice(0, 120) }
                )
              );
            } else {
              issues.push(
                makeIssue(
                  'hardcoded-secret',
                  'security',
                  'error',
                  filePath,
                  relativePath,
                  lineNum,
                  `Hardcoded secret detected (${pat.label})`,
                  `اكتشاف مفتاح سري مكتوب مباشرة (${pat.label})`,
                  `Found a literal ${pat.label} in source code. Move secrets to environment variables (.env).`,
                  `تم العثور على ${pat.label} مكتوب نصاً داخل الكود. انقله إلى متغيرات البيئة (.env).`,
                  { snippet: trimmed.slice(0, 120) }
                )
              );
            }
            break;
          }
        }
      }
    }

    if (
      !isDisabled('hardcoded-machine-path') &&
      !isPureComment &&
      !isCommentOnlyLine(line)
    ) {
      const match = NON_COMMENT_PATH_REGEX.exec(line);
      if (match) {
        const pathLiteral = match[2] ?? '';
        const lowerLit = pathLiteral.toLowerCase();
        const segMatch = pathLiteral.match(
          /(?:[A-Za-z]:\\{1,2}Users\\{1,2}|\/(?:Users|home)\/)([^\\/]+)/i
        );
        const userSeg = (segMatch?.[1] ?? '').toLowerCase();
        if (
          userSeg &&
          !GENERIC_DEMO_USERS.has(userSeg) &&
          !lowerLit.includes('<user>') &&
          !lowerLit.includes('<username>') &&
          !lowerLit.includes('example')
        ) {
          issues.push(
            makeIssue(
              'hardcoded-machine-path',
              'security',
              'error',
              filePath,
              relativePath,
              lineNum,
              'Hardcoded machine-specific user path',
              'مسار ثابت مرتبط بجهاز مستخدم محدد',
              `Path "${pathLiteral.slice(0, 60)}" will fail on other machines. Use os.homedir() or env variables.`,
              `المسار "${pathLiteral.slice(0, 60)}" سيفشل عند أي مستخدم آخر. استخدم os.homedir() أو متغيرات البيئة.`,
              { snippet: trimmed.slice(0, 120) }
            )
          );
        }
      }
    }

    if (!isDisabled('dangerous-eval-exec') && isCodeFile) {
      if (
        /\beval\s*\(/.test(codeLine) ||
        /\bnew\s+Function\s*\(/.test(codeLine) ||
        /dangerouslySetInnerHTML/.test(codeLine) ||
        (/(?<![.\w])exec\s*\(/.test(codeLine) && lang === 'python')
      ) {
        issues.push(
          makeIssue(
            'dangerous-eval-exec',
            'security',
            'warning',
            filePath,
            relativePath,
            lineNum,
            'Dynamic code execution / unsafe HTML injection',
            'تنفيذ كود ديناميكي أو حقن HTML غير آمن',
            'Avoid eval(), new Function(), Python exec(), or dangerouslySetInnerHTML without strict sanitization.',
            'تجنّب eval() أو new Function() أو dangerouslySetInnerHTML بدون تعقيم صارم للمدخلات.',
            { snippet: trimmed.slice(0, 120) }
          )
        );
      }
    }

    if (!isDisabled('ai-placeholder')) {
      const hasPlaceholderComment =
        /(?:\/\/|#|\*)\s*(?:TODO|FIXME)\b[:\s]/i.test(commentLine) ||
        /(?:\/\/|#)\s*\.\.\.\s*(?:rest of|remaining|existing)\b/i.test(commentLine);
      const hasPlaceholderThrow =
        /\bNotImplementedError\b/.test(codeLine) ||
        /\btodo!\s*\(/.test(codeLine) ||
        (/throw\s+new\s+Error\b/.test(codeLine) &&
          /throw\s+new\s+Error\s*\(\s*['"]not implemented/i.test(line));
      if (hasPlaceholderComment || hasPlaceholderThrow) {
        issues.push(
          makeIssue(
            'ai-placeholder',
            'reliability',
            'warning',
            filePath,
            relativePath,
            lineNum,
            'Unfinished placeholder or TODO left by AI',
            'كود غير مكتمل أو TODO متروك داخل الملف',
            'Check whether an implementation step was skipped or left incomplete here.',
            'تأكد مما إذا كان الإيجنت قد ترك هذه الجزئية غير مكتملة.',
            { snippet: trimmed.slice(0, 120) }
          )
        );
      }
    }

    if (!isDisabled('type-safety-bypass') && isCodeFile) {
      if (
        /@ts-ignore\b/.test(commentLine) ||
        /@ts-nocheck\b/.test(commentLine) ||
        /#\s*type:\s*ignore\b/.test(commentLine)
      ) {
        issues.push(
          makeIssue(
            'type-safety-bypass',
            'reliability',
            'warning',
            filePath,
            relativePath,
            lineNum,
            'Type-checker suppression directive',
            'تعطيل فحص الأنواع بدل إصلاح السبب',
            'Fix the underlying type mismatch instead of suppressing compiler checks.',
            'أصلح تعارض النوع نفسه بدلاً من إخفاء الخطأ بـ @ts-ignore أو # type: ignore.',
            { snippet: trimmed.slice(0, 120) }
          )
        );
      }
    }
  }

  // Empty catch/except checks using string-stripped code+comments (ignores comments like /* Ignore */ and template strings)
  if (!isDisabled('empty-catch') && isCodeFile) {
    if (lang === 'python') {
      const pyEmpty = /\bexcept(?:\s+[^:\n]+)?:\s*\n\s*pass\b/g;
      let m: RegExpExecArray | null;
      while ((m = pyEmpty.exec(classified.codeWithComments)) !== null) {
        const lineNum = classified.codeWithComments.slice(0, m.index).split('\n').length;
        issues.push(
          makeIssue(
            'empty-catch',
            'reliability',
            'error',
            filePath,
            relativePath,
            lineNum,
            'Silent error swallowing (except: pass)',
            'ابتلاع الأخطاء بصمت (except: pass)',
            'Errors are silently ignored here, hiding real runtime failures.',
            'يتم تجاهل الأخطاء بصمت هنا مما يخفي الأعطال الحقيقية أثناء التشغيل.'
          )
        );
      }
    } else {
      const braceEmpty = /\bcatch\s*(?:\(([^)]*)\))?\s*\{\s*\}/g;
      let m: RegExpExecArray | null;
      while ((m = braceEmpty.exec(classified.codeWithComments)) !== null) {
        const lineNum = classified.codeWithComments.slice(0, m.index).split('\n').length;
        const catchParam = (m[1] ?? '').trim();
        const isExplicitDiscard =
          catchParam.length > 0 &&
          (/^_(?:\s*:|\s*$)/.test(catchParam) || /\b_\s*$/.test(catchParam));
        if (isExplicitDiscard) {
          issues.push(
            makeIssue(
              'empty-catch',
              'reliability',
              'info',
              filePath,
              relativePath,
              lineNum,
              `Intentional ignored catch (${catchParam})`,
              `تجاهل مقصود للخطأ (${catchParam})`,
              'Uses explicit "_" discard parameter. Verify that failing silently here is intentional.',
              'تم استخدام المعامل "_" لتجاهل الخطأ عمداً. تأكد فقط أن التجاهل الصامت هنا مقصود ولا يخفي مشكلة.'
            )
          );
        } else {
          issues.push(
            makeIssue(
              'empty-catch',
              'reliability',
              'error',
              filePath,
              relativePath,
              lineNum,
              'Empty catch block swallows errors silently',
              'كتلة catch فارغة تبتلع الأخطاء بصمت',
              'Empty catch blocks mask bugs silently. Log, handle, or rethrow appropriately.',
              'كتلة catch الفارغة تخفي الأخطاء بدون أي أثر. سجّل الخطأ أو عالجه أو أعد رميه.'
            )
          );
        }
      }
    }
  }

  if (!isDisabled('debug-leftover') && isCodeFile) {
    let consoleCount = 0;
    let firstConsoleLine = 1;
    for (let i = 0; i < codeOnlyLines.length; i += 1) {
      const codeLine = codeOnlyLines[i] ?? '';
      if (/\bdebugger\s*;/.test(codeLine) || /\bpdb\.set_trace\s*\(/.test(codeLine)) {
        issues.push(
          makeIssue(
            'debug-leftover',
            'reliability',
            'warning',
            filePath,
            relativePath,
            i + 1,
            'Active debugger breakpoint left in code',
            'نقطة توقف (debugger) منسية في الكود',
            'Remove debugger breakpoint before shipping production code.',
            'احذف أمر التوقف المؤقت (debugger) قبل تسليم الكود.'
          )
        );
      } else if (/\bconsole\.log\s*\(/.test(codeLine)) {
        if (consoleCount === 0) firstConsoleLine = i + 1;
        consoleCount += 1;
      }
    }
    if (consoleCount > 3) {
      issues.push(
        makeIssue(
          'debug-leftover',
          'reliability',
          'info',
          filePath,
          relativePath,
          firstConsoleLine,
          `${consoleCount} console.log() debug calls in file`,
          `وجود ${consoleCount} جمل console.log() للتجربة في الملف`,
          'Verify whether leftover debug logs should be removed or replaced by a structured logger.',
          'تأكد مما إذا كانت رسائل console.log هذه للتجربة ويجب تنظيفها.',
          { metricValue: consoleCount, metricLimit: 3 }
        )
      );
    }
  }

  if (!isDisabled('max-file-lines') && isCodeFile) {
    if (lines.length > config.maxFileLinesError) {
      issues.push(
        makeIssue(
          'max-file-lines',
          'architecture',
          'warning',
          filePath,
          relativePath,
          1,
          `File is very large (${lines.length} lines > ${config.maxFileLinesError})`,
          `حجم الملف كبير جداً (${lines.length} سطر > ${config.maxFileLinesError})`,
          `This file has ${lines.length} lines (strong limit ${config.maxFileLinesError}). Consider splitting into focused single-responsibility modules.`,
          `الملف يحتوي على ${lines.length} سطر وتجاوز الحد القوي (${config.maxFileLinesError}). يُفضّل تقسيمه إلى وحدات أصغر بمسؤولية واضحة.`,
          { metricValue: lines.length, metricLimit: config.maxFileLinesError }
        )
      );
    } else if (lines.length > config.maxFileLinesWarn) {
      issues.push(
        makeIssue(
          'max-file-lines',
          'architecture',
          'warning',
          filePath,
          relativePath,
          1,
          `Large file (${lines.length} lines > ${config.maxFileLinesWarn})`,
          `حجم الملف كبير (${lines.length} سطر > ${config.maxFileLinesWarn})`,
          `Consider separating responsibilities before this file grows harder for AI and humans to maintain.`,
          `فكّر في تقسيم المسؤوليات قبل تضخم الملف وصعوبة صيانته.`,
          { metricValue: lines.length, metricLimit: config.maxFileLinesWarn }
        )
      );
    }
  }

  if (
    isCodeFile &&
    (!isDisabled('max-function-lines') ||
      !isDisabled('max-nesting-depth') ||
      !isDisabled('max-parameters'))
  ) {
    const struct =
      lang === 'python'
        ? analyzePythonFunctionsAndNesting(
            lines,
            config.maxFunctionLines,
            config.maxNestingDepth,
            config.maxParameters
          )
        : analyzeBraceFunctionsAndNesting(
            codeOnlyLines,
            config.maxFunctionLines,
            config.maxNestingDepth,
            config.maxParameters,
            lang
          );

    if (!isDisabled('max-function-lines')) {
      for (const fn of struct.longFunctions) {
        issues.push(
          makeIssue(
            'max-function-lines',
            'architecture',
            'warning',
            filePath,
            relativePath,
            fn.line,
            `Function "${fn.name}" is ${fn.length} lines (limit ${fn.limit})`,
            `الدالة "${fn.name}" طويلة (${fn.length} سطر، الحد ${fn.limit})`,
            `Extract smaller well-named helpers so "${fn.name}" stays easy to reason about.`,
            `قسّم الدالة "${fn.name}" إلى دوال مساعدة صغيرة وواضحة.`,
            { metricValue: fn.length, metricLimit: fn.limit }
          )
        );
      }
    }

    if (!isDisabled('max-nesting-depth')) {
      for (const deep of struct.deepNestings.slice(0, 5)) {
        issues.push(
          makeIssue(
            'max-nesting-depth',
            'architecture',
            'warning',
            filePath,
            relativePath,
            deep.line,
            `Deeply nested logic (depth ${deep.depth} > ${config.maxNestingDepth})`,
            `تداخل شروط/حلقات عميق (${deep.depth} مستويات > ${config.maxNestingDepth})`,
            'Use early returns (guard clauses) or helper functions to flatten deep nesting.',
            'استخدم الإرجاع المبكر (early returns) أو دوال فرعية لتقليل عمق التداخل.',
            { metricValue: deep.depth, metricLimit: config.maxNestingDepth }
          )
        );
      }
    }

    if (!isDisabled('max-parameters')) {
      for (const p of struct.tooManyParams) {
        issues.push(
          makeIssue(
            'max-parameters',
            'architecture',
            'warning',
            filePath,
            relativePath,
            p.line,
            `Function "${p.name}" takes ${p.count} parameters (limit ${config.maxParameters})`,
            `الدالة "${p.name}" تستقبل ${p.count} معاملات (الحد ${config.maxParameters})`,
            'Group related arguments into a typed options/config object.',
            'جمّع المعاملات المرتبطة في كائن إعدادات واحد (options object).',
            { metricValue: p.count, metricLimit: config.maxParameters }
          )
        );
      }
    }
  }

  if (!isDisabled('react-hooks-violation') && (lang === 'typescript' || lang === 'javascript')) {
    issues.push(...detectReactHooksViolations(filePath, relativePath, codeOnlyLines, lines));
  }

  if (!isDisabled('silent-test-skip') && isTestFile) {
    issues.push(...detectSilentTestSkips(filePath, relativePath, codeOnlyLines, lines, lang));
  }

  if (!isDisabled('missing-cleanup') && !isTestFile) {
    issues.push(...detectMissingCleanup(filePath, relativePath, codeOnlyLines, lines, lang));
  }

  if (!isDisabled('sql-injection-concat') && !isTestFile) {
    issues.push(...detectSqlInjectionConcat(filePath, relativePath, lines, codeOnlyLines, lang));
  }

  if (!isDisabled('unsafe-html-injection') && !isTestFile) {
    issues.push(...detectUnsafeHtmlInjection(filePath, relativePath, lines, codeOnlyLines, lang));
  }

  return issues;
}

function findCircularDependencies(
  analysis: ProjectAnalysis,
  root: string
): Array<{ cycleFiles: string[]; firstPath: string; firstRel: string }> {
  const adj = new Map<string, string[]>();
  for (const edge of analysis.edges) {
    const list = adj.get(edge.from) ?? [];
    list.push(edge.to);
    adj.set(edge.from, list);
  }

  const visited = new Set<string>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const seenCanon = new Set<string>();
  const cycles: Array<{ cycleFiles: string[]; firstPath: string; firstRel: string }> = [];

  const dfs = (nodeId: string) => {
    visited.add(nodeId);
    onStack.add(nodeId);
    stack.push(nodeId);

    for (const next of adj.get(nodeId) ?? []) {
      if (cycles.length >= 12) break;
      if (!visited.has(next)) {
        dfs(next);
      } else if (onStack.has(next)) {
        const idx = stack.indexOf(next);
        if (idx >= 0) {
          const cycle = stack.slice(idx);
          const minNode = [...cycle].sort()[0]!;
          const minPos = cycle.indexOf(minNode);
          const rotated = [...cycle.slice(minPos), ...cycle.slice(0, minPos)];
          const key = rotated.join('->');
          if (!seenCanon.has(key)) {
            seenCanon.add(key);
            const firstPath = rotated[0]!;
            cycles.push({
              cycleFiles: rotated.map((p) => basename(p)),
              firstPath,
              firstRel: relative(root, firstPath).replace(/\\/g, '/'),
            });
          }
        }
      }
    }

    stack.pop();
    onStack.delete(nodeId);
  };

  for (const node of analysis.nodes) {
    if (cycles.length >= 12) break;
    if (!visited.has(node.id)) {
      dfs(node.id);
    }
  }

  return cycles;
}

function isLikelyEntryPoint(relPosix: string): boolean {
  const lower = relPosix.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  return (
    base.startsWith('index.') ||
    base.startsWith('main.') ||
    base.startsWith('app.') ||
    base.startsWith('preload.') ||
    base.startsWith('vite.config') ||
    base.startsWith('electron.vite') ||
    base.startsWith('tailwind.config') ||
    base.startsWith('postcss.config') ||
    base.startsWith('setup') ||
    base.startsWith('register') ||
    lower.includes('/pages/') ||
    lower.includes('/routes/') ||
    lower.includes('/app/') ||
    lower.startsWith('scripts/') ||
    lower.includes('/scripts/') ||
    lower.startsWith('bin/') ||
    base.endsWith('.gradle') ||
    base.endsWith('.gradle.kts')
  );
}

export function auditFileCodeGuard(
  workspacePath: string | null | undefined,
  filePath: string,
  content: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): CodeGuardIssue[] {
  const { config, ignoredIssues } = loadEffectiveCodeGuardConfig(workspacePath, baseSettings);
  const resolvedFile = resolve(filePath);
  const rel =
    workspacePath && !isUnsafeWorkspaceRoot(workspacePath)
      ? relative(resolve(workspacePath), resolvedFile).replace(/\\/g, '/')
      : basename(resolvedFile);
  const raw = auditSingleFileContent(resolvedFile, rel, content, config);
  if (ignoredIssues.length === 0) return raw;
  return raw.filter((iss) => !isIssueIgnored(iss.ruleId, iss.relativePath, ignoredIssues));
}

const GUARD_ASYNC_YIELD_MS = 12;

function finalizeCodeGuardReport(params: {
  root: string;
  analysis: ProjectAnalysis;
  config: CodeGuardSettings;
  hasProjectRulesFile: boolean;
  projectRulesPath: string;
  ignoredIssues: CodeGuardIgnoredEntry[];
  contentMap?: Map<string, string>;
  scannedFiles: number;
  excludedMetaFiles: number;
  issues: CodeGuardIssue[];
}): CodeGuardReport {
  const {
    root,
    analysis,
    config,
    hasProjectRulesFile,
    projectRulesPath,
    ignoredIssues,
    contentMap,
    scannedFiles,
    excludedMetaFiles,
  } = params;
  let issues = params.issues;
  const disabled = new Set(config.disabledRules);
  const isDisabled = (r: CodeGuardRuleId) => disabled.has(r);

  if (!isDisabled('hallucinated-dependency')) {
    const depNodes = config.excludeMetaAndGenerated
      ? analysis.nodes.filter(
          (n) => !isExcludedMetaOrGeneratedFile(relative(root, n.filePath).replace(/\\/g, '/'))
        )
      : analysis.nodes;
    issues.push(...detectHallucinatedDependencies(root, depNodes, contentMap));
  }

  if (!isDisabled('broken-local-import')) {
    const importNodes = config.excludeMetaAndGenerated
      ? analysis.nodes.filter(
          (n) => !isExcludedMetaOrGeneratedFile(relative(root, n.filePath).replace(/\\/g, '/'))
        )
      : analysis.nodes;
    issues.push(
      ...detectBrokenLocalImports(root, importNodes, contentMap, config.excludeMetaAndGenerated)
    );
  }

  if (!isDisabled('duplicate-code-block')) {
    const dupNodes = config.excludeMetaAndGenerated
      ? analysis.nodes.filter(
          (n) => !isExcludedMetaOrGeneratedFile(relative(root, n.filePath).replace(/\\/g, '/'))
        )
      : analysis.nodes;
    issues.push(
      ...detectDuplicateCodeBlocks(root, dupNodes, contentMap, config.maxDuplicateLines)
    );
  }

  // Architecture Graph Checks (using real dependency graph from projectAnalyzer)
  if (!isDisabled('circular-dependency')) {
    for (const cyc of findCircularDependencies(analysis, root)) {
      const chain = [...cyc.cycleFiles, cyc.cycleFiles[0]].join(' → ');
      issues.push(
        makeIssue(
          'circular-dependency',
          'architecture',
          'warning',
          cyc.firstPath,
          cyc.firstRel,
          1,
          `Circular dependency: ${chain}`,
          `اعتماد دائري بين الملفات: ${chain}`,
          'Circular imports can cause undefined exports at startup or tight coupling.',
          'الاستيراد الدائري يسبب تشابكاً ومشاكل في تهيئة الملفات. افصل الجزئية المشتركة في ملف مستقل.'
        )
      );
    }
  }

  if (!isDisabled('high-fan-out')) {
    for (const node of analysis.nodes) {
      if (node.imports.length > config.maxFanOut) {
        const rel = relative(root, node.filePath).replace(/\\/g, '/');
        if (config.excludeMetaAndGenerated && isExcludedMetaOrGeneratedFile(rel)) continue;
        issues.push(
          makeIssue(
            'high-fan-out',
            'architecture',
            'warning',
            node.filePath,
            rel,
            1,
            `High coupling: imports ${node.imports.length} internal files (limit ${config.maxFanOut})`,
            `ترابط مفرط: يستورد ${node.imports.length} ملف داخلي (الحد ${config.maxFanOut})`,
            'This module coordinates too many files directly; verify its responsibilities.',
            'هذا الملف مرتبط بعدد كبير جداً من الملفات الداخلية، تأكد أن مسؤولياته لم تتضخم.',
            { metricValue: node.imports.length, metricLimit: config.maxFanOut }
          )
        );
      }
    }
  }

  const codeNodes = analysis.nodes.filter((n) => CODE_EXTENSIONS_LANGS.has(n.language));
  if (!isDisabled('orphan-file') && codeNodes.length >= 6) {
    let orphanCount = 0;
    for (const node of codeNodes) {
      if (orphanCount >= 15) break;
      if (node.importedBy.length > 0) continue;
      const rel = relative(root, node.filePath).replace(/\\/g, '/');
      if (isExcludedMetaOrGeneratedFile(rel) || isLikelyEntryPoint(rel)) continue;
      orphanCount += 1;
      issues.push(
        makeIssue(
          'orphan-file',
          'hygiene',
          'info',
          node.filePath,
          rel,
          1,
          'Potentially unreferenced file (0 incoming imports)',
          'ملف قد يكون غير مستخدم (لا يستورده أي ملف آخر)',
          'Verify whether this file is a dynamic entry point or leftover dead code from AI edits.',
          'تأكد إن كان هذا الملف نقطة تشغيل مستقلة أم ملفاً منسياً بعد تعديلات الـ AI.'
        )
      );
    }
  }

  // Project Hygiene Checks
  const gitignorePath = join(root, '.gitignore');
  const envPath = join(root, '.env');
  const hasGitignore = existsSync(gitignorePath);
  const gitignoreText = hasGitignore ? safeReadTextFile(gitignorePath) ?? '' : '';

  if (!isDisabled('missing-gitignore') && !hasGitignore) {
    issues.push(
      makeIssue(
        'missing-gitignore',
        'hygiene',
        'warning',
        gitignorePath,
        '.gitignore',
        1,
        'Missing .gitignore file at project root',
        'لا يوجد ملف .gitignore في جذر المشروع',
        'Add .gitignore to prevent node_modules, build outputs, caches, and .env secrets from leaking.',
        'أضف ملف .gitignore لمنع رفع مجلدات البناء والكاش وملفات الأسرار .env.'
      )
    );
  }

  if (
    !isDisabled('env-not-gitignored') &&
    existsSync(envPath) &&
    (!hasGitignore || !/^\s*\.env\b/m.test(gitignoreText))
  ) {
    issues.push(
      makeIssue(
        'env-not-gitignored',
        'security',
        'error',
        envPath,
        '.env',
        1,
        '.env file exists without .gitignore protection',
        'ملف .env موجود وغير محمي داخل .gitignore',
        'Add ".env" to .gitignore immediately so local secrets are never committed.',
        'أضف ".env" فوراً إلى ملف .gitignore حتى لا تُرفع المفاتيح السرية بالخطأ.'
      )
    );
  }

  if (
    !isDisabled('missing-readme') &&
    !existsSync(join(root, 'README.md')) &&
    !existsSync(join(root, 'readme.md'))
  ) {
    issues.push(
      makeIssue(
        'missing-readme',
        'hygiene',
        'info',
        join(root, 'README.md'),
        'README.md',
        1,
        'Missing README.md documentation',
        'لا يوجد ملف README.md للتوثيق',
        'Add a concise README.md documenting setup, architecture, and run commands.',
        'أضف ملف README.md يوضح طريقة التشغيل وبنية المشروع.'
      )
    );
  }

  if (!isDisabled('missing-lockfile')) {
    const hasPkgJson = existsSync(join(root, 'package.json'));
    const hasNodeLock =
      existsSync(join(root, 'package-lock.json')) ||
      existsSync(join(root, 'pnpm-lock.yaml')) ||
      existsSync(join(root, 'yarn.lock')) ||
      existsSync(join(root, 'bun.lockb'));
    const hasPubspec = existsSync(join(root, 'pubspec.yaml'));
    const hasDartLock = existsSync(join(root, 'pubspec.lock'));
    if ((hasPkgJson && !hasNodeLock) || (hasPubspec && !hasDartLock)) {
      const target = hasPkgJson ? 'package-lock.json' : 'pubspec.lock';
      issues.push(
        makeIssue(
          'missing-lockfile',
          'hygiene',
          'info',
          join(root, hasPkgJson ? 'package.json' : 'pubspec.yaml'),
          target,
          1,
          `Missing dependency lockfile (${target})`,
          `لا يوجد ملف قفل الاعتماديات (${target})`,
          'Generate and commit the lockfile so builds stay reproducible across machines.',
          'أنشئ ملف القفل لضمان تطابق حزم المشروع على كل الأجهزة.'
        )
      );
    }
  }

  if (!isDisabled('missing-tests') && codeNodes.length >= 10) {
    const hasAnyTest = analysis.nodes.some((n) => {
      const rel = relative(root, n.filePath).replace(/\\/g, '/').toLowerCase();
      return (
        rel.includes('/tests/') ||
        rel.includes('/test/') ||
        rel.includes('/__tests__/') ||
        /\.(?:test|spec)\.[^.]+$/.test(rel) ||
        /_test\.[^.]+$/.test(rel)
      );
    });
    if (!hasAnyTest) {
      issues.push(
        makeIssue(
          'missing-tests',
          'hygiene',
          'warning',
          root,
          '.',
          1,
          `No automated tests found across ${codeNodes.length} code files`,
          `لا توجد اختبارات آلية رغم وجود ${codeNodes.length} ملف كود`,
          'Static rules cannot verify business logic correctness; add automated tests for critical flows.',
          'الفحص الساكن لا يضمن صحة منطق العمل؛ أضف اختبارات آلية للوظائف الأساسية.'
        )
      );
    }
  }

  let ignoredCount = 0;
  if (ignoredIssues.length > 0) {
    const before = issues.length;
    issues = issues.filter((iss) => !isIssueIgnored(iss.ruleId, iss.relativePath, ignoredIssues));
    ignoredCount = before - issues.length;
  }

  const severityOrder: Record<CodeGuardSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };
  issues.sort(
    (a, b) =>
      severityOrder[a.severity] - severityOrder[b.severity] ||
      a.relativePath.localeCompare(b.relativePath) ||
      a.line - b.line
  );

  const counts = {
    error: 0,
    warning: 0,
    info: 0,
    byCategory: {
      security: 0,
      reliability: 0,
      architecture: 0,
      hygiene: 0,
    } as Record<CodeGuardCategory, number>,
  };

  for (const iss of issues) {
    counts[iss.severity] += 1;
    counts.byCategory[iss.category] += 1;
  }

  const penalty =
    Math.min(45, counts.error * 7) +
    Math.min(35, counts.warning * 3) +
    Math.min(15, counts.info * 1);
  const healthScore = Math.max(0, Math.min(100, 100 - penalty));

  return {
    workspacePath: root,
    workspaceName: basename(root) || root,
    healthScore,
    scannedFiles,
    excludedMetaFiles,
    hasProjectRulesFile,
    projectRulesPath,
    ignoredIssues,
    ignoredCount,
    counts,
    issues,
    generatedAt: Date.now(),
  };
}

export function auditWorkspaceCodeGuardFromAnalysis(
  workspacePath: string,
  analysis: ProjectAnalysis,
  contentMap?: Map<string, string>,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): CodeGuardReport | null {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }

  const root = resolve(workspacePath);
  const { config, hasProjectRulesFile, projectRulesPath, ignoredIssues } =
    loadEffectiveCodeGuardConfig(root, baseSettings);

  const issues: CodeGuardIssue[] = [];
  let scannedFiles = 0;
  let excludedMetaFiles = 0;

  for (const node of analysis.nodes) {
    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    const isExcluded = config.excludeMetaAndGenerated && isExcludedMetaOrGeneratedFile(rel);
    if (isExcluded) {
      excludedMetaFiles += 1;
      if (isTestFilePath(rel) && !config.disabledRules.includes('silent-test-skip')) {
        const text = contentMap?.get(node.filePath) ?? safeReadTextFile(node.filePath);
        if (text !== null) {
          issues.push(...auditSingleFileContent(node.filePath, rel, text, config));
        }
      }
      continue;
    }
    const text = contentMap?.get(node.filePath) ?? safeReadTextFile(node.filePath);
    if (text === null) continue;
    scannedFiles += 1;
    issues.push(...auditSingleFileContent(node.filePath, rel, text, config));
  }

  return finalizeCodeGuardReport({
    root,
    analysis,
    config,
    hasProjectRulesFile,
    projectRulesPath,
    ignoredIssues,
    contentMap,
    scannedFiles,
    excludedMetaFiles,
    issues,
  });
}

export function auditWorkspaceCodeGuard(
  workspacePath: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): CodeGuardReport | null {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }

  const root = resolve(workspacePath);
  const { config } = loadEffectiveCodeGuardConfig(root, baseSettings);
  const contentOutMap = new Map<string, string>();
  const analysis = analyzeWorkspaceProject(root, 5000, 2500, {
    respectGitignore: config.respectGitignore,
    contentOutMap,
  });
  if (!analysis) return null;

  return auditWorkspaceCodeGuardFromAnalysis(root, analysis, contentOutMap, baseSettings);
}

/**
 * Non-blocking async Code Guard audit that shares the single-pass file cache from
 * analyzeWorkspaceProjectAsync, yields every ~12ms, and honors AbortSignal.
 */
export async function auditWorkspaceCodeGuardAsync(
  workspacePath: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard,
  signal?: AbortSignal
): Promise<CodeGuardReport | null> {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }
  if (signal?.aborted) return null;

  const root = resolve(workspacePath);
  const { config, hasProjectRulesFile, projectRulesPath, ignoredIssues } =
    loadEffectiveCodeGuardConfig(root, baseSettings);
  const contentOutMap = new Map<string, string>();
  const analysis = await analyzeWorkspaceProjectAsync(root, 5000, 6000, {
    respectGitignore: config.respectGitignore,
    signal,
    contentOutMap,
  });
  if (!analysis || signal?.aborted) return null;

  const issues: CodeGuardIssue[] = [];
  let scannedFiles = 0;
  let excludedMetaFiles = 0;
  let lastYield = performance.now();

  for (const node of analysis.nodes) {
    if (signal?.aborted) return null;
    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    if (config.excludeMetaAndGenerated && isExcludedMetaOrGeneratedFile(rel)) {
      excludedMetaFiles += 1;
      if (isTestFilePath(rel) && !config.disabledRules.includes('silent-test-skip')) {
        const text = contentOutMap.get(node.filePath) ?? safeReadTextFile(node.filePath);
        if (text !== null) {
          issues.push(...auditSingleFileContent(node.filePath, rel, text, config));
        }
      }
    } else {
      const text = contentOutMap.get(node.filePath) ?? safeReadTextFile(node.filePath);
      if (text !== null) {
        scannedFiles += 1;
        issues.push(...auditSingleFileContent(node.filePath, rel, text, config));
      }
    }

    if (performance.now() - lastYield >= GUARD_ASYNC_YIELD_MS) {
      await new Promise<void>((r) => setImmediate(r));
      lastYield = performance.now();
      if (signal?.aborted) return null;
    }
  }

  return finalizeCodeGuardReport({
    root,
    analysis,
    config,
    hasProjectRulesFile,
    projectRulesPath,
    ignoredIssues,
    contentMap: contentOutMap,
    scannedFiles,
    excludedMetaFiles,
    issues,
  });
}
