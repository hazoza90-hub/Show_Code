import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, normalize, relative, resolve } from 'node:path';
import type { FileTreeNode } from '../../shared/types/events.ts';
import type { FsFilterMode } from '../../shared/types/settings.ts';
import { createGitignoreMatcher } from './gitignoreMatcher.ts';

export const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'out',
  'build',
  'release',
  'dist-electron',
  'dist-exe',
  'coverage',
  '.turbo',
  '.next',
  '.nuxt',
  '.cache',
  '.pnpm-store',
  '.dsh-build',
  '.artifacts',
  '.venv',
  '__pycache__',
  'target',
  'vendor',
  'snapshots',
  '.idea',
  '.vscode',
  'AppData',
  'OneDrive',
]);

export const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svgz',
  '.bmp',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.zst',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.node',
  '.pdf',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.sqlite',
  '.sqlite-wal',
  '.sqlite-shm',
  '.db',
  '.mp3',
  '.mp4',
  '.wav',
  '.webm',
  '.lock',
]);

export const BUILD_ARTIFACT_DIRS = new Set([
  'coverage',
  '.turbo',
  '.vercel',
  '.svelte-kit',
  '.parcel-cache',
  '.output',
  '.astro',
  '.vite',
  '.cache',
  'dist',
  'out',
  'build',
  'release',
  'dist-electron',
  'dist-exe',
  '.dsh-build',
  '.artifacts',
  '.desktop-build',
  'coverage',
  '.turbo',
  '.next',
  '.nuxt',
]);

export const BUILD_ARTIFACT_FILES = new Set([
  'sw.js',
  'sw.mjs',
  'service-worker.js',
  '_headers',
  '_redirects',
  'tsconfig.tsbuildinfo',
]);

export function isBuildArtifactPath(filePath: string): boolean {
  const parts = filePath.split(/[/\\]/);
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (BUILD_ARTIFACT_DIRS.has(parts[i].toLowerCase())) {
      return true;
    }
  }
  const base = basename(filePath).toLowerCase();
  if (BUILD_ARTIFACT_FILES.has(base)) return true;
  if (
    base.endsWith('.tsbuildinfo') ||
    base.endsWith('.map') ||
    base.endsWith('.min.js') ||
    base.endsWith('.min.css') ||
    base.endsWith('.hot-update.js') ||
    base.endsWith('.hot-update.json') ||
    /^workbox-[a-z0-9._-]+\.js$/i.test(base)
  ) {
    return true;
  }
  return false;
}

export function shouldAcceptFsEvent(
  filePath: string,
  fsFilterMode: FsFilterMode,
  dedicatedAgentConnected: boolean,
  isManualUniversalFs: boolean
): boolean {
  if (fsFilterMode === 'show-all') {
    return true;
  }
  if (isBuildArtifactPath(filePath)) {
    return false;
  }
  if (
    fsFilterMode === 'agent-only-when-connected' &&
    !isManualUniversalFs &&
    dedicatedAgentConnected
  ) {
    return false;
  }
  return true;
}

const MAX_TEXT_BYTES = 1_000_000;

