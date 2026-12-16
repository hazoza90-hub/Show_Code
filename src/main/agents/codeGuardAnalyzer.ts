import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardReport,
  CodeGuardSeverity,
  ProjectAnalysis,
} from '../../shared/types/ipc.ts';
import type { CodeGuardRuleId, CodeGuardSettings } from '../../shared/types/settings.ts';
import { DEFAULT_SETTINGS } from '../../shared/constants/defaults.ts';
import {
  guessLanguageFromPath,
  isUnsafeWorkspaceRoot,
  safeReadTextFile,
} from './fileSnapshotCache.ts';
import { analyzeWorkspaceProject } from './projectAnalyzer.ts';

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
    disabledRules,
  };
}

export function loadEffectiveCodeGuardConfig(
  workspacePath: string | null | undefined,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): {
  config: CodeGuardSettings;
  hasProjectRulesFile: boolean;
  projectRulesPath: string;
} {
  const base = normalizeConfig(DEFAULT_SETTINGS.codeGuard, baseSettings);
  if (!workspacePath || isUnsafeWorkspaceRoot(workspacePath)) {
    return { config: base, hasProjectRulesFile: false, projectRulesPath: '' };
  }
  const resolvedRoot = resolve(workspacePath);
  const rulesPath = join(resolvedRoot, PROJECT_RULES_FILENAME);
  if (!existsSync(rulesPath)) {
    return { config: base, hasProjectRulesFile: false, projectRulesPath: rulesPath };
  }
  try {
    const raw = readFileSync(rulesPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CodeGuardSettings>;
    if (!parsed || typeof parsed !== 'object') {
      return { config: base, hasProjectRulesFile: false, projectRulesPath: rulesPath };
    }
    return {
      config: normalizeConfig(base, parsed),
      hasProjectRulesFile: true,
      projectRulesPath: rulesPath,
    };
  } catch {
    return { config: base, hasProjectRulesFile: false, projectRulesPath: rulesPath };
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
    excludeMetaAndGenerated: cfg.excludeMetaAndGenerated,
    maxFileLinesWarn: cfg.maxFileLinesWarn,
    maxFileLinesError: cfg.maxFileLinesError,
    maxFunctionLines: cfg.maxFunctionLines,
    maxNestingDepth: cfg.maxNestingDepth,
    maxParameters: cfg.maxParameters,
    maxFanOut: cfg.maxFanOut,
    disabledRules: cfg.disabledRules,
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
    /\.(?:test|spec)\.[^.]+$/i.test(base) ||
    /_test\.[^.]+$/i.test(base) ||
    /^test_[^/]+\.py$/i.test(base)
  ) {
    return true;
  }

  if (
    /\.(?:g|freezed|gr|chopper|mocks)\.dart$/i.test(base) ||
    /\.(?:generated|gen)\.[^.]+$/i.test(base) ||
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
  longFunctions: Array<{ name: string; line: number; length: number }>;
  deepNestings: Array<{ line: number; depth: number }>;
  tooManyParams: Array<{ name: string; line: number; count: number }>;
} {
  const longFunctions: Array<{ name: string; line: number; length: number }> = [];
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
        longFunctions.push({ name: fnName, line: i + 1, length: fnLen });
      }
    }
  }

  return { longFunctions, deepNestings, tooManyParams };
}

