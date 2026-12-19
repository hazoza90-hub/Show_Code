import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardSeverity,
  ProjectFileNode,
} from '../../shared/types/ipc.ts';
import type { CodeGuardRuleId } from '../../shared/types/settings.ts';
import { safeReadTextFile } from './fileSnapshotCache.ts';

function buildAiIssue(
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
  snippet?: string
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
    ...(snippet ? { snippet: snippet.slice(0, 140) } : {}),
  };
}

export function isTestFilePath(relativePath: string): boolean {
  const norm = relativePath.replace(/\\/g, '/').toLowerCase();
  const base = norm.split('/').pop() ?? norm;
  return (
    norm.startsWith('tests/') ||
    norm.startsWith('test/') ||
    norm.includes('/tests/') ||
    norm.includes('/test/') ||
    norm.includes('/__tests__/') ||
    /\.(?:test|spec)\.[^.]+$/i.test(base) ||
    /_test\.[^.]+$/i.test(base) ||
    /^test_[^/]+\.py$/i.test(base)
  );
}

const NODE_BUILTINS = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'sqlite',
  'stream',
  'string_decoder',
  'sys',
  'test',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
  'electron',
]);

const FLUTTER_BUILTINS = new Set([
  'flutter',
  'flutter_test',
  'flutter_web_plugins',
  'flutter_localizations',
  'flutter_driver',
]);