export function normalizePathKey(filePath: string): string {
  const resolved = normalize(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isIgnoredPath(filePath: string): boolean {
  const parts = filePath.split(/[/\\]/);
  for (const part of parts) {
    if (IGNORED_DIRS.has(part)) return true;
  }
  const ext = extname(filePath).toLowerCase();
  return BINARY_EXTS.has(ext);
}

export function isInternalAgentPath(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  return (
    norm.includes('/.gemini/antigravity/brain/') ||
    norm.includes('/.gemini/antigravity/.system_generated/') ||
    norm.includes('/.claude/projects/') ||
    norm.includes('/.claude/plans/') ||
    norm.includes('/.codex/sessions/') ||
    norm.includes('/.codex/sqlite/')
  );
}

export function guessLanguageFromPath(filePath: string): string {
  const ext = extname(filePath).toLowerCase().replace(/^\./, '');
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    mts: 'typescript',
    cts: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    json: 'json',
    css: 'css',
    scss: 'scss',
    less: 'less',
    html: 'html',
    htm: 'html',
    md: 'markdown',
    py: 'python',
    rs: 'rust',
    go: 'go',
    dart: 'dart',
    java: 'java',
    kt: 'kotlin',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    c: 'c',
    h: 'cpp',
    hpp: 'cpp',
    hh: 'cpp',
    hxx: 'cpp',
    cs: 'csharp',
    php: 'php',
    rb: 'ruby',
    swift: 'swift',
    m: 'objective-c',
    mm: 'objective-c',
    gradle: 'groovy',
    kts: 'kotlin',
    xml: 'xml',
    yml: 'yaml',
    yaml: 'yaml',
    toml: 'ini',
    sh: 'shell',
    bash: 'shell',
    ps1: 'powershell',
    sql: 'sql',
  };
  return map[ext] ?? 'plaintext';
}

const ROOT_MARKERS = [
  '.git',
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'pubspec.yaml',
];

const EXTERNAL_CACHE_SEGMENTS = new Set([
  'node_modules',
  '.pub-cache',
  '.gradle',
  '.cargo',
  '.rustup',
  '.m2',
  '.nuget',
  'site-packages',
  'dist-packages',
  '.venv',
  'venv',
  '.npm',
  'npm-cache',
  '.pnpm-store',
  '.yarn',
  'bower_components',
  'program files',
  'program files (x86)',
  'programdata',
  'windows',
  '.gemini',
  '.claude',
  '.codex',
  '.cache',
]);

const EXTERNAL_CACHE_SUBSTRINGS = [
  '/pub/cache/',
  '/hosted/pub.dev/',
  '/appdata/local/pub/',
  '/appdata/local/programs/',
  '/appdata/local/packages/',
  '/appdata/local/google/',
  '/appdata/local/pip/',
  '/appdata/roaming/',
  '/appdata/locallow/',
];

export function isUnsafeWorkspaceRoot(folderPath: string | null | undefined): boolean {
  if (!folderPath || !folderPath.trim()) return true;
  let resolved: string;
  try {
    resolved = resolve(folderPath);
  } catch {
    return true;
  }

  // Reject filesystem roots such as "C:\\" or "/"
  if (dirname(resolved) === resolved) {
    return true;
  }

  const key = normalizePathKey(resolved);
  const home = homedir();
  const homeKey = normalizePathKey(home);
  if (key === homeKey) {
    return true;
  }

  const oneDriveKey = normalizePathKey(join(home, 'OneDrive'));
  if (key === oneDriveKey) {
    return true;
  }

  const unsafeRoots = [
    join(home, 'AppData'),
    process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'),
    process.env.APPDATA || join(home, 'AppData', 'Roaming'),
    join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'ShowCode', 'scratch'),
    join(home, '.showcode', 'scratch'),
    process.env.SystemRoot || 'C:\\Windows',
    process.env.ProgramFiles || 'C:\\Program Files',
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    process.env.ProgramData || 'C:\\ProgramData',
  ];

  for (const r of unsafeRoots) {
    if (r && key === normalizePathKey(r)) {
      return true;
    }
  }

  // Reject internal ShowCode scratch folder regardless of drive/location
  const slashLower = resolved.replace(/\\/g, '/').toLowerCase();
  if (slashLower.endsWith('/showcode/scratch') || slashLower.endsWith('/.showcode/scratch')) {
    return true;
  }

  return false;
}

export function isExternalDependencyOrCachePath(filePath: string): boolean {
  if (!filePath) return false;
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  for (const substr of EXTERNAL_CACHE_SUBSTRINGS) {
    if (norm.includes(substr)) return true;
  }
  const parts = norm.split('/').filter(Boolean);
  for (const part of parts) {
    if (EXTERNAL_CACHE_SEGMENTS.has(part)) return true;
  }
  return false;
}

export function detectProjectRoot(filePath: string): string | null {
  if (!filePath || isExternalDependencyOrCachePath(filePath)) {
    return null;
  }

  const homeNorm = normalizePathKey(homedir());
  let current = dirname(resolve(filePath));
  let gitRoot: string | null = null;
  let outermostMarkerRoot: string | null = null;

  for (let i = 0; i < 10; i += 1) {
    const currNorm = normalizePathKey(current);
    const parent = dirname(current);
    // Stop at filesystem root or user home directory
    if (parent === current || currNorm === homeNorm) {
      break;
    }

    if (!isExternalDependencyOrCachePath(current)) {
      if (!gitRoot && existsSync(join(current, '.git'))) {
        gitRoot = current;
      }
      for (const marker of ROOT_MARKERS) {
        if (existsSync(join(current, marker))) {
          outermostMarkerRoot = current;
          break;
        }
      }
    }

    current = parent;
  }

  return gitRoot ?? outermostMarkerRoot;
}

export function inferWorkspaceRoot(filePath: string): string {
  return detectProjectRoot(filePath) ?? dirname(resolve(filePath));
}

