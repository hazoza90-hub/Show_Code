import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonlSessionAdapter } from '../src/main/agents/adapters/jsonlSessionAdapter.ts';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf-8');

describe('Phase 32: Instant Event-Driven Live Project Detection (Zero Idle CPU)', () => {
  it('detects a newly created nested JSONL session immediately via fs.watch without relying on polling', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-fastwatch-'));
    const subA = join(dir, 'conv-a');
    const subB = join(dir, 'conv-b');
    mkdirSync(subA, { recursive: true });
    const f1 = join(subA, 'transcript.jsonl');
    writeFileSync(f1, `${JSON.stringify({ msg: 'initial' })}\n`, 'utf-8');

    let newest = f1;
    let dirEvents = 0;
    const received: string[] = [];

    const adapter = new JsonlSessionAdapter({
      // Very slow poll proves fs.watch triggers discovery immediately
      scanIntervalMs: 30_000,
      watchRoots: [dir],
      onDirectoryActivity: () => {
        dirEvents += 1;
      },
      findNewestFile: () => newest,
      parseLine: (entry) => [
        {
          type: 'agent:status',
          agent: 'antigravity',
          status: 'thinking',
          message: String((entry as { msg?: string }).msg ?? ''),
        },
      ],
      onEvents: (evts) => {
        for (const e of evts) {
          if (e.type === 'agent:status') received.push(e.message);
        }
      },
    });

    try {
      adapter.start();
      assert.equal(adapter.hasActiveRootWatchers(), true);
      assert.equal(received.length, 0);

      // Simulate a brand-new session starting in a nested subdirectory
      const t0 = Date.now();
      mkdirSync(subB, { recursive: true });
      const f2 = join(subB, 'transcript.jsonl');
      newest = f2;
      writeFileSync(f2, `${JSON.stringify({ msg: 'instant-new-project' })}\n`, 'utf-8');

      // Wait up to 1500ms (way faster than 30s poll interval)
      while (received.length === 0 && Date.now() - t0 < 1500) {
        await new Promise((r) => setTimeout(r, 30));
      }

      assert.ok(received.includes('instant-new-project'), `Expected instant detection, got: ${JSON.stringify(received)}`);
      assert.ok(dirEvents >= 1, 'Expected onDirectoryActivity callback to fire');
    } finally {
      adapter.stop();
      assert.equal(adapter.hasActiveRootWatchers(), false);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hydrates active turn for brand-new large (>16KB) sessions instead of skipping them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'showcode-largefresh-'));
    const f1 = join(dir, 's1.jsonl');
    const f2 = join(dir, 's2.jsonl');
    writeFileSync(f1, `${JSON.stringify({ kind: 'turn', msg: 'old' })}\n`, 'utf-8');

    let newest = f1;
    const received: Array<{ msg: string; hydrated?: boolean }> = [];

    const adapter = new JsonlSessionAdapter({
      scanIntervalMs: 30_000,
      watchRoots: [dir],
      findNewestFile: () => newest,
      isTurnStart: (entry) => (entry as { kind?: string }).kind === 'turn',
      parseLine: (entry) => [
        {
          type: 'agent:status',
          agent: 'claude-code',
          status: 'thinking',
          message: String((entry as { msg?: string }).msg ?? ''),
        },
      ],
      onEvents: (evts) => {
        for (const e of evts) {
          if (e.type === 'agent:status') {
            received.push({ msg: e.message, hydrated: e.hydrated });
          }
        }
      },
    });

    try {
      adapter.start();
      // First attach hydrates the active turn of f1; clear it before starting the fresh >20KB f2 session
      assert.ok(received.some((r) => r.msg === 'old' && r.hydrated === true));
      received.length = 0;

      // Build a fresh >20KB session file with a clear turn-start + live status entry
      const padding = 'x'.repeat(22_000);
      const lines = [
        JSON.stringify({ kind: 'turn', msg: 'large-fresh-turn', pad: padding }),
        JSON.stringify({ kind: 'status', msg: 'active-now' }),
      ];
      newest = f2;
      const t0 = Date.now();
      writeFileSync(f2, `${lines.join('\n')}\n`, 'utf-8');

      while (received.length === 0 && Date.now() - t0 < 1500) {
        await new Promise((r) => setTimeout(r, 30));
      }

      assert.ok(received.some((r) => r.msg === 'large-fresh-turn' && r.hydrated === true));
      assert.ok(received.some((r) => r.msg === 'active-now'));
    } finally {
      adapter.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires watchRoots in all three JSONL adapters and runs background discovery off the Main Thread', () => {
    for (const rel of [
      'src/main/agents/adapters/antigravityAdapter.ts',
      'src/main/agents/adapters/claudeCodeAdapter.ts',
      'src/main/agents/adapters/codexAdapter.ts',
    ]) {
      const src = read(rel);
      assert.match(src, /watchRoots:/);
      assert.match(src, /onDirectoryActivity/);
    }

    const workerSrc = read('src/main/agents/sessionWorker.ts');
    assert.match(workerSrc, /discover-all-sessions/);

    const clientSrc = read('src/main/agents/sessionWorkerClient.ts');
    assert.match(clientSrc, /async discoverAllSessions\(/);

    const orchSrc = read('src/main/agents/orchestrator.ts');
    assert.match(orchSrc, /refreshDiscoveredSessionsAsync/);
    assert.match(orchSrc, /scheduleSessionDiscovery/);
    assert.match(orchSrc, /8000/);
  });
});
