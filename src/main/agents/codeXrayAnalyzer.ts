import { basename } from 'node:path';
import type {
  FileXrayAnalysis,
  ProjectAnalysis,
  ProjectFileNode,
  XrayCalleeInfo,
  XrayDecisionPath,
  XrayExecutionStep,
  XrayLineInsight,
  XrayLineRole,
  XrayReferenceLocation,
  XraySideEffect,
  XraySymbolInfo,
  XraySymbolKind,
  XrayVariableFlow,
} from '../../shared/types/ipc.ts';
import { guessLanguageFromPath, safeReadTextFile } from './fileSnapshotCache.ts';
import { analyzeWorkspaceProject } from './projectAnalyzer.ts';

interface CachedWorkspaceAnalysis {
  analysis: ProjectAnalysis;
  cachedAt: number;
}

const WORKSPACE_CACHE_TTL_MS = 15_000;
const MAX_WORKSPACE_CACHE_ENTRIES = 6;
const workspaceAnalysisCache = new Map<string, CachedWorkspaceAnalysis>();

const MAX_CALLERS_PER_SYMBOL = 15;
const MAX_IMPORTED_BY_SCAN = 40;
const MAX_IMPORTS_SYMBOL_SCAN = 25;
const MAX_LINE_INSIGHTS = 5_000;

const CONTROL_AND_KEYWORD_TOKENS = new Set([
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'return',
  'throw',
  'try',
  'catch',
  'finally',
  'new',
  'typeof',
  'instanceof',
  'void',
  'delete',
  'await',
  'async',
  'yield',
  'import',
  'export',
  'from',
  'as',
  'function',
  'class',
  'interface',
  'type',
  'enum',
  'struct',
  'trait',
  'impl',
  'fn',
  'def',
  'fun',
  'func',
  'const',
  'let',
  'var',
  'final',
  'static',
  'public',
  'private',
  'protected',
  'readonly',
  'override',
  'super',
  'this',
  'self',
  'match',
  'when',
  'with',
  'in',
  'of',
  'is',
  'not',
  'and',
  'or',
  'sizeof',
  'Some',
  'None',
  'Ok',
  'Err',
  'true',
  'false',
  'null',
  'nil',
  'undefined',
]);

const GENERIC_METHOD_NAMES = new Set([
  'build',
  'render',
  'init',
  'initState',
  'dispose',
  'createState',
  'didUpdateWidget',
  'didChangeDependencies',
  'toString',
  'equals',
  'hashCode',
  'get',
  'set',
  'run',
  'update',
  'delete',
  'create',
  'open',
  'close',
  'start',
  'stop',
  'map',
  'filter',
  'reduce',
  'forEach',
  'then',
  'catch',
]);

const STATE_MUTATION_RE =
  /\b(?:setState|useState|useReducer|dispatch|emit|notifyListeners)\b|\bset[A-Z][A-Za-z0-9_]*\s*\(|\b(?:this|self)\.[A-Za-z0-9_]+\s*=(?!=)/;
const NETWORK_IO_RE =
  /\b(?:fetch|axios|XMLHttpRequest|WebSocket|EventSource)\b|\b(?:http|dio|requests|reqwest|aiohttp)\s*\.\s*(?:get|post|put|patch|delete|request|fetch)\b/i;
const STORAGE_IPC_IO_RE =
  /\b(?:readFile|readFileSync|writeFile|writeFileSync|appendFile|readdir|mkdir|unlink|ipcRenderer|ipcMain|localStorage|sessionStorage|SharedPreferences)\b|window\.showcode/i;
const LOGGING_RE =
  /\b(?:console\.(?:log|warn|error|info|debug)|debugPrint|print|println!|eprintln!|logging\.(?:info|warn|error|debug))\b/;
const THROW_RE = /\b(?:throw|raise|panic!|assert!)\b/;
const TRY_CATCH_RE = /\b(?:try|catch|except)\b/;
const AWAIT_RE = /\bawait\b|\.then\s*\(/;
const BRANCH_RE = /\b(?:if|else\s+if|switch|case|match|when)\b|\?[^:?]+:/;
const LOOP_RE =
  /\b(?:for|while)\b|\.(?:forEach|map|filter|reduce|flatMap|every|some)\s*\(/;

interface RawExtractedSymbol {
  name: string;
  kind: XraySymbolKind;
  signature: string;
  startLine: number;
  endLine: number;
  isAsync: boolean;
  isExported: boolean;
  params: Array<{ name: string; type?: string }>;
  returnType: string | null;
}

interface ImportedBindingTarget {
  filePath?: string;
  packageName?: string;
}

export function clearXrayWorkspaceCache(): void {
  workspaceAnalysisCache.clear();
}

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase();
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isCommentOnlyLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('*/') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('--')
  );
}

function isImportOrUseLine(trimmed: string): boolean {
  return /^(?:import|from\s+\S+\s+import|use\s+|using\s+|#include\s+)/.test(trimmed);
}

function getCachedWorkspaceAnalysis(workspacePath: string | null): ProjectAnalysis | null {
  if (!workspacePath) return null;
  const key = normalizePathKey(workspacePath);
  const now = Date.now();
  const cached = workspaceAnalysisCache.get(key);
  if (cached && now - cached.cachedAt < WORKSPACE_CACHE_TTL_MS) {
    return cached.analysis;
  }

  const analysis = analyzeWorkspaceProject(workspacePath);
  if (analysis) {
    if (workspaceAnalysisCache.size >= MAX_WORKSPACE_CACHE_ENTRIES) {
      const oldestKey = workspaceAnalysisCache.keys().next().value;
      if (oldestKey) workspaceAnalysisCache.delete(oldestKey);
    }
    workspaceAnalysisCache.set(key, { analysis, cachedAt: now });
  }
  return analysis;
}

function findMatchingNode(
  analysis: ProjectAnalysis | null,
  filePath: string
): ProjectFileNode | null {
  if (!analysis) return null;
  const targetKey = normalizePathKey(filePath);
  for (const node of analysis.nodes) {
    if (normalizePathKey(node.filePath) === targetKey) {
      return node;
    }
  }
  return null;
}

function parseParameterList(rawParams: string, language: string): Array<{ name: string; type?: string }> {
  const clean = rawParams.trim();
  if (!clean) return [];

  const parts: string[] = [];
  let depthAngle = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let quote: string | null = null;
  let current = '';

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quote) {
      current += ch;
      if (ch === quote && clean[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '<') depthAngle += 1;
    else if (ch === '>' && depthAngle > 0 && clean[i - 1] !== '=') depthAngle -= 1;
    else if (ch === '(') depthParen += 1;
    else if (ch === ')' && depthParen > 0) depthParen -= 1;
    else if (ch === '[') depthBracket += 1;
    else if (ch === ']' && depthBracket > 0) depthBracket -= 1;
    else if (ch === '{') depthBrace += 1;
    else if (ch === '}' && depthBrace > 0) depthBrace -= 1;

    if (
      ch === ',' &&
      depthAngle === 0 &&
      depthParen === 0 &&
      depthBracket === 0 &&
      depthBrace === 0
    ) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const parsed: Array<{ name: string; type?: string }> = [];
  for (const raw of parts.slice(0, 12)) {
    const item = raw.replace(/\s*=[\s\S]*$/, '').trim();
    if (!item || item === 'self' || item === '&self' || item === '&mut self') {
      if (item) parsed.push({ name: item });
      continue;
    }

    // TS / Python / Rust: `name: Type`
    const colonIdx = item.indexOf(':');
    if (colonIdx !== -1 && !item.startsWith('{') && !item.startsWith('[')) {
      const name = item.slice(0, colonIdx).replace(/\?$/, '').trim();
      const type = item.slice(colonIdx + 1).trim();
      if (name) {
        parsed.push(type ? { name, type } : { name });
        continue;
      }
    }

    // Dart / Go / Java / C++: `Type name`
    if (
      language === 'dart' ||
      language === 'go' ||
      language === 'java' ||
      language === 'kotlin' ||
      language === 'cpp' ||
      language === 'c' ||
      language === 'csharp'
    ) {
      const cleanedItem = item
        .replace(/^required\s+/, '')
        .replace(/^this\./, '')
        .replace(/^super\./, '')
        .trim();
      const tokens = cleanedItem.split(/\s+/);
      if (tokens.length >= 2) {
        const name = tokens[tokens.length - 1];
        const type = tokens.slice(0, -1).join(' ');
        parsed.push({ name, type });
        continue;
      }
    }

    parsed.push({ name: truncateText(item, 40) });
  }

  return parsed;
}

function findBraceBlockEnd(lines: string[], startIdx: number, maxLookahead = 400): number {
  let depth = 0;
  let parenDepth = 0;
  let angleDepth = 0;
  let seenOpenBrace = false;
  let inBlockComment = false;

  const limit = Math.min(lines.length, startIdx + maxLookahead);
  for (let i = startIdx; i < limit; i += 1) {
    const line = lines[i];
    let inString: string | null = null;

    for (let c = 0; c < line.length; c += 1) {
      const ch = line[c];
      const prev = line[c - 1];
      const next = line[c + 1];

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          c += 1;
        }
        continue;
      }

      if (inString) {
        if (ch === inString && prev !== '\\') {
          inString = null;
        }
        continue;
      }

      if (ch === '/' && next === '/') {
        break;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        c += 1;
        continue;
      }
      if (ch === '\'' || ch === '"' || ch === '`') {
        inString = ch;
        continue;
      }

      if (!seenOpenBrace) {
        if (ch === '(') {
          parenDepth += 1;
          continue;
        }
        if (ch === ')') {
          if (parenDepth > 0) parenDepth -= 1;
          continue;
        }
        if (ch === '<' && next !== '=' && next !== '<') {
          angleDepth += 1;
          continue;
        }
        if (ch === '>' && prev !== '=' && prev !== '-' && next !== '=') {
          if (angleDepth > 0) angleDepth -= 1;
          continue;
        }
      }

      if (ch === '{') {
        if (seenOpenBrace || (parenDepth === 0 && angleDepth === 0)) {
          depth += 1;
          seenOpenBrace = true;
        }
      } else if (ch === '}') {
        if (seenOpenBrace) {
          depth -= 1;
          if (depth <= 0) {
            return i + 1;
          }
        }
      } else if (
        ch === ';' &&
        !seenOpenBrace &&
        parenDepth === 0 &&
        i >= startIdx &&
        lines.slice(startIdx, i + 1).some((l) => l.includes('=>'))
      ) {
        // Single-line or multi-line arrow expression without braces
        return i + 1;
      }
    }

    // Wait only a few lines for signature opening brace; if expression arrow without `{`, terminate
    if (!seenOpenBrace && i - startIdx >= 8) {
      return startIdx + 1;
    }
  }

  return seenOpenBrace ? Math.min(lines.length, startIdx + maxLookahead) : startIdx + 1;
}

function findPythonBlockEnd(lines: string[], startIdx: number): number {
  const headerLine = lines[startIdx] ?? '';
  const baseIndent = headerLine.match(/^(\s*)/)?.[1].length ?? 0;

  let bodyStarted = headerLine.trimEnd().endsWith(':');
  let scanIdx = startIdx + 1;
  while (!bodyStarted && scanIdx < lines.length && scanIdx < startIdx + 10) {
    const trimmed = lines[scanIdx].trimEnd();
    if (trimmed.endsWith(':')) {
      bodyStarted = true;
      scanIdx += 1;
      break;
    }
    scanIdx += 1;
  }

  let lastNonEmpty = startIdx;
  for (let i = scanIdx; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = lines[i].match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= baseIndent) {
      return lastNonEmpty + 1;
    }
    lastNonEmpty = i;
  }

  return lastNonEmpty + 1;
}