export function scanWorkspaceTree(
  rootPath: string,
  maxDepth = 12,
  maxEntries = 5000,
  options?: { respectGitignore?: boolean }
): FileTreeNode[] {
  if (isUnsafeWorkspaceRoot(rootPath)) return [];
  const resolvedRoot = resolve(rootPath);
  const gitignore =
    options?.respectGitignore === false
      ? null
      : createGitignoreMatcher(resolvedRoot);
  let seen = 0;

  const walk = (dirPath: string, depth: number): FileTreeNode[] => {
    if (depth > maxDepth || seen >= maxEntries) return [];
    let entries;
    try {
      entries = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return [];
    }

    entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });

    const nodes: FileTreeNode[] = [];
    for (const entry of entries) {
      if (seen >= maxEntries) break;
      const full = join(dirPath, entry.name);
      const relPosix = gitignore?.hasRules
        ? relative(resolvedRoot, full).replace(/\\/g, '/')
        : '';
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
        seen += 1;
        nodes.push({
          name: entry.name,
          path: full,
          type: 'directory',
          children: walk(full, depth + 1),
        });
      } else if (entry.isFile()) {
        if (BINARY_EXTS.has(extname(entry.name).toLowerCase())) continue;
        if (isBuildArtifactPath(full)) continue;
        if (gitignore?.hasRules && gitignore.isIgnored(relPosix, false)) continue;
        seen += 1;
        nodes.push({
          name: entry.name,
          path: full,
          type: 'file',
          status: 'idle',
        });
      }
    }
    return nodes;
  };

  return walk(resolvedRoot, 0);
}

export function safeReadTextFile(filePath: string): string | null {
  try {
    if (BINARY_EXTS.has(extname(filePath).toLowerCase())) return null;
    const st = statSync(filePath);
    if (!st.isFile() || st.size > MAX_TEXT_BYTES) return null;
    return readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * In-memory snapshot cache tracking last known file contents for fast oldContent vs newContent diffs.
 */
export class FileSnapshotCache {
  private cache = new Map<string, string>();

  get(filePath: string): string | undefined {
    return this.cache.get(normalizePathKey(filePath));
  }

  set(filePath: string, content: string): void {
    this.cache.set(normalizePathKey(filePath), content);
  }

  has(filePath: string): boolean {
    return this.cache.has(normalizePathKey(filePath));
  }

  readAndUpdate(filePath: string): {
    previous: string | undefined;
    current: string | null;
  } {
    const key = normalizePathKey(filePath);
    const previous = this.cache.get(key);
    const current = safeReadTextFile(filePath);
    if (current !== null) {
      this.cache.set(key, current);
    }
    return { previous, current };
  }

  delete(filePath: string): string | undefined {
    const key = normalizePathKey(filePath);
    const prev = this.cache.get(key);
    this.cache.delete(key);
    return prev;
  }

  clear(): void {
    this.cache.clear();
  }

  seedWorkspace(
    rootPath: string,
    maxFiles = 1500,
    options?: { respectGitignore?: boolean }
  ): void {
    if (isUnsafeWorkspaceRoot(rootPath)) return;
    const resolvedRoot = resolve(rootPath);
    const gitignore =
      options?.respectGitignore === false
        ? null
        : createGitignoreMatcher(resolvedRoot);
    let seeded = 0;

    const walk = (dir: string, depth: number): void => {
      if (depth > 6 || seeded >= maxFiles) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (seeded >= maxFiles) break;
        const full = join(dir, entry.name);
        const relPosix = gitignore?.hasRules
          ? relative(resolvedRoot, full).replace(/\\/g, '/')
          : '';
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
          if (!this.has(full)) {
            const text = safeReadTextFile(full);
            if (text !== null) {
              this.set(full, text);
              seeded += 1;
            }
          }
        }
      }
    };

    walk(resolvedRoot, 0);
  }

  async seedWorkspaceAsync(
    rootPath: string,
    maxFiles = 1500,
    options?: { respectGitignore?: boolean; shouldCancel?: () => boolean }
  ): Promise<void> {
    if (isUnsafeWorkspaceRoot(rootPath)) return;
    if (options?.shouldCancel?.()) return;
    const resolvedRoot = resolve(rootPath);
    const gitignore =
      options?.respectGitignore === false
        ? null
        : createGitignoreMatcher(resolvedRoot);
    let seeded = 0;
    let lastYield = Date.now();
    const stack: Array<{ dir: string; depth: number }> = [{ dir: resolvedRoot, depth: 0 }];

    while (stack.length > 0 && seeded < maxFiles) {
      if (options?.shouldCancel?.()) return;
      const curr = stack.pop()!;
      if (curr.depth > 6) continue;

      let entries;
      try {
        entries = readdirSync(curr.dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (seeded >= maxFiles || options?.shouldCancel?.()) return;
        const full = join(curr.dir, entry.name);
        const relPosix = gitignore?.hasRules
          ? relative(resolvedRoot, full).replace(/\\/g, '/')
          : '';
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
          stack.push({ dir: full, depth: curr.depth + 1 });
        } else if (entry.isFile()) {
          if (BINARY_EXTS.has(extname(entry.name).toLowerCase())) continue;
          if (isBuildArtifactPath(full)) continue;
          if (gitignore?.hasRules && gitignore.isIgnored(relPosix, false)) continue;
          if (!this.has(full)) {
            const text = safeReadTextFile(full);
            if (text !== null) {
              this.set(full, text);
              seeded += 1;
            }
          }
        }
        if (Date.now() - lastYield >= 8) {
          await new Promise<void>((r) => setImmediate(r));
          lastYield = Date.now();
        }
      }
    }
  }
}
