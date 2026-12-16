import { basename, resolve } from 'node:path';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import {
  detectProjectRoot,
  guessLanguageFromPath,
  isExternalDependencyOrCachePath,
  isUnsafeWorkspaceRoot,
} from '../fileSnapshotCache.ts';
import { countLineDiff, type ParserHelpers } from './parserContext.ts';

function resolveSafeVscodeWorkspace(
  rawWorkspace: unknown,
  filePath?: string
): string | undefined {
  if (typeof rawWorkspace === 'string' && rawWorkspace.trim()) {
    const resolved = resolve(rawWorkspace);
    if (!isUnsafeWorkspaceRoot(resolved) && !isExternalDependencyOrCachePath(resolved)) {
      return resolved;
    }
  }
  if (filePath) {
    const detected = detectProjectRoot(filePath);
    if (detected && !isUnsafeWorkspaceRoot(detected)) {
      return detected;
    }
  }
  return undefined;
}

export function parseVscodeBridgePayload(
  body: unknown,
  helpers: ParserHelpers
): ShowCodeEventInput[] {
  if (!body || typeof body !== 'object') return [];
  const data = body as Record<string, unknown>;
  const eventType = typeof data.event === 'string' ? data.event : '';
  const rawFilePath = typeof data.filePath === 'string' ? data.filePath : '';

  if (eventType === 'workspace') {
    const ws = resolveSafeVscodeWorkspace(data.workspacePath);
    if (!ws) return [];
    return [
      {
        type: 'workspace:detected',
        agent: 'vscode',
        workspacePath: ws,
      },
    ];
  }

  if (!rawFilePath) return [];
  const filePath = resolve(rawFilePath);
  const fileName = basename(filePath);
  const workspacePath = resolveSafeVscodeWorkspace(data.workspacePath, filePath);
  const language =
    typeof data.languageId === 'string' && data.languageId.trim()
      ? data.languageId.trim()
      : guessLanguageFromPath(filePath);
  const lineStart =
    typeof data.lineStart === 'number' && data.lineStart >= 1 ? data.lineStart : undefined;
  const lineEnd =
    typeof data.lineEnd === 'number' && data.lineEnd >= 1 ? data.lineEnd : lineStart;

  if (eventType === 'cursor') {
    return [
      {
        type: 'file:cursor',
        agent: 'vscode',
        workspacePath,
        filePath,
        line: lineStart ?? 1,
        ...(lineEnd ? { endLine: lineEnd } : {}),
        ...(typeof data.column === 'number' && data.column >= 1
          ? { column: data.column }
          : {}),
      },
    ];
  }

  if (eventType === 'open') {
    const content =
      typeof data.content === 'string' ? data.content : (helpers.readFile(filePath) ?? '');
    if (content && !helpers.cache.get(filePath)) {
      helpers.cache.set(filePath, content);
    }
    return [
      {
        type: 'agent:status',
        agent: 'vscode',
        workspacePath,
        status: 'reading',
        message: `VS Code: ${fileName}`,
      },
      {
        type: 'file:open',
        agent: 'vscode',
        workspacePath,
        filePath,
        content,
        language,
        mode: 'read',
        ...(lineStart ? { lineRange: { start: lineStart, end: lineEnd ?? lineStart } } : {}),
      },
    ];
  }

  if (eventType === 'edit') {
    const newContent =
      typeof data.newContent === 'string'
        ? data.newContent
        : (helpers.readFile(filePath) ?? '');
    const oldContent =
      typeof data.oldContent === 'string' && data.oldContent.length > 0
        ? data.oldContent
        : (helpers.cache.get(filePath) ?? '');

    if (oldContent === newContent) {
      return [];
    }

    helpers.cache.set(filePath, newContent);
    const diff = countLineDiff(oldContent, newContent);
    if (diff.linesAdded === 0 && diff.linesRemoved === 0 && oldContent === newContent) {
      return [];
    }

    return [
      {
        type: 'file:edit:apply',
        agent: 'vscode',
        workspacePath,
        filePath,
        oldContent,
        newContent,
        linesAdded: diff.linesAdded,
        linesRemoved: diff.linesRemoved,
        ...(lineStart ? { lineStart, lineEnd: lineEnd ?? lineStart } : {}),
      },
    ];
  }

  if (eventType === 'save') {
    const newContent =
      typeof data.newContent === 'string'
        ? data.newContent
        : (helpers.readFile(filePath) ?? '');
    const oldContent =
      typeof data.oldContent === 'string' && data.oldContent.length > 0
        ? data.oldContent
        : (helpers.cache.get(filePath) ?? '');

    helpers.cache.set(filePath, newContent);
    const events: ShowCodeEventInput[] = [
      {
        type: 'agent:status',
        agent: 'vscode',
        workspacePath,
        status: 'editing',
        message: `Saved ${fileName}`,
      },
    ];

    if (oldContent !== newContent) {
      const diff = countLineDiff(oldContent, newContent);
      if (diff.linesAdded > 0 || diff.linesRemoved > 0) {
        events.push({
          type: 'file:edit:apply',
          agent: 'vscode',
          workspacePath,
          filePath,
          oldContent,
          newContent,
          linesAdded: diff.linesAdded,
          linesRemoved: diff.linesRemoved,
        });
      }
    }

    return events;
  }

  if (eventType === 'create') {
    const content =
      typeof data.content === 'string' ? data.content : (helpers.readFile(filePath) ?? '');
    helpers.cache.set(filePath, content);
    return [
      {
        type: 'agent:status',
        agent: 'vscode',
        workspacePath,
        status: 'editing',
        message: `Created ${fileName}`,
      },
      {
        type: 'file:create',
        agent: 'vscode',
        workspacePath,
        filePath,
        content,
        language,
      },
    ];
  }

  if (eventType === 'delete') {
    return [
      {
        type: 'file:delete',
        agent: 'vscode',
        workspacePath,
        filePath,
      },
    ];
  }

  return [];
}