const REACT_HOOK_CALL_RE =
  /\b(use(?:State|Effect|Memo|Callback|Ref|LayoutEffect|Reducer|Context|Id|Transition|DeferredValue|SyncExternalStore|InsertionEffect|ImperativeHandle|DebugValue|AppStore|Store|Translation|Navigate|Params|SearchParams|Location|Outlet|FormStatus|ActionState|Optimistic))\s*\(/;

const COMPONENT_DECL_RE =
  /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*|use[A-Z][A-Za-z0-9_]*)\s*[<(]/;
const COMPONENT_CONST_RE =
  /^\s*(?:export\s+)?const\s+([A-Z][A-Za-z0-9_]*|use[A-Z][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(?:(?:React\.)?(?:memo|forwardRef)\s*\(\s*)?(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=>{]+)?=>|[A-Za-z0-9_]+\s*=>)/;

const CONTROL_BLOCK_RE = /\b(?:if|else\s+if|else|for|while|switch|do)\b/;
const NESTED_FN_RE =
  /(?:\bfunction\b|=>\s*\{|\bclass\b)/;

/**
 * Strips comments (preserving newlines) while keeping string literals intact
 * so import specifiers can be accurately extracted.
 */
function stripCommentsKeepStrings(source: string, language: string): string {
  const n = source.length;
  const out: string[] = [];
  let i = 0;

  if (language === 'python') {
    while (i < n) {
      const ch = source[i]!;
      if (ch === '#') {
        while (i < n && source[i] !== '\n') {
          out.push(' ');
          i += 1;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        const quote = ch;
        out.push(ch);
        i += 1;
        while (i < n) {
          const c = source[i]!;
          out.push(c);
          i += 1;
          if (c === '\\' && i < n) {
            out.push(source[i]!);
            i += 1;
            continue;
          }
          if (c === quote) break;
        }
        continue;
      }
      out.push(ch);
      i += 1;
    }
    return out.join('');
  }

  while (i < n) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        out.push(' ');
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < n) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out.push(' ', ' ');
          i += 2;
          break;
        }
        out.push(source[i] === '\n' ? '\n' : ' ');
        i += 1;
      }
      continue;
    }
    if (ch === '`') {
      // Blank out template literal interiors so embedded code strings never match as real imports
      out.push(' ');
      i += 1;
      while (i < n) {
        const c = source[i]!;
        i += 1;
        if (c === '\\' && i < n) {
          out.push(source[i] === '\n' ? '\n' : ' ');
          i += 1;
          continue;
        }
        if (c === '`') {
          out.push(' ');
          break;
        }
        out.push(c === '\n' ? '\n' : ' ');
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out.push(ch);
      i += 1;
      while (i < n) {
        const c = source[i]!;
        // JS/TS single and double quoted strings cannot span unescaped newlines;
        // stopping on newline prevents regex literals like /['"]/ from desyncing the file.
        if (c === '\n') {
          out.push('\n');
          break;
        }
        out.push(c);
        i += 1;
        if (c === '\\' && i < n) {
          const esc = source[i]!;
          out.push(esc);
          i += 1;
          continue;
        }
        if (c === quote) break;
      }
      continue;
    }
    out.push(ch);
    i += 1;
  }
  return out.join('');
}

type FrameKind = 'component' | 'control' | 'nested-fn' | 'other';

interface BraceFrame {
  kind: FrameKind;
  name?: string;
  earlyReturnLine?: number;
}

/**
 * Detects React Rules-of-Hooks violations on JS/TS/JSX/TSX files:
 * - Hook called after an early `return` inside a component/custom hook
 * - Hook called conditionally inside `if`/`else`/`for`/`while`/`switch`
 */
export function detectReactHooksViolations(
  filePath: string,
  relativePath: string,
  codeOnlyLines: string[],
  rawLines: string[]
): CodeGuardIssue[] {
  const joined = codeOnlyLines.join('\n');
  if (!REACT_HOOK_CALL_RE.test(joined)) return [];

  const issues: CodeGuardIssue[] = [];
  const seenKeys = new Set<string>();
  const stack: BraceFrame[] = [];
  let pendingComponent: string | null = null;
  let pendingComponentLine = -1;
  let pendingParenDepth = 0;
  let pendingSawCloseParen = false;
  let pendingControl = false;
  let pendingNestedFn = false;
  let inJsxReturnCheck = false;

  const getActiveComponentIndex = (): number => {
    for (let s = stack.length - 1; s >= 0; s -= 1) {
      if (stack[s]!.kind === 'component') return s;
    }
    return -1;
  };

  for (let i = 0; i < codeOnlyLines.length; i += 1) {
    if (issues.length >= 6) break;
    const line = codeOnlyLines[i]!;
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Detect component/custom-hook declaration opening
    if (!pendingComponent) {
      const fnMatch = trimmed.match(COMPONENT_DECL_RE) ?? trimmed.match(COMPONENT_CONST_RE);
      if (fnMatch) {
        pendingComponent = fnMatch[1]!;
        pendingComponentLine = i;
        pendingParenDepth = 0;
        pendingSawCloseParen = false;
      }
    } else if (i - pendingComponentLine > 18) {
      pendingComponent = null;
      pendingParenDepth = 0;
      pendingSawCloseParen = false;
    }

    const compIdx = getActiveComponentIndex();
    if (compIdx >= 0) {
      const framesAbove = stack.slice(compIdx + 1);
      const hasNestedFnAbove = framesAbove.some((f) => f.kind === 'nested-fn');
      const hasControlAbove = framesAbove.some((f) => f.kind === 'control');
      const compFrame = stack[compIdx]!;

      if (!hasNestedFnAbove) {
        // Check for React hook call
        const hookMatch = trimmed.match(REACT_HOOK_CALL_RE);
        if (hookMatch && !/^\s*(?:const|let|var)?\s*\w+\s*=\s*function\b/.test(trimmed)) {
          const hookName = hookMatch[1]!;
          const isMethodCall = new RegExp(`\\.${hookName}\\s*\\(`).test(trimmed);
          const isTypeOrDecl = new RegExp(`\\bfunction\\s+${hookName}\\s*\\(`).test(trimmed);
          if (!isMethodCall && !isTypeOrDecl) {
            if (hasControlAbove) {
              const key = `cond:${i + 1}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                issues.push(
                  buildAiIssue(
                    'react-hooks-violation',
                    'reliability',
                    'error',
                    filePath,
                    relativePath,
                    i + 1,
                    `React hook "${hookName}" called conditionally`,
                    `استدعاء React Hook "${hookName}" داخل شرط أو حلقة`,
                    `Hooks must be called at the top level of a component or custom hook, never inside conditions or loops.`,
                    `يجب استدعاء الـ Hooks في المستوى الأعلى للمكوّن فقط وليس داخل if/for/switch لتجنّب انهيار React.`,
                    rawLines[i]?.trim()
                  )
                );
              }
            } else if (compFrame.earlyReturnLine && !inJsxReturnCheck) {
              const key = `after:${i + 1}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                issues.push(
                  buildAiIssue(
                    'react-hooks-violation',
                    'reliability',
                    'error',
                    filePath,
                    relativePath,
                    i + 1,
                    `React hook "${hookName}" called after early return (line ${compFrame.earlyReturnLine})`,
                    `استدعاء React Hook "${hookName}" بعد return مبكر (سطر ${compFrame.earlyReturnLine})`,
                    `Calling "${hookName}" after a conditional return causes "Rendered more hooks than during the previous render" crashes.`,
                    `استدعاء "${hookName}" بعد return مبكر يسبب انهيار React بخطأ اختلاف عدد الـ hooks (شاشة سوداء).`,
                    rawLines[i]?.trim()
                  )
                );
              }
            }
          }
        }

        // Track early returns at component level or inside a control block directly in the component
        if (
          /\breturn\b/.test(trimmed) &&
          !/=>\s*return\b/.test(trimmed) &&
          !compFrame.earlyReturnLine &&
          framesAbove.every((f) => f.kind === 'control')
        ) {
          compFrame.earlyReturnLine = i + 1;
          // Note: single-line `return <div />` or multi-line JSX return shouldn't trigger nested false hits;
          // any hook inside the returned JSX would still be inside nested arrow callbacks (tracked as nested-fn).
          inJsxReturnCheck = false;
        }
      }
    }

    // Track single-line arrow/control flags before walking braces on this line
    if (!pendingComponent && compIdx >= 0) {
      if (CONTROL_BLOCK_RE.test(trimmed) && !pendingControl) {
        pendingControl = true;
      }
      if (NESTED_FN_RE.test(trimmed) && !pendingNestedFn) {
        // Avoid setting line-wide flag for inline `=> {` since brace walker checks `=>\s*$` directly
        if (/\bfunction\b|\bclass\b/.test(trimmed)) {
          pendingNestedFn = true;
        }
      }
    }

    // Walk braces & parens on this line
    let braceIdx = 0;
    while (braceIdx < line.length) {
      const ch = line[braceIdx]!;
      if (pendingComponent) {
        if (ch === '(') {
          pendingParenDepth += 1;
        } else if (ch === ')' && pendingParenDepth > 0) {
          pendingParenDepth -= 1;
          if (pendingParenDepth === 0) pendingSawCloseParen = true;
        }
      }
      if (ch === '{') {
        if (pendingComponent) {
          // Only promote to component body frame once parameter list parens are balanced and closed
          if (pendingParenDepth === 0 && pendingSawCloseParen) {
            const beforeBrace = line.slice(0, braceIdx);
            const isReturnTypeObj = /:\s*$/.test(beforeBrace);
            if (isReturnTypeObj) {
              stack.push({ kind: 'other' });
            } else {
              stack.push({ kind: 'component', name: pendingComponent });
              pendingComponent = null;
              pendingParenDepth = 0;
              pendingSawCloseParen = false;
            }
          } else {
            stack.push({ kind: 'other' });
          }
        } else if (
          pendingNestedFn ||
          /=>\s*$/.test(line.slice(0, braceIdx)) ||
          /\b(?:function|class)\b[^{]*$/.test(line.slice(0, braceIdx))
        ) {
          const beforeBrace = line.slice(0, braceIdx);
          const isTypeAnnotation = /:\s*$/.test(beforeBrace) && !/=>\s*$/.test(beforeBrace);
          if (isTypeAnnotation) {
            stack.push({ kind: 'other' });
          } else {
            stack.push({ kind: 'nested-fn' });
            pendingNestedFn = false;
          }
        } else if (pendingControl) {
          stack.push({ kind: 'control' });
          pendingControl = false;
        } else {
          stack.push({ kind: 'other' });
        }
      } else if (ch === '}') {
        if (stack.length > 0) {
          stack.pop();
        }
      }
      braceIdx += 1;
    }

    // Clear stale single-line flags if no `{` appeared on this line
    if (!line.includes('{')) {
      if (trimmed.endsWith(';')) {
        pendingControl = false;
        pendingNestedFn = false;
      }
    }
  }

  return issues;
}

/**
 * Detects silently skipped or disabled tests (`it.skip`, `test.skip`, `xit`, `@pytest.mark.skip`, Dart `skip: true`, Rust `#[ignore]`).
 */
export function detectSilentTestSkips(
  filePath: string,
  relativePath: string,
  codeOnlyLines: string[],
  rawLines: string[],
  lang: string
): CodeGuardIssue[] {
  if (!isTestFilePath(relativePath)) return [];
  const issues: CodeGuardIssue[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    if (issues.length >= 8) break;
    const codeLine = codeOnlyLines[i] ?? '';
    const rawLine = rawLines[i] ?? '';
    const rawTrim = rawLine.trim();
    if (!rawTrim || rawTrim.startsWith('//') || rawTrim.startsWith('*')) continue;

    let matched = false;
    if (lang === 'typescript' || lang === 'javascript') {
      if (
        /\b(?:it|test|describe|suite)\.(?:skip|todo)\s*\(/.test(codeLine) ||
        /\b(?:xit|xtest|xdescribe)\s*\(/.test(codeLine) ||
        /\b(?:it|test)\s*\([^)]*,\s*\{\s*skip\s*:\s*true\b/.test(codeLine)
      ) {
        matched = true;
      }
    } else if (lang === 'python') {
      if (/^\s*@(?:pytest\.mark\.skip|unittest\.skip)\b/.test(rawLine)) {
        matched = true;
      }
    } else if (lang === 'dart') {
      if (/\bskip\s*:\s*true\b/.test(codeLine)) {
        matched = true;
      }
    } else if (lang === 'rust') {
      if (/^\s*#\[ignore\b/.test(rawLine)) {
        matched = true;
      }
    }

    if (matched) {
      issues.push(
        buildAiIssue(
          'silent-test-skip',
          'hygiene',
          'warning',
          filePath,
          relativePath,
          i + 1,
          'Silently skipped test detected',
          'تم تعطيل/تخطّي اختبار بصمت',
          'Skipping a test hides potential regressions; either fix the test or document why it is intentionally disabled.',
          'تخطّي الاختبار يُخفي أخطاء محتملة؛ تأكد هل عطّله الـ AI لتمرير النتيجة أم لسبب مؤقت موثّق.',
          rawTrim
        )
      );
    }
  }

  return issues;
}

function getBarePackageName(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0] ?? specifier;
}

function readPackageJsonDeps(pkgPath: string): Set<string> {
  const deps = new Set<string>();
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf-8')) as Record<string, unknown>;
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const section = parsed[key];
      if (section && typeof section === 'object') {
        for (const name of Object.keys(section as Record<string, unknown>)) {
          deps.add(name);
        }
      }
    }
  } catch {
    // Ignore malformed package.json
  }
  return deps;
}

function readTsconfigAliasPrefixes(root: string): string[] {
  const prefixes = new Set<string>();
  try {
    const entries = readdirSync(root);
    for (const name of entries) {
      if (!/^tsconfig.*\.json$/i.test(name)) continue;
      const raw = readFileSync(join(root, name), 'utf-8');
      // Strip // and /* */ comments safely for tsconfig JSONC
      const cleaned = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
      const m = cleaned.match(/"paths"\s*:\s*\{([\s\S]*?)\}/);
      if (!m) continue;
      const keyRe = /"([^"]+)"\s*:/g;
      let km: RegExpExecArray | null;
      while ((km = keyRe.exec(m[1]!)) !== null) {
        const alias = km[1]!.replace(/\*$/, '');
        if (alias) prefixes.add(alias);
      }
    }
  } catch {
    // Ignore missing/unreadable tsconfig
  }
  return [...prefixes];
}

