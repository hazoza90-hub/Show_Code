import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { extname, join, posix, relative, resolve } from 'node:path';
import type { ProjectAnalysis, ProjectFileNode } from '../../shared/types/ipc.ts';
import {
  BINARY_EXTS,
  BUILD_ARTIFACT_DIRS,
  guessLanguageFromPath,
  IGNORED_DIRS,
  isBuildArtifactPath,
  isUnsafeWorkspaceRoot,
  safeReadTextFile,
} from './fileSnapshotCache.ts';
import { createGitignoreMatcher } from './gitignoreMatcher.ts';

export interface AnalyzeWorkspaceOptions {
  respectGitignore?: boolean;
  signal?: AbortSignal;
  contentOutMap?: Map<string, string>;
}

const ASYNC_YIELD_BUDGET_MS = 12;

function yieldToEventLoop(): Promise<void> {
  return new Promise((r) => setImmediate(r));
}

interface PathAliasRule {
  prefix: string;
  targets: string[];
}

const RESOLVE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.dart',
  '.py',
  '.rs',
  '.go',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.java',
  '.kt',
  '.php',
  '.rb',
  '.h',
  '.hpp',
  '.json',
];

const JVM_SOURCE_ROOTS = [
  'src/main/java',
  'src/main/kotlin',
  'android/app/src/main/kotlin',
  'android/app/src/main/java',
  'src',
  '',
];

