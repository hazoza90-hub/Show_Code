import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface GitignoreMatcher {
  isIgnored: (relPosix: string, isDir: boolean) => boolean;
  hasRules: boolean;
}

interface CompiledRule {
  negated: boolean;
  dirOnly: boolean;
  regex: RegExp;
}

function escapeRegexChar(ch: string): string {
  return /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}

function globToRegexSource(pattern: string): string {
  let out = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    const next = pattern[i + 1];
    if (ch === '*' && next === '*') {
      const after = pattern[i + 2];
      if (after === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
      continue;
    }
    if (ch === '*') {
      out += '[^/]*';
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      continue;
    }
    if (ch === '[') {
      const close = pattern.indexOf(']', i + 1);
      if (close > i + 1) {
        let cls = pattern.slice(i + 1, close);
        if (cls.startsWith('!')) cls = '^' + cls.slice(1);
        out += `[${cls}]`;
        i = close;
        continue;
      }
    }
    out += escapeRegexChar(ch);
  }
  return out;
}

const NOOP_MATCHER: GitignoreMatcher = {
  isIgnored: () => false,
  hasRules: false,
};

/**
 * Lightweight, zero-dependency .gitignore matcher supporting comments, negation (!),
 * directory-only trailing slashes (/), root-anchored patterns (/foo), and *, ?, ** globs.
 */
export function createGitignoreMatcher(workspaceRoot: string): GitignoreMatcher {
  const gitignorePath = join(workspaceRoot, '.gitignore');
  if (!existsSync(gitignorePath)) return NOOP_MATCHER;

  let raw = '';
  try {
    raw = readFileSync(gitignorePath, 'utf-8');
  } catch {
    return NOOP_MATCHER;
  }

  const caseInsensitive = process.platform === 'win32';
  const flags = caseInsensitive ? 'i' : '';
  const rules: CompiledRule[] = [];
  const simpleDirNames = new Set<string>();
  const simpleFileNames = new Set<string>();
  let hasNegation = false;

  const lines = raw.split(/\r?\n/);
  for (const originalLine of lines) {
    let line = originalLine.replace(/^\s+/, '');
    if (!line || line.startsWith('#')) continue;

    // Strip unescaped trailing spaces
    line = line.replace(/(?<!\\)\s+$/, '');
    if (!line) continue;

    let negated = false;
    if (line.startsWith('!')) {
      negated = true;
      hasNegation = true;
      line = line.slice(1);
      if (!line) continue;
    }

    // Unescape leading \# or \!
    if (line.startsWith('\\#') || line.startsWith('\\!')) {
      line = line.slice(1);
    }

    const dirOnly = line.endsWith('/');
    if (dirOnly) {
      line = line.replace(/\/+$/, '');
      if (!line) continue;
    }

    const anchored = line.startsWith('/');
    if (anchored) {
      line = line.slice(1);
      if (!line) continue;
    }

    const hasSlash = line.includes('/');
    const hasGlob = /[*?[\]]/.test(line);

    if (!negated && !anchored && !hasSlash && !hasGlob) {
      const key = caseInsensitive ? line.toLowerCase() : line;
      simpleDirNames.add(key);
      if (!dirOnly) {
        simpleFileNames.add(key);
      }
    }

    const body = globToRegexSource(line);
    const prefix = anchored || hasSlash ? '^' : '(?:^|/)';
    const suffix = dirOnly ? '(?:/|$)' : '(?:/|$)';
    try {
      rules.push({
        negated,
        dirOnly,
        regex: new RegExp(`${prefix}${body}${suffix}`, flags),
      });
    } catch {
      // Ignore malformed patterns gracefully
    }
  }

  if (rules.length === 0) return NOOP_MATCHER;

  const isIgnored = (relPosix: string, isDir: boolean): boolean => {
    const clean = relPosix.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (!clean) return false;

    if (!hasNegation) {
      const segs = clean.split('/');
      const last = segs[segs.length - 1]!;
      const lastKey = caseInsensitive ? last.toLowerCase() : last;
      if (isDir) {
        for (const seg of segs) {
          if (simpleDirNames.has(caseInsensitive ? seg.toLowerCase() : seg)) {
            return true;
          }
        }
      } else {
        if (simpleFileNames.has(lastKey)) return true;
        for (let i = 0; i < segs.length - 1; i += 1) {
          if (simpleDirNames.has(caseInsensitive ? segs[i]!.toLowerCase() : segs[i]!)) {
            return true;
          }
        }
      }
    }

    let ignored = false;
    const probeDir = isDir ? `${clean}/` : clean;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) {
        // A directory-only rule still ignores files residing inside that directory
        const dirProbe = clean.includes('/') ? clean.slice(0, clean.lastIndexOf('/') + 1) : '';
        if (dirProbe && rule.regex.test(dirProbe)) {
          ignored = !rule.negated;
        }
        continue;
      }
      if (rule.regex.test(probeDir)) {
        ignored = !rule.negated;
      }
    }
    return ignored;
  };

  return { isIgnored, hasRules: true };
}