function collectMultilineSignature(lines: string[], startIdx: number): string {
  const parts: string[] = [];
  for (let i = startIdx; i < Math.min(lines.length, startIdx + 5); i += 1) {
    const t = lines[i].trim();
    parts.push(t);
    if (t.includes('{') || t.endsWith('=>') || t.endsWith(':')) {
      break;
    }
  }
  const combined = parts.join(' ').replace(/\{[\s\S]*$/, '').trim();
  return truncateText(combined, 140);
}

function extractBalancedParens(text: string, openParenIdx: number): {
  inner: string;
  closeIdx: number;
} {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openParenIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return {
          inner: text.slice(openParenIdx + 1, i),
          closeIdx: i,
        };
      }
    }
  }
  return { inner: '', closeIdx: openParenIdx };
}

function extractTsJsSymbols(lines: string[], language: string): RawExtractedSymbol[] {
  const symbols: RawExtractedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || isCommentOnlyLine(trimmed) || isImportOrUseLine(trimmed)) continue;

    // 1. Named function declaration
    const fnMatch = line.match(
      /^\s*(export\s+(?:default\s+)?)?(async\s+)?function\*?\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]+>)?\s*\(/
    );
    if (fnMatch) {
      const name = fnMatch[3];
      const sigBlock = lines.slice(i, Math.min(lines.length, i + 6)).join(' ');
      const openIdx = sigBlock.indexOf('(', fnMatch[0].length - 2);
      const { inner, closeIdx } = extractBalancedParens(sigBlock, openIdx);
      const afterClose = sigBlock.slice(closeIdx + 1);
      const retMatch = afterClose.match(/^\s*:\s*([^{=]+)/);
      const endLine = findBraceBlockEnd(lines, i);
      const bodyText = lines.slice(i, endLine).join('\n');
      let kind: XraySymbolKind = 'function';
      if (/^use[A-Z]/.test(name)) kind = 'hook';
      else if (/^[A-Z]/.test(name) && /<[A-Za-z]/.test(bodyText)) kind = 'component';

      symbols.push({
        name,
        kind,
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine,
        isAsync: Boolean(fnMatch[2]),
        isExported: Boolean(fnMatch[1]),
        params: parseParameterList(inner, language),
        returnType: retMatch ? truncateText(retMatch[1], 60) : null,
      });
      continue;
    }

    // 2. Variable arrow / function expression: export const foo = async (...) =>
    const arrowMatch = line.match(
      /^\s*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^=]+)?\s*=\s*(async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=>/
    );
    const arrowStartMatch = !arrowMatch
      ? line.match(
          /^\s*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(async\s+)?(?:function\*?)?\s*\(/
        )
      : null;

    if (arrowMatch || arrowStartMatch) {
      const sigBlock = lines.slice(i, Math.min(lines.length, i + 6)).join(' ');
      if (sigBlock.includes('=>') || /\bfunction\b/.test(sigBlock)) {
        const name = (arrowMatch?.[2] ?? arrowStartMatch?.[2])!;
        const isExported = Boolean(arrowMatch?.[1] ?? arrowStartMatch?.[1]);
        const isAsync = Boolean(arrowMatch?.[3] ?? arrowStartMatch?.[3]);
        const eqIdx = sigBlock.indexOf('=');
        const openIdx = sigBlock.indexOf('(', eqIdx);
        let params: Array<{ name: string; type?: string }> = [];
        let returnType: string | null = null;
        if (openIdx !== -1 && openIdx < sigBlock.indexOf('=>')) {
          const { inner, closeIdx } = extractBalancedParens(sigBlock, openIdx);
          params = parseParameterList(inner, language);
          const afterClose = sigBlock.slice(closeIdx + 1);
          const retMatch = afterClose.match(/^\s*:\s*([^=]+)=>/);
          if (retMatch) returnType = truncateText(retMatch[1], 60);
        }
        const endLine = findBraceBlockEnd(lines, i);
        const bodyText = lines.slice(i, endLine).join('\n');
        let kind: XraySymbolKind = 'function';
        if (/^use[A-Z]/.test(name)) kind = 'hook';
        else if (/^[A-Z]/.test(name) && /<[A-Za-z]/.test(bodyText)) kind = 'component';

        symbols.push({
          name,
          kind,
          signature: collectMultilineSignature(lines, i),
          startLine: i + 1,
          endLine,
          isAsync,
          isExported,
          params,
          returnType,
        });
        continue;
      }
    }

    // 3. Class / Interface / Type
    const classMatch = line.match(
      /^\s*(export\s+(?:default\s+)?)?(?:abstract\s+)?(class|interface)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
    );
    if (classMatch) {
      const kind: XraySymbolKind = classMatch[2] === 'interface' ? 'interface' : 'class';
      symbols.push({
        name: classMatch[3],
        kind,
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: false,
        isExported: Boolean(classMatch[1]),
        params: [],
        returnType: null,
      });
      continue;
    }

    // 4. Class methods (indented, not control keywords)
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent >= 2 && trimmed.endsWith('{') || (indent >= 2 && /\)\s*(?::\s*[^=]+)?\s*\{/.test(line))) {
      const methodMatch = line.match(
        /^\s+(?:(?:public|private|protected|static|readonly|override|get|set)\s+)*(async\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]+>)?\s*\(/
      );
      if (methodMatch && !CONTROL_AND_KEYWORD_TOKENS.has(methodMatch[2])) {
        const sigBlock = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
        const openIdx = sigBlock.indexOf('(');
        const { inner, closeIdx } = extractBalancedParens(sigBlock, openIdx);
        const afterClose = sigBlock.slice(closeIdx + 1);
        const retMatch = afterClose.match(/^\s*:\s*([^{]+)/);
        symbols.push({
          name: methodMatch[2],
          kind: 'method',
          signature: collectMultilineSignature(lines, i),
          startLine: i + 1,
          endLine: findBraceBlockEnd(lines, i),
          isAsync: Boolean(methodMatch[1]),
          isExported: false,
          params: parseParameterList(inner, language),
          returnType: retMatch ? truncateText(retMatch[1], 60) : null,
        });
      }
    }
  }

  return symbols;
}

function extractDartSymbols(lines: string[]): RawExtractedSymbol[] {
  const symbols: RawExtractedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (
      !trimmed ||
      isCommentOnlyLine(trimmed) ||
      isImportOrUseLine(trimmed) ||
      trimmed.startsWith('@')
    ) {
      continue;
    }

    const classMatch = line.match(
      /^\s*(?:abstract\s+|base\s+|final\s+|sealed\s+|interface\s+|mixin\s+)?(class|mixin|enum|extension)\s+([A-Za-z_][A-Za-z0-9_]*)/
    );
    if (classMatch) {
      symbols.push({
        name: classMatch[2],
        kind: classMatch[1] === 'enum' ? 'enum' : 'class',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: false,
        isExported: !classMatch[2].startsWith('_'),
        params: [],
        returnType: null,
      });
      continue;
    }

    // Function or method: [ReturnType] name(...) [async] { or =>
    const fnMatch = line.match(
      /^\s*(?:(?:static|external|factory|covariant)\s+)*(?:([A-Za-z_][A-Za-z0-9_<>,?.\s]*?)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]+>)?\s*\(/
    );
    if (!fnMatch) continue;

    const returnTypeRaw = fnMatch[1]?.trim() ?? null;
    const name = fnMatch[2];
    if (
      CONTROL_AND_KEYWORD_TOKENS.has(name) ||
      returnTypeRaw === 'return' ||
      returnTypeRaw === 'new' ||
      trimmed.endsWith(';') && !trimmed.includes('=>')
    ) {
      continue;
    }

    // Verify it actually opens a body `{` or `=>` within next few lines
    const lookahead = lines.slice(i, Math.min(lines.length, i + 6)).join(' ');
    const openIdx = lookahead.indexOf('(', fnMatch[0].length - 2);
    if (openIdx === -1) continue;
    const { inner, closeIdx } = extractBalancedParens(lookahead, openIdx);
    const afterParen = lookahead.slice(closeIdx + 1).trim();
    if (
      !/^(?:async\*?|sync\*?)?\s*(?:\{|=>)/.test(afterParen)
    ) {
      continue;
    }

    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    const isAsync = /^async/.test(afterParen);
    const endLine = findBraceBlockEnd(lines, i);
    const kind: XraySymbolKind =
      name === 'build' && returnTypeRaw?.includes('Widget')
        ? 'component'
        : indent >= 2
          ? 'method'
          : 'function';

    symbols.push({
      name,
      kind,
      signature: collectMultilineSignature(lines, i),
      startLine: i + 1,
      endLine,
      isAsync,
      isExported: !name.startsWith('_'),
      params: parseParameterList(inner, 'dart'),
      returnType: returnTypeRaw ? truncateText(returnTypeRaw, 60) : null,
    });
  }

  return symbols;
}

