import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import type { GitFileNumstat } from '../../shared/types/ipc.ts';

const execFileAsync = promisify(execFile);

export function normalizeStatsKey(filePath: string): string {
  return resolve(filePath).replace(/\\/g, '/').toLowerCase();
}

function unbraceRename(rawRelPath: string): string {
  // Handles git --numstat rename formats:
  // "src/{old => new}/page.tsx" or "old.ts => new.ts"
  const braceMatch = rawRelPath.match(/^(.*)\{[^}]*\s=>\s([^}]*)\}(.*)$/);
  if (braceMatch) {
    return `${braceMatch[1]}${braceMatch[2]}${braceMatch[3]}`.replace(/\/+/g, '/');
  }
  const arrowIdx = rawRelPath.indexOf(' => ');
  if (arrowIdx >= 0) {
    return rawRelPath.slice(arrowIdx + 4).trim();
  }
  return rawRelPath.trim();
}

export function parseGitNumstat(
  output: string,
  workspacePath: string
): Record<string, GitFileNumstat> {
  const result: Record<string, GitFileNumstat> = {};
  if (!output) return result;

  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!match) continue;
    const [, addedStr, removedStr, rawPath] = match;
    if (addedStr === '-' || removedStr === '-') continue;

    const cleanRel = unbraceRename(rawPath).replace(/^"(.*)"$/, '$1');
    if (!cleanRel) continue;

    const fullPath = resolve(workspacePath, cleanRel);
    result[normalizeStatsKey(fullPath)] = {
      added: Number.parseInt(addedStr, 10) || 0,
      removed: Number.parseInt(removedStr, 10) || 0,
    };
  }

  return result;
}

export async function getGitNumstatForWorkspace(
  workspacePath: string
): Promise<Record<string, GitFileNumstat> | null> {
  if (!workspacePath || !existsSync(workspacePath)) {
    return null;
  }

  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', 'diff', 'HEAD', '--numstat'],
      {
        cwd: workspacePath,
        encoding: 'utf-8',
        timeout: 1500,
        windowsHide: true,
        maxBuffer: 10 * 1024 * 1024,
      }
    );
    return parseGitNumstat(stdout, workspacePath);
  } catch {
    // Fallback for repos without an initial commit (unborn HEAD)
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-c', 'core.quotepath=false', 'diff', '--numstat'],
        {
          cwd: workspacePath,
          encoding: 'utf-8',
          timeout: 1500,
          windowsHide: true,
          maxBuffer: 10 * 1024 * 1024,
        }
      );
      return parseGitNumstat(stdout, workspacePath);
    } catch {
      return null;
    }
  }
}