function analyzeBraceFunctionsAndNesting(
  lines: string[],
  maxFunctionLines: number,
  maxNestingDepth: number,
  maxParameters: number
): {
  longFunctions: Array<{ name: string; line: number; length: number }>;
  deepNestings: Array<{ line: number; depth: number }>;
  tooManyParams: Array<{ name: string; line: number; count: number }>;
} {
  const longFunctions: Array<{ name: string; line: number; length: number }> = [];
  const deepNestings: Array<{ line: number; depth: number }> = [];
  const tooManyParams: Array<{ name: string; line: number; count: number }> = [];

  const SKIP_KEYWORDS = new Set([
    'if',
    'else',
    'for',
    'while',
    'switch',
    'catch',
    'try',
    'finally',
    'do',
    'return',
    'throw',
    'new',
  ]);

  let inBlockComment = false;
  let braceDepth = 0;
  let activeFunction: {
    name: string;
    startLine: number;
    entryDepth: number;
    maxRelDepth: number;
    deepestLine: number;
  } | null = null;
  let reportedDeepForCurrentFn = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();

    if (!activeFunction && !inBlockComment && !isCommentOnlyLine(raw)) {
      let fnName: string | null = null;
      let paramText: string | null = null;

      const fnDecl = trimmed.match(
        /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|fn|func)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\(([^)]*)\)/
      );
      const arrowDecl = trimmed.match(
        /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*(?::[^=>]+)?=>\s*\{/
      );
      const methodDecl = trimmed.match(
        /^(?:public\s+|private\s+|protected\s+|static\s+|async\s+|override\s+|Future<[^>]+>\s+|void\s+|bool\s+|int\s+|double\s+|String\s+|Widget\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)\s*(?:async\s*)?(?::\s*[^\{=]+)?\{/
      );

      if (fnDecl && (trimmed.includes('{') || (lines[i + 1] ?? '').trim().startsWith('{'))) {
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
          entryDepth: braceDepth,
          maxRelDepth: 0,
          deepestLine: i + 1,
        };
        reportedDeepForCurrentFn = false;
      }
    }

    let inString: string | null = null;
    for (let c = 0; c < raw.length; c += 1) {
      const ch = raw[c]!;
      const next = raw[c + 1];

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          c += 1;
        }
        continue;
      }
      if (inString) {
        if (ch === '\\') {
          c += 1;
          continue;
        }
        if (ch === inString) inString = null;
        continue;
      }
      if (ch === '/' && next === '/') break;
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        c += 1;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inString = ch;
        continue;
      }
      if (ch === '{') {
        braceDepth += 1;
        if (activeFunction) {
          const relDepth = Math.max(0, braceDepth - activeFunction.entryDepth - 1);
          if (relDepth > activeFunction.maxRelDepth) {
            activeFunction.maxRelDepth = relDepth;
            activeFunction.deepestLine = i + 1;
          }
          if (!reportedDeepForCurrentFn && relDepth > maxNestingDepth) {
            deepNestings.push({ line: i + 1, depth: relDepth });
            reportedDeepForCurrentFn = true;
          }
        } else if (braceDepth > maxNestingDepth + 1) {
          deepNestings.push({ line: i + 1, depth: braceDepth });
        }
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth -= 1;
        if (activeFunction && braceDepth <= activeFunction.entryDepth) {
          const fnLen = i + 1 - activeFunction.startLine + 1;
          if (fnLen > maxFunctionLines) {
            longFunctions.push({
              name: activeFunction.name,
              line: activeFunction.startLine,
              length: fnLen,
            });
          }
          activeFunction = null;
          reportedDeepForCurrentFn = false;
        }
      }
    }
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
  if (config.excludeMetaAndGenerated && excludedMeta) {
    return [];
  }

  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const lang = guessLanguageFromPath(filePath);
  const isCodeFile = CODE_EXTENSIONS_LANGS.has(lang);
  const issues: CodeGuardIssue[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNum = i + 1;
    const trimmed = line.trim();

    if (!isDisabled('hardcoded-secret')) {
      const lower = line.toLowerCase();
      const looksPlaceholder =
        lower.includes('example') ||
        lower.includes('placeholder') ||
        lower.includes('xxxx') ||
        lower.includes('your_') ||
        lower.includes('process.env');
      if (!looksPlaceholder && !isCommentOnlyLine(line)) {
        for (const pat of SECRET_PATTERNS) {
          if (pat.regex.test(line)) {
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
            break;
          }
        }
      }
    }

    if (!isDisabled('hardcoded-machine-path') && !isCommentOnlyLine(line)) {
      const match = NON_COMMENT_PATH_REGEX.exec(line);
      if (match) {
        const pathLiteral = match[2] ?? '';
        const lowerLit = pathLiteral.toLowerCase();
        if (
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

    if (!isDisabled('dangerous-eval-exec') && isCodeFile && !isCommentOnlyLine(line)) {
      if (
        /\beval\s*\(/.test(line) ||
        /\bnew\s+Function\s*\(/.test(line) ||
        /dangerouslySetInnerHTML/.test(line) ||
        (/(?<![.\w])exec\s*\(/.test(line) && lang === 'python')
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
        /^\s*(?:\/\/|#|\*)\s*(?:TODO|FIXME)\b[:\s]/i.test(line) ||
        /^\s*(?:\/\/|#)\s*\.\.\.\s*(?:rest of|remaining|existing)\b/i.test(line);
      const hasPlaceholderThrow =
        /\bNotImplementedError\b/.test(line) ||
        /throw\s+new\s+Error\s*\(\s*['"]not implemented/i.test(line) ||
        /\btodo!\s*\(/.test(line);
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
        /@ts-ignore\b/.test(line) ||
        /@ts-nocheck\b/.test(line) ||
        /#\s*type:\s*ignore\b/.test(line)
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

  // Empty catch/except checks (supports single-line & multi-line empty blocks with zero comments)
  if (!isDisabled('empty-catch') && isCodeFile) {
    if (lang === 'python') {
      const pyEmpty = /\bexcept(?:\s+[^:\n]+)?:\s*\n\s*pass\b/g;
      let m: RegExpExecArray | null;
      while ((m = pyEmpty.exec(normalized)) !== null) {
        const lineNum = normalized.slice(0, m.index).split('\n').length;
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
      const braceEmpty = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
      let m: RegExpExecArray | null;
      while ((m = braceEmpty.exec(normalized)) !== null) {
        const lineNum = normalized.slice(0, m.index).split('\n').length;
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

  if (!isDisabled('debug-leftover') && isCodeFile) {
    let consoleCount = 0;
    let firstConsoleLine = 1;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      if (isCommentOnlyLine(line)) continue;
      if (/\bdebugger\s*;/.test(line) || /\bpdb\.set_trace\s*\(/.test(line)) {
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
      } else if (/\bconsole\.log\s*\(/.test(line)) {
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
          'error',
          filePath,
          relativePath,
          1,
          `File is very large (${lines.length} lines > ${config.maxFileLinesError})`,
          `حجم الملف كبير جداً (${lines.length} سطر > ${config.maxFileLinesError})`,
          `This file has ${lines.length} lines (hard limit ${config.maxFileLinesError}). Consider splitting into focused single-responsibility modules.`,
          `الملف يحتوي على ${lines.length} سطر وتجاوز الحد الأقصى (${config.maxFileLinesError}). يُفضّل تقسيمه إلى وحدات أصغر بمسؤولية واضحة.`,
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
            lines,
            config.maxFunctionLines,
            config.maxNestingDepth,
            config.maxParameters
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
            `Function "${fn.name}" is ${fn.length} lines (limit ${config.maxFunctionLines})`,
            `الدالة "${fn.name}" طويلة (${fn.length} سطر، الحد ${config.maxFunctionLines})`,
            `Extract smaller well-named helpers so "${fn.name}" stays easy to reason about.`,
            `قسّم الدالة "${fn.name}" إلى دوال مساعدة صغيرة وواضحة.`,
            { metricValue: fn.length, metricLimit: config.maxFunctionLines }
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
    lower.includes('/app/')
  );
}

export function auditFileCodeGuard(
  workspacePath: string | null | undefined,
  filePath: string,
  content: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): CodeGuardIssue[] {
  const { config } = loadEffectiveCodeGuardConfig(workspacePath, baseSettings);
  const resolvedFile = resolve(filePath);
  const rel =
    workspacePath && !isUnsafeWorkspaceRoot(workspacePath)
      ? relative(resolve(workspacePath), resolvedFile).replace(/\\/g, '/')
      : basename(resolvedFile);
  return auditSingleFileContent(resolvedFile, rel, content, config);
}

export function auditWorkspaceCodeGuard(
  workspacePath: string,
  baseSettings: CodeGuardSettings = DEFAULT_SETTINGS.codeGuard
): CodeGuardReport | null {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }

  const root = resolve(workspacePath);
  const { config, hasProjectRulesFile, projectRulesPath } = loadEffectiveCodeGuardConfig(
    root,
    baseSettings
  );
  const analysis = analyzeWorkspaceProject(root);
  if (!analysis) return null;

  const disabled = new Set(config.disabledRules);
  const isDisabled = (r: CodeGuardRuleId) => disabled.has(r);
  const issues: CodeGuardIssue[] = [];
  let scannedFiles = 0;
  let excludedMetaFiles = 0;

  for (const node of analysis.nodes) {
    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    if (config.excludeMetaAndGenerated && isExcludedMetaOrGeneratedFile(rel)) {
      excludedMetaFiles += 1;
      continue;
    }
    const text = safeReadTextFile(node.filePath);
    if (text === null) continue;
    scannedFiles += 1;
    issues.push(...auditSingleFileContent(node.filePath, rel, text, config));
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
    counts,
    issues,
    generatedAt: Date.now(),
  };
}
