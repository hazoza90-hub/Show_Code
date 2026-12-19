import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { parseSessionHistoryEvents } from '../src/main/agents/sessionHistoryParser.ts';

describe('Phase 23: Zero-Stutter Session Worker & Idle Line Windowing', () => {
  it('parseSessionHistoryEvents parses JSONL sessions cleanly in isolation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-p23-'));
    try {
      const file = join(dir, 'local.jsonl');
      const lines = [
        JSON.stringify({
          type: 'turn:start',
          agent: 'vscode',
          promptSummary: 'Update helper',
          workspacePath: dir,
          timestamp: 1000,
        }),
        JSON.stringify({
          type: 'file:read',
          agent: 'vscode',
          filePath: join(dir, 'a.ts'),
          lineStart: 1,
          lineEnd: 20,
          timestamp: 1001,
        }),
      ];
      writeFileSync(file, lines.join('\n') + '\n', 'utf-8');

      const parsed = parseSessionHistoryEvents(
        {
          id: 'test_local_1',
          agent: 'vscode',
          sessionFilePath: file,
          workspacePath: dir,
          workspaceName: 'tmp',
          lastActiveAt: 1001,
          isLive: false,
        },
        dir,
        'last-3-turns'
      );

      assert.equal(parsed.totalTurns, 1);
      assert.equal(parsed.loadedTurns, 1);
      assert.ok(parsed.events.length >= 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires sessionWorker in vite config, main quit cleanup, orchestrator, and IPC', () => {
    const viteSrc = readFileSync(join(process.cwd(), 'electron.vite.config.ts'), 'utf-8');
    assert.ok(viteSrc.includes('sessionWorker:'));

    const mainSrc = readFileSync(join(process.cwd(), 'src', 'main', 'index.ts'), 'utf-8');
    assert.ok(mainSrc.includes('sessionWorkerClient.dispose()'));

    const orchSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'agents', 'orchestrator.ts'),
      'utf-8'
    );
    assert.ok(orchSrc.includes('listWorkspaceSessionsAsync('));
    assert.ok(orchSrc.includes('loadSessionHistoryAsync('));

    const ipcSrc = readFileSync(
      join(process.cwd(), 'src', 'main', 'ipc', 'registerIpc.ts'),
      'utf-8'
    );
    assert.ok(ipcSrc.includes('await orchestrator.listWorkspaceSessionsAsync('));
    assert.ok(ipcSrc.includes('await orchestrator.loadSessionHistoryAsync('));
  });

  it('enforces idle line windowing, stable line click handlers, and skip-mount-sync in TerminalGridPane', () => {
    const paneSrc = readFileSync(
      join(process.cwd(), 'src', 'renderer', 'src', 'components', 'editor', 'TerminalGridPane.tsx'),
      'utf-8'
    );
    assert.ok(paneSrc.includes('GRID_LINE_WINDOW_THRESHOLD'));
    assert.ok(paneSrc.includes('lastSyncedRef'));
    assert.ok(paneSrc.includes('onClickLineNum={onInspectLine}'));
    assert.equal(paneSrc.includes('renderState.lines.length > 260 && headJob !== null'), false);
    assert.equal(paneSrc.includes('onClickLine={onInspectLine ? () => onInspectLine(lineNum) : undefined}'), false);

    // Confirm zero React hooks after any return inside TerminalGridPane component
    const compStart = paneSrc.indexOf('export const TerminalGridPane = memo(');
    assert.ok(compStart > 0);
    const compBody = paneSrc.slice(compStart);
    const firstReturn = compBody.indexOf('\n  return (');
    assert.ok(firstReturn > 0);
    const afterReturn = compBody.slice(firstReturn);
    const hookMatch = afterReturn.match(/\buse(?:Memo|Callback|Effect|State|Ref|AppStore)\s*\(/);
    assert.equal(hookMatch, null, `Unexpected hook after return in TerminalGridPane: ${hookMatch?.[0] ?? ''}`);
  });

  it('paces progressive reveal timestamp AFTER commit in App.tsx', () => {
    const appSrc = readFileSync(join(process.cwd(), 'src', 'renderer', 'src', 'App.tsx'), 'utf-8');
    const tickStart = appSrc.indexOf('const tickProgressiveReveal');
    assert.ok(tickStart > 0);
    const tickSlice = appSrc.slice(tickStart, tickStart + 500);
    const ingestIdx = tickSlice.indexOf('ingestEventsBatch(nextChunk)');
    const timestampIdx = tickSlice.indexOf('lastRevealAt = performance.now()');
    assert.ok(ingestIdx > 0 && timestampIdx > ingestIdx, 'lastRevealAt must update AFTER ingestEventsBatch commits');
    assert.ok(appSrc.includes('splitHydratedRevealChunks(batch, 8)'));
  });
});
