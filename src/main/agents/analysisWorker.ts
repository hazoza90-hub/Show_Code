import { parentPort } from 'node:worker_threads';
import type { CodeGuardSettings } from '../../shared/types/settings.ts';
import { scanWorkspaceTree } from './fileSnapshotCache.ts';
import { analyzeWorkspaceProject } from './projectAnalyzer.ts';
import { auditWorkspaceCodeGuardFromAnalysis } from './codeGuardAnalyzer.ts';

type WorkerRequest =
  | {
      id: number;
      kind: 'scan-bundle';
      workspacePath: string;
      codeGuardSettings: CodeGuardSettings;
    }
  | {
      id: number;
      kind: 'analyze-only';
      workspacePath: string;
      respectGitignore: boolean;
    }
  | {
      id: number;
      kind: 'scan-tree';
      workspacePath: string;
      respectGitignore: boolean;
    };

if (parentPort) {
  const port = parentPort;
  port.on('message', (msg: WorkerRequest) => {
    try {
      if (msg.kind === 'scan-bundle') {
        const contentOutMap = new Map<string, string>();
        const respectGitignore = msg.codeGuardSettings.respectGitignore;
        const analysis = analyzeWorkspaceProject(msg.workspacePath, 5000, 6000, {
          respectGitignore,
          contentOutMap,
        });
        const codeGuardReport = analysis
          ? auditWorkspaceCodeGuardFromAnalysis(
              msg.workspacePath,
              analysis,
              contentOutMap,
              msg.codeGuardSettings
            )
          : null;
        port.postMessage({
          id: msg.id,
          ok: true,
          analysis,
          codeGuardReport,
        });
        return;
      }

      if (msg.kind === 'analyze-only') {
        const analysis = analyzeWorkspaceProject(msg.workspacePath, 5000, 6000, {
          respectGitignore: msg.respectGitignore,
        });
        port.postMessage({
          id: msg.id,
          ok: true,
          analysis,
        });
        return;
      }

      if (msg.kind === 'scan-tree') {
        const files = scanWorkspaceTree(msg.workspacePath, 12, 5000, {
          respectGitignore: msg.respectGitignore,
        });
        port.postMessage({
          id: msg.id,
          ok: true,
          files,
        });
      }
    } catch (err) {
      port.postMessage({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