function extractPythonSymbols(lines: string[]): RawExtractedSymbol[] {
  const symbols: RawExtractedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const classMatch = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (classMatch) {
      symbols.push({
        name: classMatch[1],
        kind: 'class',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findPythonBlockEnd(lines, i),
        isAsync: false,
        isExported: !classMatch[1].startsWith('_'),
        params: [],
        returnType: null,
      });
      continue;
    }

    const defMatch = line.match(/^\s*(async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (defMatch) {
      const lookahead = lines.slice(i, Math.min(lines.length, i + 6)).join(' ');
      const openIdx = lookahead.indexOf('(');
      const { inner, closeIdx } = extractBalancedParens(lookahead, openIdx);
      const afterClose = lookahead.slice(closeIdx + 1);
      const retMatch = afterClose.match(/^\s*->\s*([^:]+)/);
      const indent = line.match(/^(\s*)/)?.[1].length ?? 0;

      symbols.push({
        name: defMatch[2],
        kind: indent >= 2 ? 'method' : 'function',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findPythonBlockEnd(lines, i),
        isAsync: Boolean(defMatch[1]),
        isExported: !defMatch[2].startsWith('_'),
        params: parseParameterList(inner, 'python').filter(
          (p) => p.name !== 'self' && p.name !== 'cls'
        ),
        returnType: retMatch ? truncateText(retMatch[1], 60) : null,
      });
    }
  }

  return symbols;
}

function extractRustSymbols(lines: string[]): RawExtractedSymbol[] {
  const symbols: RawExtractedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    const fnMatch = line.match(
      /^\s*(pub(?:\([^)]*\))?\s+)?(async\s+)?(?:unsafe\s+)?(?:const\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]+>)?\s*\(/
    );
    if (fnMatch) {
      const lookahead = lines.slice(i, Math.min(lines.length, i + 6)).join(' ');
      const openIdx = lookahead.indexOf('(');
      const { inner, closeIdx } = extractBalancedParens(lookahead, openIdx);
      const afterClose = lookahead.slice(closeIdx + 1);
      const retMatch = afterClose.match(/^\s*->\s*([^{;]+)/);
      const indent = line.match(/^(\s*)/)?.[1].length ?? 0;

      symbols.push({
        name: fnMatch[3],
        kind: indent >= 2 ? 'method' : 'function',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: Boolean(fnMatch[2]),
        isExported: Boolean(fnMatch[1]),
        params: parseParameterList(inner, 'rust'),
        returnType: retMatch ? truncateText(retMatch[1], 60) : null,
      });
      continue;
    }

    const typeMatch = line.match(
      /^\s*(pub(?:\([^)]*\))?\s+)?(struct|enum|trait|impl)(?:<[^>]+>)?\s+([A-Za-z_][A-Za-z0-9_:<>]*)/
    );
    if (typeMatch) {
      const kindMap: Record<string, XraySymbolKind> = {
        struct: 'struct',
        enum: 'enum',
        trait: 'trait',
        impl: 'impl',
      };
      symbols.push({
        name: typeMatch[3].replace(/<.*$/, ''),
        kind: kindMap[typeMatch[2]] ?? 'struct',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: false,
        isExported: Boolean(typeMatch[1]),
        params: [],
        returnType: null,
      });
    }
  }

  return symbols;
}