function stripJsonComments(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function loadProjectAliasRules(workspacePath: string): {
  rules: PathAliasRule[];
  goModulePrefix: string | null;
} {
  const rules: PathAliasRule[] = [];
  let goModulePrefix: string | null = null;

  for (const cfgName of ['tsconfig.json', 'jsconfig.json']) {
    const cfgPath = join(workspacePath, cfgName);
    if (!existsSync(cfgPath)) continue;
    try {
      const parsed = JSON.parse(stripJsonComments(readFileSync(cfgPath, 'utf-8'))) as {
        compilerOptions?: {
          baseUrl?: string;
          paths?: Record<string, string[]>;
        };
      };
      const baseUrl = (parsed.compilerOptions?.baseUrl ?? '.')
        .replace(/\\/g, '/')
        .replace(/^\.\/?/, '')
        .replace(/\/$/, '');
      const pathsMap = parsed.compilerOptions?.paths ?? {};
      for (const [pattern, rawTargets] of Object.entries(pathsMap)) {
        if (!Array.isArray(rawTargets) || rawTargets.length === 0) continue;
        const prefix = pattern.endsWith('/*')
          ? pattern.slice(0, -1)
          : pattern.replace(/\*$/, '');
        const targets = rawTargets.map((t) => {
          const clean = t
            .replace(/\\/g, '/')
            .replace(/\*$/, '')
            .replace(/^\.\/?/, '');
          return baseUrl ? posix.join(baseUrl, clean) : clean;
        });
        if (prefix) {
          rules.push({ prefix, targets });
        }
      }
      break;
    } catch {
      // Ignore malformed tsconfig/jsconfig
    }
  }

  // Fallback for common Next.js / Vite "@/..." alias when no tsconfig alias exists
  if (!rules.some((r) => r.prefix === '@/')) {
    rules.push({ prefix: '@/', targets: ['src/', ''] });
  }

  // Flutter / Dart pubspec.yaml: map package:<app_name>/ -> lib/
  const pubspecPath = join(workspacePath, 'pubspec.yaml');
  if (existsSync(pubspecPath)) {
    try {
      const pubspecText = readFileSync(pubspecPath, 'utf-8');
      const nameMatch = pubspecText.match(/^\s*name\s*:\s*['"]?([A-Za-z0-9_.-]+)['"]?/m);
      if (nameMatch?.[1]) {
        rules.push({
          prefix: `package:${nameMatch[1]}/`,
          targets: ['lib/'],
        });
      }
    } catch {
      // Ignore unreadable pubspec.yaml
    }
  }

  // Go go.mod: map <module>/ -> workspace root
  const goModPath = join(workspacePath, 'go.mod');
  if (existsSync(goModPath)) {
    try {
      const goModText = readFileSync(goModPath, 'utf-8');
      const modMatch = goModText.match(/^\s*module\s+(\S+)/m);
      if (modMatch?.[1]) {
        goModulePrefix = `${modMatch[1].replace(/\/$/, '')}/`;
        rules.push({
          prefix: goModulePrefix,
          targets: [''],
        });
      }
    } catch {
      // Ignore unreadable go.mod
    }
  }

  return { rules, goModulePrefix };
}

/**
 * Extracts raw static import/require/include specifiers across all supported languages
 * without inventing or guessing runtime dynamic paths.
 */
export function extractImportSpecifiers(code: string, language: string): string[] {
  const specs = new Set<string>();
  if (!code) return [];

  if (
    language === 'typescript' ||
    language === 'javascript' ||
    language === 'plaintext'
  ) {
    const esmRe =
      /(?:^|[\s;])(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"\n]+)['"]/gm;
    let m: RegExpExecArray | null;
    while ((m = esmRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }

    const callRe = /\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
    while ((m = callRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'dart') {
    const dartRe = /^\s*(?:import|export|part)\s+(?:of\s+)?['"]([^'"\n]+)['"]/gm;
    let m: RegExpExecArray | null;
    while ((m = dartRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'css' || language === 'scss' || language === 'less') {
    const cssRe = /@(?:import|use|forward)\s+(?:url\()?\s*['"]([^'"\n]+)['"]\s*\)?/g;
    let m: RegExpExecArray | null;
    while ((m = cssRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'python') {
    const pyFromRe = /^[ \t]*from[ \t]+(\.+[A-Za-z0-9_.]*|[A-Za-z0-9_.]+)[ \t]+import\b/gm;
    const pyImportRe = /^[ \t]*import[ \t]+([A-Za-z0-9_., \t]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = pyFromRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    while ((m = pyImportRe.exec(code)) !== null) {
      if (m[1]) {
        for (const part of m[1].split(',')) {
          const pkg = part.trim().split(/\s+as\s+/)[0]?.trim();
          if (pkg) specs.add(pkg);
        }
      }
    }
    return Array.from(specs);
  }

  if (language === 'go') {
    const singleRe = /^\s*import\s+(?:[A-Za-z0-9_.]+\s+)?"([^"\n]+)"/gm;
    let m: RegExpExecArray | null;
    while ((m = singleRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    const blockRe = /\bimport\s*\(([\s\S]*?)\)/g;
    while ((m = blockRe.exec(code)) !== null) {
      const inner = m[1];
      const lineRe = /^\s*(?:[A-Za-z0-9_.]+\s+)?"([^"\n]+)"/gm;
      let innerMatch: RegExpExecArray | null;
      while ((innerMatch = lineRe.exec(inner)) !== null) {
        if (innerMatch[1]) specs.add(innerMatch[1].trim());
      }
    }
    return Array.from(specs);
  }

  if (language === 'rust') {
    const modRe = /^\s*(?:pub\s+)?mod\s+([A-Za-z0-9_]+)\s*;/gm;
    let m: RegExpExecArray | null;
    while ((m = modRe.exec(code)) !== null) {
      if (m[1]) specs.add(`./${m[1]}`);
    }
    const useRe = /^\s*(?:pub\s+)?use\s+(crate::[A-Za-z0-9_:]+)/gm;
    while ((m = useRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'c' || language === 'cpp') {
    const incRe = /^\s*#include\s+"([^"\n]+)"/gm;
    let m: RegExpExecArray | null;
    while ((m = incRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'java' || language === 'kotlin') {
    const jvmRe = /^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)\s*;?/gm;
    let m: RegExpExecArray | null;
    while ((m = jvmRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'php') {
    const phpRe =
      /\b(?:require|require_once|include|include_once)\s*(?:\(\s*)?['"]([^'"\n]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = phpRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  if (language === 'ruby') {
    const rbRe = /^\s*require_relative\s*\(?\s*['"]([^'"\n]+)['"]/gm;
    let m: RegExpExecArray | null;
    while ((m = rbRe.exec(code)) !== null) {
      if (m[1]) specs.add(m[1].trim());
    }
    return Array.from(specs);
  }

  return [];
}

function tryResolveCandidate(
  relBase: string,
  relToNodeId: Map<string, string>,
  language?: string
): string | null {
  const clean = posix.normalize(relBase).replace(/^\.\/?/, '');
  if (!clean) return null;

  const exact = relToNodeId.get(clean.toLowerCase());
  if (exact) return exact;

  // ESM TypeScript allows importing "./foo.js" that maps to "./foo.ts" / "./foo.tsx" on disk
  if (
    (language === 'typescript' || language === 'javascript') &&
    /\.(?:js|jsx|mjs|cjs)$/i.test(clean)
  ) {
    const stripped = clean.replace(/\.(?:js|jsx|mjs|cjs)$/i, '');
    for (const tsExt of ['.ts', '.tsx', '.mts', '.cts']) {
      const hit = relToNodeId.get(`${stripped}${tsExt}`.toLowerCase());
      if (hit) return hit;
    }
  }

  // Sass/SCSS partial fallback ("vars" -> "_vars.scss" / "dir/_vars.scss")
  if (language === 'scss' || language === 'css' || language === 'less') {
    const dir = posix.dirname(clean);
    const base = posix.basename(clean);
    const partialBase = dir === '.' ? `_${base}` : `${dir}/_${base}`;
    for (const ext of ['.scss', '.sass', '.css']) {
      const hit = relToNodeId.get(`${partialBase}${ext}`.toLowerCase());
      if (hit) return hit;
    }
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    const withExt = relToNodeId.get(`${clean}${ext}`.toLowerCase());
    if (withExt) return withExt;
  }
  for (const ext of RESOLVE_EXTENSIONS) {
    const asIndex = relToNodeId.get(`${clean}/index${ext}`.toLowerCase());
    if (asIndex) return asIndex;
  }

  if (language === 'python') {
    const pyInit = relToNodeId.get(`${clean}/__init__.py`.toLowerCase());
    if (pyInit) return pyInit;
  }
  if (language === 'rust') {
    const rsMod = relToNodeId.get(`${clean}/mod.rs`.toLowerCase());
    if (rsMod) return rsMod;
  }
  return null;
}

function resolveImportTarget(
  specifier: string,
  fromRelPosix: string,
  language: string,
  aliasRules: PathAliasRule[],
  goModulePrefix: string | null,
  dirToGoFile: Map<string, string>,
  relToNodeId: Map<string, string>
): string | null {
  const fromDir = posix.dirname(fromRelPosix);

  if (specifier.startsWith('.')) {
    if (language === 'python') {
      const dotsMatch = specifier.match(/^(\.+)(.*)$/);
      if (dotsMatch) {
        const upLevels = dotsMatch[1].length - 1;
        let base = fromDir;
        for (let i = 0; i < upLevels; i += 1) {
          base = posix.dirname(base);
        }
        const rest = dotsMatch[2].replace(/\./g, '/');
        const joined = base === '.' ? rest : rest ? posix.join(base, rest) : base;
        return tryResolveCandidate(joined, relToNodeId, language);
      }
    }
    const joined = fromDir === '.' ? specifier : posix.join(fromDir, specifier);
    return tryResolveCandidate(joined, relToNodeId, language);
  }

  // Local C/C++ quotes ("header.h") can also be relative without leading "./"
  if (language === 'c' || language === 'cpp') {
    const relJoined = fromDir === '.' ? specifier : posix.join(fromDir, specifier);
    const localHit = tryResolveCandidate(relJoined, relToNodeId, language);
    if (localHit) return localHit;
    return (
      tryResolveCandidate(specifier, relToNodeId, language) ??
      tryResolveCandidate(posix.join('include', specifier), relToNodeId, language) ??
      tryResolveCandidate(posix.join('src', specifier), relToNodeId, language)
    );
  }

  // Rust crate::foo::bar
  if (language === 'rust' && specifier.startsWith('crate::')) {
    const parts = specifier.slice('crate::'.length).split('::').filter(Boolean);
    for (let len = parts.length; len >= 1; len -= 1) {
      const cand = posix.join('src', ...parts.slice(0, len));
      const hit = tryResolveCandidate(cand, relToNodeId, 'rust');
      if (hit) return hit;
    }
    return null;
  }

  // Go internal module directory import
  if (language === 'go' && goModulePrefix && specifier.startsWith(goModulePrefix)) {
    const relDir = specifier
      .slice(goModulePrefix.length)
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
    return dirToGoFile.get(relDir) ?? null;
  }

  // Java / Kotlin dotted package paths against common JVM source roots
  if (language === 'java' || language === 'kotlin') {
    const slashPath = specifier.replace(/\.$/, '').replace(/\./g, '/');
    for (const rootDir of JVM_SOURCE_ROOTS) {
      const cand = rootDir ? posix.join(rootDir, slashPath) : slashPath;
      const hit = tryResolveCandidate(cand, relToNodeId, language);
      if (hit) return hit;
    }
    return null;
  }

  // Alias rules (tsconfig paths, Dart pubspec package:<app>/, etc.)
  for (const rule of aliasRules) {
    if (specifier.startsWith(rule.prefix)) {
      const rest = specifier.slice(rule.prefix.length);
      for (const targetBase of rule.targets) {
        const candidate = targetBase ? posix.join(targetBase, rest) : rest;
        const resolved = tryResolveCandidate(candidate, relToNodeId, language);
        if (resolved) return resolved;
      }
    }
  }

  if (language === 'python') {
    const asPath = specifier.includes('.')
      ? specifier.replace(/\./g, '/')
      : specifier;
    const resolved = tryResolveCandidate(asPath, relToNodeId, 'python');
    if (resolved) return resolved;
  }

  return null;
}

function toExternalPackageName(specifier: string, language: string): string {
  if (language === 'dart') {
    if (specifier.startsWith('dart:')) {
      return specifier;
    }
    if (specifier.startsWith('package:')) {
      const slash = specifier.indexOf('/');
      return slash > 0 ? specifier.slice(0, slash) : specifier;
    }
  }
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.slice(0, 2).join('/');
  }
  if (language === 'python' || language === 'java' || language === 'kotlin') {
    return specifier.split('.')[0] || specifier;
  }
  return specifier.split('/')[0] || specifier;
}

function finalizeProjectAnalysis(
  root: string,
  truncated: boolean,
  langTotals: Map<string, { files: number; lines: number }>,
  rawNodes: Array<{
    node: ProjectFileNode;
    specifiers: string[];
    relPosix: string;
  }>,
  totalLines: number,
  edges: Array<{ from: string; to: string }>
): ProjectAnalysis {
  const languages = Array.from(langTotals.entries())
    .map(([language, stats]) => ({
      language,
      files: stats.files,
      lines: stats.lines,
    }))
    .sort((a, b) => b.files - a.files || b.lines - a.lines);

  return {
    workspacePath: root,
    totalFiles: rawNodes.length,
    totalLines,
    truncated,
    languages,
    nodes: rawNodes.map((r) => r.node),
    edges,
    generatedAt: Date.now(),
  };
}

function buildLookupTables(collected: Array<{ fullPath: string; relPosix: string }>): {
  relToNodeId: Map<string, string>;
  dirToGoFile: Map<string, string>;
} {
  const relToNodeId = new Map<string, string>();
  const dirToGoFile = new Map<string, string>();
  for (const item of collected) {
    relToNodeId.set(item.relPosix.toLowerCase(), item.fullPath);
    if (item.relPosix.toLowerCase().endsWith('.go')) {
      const dirKey = posix.dirname(item.relPosix).toLowerCase();
      const normalizedDirKey = dirKey === '.' ? '' : dirKey;
      const isTest = item.relPosix.toLowerCase().endsWith('_test.go');
      const existingGo = dirToGoFile.get(normalizedDirKey);
      if (!existingGo || (existingGo.toLowerCase().endsWith('_test.go') && !isTest)) {
        dirToGoFile.set(normalizedDirKey, item.fullPath);
      }
    }
  }
  return { relToNodeId, dirToGoFile };
}

function linkNodeEdges(
  entry: {
    node: ProjectFileNode;
    specifiers: string[];
    relPosix: string;
  },
  aliasRules: PathAliasRule[],
  goModulePrefix: string | null,
  dirToGoFile: Map<string, string>,
  relToNodeId: Map<string, string>,
  nodeById: Map<string, ProjectFileNode>,
  edgeSeen: Set<string>,
  edges: Array<{ from: string; to: string }>
): void {
  const importSet = new Set<string>();
  const externalSet = new Set<string>();

  for (const spec of entry.specifiers) {
    const targetId = resolveImportTarget(
      spec,
      entry.relPosix,
      entry.node.language,
      aliasRules,
      goModulePrefix,
      dirToGoFile,
      relToNodeId
    );
    if (targetId && targetId !== entry.node.id) {
      importSet.add(targetId);
      const edgeKey = `${entry.node.id}=>${targetId}`;
      if (!edgeSeen.has(edgeKey)) {
        edgeSeen.add(edgeKey);
        edges.push({ from: entry.node.id, to: targetId });
      }
      const targetNode = nodeById.get(targetId);
      if (targetNode && !targetNode.importedBy.includes(entry.node.id)) {
        targetNode.importedBy.push(entry.node.id);
      }
    } else if (!spec.startsWith('.')) {
      const pkg = toExternalPackageName(spec, entry.node.language);
      if (pkg && !pkg.startsWith('@/')) {
        externalSet.add(pkg);
      }
    }
  }

  entry.node.imports = Array.from(importSet);
  entry.node.externalImports = Array.from(externalSet);
}

export function analyzeWorkspaceProject(
  workspacePath: string,
  maxFiles = 5000,
  timeBudgetMs = 2500,
  options?: AnalyzeWorkspaceOptions
): ProjectAnalysis | null {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }

  const root = resolve(workspacePath);
  const gitignore =
    options?.respectGitignore === false ? null : createGitignoreMatcher(root);
  const collected: Array<{ fullPath: string; relPosix: string }> = [];
  let truncated = false;
  const deadline = Date.now() + timeBudgetMs;

  const walk = (dirPath: string, depth: number): void => {
    if (truncated || depth > 12 || Date.now() > deadline) {
      if (Date.now() > deadline) truncated = true;
      return;
    }
    let entries;
    try {
      entries = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (truncated || Date.now() > deadline) {
        truncated = true;
        break;
      }
      const full = join(dirPath, entry.name);
      const relPosix = relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        if (
          IGNORED_DIRS.has(entry.name) ||
          lowerName === 'appdata' ||
          lowerName === 'onedrive' ||
          BUILD_ARTIFACT_DIRS.has(lowerName) ||
          entry.name.startsWith('.') ||
          (gitignore?.hasRules && gitignore.isIgnored(relPosix, true))
        ) {
          continue;
        }
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        if (BINARY_EXTS.has(extname(entry.name).toLowerCase())) continue;
        if (isBuildArtifactPath(full)) continue;
        if (gitignore?.hasRules && gitignore.isIgnored(relPosix, false)) continue;
        if (collected.length >= maxFiles) {
          truncated = true;
          break;
        }
        collected.push({ fullPath: full, relPosix });
      }
    }
  };

  walk(root, 0);

  const { relToNodeId, dirToGoFile } = buildLookupTables(collected);
  const { rules: aliasRules, goModulePrefix } = loadProjectAliasRules(root);
  const langTotals = new Map<string, { files: number; lines: number }>();
  const rawNodes: Array<{
    node: ProjectFileNode;
    specifiers: string[];
    relPosix: string;
  }> = [];

  let totalLines = 0;

  const readDeadline = deadline + 1500;
  for (const item of collected) {
    if (Date.now() > readDeadline) {
      truncated = true;
      break;
    }
    const text = safeReadTextFile(item.fullPath);
    if (text === null) continue;
    options?.contentOutMap?.set(item.fullPath, text);

    const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length;
    totalLines += lines;

    const language = guessLanguageFromPath(item.fullPath);
    const prevLang = langTotals.get(language) ?? { files: 0, lines: 0 };
    langTotals.set(language, {
      files: prevLang.files + 1,
      lines: prevLang.lines + lines,
    });

    const relDir = posix.dirname(item.relPosix);
    const name = item.fullPath.split(/[/\\]/).pop() ?? item.fullPath;
    const specifiers = extractImportSpecifiers(text, language);

    rawNodes.push({
      relPosix: item.relPosix,
      specifiers,
      node: {
        id: item.fullPath,
        filePath: item.fullPath,
        name,
        dir: relDir === '.' ? '' : relDir,
        language,
        lines,
        imports: [],
        importedBy: [],
        externalImports: [],
      },
    });
  }

  const nodeById = new Map<string, ProjectFileNode>();
  for (const entry of rawNodes) {
    nodeById.set(entry.node.id, entry.node);
  }

  const edges: Array<{ from: string; to: string }> = [];
  const edgeSeen = new Set<string>();

  for (const entry of rawNodes) {
    linkNodeEdges(
      entry,
      aliasRules,
      goModulePrefix,
      dirToGoFile,
      relToNodeId,
      nodeById,
      edgeSeen,
      edges
    );
  }

  return finalizeProjectAnalysis(root, truncated, langTotals, rawNodes, totalLines, edges);
}

/**
 * Non-blocking time-sliced project analyzer that yields to the event loop every ~12ms
 * and supports instant AbortSignal cancellation so large monorepos never freeze Electron.
 */
export async function analyzeWorkspaceProjectAsync(
  workspacePath: string,
  maxFiles = 5000,
  timeBudgetMs = 6000,
  options?: AnalyzeWorkspaceOptions
): Promise<ProjectAnalysis | null> {
  if (!workspacePath || !existsSync(workspacePath) || isUnsafeWorkspaceRoot(workspacePath)) {
    return null;
  }
  const signal = options?.signal;
  if (signal?.aborted) return null;

  const root = resolve(workspacePath);
  const gitignore =
    options?.respectGitignore === false ? null : createGitignoreMatcher(root);
  const collected: Array<{ fullPath: string; relPosix: string }> = [];
  let truncated = false;
  const startedAt = performance.now();
  const deadline = startedAt + timeBudgetMs;
  let lastYield = startedAt;

  const maybeYield = async (): Promise<boolean> => {
    if (signal?.aborted) return false;
    if (performance.now() - lastYield >= ASYNC_YIELD_BUDGET_MS) {
      await yieldToEventLoop();
      lastYield = performance.now();
      if (signal?.aborted) return false;
    }
    return true;
  };

  // Iterative DFS directory traversal so we can yield cleanly mid-tree
  const stack: Array<{ dirPath: string; depth: number }> = [{ dirPath: root, depth: 0 }];
  while (stack.length > 0 && !truncated) {
    if (performance.now() > deadline) {
      truncated = true;
      break;
    }
    const current = stack.pop()!;
    if (current.depth > 12) continue;

    let entries;
    try {
      entries = readdirSync(current.dirPath, { withFileTypes: true });
    } catch {
      continue;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));
    const subDirs: Array<{ dirPath: string; depth: number }> = [];

    for (const entry of entries) {
      if (truncated || performance.now() > deadline) {
        truncated = true;
        break;
      }
      const full = join(current.dirPath, entry.name);
      const relPosix = relative(root, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        if (
          IGNORED_DIRS.has(entry.name) ||
          lowerName === 'appdata' ||
          lowerName === 'onedrive' ||
          BUILD_ARTIFACT_DIRS.has(lowerName) ||
          entry.name.startsWith('.') ||
          (gitignore?.hasRules && gitignore.isIgnored(relPosix, true))
        ) {
          continue;
        }
        subDirs.push({ dirPath: full, depth: current.depth + 1 });
      } else if (entry.isFile()) {
        if (BINARY_EXTS.has(extname(entry.name).toLowerCase())) continue;
        if (isBuildArtifactPath(full)) continue;
        if (gitignore?.hasRules && gitignore.isIgnored(relPosix, false)) continue;
        if (collected.length >= maxFiles) {
          truncated = true;
          break;
        }
        collected.push({ fullPath: full, relPosix });
      }
    }

    for (let i = subDirs.length - 1; i >= 0; i -= 1) {
      stack.push(subDirs[i]!);
    }

    if (!(await maybeYield())) return null;
  }

  const { relToNodeId, dirToGoFile } = buildLookupTables(collected);
  const { rules: aliasRules, goModulePrefix } = loadProjectAliasRules(root);
  const langTotals = new Map<string, { files: number; lines: number }>();
  const rawNodes: Array<{
    node: ProjectFileNode;
    specifiers: string[];
    relPosix: string;
  }> = [];

  let totalLines = 0;
  const readDeadline = performance.now() + Math.max(3000, timeBudgetMs);

  for (const item of collected) {
    if (performance.now() > readDeadline) {
      truncated = true;
      break;
    }
    const text = safeReadTextFile(item.fullPath);
    if (text === null) {
      if (!(await maybeYield())) return null;
      continue;
    }
    options?.contentOutMap?.set(item.fullPath, text);

    const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length;
    totalLines += lines;

    const language = guessLanguageFromPath(item.fullPath);
    const prevLang = langTotals.get(language) ?? { files: 0, lines: 0 };
    langTotals.set(language, {
      files: prevLang.files + 1,
      lines: prevLang.lines + lines,
    });

    const relDir = posix.dirname(item.relPosix);
    const name = item.fullPath.split(/[/\\]/).pop() ?? item.fullPath;
    const specifiers = extractImportSpecifiers(text, language);

    rawNodes.push({
      relPosix: item.relPosix,
      specifiers,
      node: {
        id: item.fullPath,
        filePath: item.fullPath,
        name,
        dir: relDir === '.' ? '' : relDir,
        language,
        lines,
        imports: [],
        importedBy: [],
        externalImports: [],
      },
    });

    if (!(await maybeYield())) return null;
  }

  const nodeById = new Map<string, ProjectFileNode>();
  for (const entry of rawNodes) {
    nodeById.set(entry.node.id, entry.node);
  }

  const edges: Array<{ from: string; to: string }> = [];
  const edgeSeen = new Set<string>();

  for (const entry of rawNodes) {
    linkNodeEdges(
      entry,
      aliasRules,
      goModulePrefix,
      dirToGoFile,
      relToNodeId,
      nodeById,
      edgeSeen,
      edges
    );
    if (!(await maybeYield())) return null;
  }

  return finalizeProjectAnalysis(root, truncated, langTotals, rawNodes, totalLines, edges);
}