function parsePubspecDeps(pubspecPath: string): { appName: string | null; deps: Set<string> } {
  const deps = new Set<string>();
  let appName: string | null = null;
  try {
    const lines = readFileSync(pubspecPath, 'utf-8').split(/\r?\n/);
    let section: 'none' | 'deps' | 'dev_deps' | 'overrides' = 'none';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (!line.startsWith(' ') && !line.startsWith('\t')) {
        if (/^name\s*:/.test(trimmed)) {
          appName = trimmed.split(':')[1]?.trim().replace(/^['"]|['"]$/g, '') ?? null;
          section = 'none';
        } else if (/^dependencies\s*:/.test(trimmed)) {
          section = 'deps';
        } else if (/^dev_dependencies\s*:/.test(trimmed)) {
          section = 'dev_deps';
        } else if (/^dependency_overrides\s*:/.test(trimmed)) {
          section = 'overrides';
        } else {
          section = 'none';
        }
        continue;
      }
      if (section !== 'none') {
        const indent = line.match(/^(\s*)/)?.[1]?.length ?? 0;
        if (indent <= 4) {
          const pkgMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s*:/);
          if (pkgMatch) deps.add(pkgMatch[1]!);
        }
      }
    }
  } catch {
    // Ignore unreadable pubspec.yaml
  }
  return { appName, deps };
}

