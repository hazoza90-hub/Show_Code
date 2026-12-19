import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { FileTreeNode } from '../../shared/types/events.ts';
import type {
  ProjectAnalysis,
  WorkspaceScanBundle,
} from '../../shared/types/ipc.ts';
import type { CodeGuardSettings } from '../../shared/types/settings.ts';
import { scanWorkspaceTree } from './fileSnapshotCache.ts';
import { analyzeWorkspaceProjectAsync } from './projectAnalyzer.ts';
import { auditWorkspaceCodeGuardFromAnalysis } from './codeGuardAnalyzer.ts';

interface PendingCall {
  kind: 'scan-bundle' | 'analyze-only' | 'scan-tree';
  workspacePath: string;
  resolve: (value: unknown) => void;
}

class AnalysisWorkerClient {
  private worker: Worker | null = null;
  private reqId = 0;
  private bundleSeq = 0;
  private analyzeSeq = 0;
  private treeSeq = 0;
  private activeBundleWorkspace: string | null = null;
  private readonly pending = new Map<number, PendingCall>();
  private fallbackAbort: AbortController | null = null;

  private getWorkerPath(): string | null {
    if (typeof __dirname === 'undefined') return null;
    const candidate = join(__dirname, 'analysisWorker.js');
    return existsSync(candidate) ? candidate : null;
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    const workerPath = this.getWorkerPath();
    if (!workerPath) return null;

    try {
      const worker = new Worker(workerPath);
      worker.on('message', (msg: { id: number; ok: boolean; analysis?: ProjectAnalysis | null; codeGuardReport?: WorkspaceScanBundle['codeGuardReport']; files?: FileTreeNode[] }) => {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (entry.kind === 'scan-bundle' && this.activeBundleWorkspace === entry.workspacePath) {
          this.activeBundleWorkspace = null;
        }
        if (!msg.ok) {
          entry.resolve(entry.kind === 'scan-tree' ? [] : null);
          return;
        }
        if (entry.kind === 'scan-bundle') {
          entry.resolve({
            analysis: msg.analysis ?? null,
            codeGuardReport: msg.codeGuardReport ?? null,
          } satisfies WorkspaceScanBundle);
        } else if (entry.kind === 'analyze-only') {
          entry.resolve(msg.analysis ?? null);
        } else {
          entry.resolve(msg.files ?? []);
        }
      });

      worker.on('error', () => {
        this.rejectAllPendingAndReset();
      });

      worker.on('exit', () => {
        if (this.worker === worker) {
          this.worker = null;
          this.activeBundleWorkspace = null;
          this.resolveAllPendingAsEmpty();
        }
      });

      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  private resolveAllPendingAsEmpty(): void {
    for (const entry of this.pending.values()) {
      entry.resolve(entry.kind === 'scan-tree' ? [] : null);
    }
    this.pending.clear();
  }

  private rejectAllPendingAndReset(): void {
    const old = this.worker;
    this.worker = null;
    this.activeBundleWorkspace = null;
    this.resolveAllPendingAsEmpty();
    if (old) {
      void old.terminate();
    }
  }

  private cancelPendingByKind(kind: PendingCall['kind']): void {
    for (const [id, entry] of this.pending.entries()) {
      if (entry.kind === kind) {
        this.pending.delete(id);
        entry.resolve(kind === 'scan-tree' ? [] : null);
      }
    }
  }

  async scanBundle(
    workspacePath: string,
    codeGuardSettings: CodeGuardSettings
  ): Promise<WorkspaceScanBundle | null> {
    if (!workspacePath) return null;
    const seq = ++this.bundleSeq;

    // If a different workspace is currently scanning on the worker, terminate & respawn
    // so the new project starts immediately on a clean CPU thread.
    const normTarget = workspacePath.toLowerCase();
    if (
      this.activeBundleWorkspace &&
      this.activeBundleWorkspace.toLowerCase() !== normTarget
    ) {
      this.rejectAllPendingAndReset();
    } else {
      this.cancelPendingByKind('scan-bundle');
    }

    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      this.activeBundleWorkspace = workspacePath;
      return await new Promise<WorkspaceScanBundle | null>((resolve) => {
        this.pending.set(id, {
          kind: 'scan-bundle',
          workspacePath,
          resolve: (val) => resolve(seq === this.bundleSeq ? (val as WorkspaceScanBundle | null) : null),
        });
        worker.postMessage({
          id,
          kind: 'scan-bundle',
          workspacePath,
          codeGuardSettings,
        });
      });
    }

    // In-process async fallback (used in Node unit tests where compiled worker JS is absent)
    this.fallbackAbort?.abort();
    const ctrl = new AbortController();
    this.fallbackAbort = ctrl;
    const contentOutMap = new Map<string, string>();
    const analysis = await analyzeWorkspaceProjectAsync(workspacePath, 5000, 6000, {
      respectGitignore: codeGuardSettings.respectGitignore,
      signal: ctrl.signal,
      contentOutMap,
    });
    if (!analysis || ctrl.signal.aborted || seq !== this.bundleSeq) return null;
    const codeGuardReport = auditWorkspaceCodeGuardFromAnalysis(
      workspacePath,
      analysis,
      contentOutMap,
      codeGuardSettings
    );
    return { analysis, codeGuardReport };
  }

  async analyzeOnly(
    workspacePath: string,
    respectGitignore: boolean
  ): Promise<ProjectAnalysis | null> {
    if (!workspacePath) return null;
    const seq = ++this.analyzeSeq;
    this.cancelPendingByKind('analyze-only');

    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      return await new Promise<ProjectAnalysis | null>((resolve) => {
        this.pending.set(id, {
          kind: 'analyze-only',
          workspacePath,
          resolve: (val) => resolve(seq === this.analyzeSeq ? (val as ProjectAnalysis | null) : null),
        });
        worker.postMessage({
          id,
          kind: 'analyze-only',
          workspacePath,
          respectGitignore,
        });
      });
    }

    const analysis = await analyzeWorkspaceProjectAsync(workspacePath, 5000, 6000, {
      respectGitignore,
    });
    return seq === this.analyzeSeq ? analysis : null;
  }

  async scanTree(
    workspacePath: string,
    respectGitignore: boolean
  ): Promise<FileTreeNode[]> {
    if (!workspacePath) return [];
    const seq = ++this.treeSeq;
    this.cancelPendingByKind('scan-tree');

    const worker = this.ensureWorker();
    if (worker) {
      const id = ++this.reqId;
      return await new Promise<FileTreeNode[]>((resolve) => {
        this.pending.set(id, {
          kind: 'scan-tree',
          workspacePath,
          resolve: (val) => resolve(seq === this.treeSeq ? (val as FileTreeNode[]) : []),
        });
        worker.postMessage({
          id,
          kind: 'scan-tree',
          workspacePath,
          respectGitignore,
        });
      });
    }

    await new Promise<void>((r) => setImmediate(r));
    if (seq !== this.treeSeq) return [];
    return scanWorkspaceTree(workspacePath, 12, 5000, { respectGitignore });
  }

  dispose(): void {
    this.fallbackAbort?.abort();
    this.fallbackAbort = null;
    this.rejectAllPendingAndReset();
  }
}

export const analysisWorkerClient = new AnalysisWorkerClient();