function extractGenericCStyleSymbols(
  lines: string[],
  language: string
): RawExtractedSymbol[] {
  const symbols: RawExtractedSymbol[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    // Go: func (recv) Name(args) ret {
    const goMatch = line.match(
      /^\s*func\s+(?:\([^)]*\)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/
    );
    if (goMatch) {
      const lookahead = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
      const openIdx = lookahead.indexOf(goMatch[1]) + goMatch[1].length;
      const parenIdx = lookahead.indexOf('(', openIdx);
      const { inner, closeIdx } = extractBalancedParens(lookahead, parenIdx);
      const afterClose = lookahead.slice(closeIdx + 1);
      const retMatch = afterClose.match(/^\s*([^{]+)\{/);
      symbols.push({
        name: goMatch[1],
        kind: /^\s*func\s+\(/.test(line) ? 'method' : 'function',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: false,
        isExported: /^[A-Z]/.test(goMatch[1]),
        params: parseParameterList(inner, language),
        returnType: retMatch && retMatch[1].trim() ? truncateText(retMatch[1], 60) : null,
      });
      continue;
    }

    // Kotlin: fun Name(args): Ret {
    const ktMatch = line.match(
      /^\s*(?:(?:public|private|internal|override|suspend)\s+)*fun\s+(?:<[^>]+>\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/
    );
    if (ktMatch) {
      const lookahead = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
      const openIdx = lookahead.indexOf('(');
      const { inner, closeIdx } = extractBalancedParens(lookahead, openIdx);
      const retMatch = lookahead.slice(closeIdx + 1).match(/^\s*:\s*([^{=]+)/);
      symbols.push({
        name: ktMatch[1],
        kind: 'function',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: /\bsuspend\b/.test(line),
        isExported: !/\bprivate\b/.test(line),
        params: parseParameterList(inner, language),
        returnType: retMatch ? truncateText(retMatch[1], 60) : null,
      });
      continue;
    }

    // Class / Struct / Interface / Method fallback
    const typeMatch = line.match(
      /^\s*(?:(?:public|private|internal|abstract|sealed|static|final)\s+)*(class|interface|struct|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/
    );
    if (typeMatch) {
      const kindMap: Record<string, XraySymbolKind> = {
        class: 'class',
        interface: 'interface',
        struct: 'struct',
        enum: 'enum',
      };
      symbols.push({
        name: typeMatch[2],
        kind: kindMap[typeMatch[1]] ?? 'class',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: false,
        isExported: /\bpublic\b/.test(line),
        params: [],
        returnType: null,
      });
      continue;
    }

    const methodMatch = line.match(
      /^\s*(?:(?:public|private|protected|internal|static|virtual|override|async)\s+)+([A-Za-z_][A-Za-z0-9_<>\[\]*&\s]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/
    );
    if (
      methodMatch &&
      !CONTROL_AND_KEYWORD_TOKENS.has(methodMatch[2]) &&
      lines.slice(i, Math.min(lines.length, i + 4)).join(' ').includes('{')
    ) {
      const lookahead = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
      const openIdx = lookahead.indexOf('(');
      const { inner } = extractBalancedParens(lookahead, openIdx);
      symbols.push({
        name: methodMatch[2],
        kind: 'method',
        signature: collectMultilineSignature(lines, i),
        startLine: i + 1,
        endLine: findBraceBlockEnd(lines, i),
        isAsync: /\basync\b/.test(line),
        isExported: /\bpublic\b/.test(line),
        params: parseParameterList(inner, language),
        returnType: truncateText(methodMatch[1], 60),
      });
    }
  }

  return symbols;
}

function extractSymbolsByLanguage(
  lines: string[],
  language: string
): RawExtractedSymbol[] {
  if (language === 'typescript' || language === 'javascript') {
    return extractTsJsSymbols(lines, language);
  }
  if (language === 'dart') {
    return extractDartSymbols(lines);
  }
  if (language === 'python') {
    return extractPythonSymbols(lines);
  }
  if (language === 'rust') {
    return extractRustSymbols(lines);
  }
  return extractGenericCStyleSymbols(lines, language);
}

function matchSpecifierToImportFile(
  specifier: string,
  importedFiles: string[]
): string | null {
  const cleanSpec = specifier
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^(\.\.\/)+/, '')
    .replace(/^@\//, '')
    .replace(/^package:[^/]+\//, '');
  if (!cleanSpec) return null;

  const specNoExt = cleanSpec.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  for (const imp of importedFiles) {
    const norm = imp.replace(/\\/g, '/').toLowerCase();
    const normNoExt = norm.replace(/\.[a-z0-9]+$/i, '');
    if (
      norm.endsWith(`/${cleanSpec.toLowerCase()}`) ||
      normNoExt.endsWith(`/${specNoExt}`) ||
      normNoExt.endsWith(`/${specNoExt}/index`)
    ) {
      return imp;
    }
  }
  return null;
}

function buildImportSymbolIndex(
  content: string,
  language: string,
  importedFiles: string[]
): {
  explicitImports: Map<string, ImportedBindingTarget>;
  importedFileSymbols: Map<string, { filePath: string; line: number }>;
} {
  const explicitImports = new Map<string, ImportedBindingTarget>();
  const importedFileSymbols = new Map<string, { filePath: string; line: number }>();

  // 1. Parse explicit import bindings inside the current file
  if (language === 'typescript' || language === 'javascript') {
    const esmRe =
      /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"\n]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = esmRe.exec(content)) !== null) {
      const clause = m[1].trim();
      const spec = m[2].trim();
      const matchedFile = matchSpecifierToImportFile(spec, importedFiles);
      const target: ImportedBindingTarget = matchedFile
        ? { filePath: matchedFile }
        : { packageName: spec };

      // Named `{ a, b as c }`
      const braceMatch = clause.match(/\{([\s\S]*?)\}/);
      if (braceMatch) {
        for (const item of braceMatch[1].split(',')) {
          const clean = item.replace(/^\s*type\s+/, '').trim();
          if (!clean) continue;
          const asParts = clean.split(/\s+as\s+/);
          const localName = (asParts[1] ?? asParts[0]).trim();
          if (localName) explicitImports.set(localName, target);
        }
      }
      // Default import before `{` or alone
      const beforeBrace = clause.replace(/\{[\s\S]*?\}/, '').replace(/,/g, '').trim();
      if (beforeBrace && !beforeBrace.startsWith('*')) {
        explicitImports.set(beforeBrace, target);
      }
    }
  } else if (language === 'python') {
    const pyRe = /^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+([^\n#]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = pyRe.exec(content)) !== null) {
      const modSpec = m[1].replace(/^\.+/, '').replace(/\./g, '/');
      const matchedFile = matchSpecifierToImportFile(modSpec, importedFiles);
      const target: ImportedBindingTarget = matchedFile
        ? { filePath: matchedFile }
        : { packageName: m[1] };
      for (const item of m[2].replace(/[()]/g, '').split(',')) {
        const asParts = item.trim().split(/\s+as\s+/);
        const localName = (asParts[1] ?? asParts[0]).trim();
        if (localName && localName !== '*') {
          explicitImports.set(localName, target);
        }
      }
    }
  } else if (language === 'rust') {
    const rsRe = /^\s*use\s+([^;\n]+);/gm;
    let m: RegExpExecArray | null;
    while ((m = rsRe.exec(content)) !== null) {
      const raw = m[1].trim();
      const crateName = raw.split('::')[0];
      const matchedFile = matchSpecifierToImportFile(
        raw.replace(/^crate::/, '').replace(/::\{[\s\S]*$/, '').replace(/::/g, '/'),
        importedFiles
      );
      const target: ImportedBindingTarget = matchedFile
        ? { filePath: matchedFile }
        : { packageName: crateName };
      const braceMatch = raw.match(/\{([^}]+)\}/);
      if (braceMatch) {
        for (const item of braceMatch[1].split(',')) {
          const clean = item.trim().split(/\s+as\s+/);
          const localName = (clean[1] ?? clean[0]).trim();
          if (localName && localName !== '*') explicitImports.set(localName, target);
        }
      } else {
        const parts = raw.split('::');
        const leaf = parts[parts.length - 1]?.trim();
        if (leaf && leaf !== '*') explicitImports.set(leaf, target);
      }
    }
  }

  // 2. Scan imported project files' actual symbol declarations so we jump to exact declaration lines
  for (const impFile of importedFiles.slice(0, MAX_IMPORTS_SYMBOL_SCAN)) {
    const impText = safeReadTextFile(impFile);
    if (!impText) continue;
    const impLang = guessLanguageFromPath(impFile);
    const impLines = impText.split(/\r?\n/);
    const impSymbols = extractSymbolsByLanguage(impLines, impLang);
    for (const sym of impSymbols) {
      if (!importedFileSymbols.has(sym.name)) {
        importedFileSymbols.set(sym.name, {
          filePath: impFile,
          line: sym.startLine,
        });
      }
    }
  }

  return { explicitImports, importedFileSymbols };
}

function extractCallIdentifiers(snippetText: string, language: string): string[] {
  const names = new Set<string>();

  // Standard function/method calls: foo( or obj.foo(
  const callRe = /(?:\.\s*)?([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = callRe.exec(snippetText)) !== null) {
    const id = m[1];
    if (!CONTROL_AND_KEYWORD_TOKENS.has(id) && id.length >= 2) {
      names.add(id);
    }
  }

  // JSX component usage: <MyComponent
  if (language === 'typescript' || language === 'javascript') {
    const jsxRe = /<([A-Z][A-Za-z0-9_]*)\b/g;
    while ((m = jsxRe.exec(snippetText)) !== null) {
      names.add(m[1]);
    }
  }

  // Constructor calls: new Foo(
  const newRe = /\bnew\s+([A-Z][A-Za-z0-9_]*)\b/g;
  while ((m = newRe.exec(snippetText)) !== null) {
    names.add(m[1]);
  }

  return Array.from(names);
}

function resolveCallee(
  name: string,
  selfFilePath: string,
  sameFileMap: Map<string, number>,
  explicitImports: Map<string, ImportedBindingTarget>,
  importedFileSymbols: Map<string, { filePath: string; line: number }>
): XrayCalleeInfo {
  const sameLine = sameFileMap.get(name);
  if (sameLine !== undefined) {
    return {
      name,
      targetFilePath: selfFilePath,
      targetLine: sameLine,
      isExternal: false,
      origin: 'same-file',
    };
  }

  const impSymbol = importedFileSymbols.get(name);
  const impBinding = explicitImports.get(name);
  if (impBinding?.filePath) {
    return {
      name,
      targetFilePath: impBinding.filePath,
      targetLine:
        impSymbol &&
        normalizePathKey(impSymbol.filePath) === normalizePathKey(impBinding.filePath)
          ? impSymbol.line
          : 1,
      isExternal: false,
      origin: 'project-file',
    };
  }

  if (impSymbol) {
    return {
      name,
      targetFilePath: impSymbol.filePath,
      targetLine: impSymbol.line,
      isExternal: false,
      origin: 'project-file',
    };
  }

  if (impBinding?.packageName) {
    return {
      name,
      packageName: impBinding.packageName,
      isExternal: true,
      origin: 'external',
    };
  }

  return {
    name,
    isExternal: true,
    origin: 'builtin',
  };
}

function findRealCallersForSymbol(
  symbol: RawExtractedSymbol,
  selfFilePath: string,
  selfLines: string[],
  importedByFiles: string[]
): XrayReferenceLocation[] {
  const callers: XrayReferenceLocation[] = [];
  const seen = new Set<string>();
  const wordRe = new RegExp(`\\b${escapeRegExp(symbol.name)}\\b`);
  const methodCallRe = new RegExp(
    `(?:\\.|\\bthis\\.|\\bself\\.|::)${escapeRegExp(symbol.name)}\\s*\\(`
  );
  const directCallRe = new RegExp(`\\b${escapeRegExp(symbol.name)}\\s*(?:\\(|<)`);

  // 1. Same-file references (outside declaration line)
  for (let i = 0; i < selfLines.length; i += 1) {
    const lineNum = i + 1;
    if (lineNum === symbol.startLine) continue;
    const trimmed = selfLines[i].trim();
    if (!trimmed || isCommentOnlyLine(trimmed) || isImportOrUseLine(trimmed)) continue;

    const matched =
      symbol.kind === 'method' && GENERIC_METHOD_NAMES.has(symbol.name)
        ? methodCallRe.test(selfLines[i])
        : wordRe.test(selfLines[i]);

    if (matched) {
      const key = `${normalizePathKey(selfFilePath)}:${lineNum}`;
      if (!seen.has(key)) {
        seen.add(key);
        callers.push({
          filePath: selfFilePath,
          fileName: basename(selfFilePath),
          line: lineNum,
          snippet: truncateText(trimmed, 90),
        });
      }
      if (callers.length >= MAX_CALLERS_PER_SYMBOL) return callers;
    }
  }

  // 2. Real project files that explicitly import this file (zero invented callers!)
  const isGenericMethod =
    symbol.kind === 'method' && GENERIC_METHOD_NAMES.has(symbol.name);
  for (const importerPath of importedByFiles.slice(0, MAX_IMPORTED_BY_SCAN)) {
    const text = safeReadTextFile(importerPath);
    if (!text || !wordRe.test(text)) continue;

    const importerLines = text.split(/\r?\n/);
    for (let i = 0; i < importerLines.length; i += 1) {
      const trimmed = importerLines[i].trim();
      if (!trimmed || isCommentOnlyLine(trimmed) || isImportOrUseLine(trimmed)) continue;

      const matched = isGenericMethod
        ? methodCallRe.test(importerLines[i])
        : symbol.kind === 'function' || symbol.kind === 'hook' || symbol.kind === 'method'
          ? directCallRe.test(importerLines[i]) || wordRe.test(importerLines[i])
          : wordRe.test(importerLines[i]);

      if (matched) {
        const lineNum = i + 1;
        const key = `${normalizePathKey(importerPath)}:${lineNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          callers.push({
            filePath: importerPath,
            fileName: basename(importerPath),
            line: lineNum,
            snippet: truncateText(trimmed, 90),
          });
        }
        if (callers.length >= MAX_CALLERS_PER_SYMBOL) return callers;
      }
    }
  }

  return callers;
}

function extractLeadingDocComment(lines: string[], startLine: number): string | null {
  const idx = startLine - 2; // 0-based line immediately above declaration
  if (idx < 0) return null;

  const collected: string[] = [];
  let inBlock = false;
  for (let i = idx; i >= Math.max(0, idx - 12); i -= 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      if (collected.length === 0) continue;
      break;
    }

    // Decorator or attribute right above (e.g., @override, #[derive])
    if (!inBlock && (trimmed.startsWith('@') || trimmed.startsWith('#['))) {
      continue;
    }

    if (!inBlock && trimmed.endsWith('*/')) {
      inBlock = true;
      const cleaned = trimmed
        .replace(/^\/\*\*?/, '')
        .replace(/\*\/$/, '')
        .replace(/^\*\s?/, '')
        .trim();
      if (cleaned) collected.unshift(cleaned);
      if (trimmed.startsWith('/*')) {
        inBlock = false;
        break;
      }
      continue;
    }

    if (inBlock) {
      const cleaned = trimmed
        .replace(/^\/\*\*?/, '')
        .replace(/^\*\s?/, '')
        .trim();
      if (cleaned) collected.unshift(cleaned);
      if (trimmed.startsWith('/*')) {
        inBlock = false;
        break;
      }
      continue;
    }

    if (trimmed.startsWith('///') || trimmed.startsWith('//') || trimmed.startsWith('#')) {
      const cleaned = trimmed.replace(/^(?:\/\/\/?|#)\s?/, '').trim();
      if (cleaned) collected.unshift(cleaned);
      continue;
    }

    break;
  }

  if (collected.length === 0) return null;
  return truncateText(collected.join(' '), 320);
}

function classifyStepRole(trimmed: string, language: string): {
  role: XrayLineRole;
  textEn: string;
  textAr: string;
} {
  if (/^\s*return\b/.test(trimmed)) {
    const rhs = trimmed.replace(/^return\b/, '').replace(/;\s*$/, '').trim();
    return {
      role: 'return',
      textEn: rhs ? `Returns ${truncateText(rhs, 56)}` : 'Returns (void)',
      textAr: rhs ? `يُرجع ${truncateText(rhs, 52)}` : 'ينهي التنفيذ بدون قيمة',
    };
  }
  if (THROW_RE.test(trimmed)) {
    return {
      role: 'error',
      textEn: `Raises error: ${truncateText(trimmed, 56)}`,
      textAr: `يرفع خطأ: ${truncateText(trimmed, 52)}`,
    };
  }
  if (STATE_MUTATION_RE.test(trimmed)) {
    return {
      role: 'state',
      textEn: `Updates state: ${truncateText(trimmed.replace(/;\s*$/, ''), 56)}`,
      textAr: `يُحدّث State: ${truncateText(trimmed.replace(/;\s*$/, ''), 52)}`,
    };
  }
  if (NETWORK_IO_RE.test(trimmed) || STORAGE_IPC_IO_RE.test(trimmed)) {
    const isNet = NETWORK_IO_RE.test(trimmed);
    return {
      role: 'io',
      textEn: isNet
        ? `Network call: ${truncateText(trimmed.replace(/;\s*$/, ''), 52)}`
        : `File / Storage / IPC: ${truncateText(trimmed.replace(/;\s*$/, ''), 52)}`,
      textAr: isNet
        ? `طلب شبكة/API: ${truncateText(trimmed.replace(/;\s*$/, ''), 50)}`
        : `قراءة/كتابة ملف أو IPC: ${truncateText(trimmed.replace(/;\s*$/, ''), 50)}`,
    };
  }
  if (AWAIT_RE.test(trimmed)) {
    const awaited = trimmed.replace(/^.*?await\s+/, '').replace(/;\s*$/, '').trim();
    return {
      role: 'async',
      textEn: `Awaits ${truncateText(awaited || 'async operation', 52)}`,
      textAr: `ينتظر ${truncateText(awaited || 'عملية غير متزامنة', 50)}`,
    };
  }
  if (/^\s*(?:if|else\s+if|switch|match)\b/.test(trimmed)) {
    const condMatch = trimmed.match(/^(?:else\s+)?(?:if|switch|match)\s*\(?(.+?)\)?\s*\{?:?\s*$/);
    const cond = condMatch?.[1] ? truncateText(condMatch[1], 52) : truncateText(trimmed, 52);
    return {
      role: 'condition',
      textEn: `Checks branch (${cond})`,
      textAr: `يفحص الشرط (${cond})`,
    };
  }
  if (LOOP_RE.test(trimmed)) {
    return {
      role: 'loop',
      textEn: `Loops: ${truncateText(trimmed.replace(/\{\s*$/, ''), 52)}`,
      textAr: `تكرار: ${truncateText(trimmed.replace(/\{\s*$/, ''), 50)}`,
    };
  }
  if (/(?<![=!<>])=(?![=>])/.test(trimmed) && !trimmed.startsWith('<')) {
    const parts = trimmed.split(/(?<![=!<>])=(?![=>])/);
    const lhs = parts[0]?.replace(/^(?:const|let|var|final|val)\s+/, '').trim() ?? '';
    const rhs = parts.slice(1).join('=').replace(/;\s*$/, '').trim();
    return {
      role: 'assignment',
      textEn: `Sets ${truncateText(lhs, 24)} = ${truncateText(rhs, 44)}`,
      textAr: `يحسب ${truncateText(lhs, 24)} ← ${truncateText(rhs, 40)}`,
    };
  }
  const calls = extractCallIdentifiers(trimmed, language);
  if (calls.length > 0) {
    return {
      role: 'call',
      textEn: `Calls ${calls.slice(0, 3).join(', ')}`,
      textAr: `يستدعي ${calls.slice(0, 3).join('، ')}`,
    };
  }
  return {
    role: 'other',
    textEn: truncateText(trimmed, 60),
    textAr: truncateText(trimmed, 60),
  };
}

function extractExecutionSteps(
  raw: RawExtractedSymbol,
  lines: string[],
  language: string
): XrayExecutionStep[] {
  const steps: XrayExecutionStep[] = [];
  for (let lineNum = raw.startLine + 1; lineNum <= raw.endLine; lineNum += 1) {
    if (steps.length >= 30) break;
    const trimmed = (lines[lineNum - 1] ?? '').trim();
    if (
      !trimmed ||
      isCommentOnlyLine(trimmed) ||
      trimmed === '{' ||
      trimmed === '}' ||
      trimmed === '};' ||
      trimmed === '),' ||
      trimmed === ');'
    ) {
      continue;
    }
    const info = classifyStepRole(trimmed, language);
    steps.push({
      line: lineNum,
      role: info.role,
      textEn: info.textEn,
      textAr: info.textAr,
      code: truncateText(trimmed, 96),
    });
  }
  return steps;
}

function extractVariableFlows(
  raw: RawExtractedSymbol,
  lines: string[]
): XrayVariableFlow[] {
  const flows: XrayVariableFlow[] = [];
  const seen = new Set<string>();
  const returnLines = lines
    .slice(raw.startLine - 1, raw.endLine)
    .filter((l) => /\breturn\b/.test(l))
    .join('\n');

  for (let lineNum = raw.startLine + 1; lineNum <= raw.endLine; lineNum += 1) {
    if (flows.length >= 16) break;
    const line = lines[lineNum - 1] ?? '';
    const trimmed = line.trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    // 1. Explicit declarations: const/let/var/final/val/let mut
    let varName: string | null = null;
    let initExpr = '';

    const declMatch = trimmed.match(
      /^(?:const|let(?:\s+mut)?|var|final|val)\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^=]+)?\s*=\s*(.+?);?\s*$/
    );
    if (declMatch) {
      varName = declMatch[1];
      initExpr = declMatch[2];
    } else {
      // Array/object destructuring `const [a, b] = useState(...)` -> track first binding or pair
      const destrMatch = trimmed.match(
        /^(?:const|let|var)\s+(\[[^\]]+\]|\{[^}]+\})\s*=\s*(.+?);?\s*$/
      );
      if (destrMatch) {
        const innerId = destrMatch[1].match(/[A-Za-z_$][A-Za-z0-9_$]*/)?.[0];
        if (innerId) {
          varName = innerId;
          initExpr = destrMatch[2];
        }
      } else {
        // Python plain assignment `count = len(items)`
        const pyAssign = trimmed.match(
          /^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?\s*=\s*(?!=)(.+)$/
        );
        if (pyAssign && !CONTROL_AND_KEYWORD_TOKENS.has(pyAssign[1])) {
          varName = pyAssign[1];
          initExpr = pyAssign[2];
        }
      }
    }

    if (!varName || seen.has(varName)) continue;
    seen.add(varName);

    const useRe = new RegExp(`\\b${escapeRegExp(varName)}\\b`);
    const usedLines: number[] = [];
    for (let u = lineNum + 1; u <= raw.endLine; u += 1) {
      const uTrimmed = (lines[u - 1] ?? '').trim();
      if (!uTrimmed || isCommentOnlyLine(uTrimmed)) continue;
      if (useRe.test(uTrimmed)) {
        usedLines.push(u);
        if (usedLines.length >= 12) break;
      }
    }

    const returned = useRe.test(returnLines);
    flows.push({
      name: varName,
      declaredLine: lineNum,
      initExpr: truncateText(initExpr, 76),
      usedLines,
      returned,
    });
  }

  return flows;
}

function extractDecisionPaths(
  raw: RawExtractedSymbol,
  lines: string[]
): XrayDecisionPath[] {
  const paths: XrayDecisionPath[] = [];

  for (let lineNum = raw.startLine + 1; lineNum <= raw.endLine; lineNum += 1) {
    if (paths.length >= 14) break;
    const trimmed = (lines[lineNum - 1] ?? '').trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    const condMatch = trimmed.match(
      /^(?:else\s+)?(if|else if|switch|match)\s*\(?(.+?)\)?\s*\{?:?\s*$/
    );
    if (!condMatch) continue;

    const condition = truncateText(condMatch[2], 78);
    // Inspect up to 4 following lines to determine exact factual outcome
    let outcomeEn = 'Executes conditional branch';
    let outcomeAr = 'ينفّذ هذا المسار الشرطي';
    for (let k = lineNum + 1; k <= Math.min(raw.endLine, lineNum + 4); k += 1) {
      const nextTrimmed = (lines[k - 1] ?? '').trim();
      if (!nextTrimmed || isCommentOnlyLine(nextTrimmed) || nextTrimmed === '{') continue;
      if (nextTrimmed.startsWith('}')) break;

      if (/^\s*return\b/.test(nextTrimmed)) {
        const rhs = nextTrimmed.replace(/^return\b/, '').replace(/;\s*$/, '').trim();
        outcomeEn = rhs ? `Returns ${truncateText(rhs, 48)}` : 'Returns early (void)';
        outcomeAr = rhs ? `يرجع مبكراً (${truncateText(rhs, 44)})` : 'يرجع ويخرج مبكراً';
        break;
      }
      if (THROW_RE.test(nextTrimmed)) {
        outcomeEn = `Throws / raises error (${truncateText(nextTrimmed, 44)})`;
        outcomeAr = `يرفع خطأ (${truncateText(nextTrimmed, 44)})`;
        break;
      }
      if (STATE_MUTATION_RE.test(nextTrimmed)) {
        outcomeEn = `Updates state: ${truncateText(nextTrimmed, 44)}`;
        outcomeAr = `يعدّل State: ${truncateText(nextTrimmed, 44)}`;
        break;
      }
      if (NETWORK_IO_RE.test(nextTrimmed) || STORAGE_IPC_IO_RE.test(nextTrimmed)) {
        outcomeEn = `Runs I/O: ${truncateText(nextTrimmed, 44)}`;
        outcomeAr = `ينفّذ I/O: ${truncateText(nextTrimmed, 44)}`;
        break;
      }
      outcomeEn = truncateText(nextTrimmed, 56);
      outcomeAr = `ينفّذ: ${truncateText(nextTrimmed, 52)}`;
      break;
    }

    paths.push({
      line: lineNum,
      condition,
      outcomeEn,
      outcomeAr,
    });
  }

  return paths;
}

function extractSideEffects(
  raw: RawExtractedSymbol,
  lines: string[]
): XraySideEffect[] {
  const effects: XraySideEffect[] = [];

  for (let lineNum = raw.startLine + 1; lineNum <= raw.endLine; lineNum += 1) {
    if (effects.length >= 16) break;
    const trimmed = (lines[lineNum - 1] ?? '').trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    if (STATE_MUTATION_RE.test(trimmed)) {
      const targetMatch =
        trimmed.match(/\b(setState|dispatch|emit|notifyListeners|set[A-Z][A-Za-z0-9_]*)\b/) ??
        trimmed.match(/\b((?:this|self)\.[A-Za-z0-9_]+)\s*=/);
      const target = targetMatch?.[1] ?? 'state';
      effects.push({
        line: lineNum,
        kind: 'state',
        target,
        detailEn: truncateText(trimmed.replace(/;\s*$/, ''), 68),
        detailAr: `تعديل State عبر ${target}`,
      });
      continue;
    }

    if (NETWORK_IO_RE.test(trimmed)) {
      const netMatch = trimmed.match(
        /\b(fetch|axios(?:\.[a-z]+)?|http\.[a-z]+|dio\.[a-z]+|WebSocket|requests\.[a-z]+)\b/i
      );
      const target = netMatch?.[1] ?? 'network';
      effects.push({
        line: lineNum,
        kind: 'network',
        target,
        detailEn: truncateText(trimmed.replace(/;\s*$/, ''), 68),
        detailAr: `اتصال شبكة/API عبر ${target}`,
      });
      continue;
    }

    if (STORAGE_IPC_IO_RE.test(trimmed)) {
      const ioMatch = trimmed.match(
        /(window\.showcode\.[A-Za-z0-9_]+|\b(?:readFile|readFileSync|writeFile|writeFileSync|ipcRenderer|ipcMain|localStorage|sessionStorage|SharedPreferences)\b)/i
      );
      const target = ioMatch?.[1] ?? 'storage/ipc';
      effects.push({
        line: lineNum,
        kind: 'storage-ipc',
        target,
        detailEn: truncateText(trimmed.replace(/;\s*$/, ''), 68),
        detailAr: `وصول لملفات/تخزين/IPC (${target})`,
      });
      continue;
    }

    if (THROW_RE.test(trimmed)) {
      effects.push({
        line: lineNum,
        kind: 'error',
        target: 'throw/raise',
        detailEn: truncateText(trimmed.replace(/;\s*$/, ''), 68),
        detailAr: `إطلاق استثناء: ${truncateText(trimmed, 56)}`,
      });
      continue;
    }

    if (LOGGING_RE.test(trimmed)) {
      const logMatch = trimmed.match(
        /\b(console\.[a-z]+|debugPrint|print|println!|eprintln!)\b/
      );
      const target = logMatch?.[1] ?? 'log';
      effects.push({
        line: lineNum,
        kind: 'log',
        target,
        detailEn: truncateText(trimmed.replace(/;\s*$/, ''), 68),
        detailAr: `طباعة سجل عبر ${target}`,
      });
    }
  }

  return effects;
}

function buildSymbolAnalysis(
  raw: RawExtractedSymbol,
  lines: string[],
  language: string,
  selfFilePath: string,
  sameFileMap: Map<string, number>,
  explicitImports: Map<string, ImportedBindingTarget>,
  importedFileSymbols: Map<string, { filePath: string; line: number }>,
  importedByFiles: string[]
): XraySymbolInfo {
  const id = `${raw.kind}:${raw.name}:${raw.startLine}`;
  const bodyLines = lines.slice(raw.startLine - 1, raw.endLine);
  const bodyText = bodyLines.join('\n');

  let branches = 0;
  let loops = 0;
  let awaits = 0;
  let returns = 0;
  const returnExpressions: string[] = [];

  for (let idx = 0; idx < bodyLines.length; idx += 1) {
    const trimmed = bodyLines[idx].trim();
    if (!trimmed || isCommentOnlyLine(trimmed)) continue;

    if (BRANCH_RE.test(trimmed)) branches += 1;
    if (LOOP_RE.test(trimmed)) loops += 1;
    if (AWAIT_RE.test(trimmed)) awaits += 1;

    const retMatch = trimmed.match(/^\s*return\b(?:\s+([\s\S]+?))?;?\s*$/);
    if (retMatch) {
      returns += 1;
      const expr = (retMatch[1] ?? '').replace(/;$/, '').trim();
      if (expr && returnExpressions.length < 4 && !returnExpressions.includes(expr)) {
        returnExpressions.push(truncateText(expr, 72));
      }
    }
  }

  // Arrow expression without `return` keyword
  if (returns === 0 && raw.startLine === raw.endLine && lines[raw.startLine - 1]?.includes('=>')) {
    const rhs = lines[raw.startLine - 1].split('=>').slice(1).join('=>').replace(/;\s*$/, '').trim();
    if (rhs && !rhs.startsWith('{')) {
      returns = 1;
      returnExpressions.push(truncateText(rhs, 72));
    }
  }

  const rawCallIds = extractCallIdentifiers(bodyText, language).filter((c) => c !== raw.name);
  const callees = rawCallIds
    .slice(0, 20)
    .map((c) =>
      resolveCallee(c, selfFilePath, sameFileMap, explicitImports, importedFileSymbols)
    );

  const hasStateMutation = STATE_MUTATION_RE.test(bodyText);
  const hasNetworkIo = NETWORK_IO_RE.test(bodyText);
  const hasStorageIo = STORAGE_IPC_IO_RE.test(bodyText);
  const hasLogging = LOGGING_RE.test(bodyText);
  const hasThrows = THROW_RE.test(bodyText);
  const hasTryCatch = TRY_CATCH_RE.test(bodyText);

  const doesListEn: string[] = [];
  const doesListAr: string[] = [];
  const doesNotListEn: string[] = [];
  const doesNotListAr: string[] = [];

  if (raw.params.length > 0) {
    const names = raw.params.map((p) => p.name).join(', ');
    doesListEn.push(`Receives inputs (${names})`);
    doesListAr.push(`يستقبل المدخلات (${names})`);
  } else {
    doesListEn.push('Takes no parameters');
    doesListAr.push('لا يستقبل أي معاملات (Parameters)');
  }

  if (raw.kind === 'component') {
    doesListEn.push('Builds / renders UI elements');
    doesListAr.push('يبني ويعرض واجهة مستخدم (UI / Widget)');
  }

  if (hasStateMutation) {
    doesListEn.push('Updates component or local state');
    doesListAr.push('يعدّل حالة داخلية أو State');
  } else {
    doesNotListEn.push('Does not mutate UI/React/Flutter state directly');
    doesNotListAr.push('لا يعدّل State أو حالة واجهة مباشرة');
  }

  if (hasNetworkIo) {
    doesListEn.push('Performs HTTP / network calls');
    doesListAr.push('ينفّذ طلبات شبكة أو API');
  } else {
    doesNotListEn.push('Does not call external HTTP/network endpoints');
    doesNotListAr.push('لا ينفّذ طلبات شبكة أو API خارجية');
  }

  if (hasStorageIo) {
    doesListEn.push('Reads/writes disk files, storage, or IPC');
    doesListAr.push('يتعامل مع ملفات أو تخزين أو IPC');
  }

  if (raw.isAsync || awaits > 0) {
    doesListEn.push(`Runs asynchronously (${awaits} await point${awaits === 1 ? '' : 's'})`);
    doesListAr.push(`يعمل بشكل غير متزامن (${awaits} نقطة await)`);
  }

  if (branches > 0 || loops > 0) {
    doesListEn.push(`Flow: ${branches} branch(es), ${loops} loop/iteration(s)`);
    doesListAr.push(`مسار التنفيذ: ${branches} شرط و ${loops} حلقة تكرار`);
  }

  if (hasThrows) {
    doesListEn.push('Can throw / raise an explicit error');
    doesListAr.push('قد يطلق خطأ صريح (throw/raise)');
  } else if (hasTryCatch) {
    doesListEn.push('Handles errors locally via try/catch');
    doesListAr.push('يعالج الأخطاء داخلياً بـ try/catch');
  }

  if (returns > 0) {
    doesListEn.push(`Returns a value (${returns} return point${returns === 1 ? '' : 's'})`);
    doesListAr.push(`يُرجع قيمة (${returns} نقطة return)`);
  } else if (raw.kind === 'function' || raw.kind === 'method' || raw.kind === 'hook') {
    doesNotListEn.push('Has no explicit return statement (void / side-effect)');
    doesNotListAr.push('لا يحتوي على return صريح (ينفّذ إجراء فقط)');
  }

  if (hasLogging) {
    doesListEn.push('Writes diagnostic logs / console output');
    doesListAr.push('يطبع سجل متابعة أو console');
  }

  const internalTargetsCount = callees.filter((c) => !c.isExternal).length;
  const callers = findRealCallersForSymbol(raw, selfFilePath, lines, importedByFiles);
  const docComment = extractLeadingDocComment(lines, raw.startLine);
  const executionSteps = extractExecutionSteps(raw, lines, language);
  const variables = extractVariableFlows(raw, lines);
  const decisionPaths = extractDecisionPaths(raw, lines);
  const sideEffects = extractSideEffects(raw, lines);

  // Build concise inline hints & block summaries strictly from parsed traits
  const tagsEn: string[] = [];
  const tagsAr: string[] = [];
  if (raw.isAsync || awaits > 0) {
    tagsEn.push('async');
    tagsAr.push('غير متزامن');
  }
  if (hasNetworkIo) {
    tagsEn.push('API');
    tagsAr.push('شبكة');
  }
  if (hasStateMutation) {
    tagsEn.push('state');
    tagsAr.push('تحديث State');
  }
  if (returns > 0 && returnExpressions[0]) {
    tagsEn.push(`returns ${truncateText(returnExpressions[0], 22)}`);
    tagsAr.push(`يُرجع ${truncateText(returnExpressions[0], 20)}`);
  } else if (branches > 0) {
    tagsEn.push(`${branches} branches`);
    tagsAr.push(`${branches} شروط`);
  }

  const hintEn = truncateText(
    `${raw.kind}${tagsEn.length ? `: ${tagsEn.join(', ')}` : ''} (${callers.length} callers)`,
    56
  );
  const kindArMap: Record<XraySymbolKind, string> = {
    function: 'دالة',
    method: 'ميثود',
    class: 'كلاس',
    component: 'مكوّن UI',
    hook: 'Hook',
    struct: 'Struct',
    trait: 'Trait',
    enum: 'Enum',
    impl: 'تنفيذ Impl',
    interface: 'Interface',
    type: 'Type',
    const: 'ثابت',
  };
  const hintAr = truncateText(
    `${kindArMap[raw.kind]}${tagsAr.length ? `: ${tagsAr.join(' • ')}` : ''} (${callers.length} مستدعي)`,
    56
  );

  const summaryEn = `${raw.isExported ? 'Exported ' : ''}${raw.isAsync ? 'async ' : ''}${raw.kind} \`${raw.name}\` (${bodyLines.length} lines): calls ${callees.length} symbol(s) (${internalTargetsCount} internal) and has ${callers.length} detected caller(s).`;
  const summaryAr = `${kindArMap[raw.kind]} \`${raw.name}\`${raw.isExported ? ' (مُصدَّرة)' : ''}${raw.isAsync ? ' غير متزامنة' : ''} (${bodyLines.length} سطر): تستدعي ${callees.length} عنصر (${internalTargetsCount} داخلي في المشروع) ولها ${callers.length} موضع استدعاء مكتشف.`;

  return {
    id,
    name: raw.name,
    kind: raw.kind,
    signature: raw.signature,
    startLine: raw.startLine,
    endLine: raw.endLine,
    isAsync: raw.isAsync,
    isExported: raw.isExported,
    params: raw.params,
    returnType: raw.returnType,
    returnExpressions,
    docComment,
    hintEn,
    hintAr,
    summaryEn,
    summaryAr,
    doesListEn,
    doesListAr,
    doesNotListEn,
    doesNotListAr,
    callers,
    callees,
    executionSteps,
    variables,
    decisionPaths,
    sideEffects,
    metrics: {
      lines: bodyLines.length,
      branches,
      loops,
      awaits,
      returns,
    },
  };
}

function findContainingSymbol(
  lineNumber: number,
  symbols: XraySymbolInfo[]
): XraySymbolInfo | null {
  let best: XraySymbolInfo | null = null;
  let bestSpan = Infinity;

  for (const sym of symbols) {
    if (lineNumber >= sym.startLine && lineNumber <= sym.endLine) {
      const span = sym.endLine - sym.startLine;
      if (span <= bestSpan) {
        best = sym;
        bestSpan = span;
      }
    }
  }
  return best;
}

function analyzeSingleLine(
  lineNum: number,
  rawLine: string,
  language: string,
  containingSymbol: XraySymbolInfo | null,
  selfFilePath: string,
  sameFileMap: Map<string, number>,
  explicitImports: Map<string, ImportedBindingTarget>,
  importedFileSymbols: Map<string, { filePath: string; line: number }>
): XrayLineInsight | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  const calls = extractCallIdentifiers(trimmed, language).map((c) =>
    resolveCallee(c, selfFilePath, sameFileMap, explicitImports, importedFileSymbols)
  );

  let role: XrayLineRole = 'other';
  let valueExpr: string | null = null;
  let hintEn = '';
  let hintAr = '';
  let summaryEn = '';
  let summaryAr = '';
  let doesNotEn: string | null = null;
  let doesNotAr: string | null = null;

  if (isCommentOnlyLine(trimmed)) {
    role = 'comment';
    hintEn = 'Comment';
    hintAr = 'تعليق توضيحي';
    summaryEn = 'Documentation or code comment — ignored at runtime.';
    summaryAr = 'تعليق نصي في الكود — لا ينفّذ أي أمر برمجي وقت التشغيل.';
    doesNotEn = 'Does not execute or alter data';
    doesNotAr = 'لا ينفّذ كود ولا يغيّر أي قيمة';
  } else if (isImportOrUseLine(trimmed)) {
    role = 'import';
    hintEn = 'Imports module dependencies';
    hintAr = 'يستورد اعتماديات أو ملفات';
    summaryEn = `Loads external or project symbols via: ${truncateText(trimmed, 80)}`;
    summaryAr = `يستورد دوال أو وحدات للعمل عليها في هذا الملف: ${truncateText(trimmed, 80)}`;
    doesNotEn = 'Only binds references; executes no business logic here';
    doesNotAr = 'يربط المرجع فقط ولا ينفّذ منطق العملية هنا';
  } else if (containingSymbol && containingSymbol.startLine === lineNum) {
    role = 'declaration';
    hintEn = containingSymbol.hintEn;
    hintAr = containingSymbol.hintAr;
    summaryEn = containingSymbol.summaryEn;
    summaryAr = containingSymbol.summaryAr;
  } else if (/^\s*return\b/.test(trimmed)) {
    role = 'return';
    const rhs = trimmed.replace(/^return\b/, '').replace(/;\s*$/, '').trim();
    valueExpr = rhs || 'void';
    hintEn = rhs ? `Returns ${truncateText(rhs, 36)}` : 'Returns (void)';
    hintAr = rhs ? `يُرجع: ${truncateText(rhs, 36)}` : 'إنهاء الدالة بدون قيمة';
    summaryEn = rhs
      ? `Exits the current function and returns \`${truncateText(rhs, 90)}\` to the caller.`
      : 'Exits the current function immediately without returning a value.';
    summaryAr = rhs
      ? `ينهي تنفيذ الدالة الحالية ويُرجع القيمة \`${truncateText(rhs, 90)}\` إلى الجهة المستدعية.`
      : 'ينهي تنفيذ الدالة الحالية فوراً بدون إرجاع قيمة.';
    doesNotEn = 'Lines below inside this branch will not execute';
    doesNotAr = 'لن ينفّذ أي سطر بعده داخل نفس المسار';
  } else if (THROW_RE.test(trimmed)) {
    role = 'error';
    valueExpr = truncateText(trimmed, 80);
    hintEn = 'Throws / raises error';
    hintAr = 'يرفع خطأ ويدخل مسار الاستثناء';
    summaryEn = `Halts normal flow by raising an error: ${truncateText(trimmed, 85)}`;
    summaryAr = `يوقف المسار الطبيعي ويرفع استثناء أو خطأ: ${truncateText(trimmed, 85)}`;
  } else if (STATE_MUTATION_RE.test(trimmed)) {
    role = 'state';
    const eqMatch = trimmed.match(/=\s*([^;]+)/);
    const argMatch = trimmed.match(/\((.+)\)\s*;?\s*$/);
    valueExpr = eqMatch?.[1]
      ? truncateText(eqMatch[1], 80)
      : argMatch?.[1]
        ? truncateText(argMatch[1], 80)
        : null;
    hintEn = valueExpr ? `Updates state -> ${truncateText(valueExpr, 30)}` : 'Mutates state';
    hintAr = valueExpr ? `يعدّل State ← ${truncateText(valueExpr, 28)}` : 'يعدّل حالة (State)';
    summaryEn = valueExpr
      ? `Mutates component/instance state with \`${truncateText(valueExpr, 90)}\`, triggering reactive updates where observed.`
      : `Updates component or instance state on this line.`;
    summaryAr = valueExpr
      ? `يُحدّث الحالة الداخلية (State) بالقيمة \`${truncateText(valueExpr, 90)}\` مما قد يعيد تحديث الواجهة.`
      : `يُجري تعديلاً مباشراً على الحالة الداخلية (State) في هذا السطر.`;
  } else if (NETWORK_IO_RE.test(trimmed) || STORAGE_IPC_IO_RE.test(trimmed)) {
    role = 'io';
    valueExpr = truncateText(trimmed.replace(/;\s*$/, ''), 85);
    const isNet = NETWORK_IO_RE.test(trimmed);
    hintEn = isNet ? 'Network / API I/O' : 'File / Storage / IPC I/O';
    hintAr = isNet ? 'طلب شبكة / API' : 'قراءة أو كتابة ملف / تخزين / IPC';
    summaryEn = isNet
      ? `Performs an external network/API operation via ${calls[0]?.name ?? 'HTTP client'}.`
      : `Performs local disk, browser storage, or Electron IPC operation.`;
    summaryAr = isNet
      ? `ينفّذ عملية اتصال خارجية عبر الشبكة/API باستخدام ${calls[0]?.name ?? 'HTTP'}.`
      : `ينفّذ قراءة أو كتابة على الملفات أو التخزين أو قناة Electron IPC.`;
  } else if (AWAIT_RE.test(trimmed)) {
    role = 'async';
    const awaited = trimmed.replace(/^.*?await\s+/, '').replace(/;\s*$/, '').trim();
    valueExpr = awaited ? truncateText(awaited, 85) : null;
    hintEn = `Awaits ${truncateText(awaited || 'async op', 36)}`;
    hintAr = `ينتظر نتيجة غير متزامنة: ${truncateText(awaited || 'async', 30)}`;
    summaryEn = `Pauses the current async function until \`${truncateText(awaited, 90)}\` settles.`;
    summaryAr = `يوقف الدالة مؤقتاً لحين اكتمال العملية غير المتزامنة \`${truncateText(awaited, 90)}\`.`;
  } else if (/^\s*(?:if|else\s+if|switch|match)\b/.test(trimmed)) {
    role = 'condition';
    const condMatch = trimmed.match(/^(?:else\s+)?(?:if|switch|match)\s*\(?(.+?)\)?\s*\{?:?\s*$/);
    valueExpr = condMatch?.[1] ? truncateText(condMatch[1], 80) : null;
    hintEn = valueExpr ? `Checks: ${truncateText(valueExpr, 38)}` : 'Conditional branch';
    hintAr = valueExpr ? `يفحص شرط: ${truncateText(valueExpr, 36)}` : 'تفرّع شرطي';
    summaryEn = valueExpr
      ? `Branches execution depending on whether \`${valueExpr}\` holds.`
      : 'Evaluates a conditional branch.';
    summaryAr = valueExpr
      ? `يفحص تحقق الشرط \`${valueExpr}\` لتحديد مسار التنفيذ.`
      : 'يتحقق من شرط لتحديد المسار التالي.';
    doesNotEn = 'Only evaluates the condition; does not loop';
    doesNotAr = 'يفحص الشرط فقط دون تكرار';
  } else if (LOOP_RE.test(trimmed)) {
    role = 'loop';
    valueExpr = truncateText(trimmed.replace(/\{\s*$/, ''), 80);
    hintEn = 'Iterates / loops over items';
    hintAr = 'حلقة تكرار على عناصر';
    summaryEn = `Iterates over a collection or range: ${truncateText(trimmed, 85)}`;
    summaryAr = `ينفّذ تكراراً أو تحويلاً على مجموعة عناصر: ${truncateText(trimmed, 85)}`;
  } else if (/^\s*(?:try|catch|except|finally)\b/.test(trimmed)) {
    role = 'error';
    hintEn = 'Error handling block';
    hintAr = 'كتلة حماية/التقاط الأخطاء';
    summaryEn = 'Guards or catches runtime exceptions in this block.';
    summaryAr = 'يحمي هذا الجزء أو يلتقط الأخطاء المحتملة أثناء التشغيل.';
  } else if (/^\s*export\b/.test(trimmed)) {
    role = 'export';
    hintEn = 'Exports symbol';
    hintAr = 'يُصدّر عنصر لباقي الملفات';
    summaryEn = `Makes declaration(s) available to other modules: ${truncateText(trimmed, 80)}`;
    summaryAr = `يتيح هذه العناصر للاستيراد من ملفات المشروع الأخرى.`;
  } else if (
    /(?<![=!<>])=(?![=>])/.test(trimmed) &&
    !trimmed.startsWith('<')
  ) {
    role = 'assignment';
    const eqParts = trimmed.split(/(?<![=!<>])=(?![=>])/);
    const lhs = eqParts[0]?.replace(/^(?:const|let|var|final|val)\s+/, '').trim();
    const rhs = eqParts.slice(1).join('=').replace(/;\s*$/, '').trim();
    valueExpr = rhs ? truncateText(rhs, 85) : null;
    hintEn = lhs && rhs ? `${truncateText(lhs, 18)} = ${truncateText(rhs, 28)}` : 'Assigns value';
    hintAr = lhs && rhs ? `يضبط ${truncateText(lhs, 18)} ← ${truncateText(rhs, 26)}` : 'إسناد قيمة';
    summaryEn = `Computes \`${truncateText(rhs || 'value', 85)}\` and stores it in \`${truncateText(lhs || 'variable', 40)}\`.`;
    summaryAr = `يحسب القيمة \`${truncateText(rhs || '...', 85)}\` ويخزّنها في \`${truncateText(lhs || 'المتغير', 40)}\`.`;
  } else if (calls.length > 0) {
    role = 'call';
    const callNames = calls.slice(0, 3).map((c) => c.name).join(', ');
    valueExpr = truncateText(trimmed.replace(/;\s*$/, ''), 80);
    hintEn = `Calls ${callNames}`;
    hintAr = `يستدعي: ${callNames}`;
    summaryEn = `Invokes ${callNames}${containingSymbol ? ` inside \`${containingSymbol.name}\`` : ''}.`;
    summaryAr = `يستدعي ${callNames}${containingSymbol ? ` داخل \`${containingSymbol.name}\`` : ''}.`;
  } else {
    role = 'other';
    hintEn = truncateText(trimmed, 42);
    hintAr = truncateText(trimmed, 42);
    summaryEn = `Structural or expression line: ${truncateText(trimmed, 85)}`;
    summaryAr = `سطر هيكلي أو تعبير برمجي: ${truncateText(trimmed, 85)}`;
  }

  return {
    line: lineNum,
    code: trimmed,
    role,
    symbolId: containingSymbol?.id ?? null,
    hintEn,
    hintAr,
    summaryEn,
    summaryAr,
    valueExpr,
    calls: calls.slice(0, 8),
    doesNotEn,
    doesNotAr,
  };
}

export function inspectFileXray(
  workspacePath: string | null,
  filePath: string,
  content: string
): FileXrayAnalysis {
  const safeContent = content ?? '';
  const lines = safeContent.split(/\r?\n/);
  const language = guessLanguageFromPath(filePath);
  const workspaceAnalysis = getCachedWorkspaceAnalysis(workspacePath);
  const fileNode = findMatchingNode(workspaceAnalysis, filePath);

  const importedFiles = fileNode?.imports ?? [];
  const importedByFiles = fileNode?.importedBy ?? [];
  const externalPackages = fileNode?.externalImports ?? [];

  const rawSymbols = extractSymbolsByLanguage(lines, language);
  const sameFileMap = new Map<string, number>();
  for (const sym of rawSymbols) {
    if (!sameFileMap.has(sym.name)) {
      sameFileMap.set(sym.name, sym.startLine);
    }
  }

  const { explicitImports, importedFileSymbols } = buildImportSymbolIndex(
    safeContent,
    language,
    importedFiles
  );

  const symbols: XraySymbolInfo[] = rawSymbols.map((raw) =>
    buildSymbolAnalysis(
      raw,
      lines,
      language,
      filePath,
      sameFileMap,
      explicitImports,
      importedFileSymbols,
      importedByFiles
    )
  );

  const lineInsights: Record<number, XrayLineInsight> = {};
  const maxLinesToAnalyze = Math.min(lines.length, MAX_LINE_INSIGHTS);
  for (let i = 0; i < maxLinesToAnalyze; i += 1) {
    const lineNum = i + 1;
    const containing = findContainingSymbol(lineNum, symbols);
    const insight = analyzeSingleLine(
      lineNum,
      lines[i],
      language,
      containing,
      filePath,
      sameFileMap,
      explicitImports,
      importedFileSymbols
    );
    if (insight) {
      lineInsights[lineNum] = insight;
    }
  }

  return {
    filePath,
    fileName: basename(filePath),
    language,
    totalLines: lines.length,
    symbols,
    lines: lineInsights,
    fileImports: importedFiles.map((fp) => ({ filePath: fp, fileName: basename(fp) })),
    fileImportedBy: importedByFiles.map((fp) => ({ filePath: fp, fileName: basename(fp) })),
    externalPackages,
    generatedAt: Date.now(),
  };
}