function readDartPackageConfig(projectDir: string): Set<string> {
  const pkgs = new Set<string>();
  const cfgPath = join(projectDir, '.dart_tool', 'package_config.json');
  if (!existsSync(cfgPath)) return pkgs;
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf-8')) as {
      packages?: Array<{ name?: string }>;
    };
    for (const p of parsed.packages ?? []) {
      if (typeof p.name === 'string' && p.name) pkgs.add(p.name);
    }
  } catch {
    // Ignore malformed package_config.json
  }
  return pkgs;
}

const JS_IMPORT_SPEC_RE =
  /(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"\r\n]+)['"]|(?:^|[^.\w$])require\s*\(\s*['"]([^'"\r\n]+)['"]\s*\)/g;
const DART_IMPORT_SPEC_RE =
  /^\s*(?:import|export|part)\s+['"]([^'"\r\n]+)['"]/gm;

/**
 * Detects imports of bare npm or Dart packages that are neither declared in the project
 * manifest (`package.json` / `pubspec.yaml`) nor present in installed dependencies.
 */
export function detectHallucinatedDependencies(
  root: string,
  nodes: ProjectFileNode[],
  contentMap?: Map<string, string>
): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const rootPkgPath = join(root, 'package.json');
  const rootDeps = existsSync(rootPkgPath) ? readPackageJsonDeps(rootPkgPath) : new Set<string>();
  const aliasPrefixes = readTsconfigAliasPrefixes(root);
  const pkgJsonCache = new Map<string, { path: string; deps: Set<string> } | null>();
  const pubspecCache = new Map<string, { dir: string; appName: string | null; deps: Set<string> } | null>();
  const nodeModulesCache = new Map<string, boolean>();
  const seen = new Set<string>();

  const findNearestPkgJson = (dir: string): { path: string; deps: Set<string> } | null => {
    const resolvedRoot = resolve(root).toLowerCase();
    let cur = resolve(dir);
    while (true) {
      if (pkgJsonCache.has(cur)) return pkgJsonCache.get(cur) ?? null;
      const candidate = join(cur, 'package.json');
      if (existsSync(candidate)) {
        const res = { path: candidate, deps: readPackageJsonDeps(candidate) };
        pkgJsonCache.set(cur, res);
        return res;
      }
      if (cur.toLowerCase() === resolvedRoot) break;
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    pkgJsonCache.set(resolve(dir), null);
    return null;
  };

  const existsInAncestorNodeModules = (dir: string, pkgName: string): boolean => {
    const resolvedRoot = resolve(root).toLowerCase();
    let cur = resolve(dir);
    while (true) {
      const cacheKey = `${cur}|${pkgName}`;
      if (nodeModulesCache.has(cacheKey)) {
        if (nodeModulesCache.get(cacheKey)) return true;
      } else {
        const found = existsSync(join(cur, 'node_modules', pkgName));
        nodeModulesCache.set(cacheKey, found);
        if (found) return true;
      }
      if (cur.toLowerCase() === resolvedRoot) break;
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    return false;
  };

  const findNearestPubspec = (dir: string): { dir: string; appName: string | null; deps: Set<string> } | null => {
    const resolvedRoot = resolve(root).toLowerCase();
    let cur = resolve(dir);
    while (true) {
      if (pubspecCache.has(cur)) return pubspecCache.get(cur) ?? null;
      const candidate = join(cur, 'pubspec.yaml');
      if (existsSync(candidate)) {
        const parsed = parsePubspecDeps(candidate);
        const cfgPkgs = readDartPackageConfig(cur);
        for (const p of cfgPkgs) parsed.deps.add(p);
        const res = { dir: cur, appName: parsed.appName, deps: parsed.deps };
        pubspecCache.set(cur, res);
        return res;
      }
      if (cur.toLowerCase() === resolvedRoot) break;
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    pubspecCache.set(resolve(dir), null);
    return null;
  };

  for (const node of nodes) {
    if (issues.length >= 25) break;
    const isJsTs = node.language === 'typescript' || node.language === 'javascript';
    const isDart = node.language === 'dart';
    if (!isJsTs && !isDart) continue;

    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    const rawText = contentMap?.get(node.filePath) ?? safeReadTextFile(node.filePath);
    if (!rawText) continue;

    const stripped = stripCommentsKeepStrings(rawText, node.language);
    const fileDir = dirname(node.filePath);

    if (isJsTs) {
      const nearest = findNearestPkgJson(fileDir);
      if (!nearest && rootDeps.size === 0) continue;

      const re = new RegExp(JS_IMPORT_SPEC_RE.source, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(stripped)) !== null) {
        const spec = (m[1] ?? m[2] ?? '').trim();
        if (
          !spec ||
          /\s/.test(spec) ||
          spec.startsWith('.') ||
          spec.startsWith('/') ||
          spec.startsWith('node:') ||
          spec.startsWith('virtual:') ||
          spec.startsWith('http:') ||
          spec.startsWith('https:') ||
          spec.startsWith('data:') ||
          /^[A-Za-z]:/.test(spec) ||
          spec.includes('$')
        ) {
          continue;
        }
        if (aliasPrefixes.some((p) => spec.startsWith(p))) continue;
        const pkg = getBarePackageName(spec);
        if (!pkg || NODE_BUILTINS.has(pkg)) continue;
        const typesPkg = pkg.startsWith('@')
          ? `@types/${pkg.slice(1).replace('/', '__')}`
          : `@types/${pkg}`;
        if (
          rootDeps.has(pkg) ||
          nearest?.deps.has(pkg) ||
          rootDeps.has(typesPkg) ||
          nearest?.deps.has(typesPkg)
        ) {
          continue;
        }
        if (
          existsInAncestorNodeModules(fileDir, pkg) ||
          existsInAncestorNodeModules(fileDir, typesPkg)
        ) {
          continue;
        }

        const key = `${rel}|${pkg}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const line = stripped.slice(0, m.index).split('\n').length;
        issues.push(
          buildAiIssue(
            'hallucinated-dependency',
            'reliability',
            'error',
            node.filePath,
            rel,
            line,
            `Undeclared package import "${pkg}"`,
            `استيراد حزمة غير مثبّتة أو غير موجودة: "${pkg}"`,
            `Package "${pkg}" is not declared in package.json and was not found in node_modules.`,
            `الحزمة "${pkg}" غير مذكورة في package.json وغير موجودة في node_modules — تأكد أنها ليست اسماً مخترعاً أو ثبّتها.`,
            rawText.split(/\r?\n/)[line - 1]?.trim()
          )
        );
      }
    } else if (isDart) {
      const pub = findNearestPubspec(fileDir);
      if (!pub) continue;

      const re = new RegExp(DART_IMPORT_SPEC_RE.source, 'gm');
      let m: RegExpExecArray | null;
      while ((m = re.exec(stripped)) !== null) {
        const spec = (m[1] ?? '').trim();
        if (!spec.startsWith('package:')) continue;
        const pkg = spec.slice('package:'.length).split('/')[0] ?? '';
        if (!pkg || FLUTTER_BUILTINS.has(pkg) || pkg === pub.appName) continue;
        if (pub.deps.has(pkg)) continue;

        const key = `${rel}|${pkg}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const line = stripped.slice(0, m.index).split('\n').length;
        issues.push(
          buildAiIssue(
            'hallucinated-dependency',
            'reliability',
            'error',
            node.filePath,
            rel,
            line,
            `Undeclared Dart package "package:${pkg}/..."`,
            `استيراد حزمة Dart غير موجودة في pubspec.yaml: "${pkg}"`,
            `Package "${pkg}" is not listed in pubspec.yaml or .dart_tool/package_config.json.`,
            `الحزمة "${pkg}" غير موجودة في pubspec.yaml — تأكد أنها مثبّتة وليست اسماً مخترعاً.`,
            rawText.split(/\r?\n/)[line - 1]?.trim()
          )
        );
      }
    }
  }

  return issues;
}

const JS_LOCAL_EXTS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '.css',
  '.scss',
  '.less',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.wasm',
  '.d.ts',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
  '/index.cjs',
];

