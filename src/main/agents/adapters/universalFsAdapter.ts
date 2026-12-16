import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import {
  FileSnapshotCache,
  guessLanguageFromPath,
  isIgnoredPath,
} from '../fileSnapshotCache.ts';
import { countLineDiff } from '../parsers/parserContext.ts';

export interface UniversalFsAdapterOptions {
  cache: FileSnapshotCache;
  shouldAllowEvent?: (filePath: string) => boolean;
  shouldSkipDuplicate: (filePath: string, content?: string) => boolean;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onStatusChange?: (state: AdapterState) => void;
}

/**
 * Watches a workspace folder recursively using native fs.watch with 45ms per-file debounce,
 * catching edits/creations/deletions from ANY coding agent or editor.
 */
export class UniversalFsAdapter {
  private readonly options: UniversalFsAdapterOptions;
  private watcher: FSWatcher | null = null;
  private workspacePath: string | null = null;
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private state: AdapterState = 'off';

  constructor(options: UniversalFsAdapterOptions) {
    this.options = options;
  }

  getState(): AdapterState {
    return this.state;
  }

  getWorkspacePath(): string | null {
    return this.workspacePath;
  }

  private setState(next: AdapterState): void {
    if (this.state !== next) {
      this.state = next;
      this.options.onStatusChange?.(next);
    }
  }

  start(workspacePath: string): void {
    if (this.workspacePath === workspacePath && this.watcher) {
      return;
    }
    this.stop();
    if (!existsSync(workspacePath)) return;

    this.workspacePath = workspacePath;
    this.setState('listening');

    try {
      this.watcher = watch(
        workspacePath,
        { recursive: true },
        (_eventType, filename) => {
          if (!filename) return;
          const fullPath = join(workspacePath, filename.toString());
          if (isIgnoredPath(fullPath)) return;
          this.scheduleProcess(fullPath);
        }
      );
      this.watcher.on('error', () => {
        this.setState('off');
      });
    } catch {
      this.setState('off');
    }
  }

  stop(): void {
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // Ignore
      }
      this.watcher = null;
    }
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.workspacePath = null;
    this.setState('off');
  }

  private scheduleProcess(filePath: string): void {
    const existing = this.debounceTimers.get(filePath);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(filePath);
      this.processFileChange(filePath);
    }, 45);
    this.debounceTimers.set(filePath, timer);
  }

  private processFileChange(filePath: string): void {
    if (!this.workspacePath) return;
    if (this.options.shouldAllowEvent && !this.options.shouldAllowEvent(filePath)) {
      return;
    }

    if (!existsSync(filePath)) {
      const prev = this.options.cache.delete(filePath);
      if (prev !== undefined && !this.options.shouldSkipDuplicate(filePath)) {
        this.setState('connected');
        this.options.onEvents([
          {
            type: 'file:delete',
            agent: 'universal-fs',
            workspacePath: this.workspacePath,
            filePath,
          },
        ]);
      }
      return;
    }

    const { previous, current } = this.options.cache.readAndUpdate(filePath);
    if (current === null) return;
    if (previous === current) return;
    if (this.options.shouldSkipDuplicate(filePath, current)) return;

    this.setState('connected');
    const fileName = filePath.split(/[/\\]/).pop() ?? filePath;

    if (previous === undefined) {
      let existedPreviously = false;
      try {
        const st = statSync(filePath);
        if (st.birthtimeMs > 0 && Date.now() - st.birthtimeMs > 5000) {
          existedPreviously = true;
        }
      } catch {
        // Ignore stat failures
      }

      if (existedPreviously) {
        this.options.onEvents([
          {
            type: 'agent:status',
            agent: 'universal-fs',
            workspacePath: this.workspacePath,
            status: 'editing',
            message: `Updated ${fileName}`,
          },
          {
            type: 'file:open',
            agent: 'universal-fs',
            workspacePath: this.workspacePath,
            filePath,
            content: current,
            language: guessLanguageFromPath(filePath),
            mode: 'edit',
          },
        ]);
        return;
      }

      this.options.onEvents([
        {
          type: 'agent:status',
          agent: 'universal-fs',
          workspacePath: this.workspacePath,
          status: 'editing',
          message: `Created ${fileName}`,
        },
        {
          type: 'file:create',
          agent: 'universal-fs',
          workspacePath: this.workspacePath,
          filePath,
          content: current,
          language: guessLanguageFromPath(filePath),
        },
      ]);
      return;
    }

    const diff = countLineDiff(previous, current);
    this.options.onEvents([
      {
        type: 'agent:status',
        agent: 'universal-fs',
        workspacePath: this.workspacePath,
        status: 'editing',
        message: `Updated ${fileName}`,
      },
      {
        type: 'file:open',
        agent: 'universal-fs',
        workspacePath: this.workspacePath,
        filePath,
        content: previous,
        language: guessLanguageFromPath(filePath),
        mode: 'edit',
      },
      {
        type: 'file:edit:apply',
        agent: 'universal-fs',
        workspacePath: this.workspacePath,
        filePath,
        oldContent: previous,
        newContent: current,
        linesAdded: diff.linesAdded,
        linesRemoved: diff.linesRemoved,
      },
    ]);
  }
}
