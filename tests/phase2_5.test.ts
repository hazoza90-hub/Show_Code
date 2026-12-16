import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countLineDiff } from '../src/main/agents/parsers/parserContext.ts';
import { computeGridPanes } from '../src/renderer/src/lib/gridSlots.ts';
import { tokenizeLine } from '../src/renderer/src/lib/codeHighlighter.ts';
import {
  filterSessions,
  groupSessionsByAgent,
  groupSessionsByProject,
} from '../src/shared/lib/sessionGrouping.ts';
import type { DiscoveredSession } from '../src/shared/types/ipc.ts';

describe('Phase 2.5: Exact LCS countLineDiff', () => {
  it('counts only true added/removed lines across multi-hunk edits without inflating middle unchanged lines', () => {
    const oldLines = Array.from({ length: 100 }, (_, i) => `const line_${i} = ${i};`);
    const newLines = [...oldLines];

    // Hunk 1 at line 10: replace 2 lines with 4 lines (+4 / -2)
    newLines.splice(10, 2, 'const a = 1;', 'const b = 2;', 'const c = 3;', 'const d = 4;');
    // Unchanged 50+ lines in between!
    // Hunk 2 near line 80: replace 1 line with 3 lines (+3 / -1)
    newLines.splice(80, 1, 'const x = 10;', 'const y = 20;', 'const z = 30;');

    const diff = countLineDiff(oldLines.join('\n'), newLines.join('\n'));
    assert.equal(diff.linesAdded, 7);
    assert.equal(diff.linesRemoved, 3);
  });
});

describe('Phase 2.5: Non-destructive pane restoration', () => {
  it('restores all 10 earlier panes when switching from Cap 8 back to Scrollable', () => {
    const fullHistory = Array.from({ length: 10 }, (_, i) => `file_${i}.ts`);
    const candidates = fullHistory.map((id, idx) => ({
      id,
      lastActivityAt: idx * 1000,
      hasPendingJobs: false,
    }));

    const capped = computeGridPanes(fullHistory, candidates, {
      overflowMode: 'replace-oldest',
      maxPanes: 8,
      includeTerminalPane: true,
    });
    assert.equal(capped.length, 7);

    const restored = computeGridPanes(fullHistory, candidates, {
      overflowMode: 'scrollable',
      maxPanes: 8,
      includeTerminalPane: true,
    });
    assert.deepEqual(restored, fullHistory);
  });
});

describe('Phase 2.5: Multi-Agent Session Filtering & Grouping', () => {
  it('filters recent-5 vs active-only and groups cleanly by Agent and by Project', () => {
    const now = 1_000_000_000;
    const sample: DiscoveredSession[] = [
      {
        id: 'ag-1',
        agent: 'antigravity',
        sessionFilePath: 'a1',
        workspacePath: 'C:\\proj\\alpha',
        workspaceName: 'alpha',
        lastActiveAt: now - 5_000,
        isLive: true,
      },
      {
        id: 'cc-1',
        agent: 'claude-code',
        sessionFilePath: 'c1',
        workspacePath: 'C:\\proj\\alpha',
        workspaceName: 'alpha',
        lastActiveAt: now - 30_000,
        isLive: true,
      },
      {
        id: 'cx-old',
        agent: 'codex',
        sessionFilePath: 'x1',
        workspacePath: 'C:\\proj\\beta',
        workspaceName: 'beta',
        lastActiveAt: now - 25 * 60_000,
        isLive: false,
      },
    ];

    const recent = filterSessions(sample, 'recent-5', now);
    assert.equal(recent.length, 3);

    const activeOnly = filterSessions(sample, 'active-only', now);
    assert.equal(activeOnly.length, 2);

    const byAgent = groupSessionsByAgent(recent);
    assert.equal(byAgent.length, 3);
    assert.equal(byAgent[0].agent, 'antigravity');

    const byProject = groupSessionsByProject(recent);
    assert.equal(byProject.length, 2);
    assert.equal(byProject[0].projectName, 'alpha');
    assert.equal(byProject[0].sessions.length, 2);
  });
});

describe('Phase 2.5: Cached lossless codeHighlighter', () => {
  it('returns identical lossless tokens on cache hits', () => {
    const line = 'export async function run(x: number): Promise<string> { return `v=${x}`; }';
    const first = tokenizeLine(line);
    const second = tokenizeLine(line);
    assert.deepEqual(first, second);
    assert.equal(second.map((t) => t.text).join(''), line);
  });
});