function localTargetExists(baseDir: string, rawSpec: string, lang: string): boolean {
  const cleanSpec = rawSpec.split('?')[0]?.split('#')[0] ?? rawSpec;
  if (!cleanSpec || cleanSpec.includes('$')) return true;

  const target = resolve(baseDir, cleanSpec);
  try {
    if (existsSync(target) && statSync(target).isFile()) return true;
  } catch {
    // Ignore stat errors
  }

  if (lang === 'dart') {
    if (existsSync(target)) return true;
    if (!extname(target) && existsSync(target + '.dart')) return true;
    return false;
  }

  // TS ESM convention: import './foo.js' -> './foo.ts' or './foo.tsx'
  if (cleanSpec.endsWith('.js')) {
    const stem = target.slice(0, -3);
    if (existsSync(stem + '.ts') || existsSync(stem + '.tsx') || existsSync(stem + '.mts')) {
      return true;
    }
  } else if (cleanSpec.endsWith('.mjs')) {
    const stem = target.slice(0, -4);
    if (existsSync(stem + '.mts') || existsSync(stem + '.ts')) return true;
  } else if (cleanSpec.endsWith('.cjs')) {
    const stem = target.slice(0, -4);
    if (existsSync(stem + '.cts') || existsSync(stem + '.ts')) return true;
  }

  for (const ext of JS_LOCAL_EXTS) {
    if (existsSync(target + ext)) return true;
  }
  return false;
}

/**
 * Detects relative local imports (`./...`, `../...`) whose target file does not exist on disk.
 */
export function detectBrokenLocalImports(
  root: string,
  nodes: ProjectFileNode[],
  contentMap?: Map<string, string>,
  excludeGenerated = true
): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const seen = new Set<string>();

  for (const node of nodes) {
    if (issues.length >= 25) break;
    const isJsTs = node.language === 'typescript' || node.language === 'javascript';
    const isDart = node.language === 'dart';
    if (!isJsTs && !isDart) continue;

    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    const rawText = contentMap?.get(node.filePath) ?? safeReadTextFile(node.filePath);
    if (!rawText) continue;

    const stripped = stripCommentsKeepStrings(rawText, node.language);
    const fileDir = dirname(node.filePath);
    const re = isDart
      ? new RegExp(DART_IMPORT_SPEC_RE.source, 'gm')
      : new RegExp(JS_IMPORT_SPEC_RE.source, 'g');

    let m: RegExpExecArray | null;
    while ((m = re.exec(stripped)) !== null) {
      const spec = (m[1] ?? m[2] ?? '').trim();
      if (!spec || (!spec.startsWith('./') && !spec.startsWith('../'))) continue;
      if (isDart && excludeGenerated && /\.(?:g|freezed|gr|chopper)\.dart$/i.test(spec)) {
        continue;
      }
      if (localTargetExists(fileDir, spec, node.language)) continue;

      const key = `${rel}|${spec}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const line = stripped.slice(0, m.index).split('\n').length;
      issues.push(
        buildAiIssue(
          'broken-local-import',
          'reliability',
          'error',
          node.filePath,
          rel,
          line,
          `Broken local import "${spec}"`,
          `مسار استيراد محلي مكسور: "${spec}"`,
          `The imported relative file "${spec}" could not be resolved on disk.`,
          `الملف المحلي المستورد "${spec}" غير موجود على القرص — قد يكون تم نقله أو حذفه أو تغيير اسمه.`,
          rawText.split(/\r?\n/)[line - 1]?.trim()
        )
      );
    }
  }

  return issues;
}
