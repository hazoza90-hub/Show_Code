import { EventEmitter } from 'node:events';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FileTreeNode, ShowCodeEvent, ShowCodeEventInput } from '../../shared/types/events';
import { buildDemoFileSpecs, ensureDemoWorkspaces, type DemoFileSpec } from './demoWorkspace.ts';

const MAX_HISTORY = 200;

function countDiffLines(oldText: string, newText: string): { added: number; removed: number } {
  const oldSet = new Map<string, number>();
  for (const line of oldText.split('\n')) {
    oldSet.set(line, (oldSet.get(line) ?? 0) + 1);
  }
  let added = 0;
  for (const line of newText.split('\n')) {
    const count = oldSet.get(line) ?? 0;
    if (count > 0) {
      oldSet.set(line, count - 1);
    } else {
      added += 1;
    }
  }
  let removed = 0;
  for (const remaining of oldSet.values()) {
    removed += remaining;
  }
  return { added, removed };
}

/**
 * Unified Event Bus that normalizes all agent and watcher activity into a single
 * zero-latency stream for subscribers and the Electron renderer window.
 */
export class UnifiedEventBus extends EventEmitter {
  private sequence = 0;
  private history: ShowCodeEvent[] = [];
  private forwarder: ((event: ShowCodeEvent) => void) | null = null;
  private batchForwarder: ((events: ShowCodeEvent[]) => void) | null = null;
  private demoTimers: NodeJS.Timeout[] = [];

  setForwarder(forwarder: ((event: ShowCodeEvent) => void) | null): void {
    this.forwarder = forwarder;
  }

  setBatchForwarder(forwarder: ((events: ShowCodeEvent[]) => void) | null): void {
    this.batchForwarder = forwarder;
  }

  emitEvent(input: ShowCodeEventInput): ShowCodeEvent {
    this.sequence += 1;
    const event: ShowCodeEvent = {
      ...input,
      id: `evt_${Date.now()}_${this.sequence}`,
      timestamp: input.timestamp ?? Date.now(),
    };

    this.history.push(event);
    if (this.history.length > MAX_HISTORY) {
      this.history.shift();
    }

    this.emit('event', event);
    if (this.forwarder) {
      this.forwarder(event);
    }
    return event;
  }

  emitEventsBatch(inputs: ShowCodeEventInput[]): ShowCodeEvent[] {
    if (inputs.length === 0) return [];
    const now = Date.now();
    const created: ShowCodeEvent[] = [];
    for (const input of inputs) {
      this.sequence += 1;
      const event: ShowCodeEvent = {
        ...input,
        id: `evt_${now}_${this.sequence}`,
        timestamp: input.timestamp ?? now,
      };
      this.history.push(event);
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      }
      created.push(event);
      this.emit('event', event);
    }

    if (this.batchForwarder) {
      this.batchForwarder(created);
    } else if (this.forwarder) {
      for (const ev of created) {
        this.forwarder(ev);
      }
    }
    return created;
  }

  getHistory(): readonly ShowCodeEvent[] {
    return this.history;
  }

  clearDemoTimers(): void {
    for (const t of this.demoTimers) {
      clearTimeout(t);
    }
    this.demoTimers = [];
  }

  /**
   * Plays a comprehensive multi-turn demo sequence through the real Main -> IPC -> Renderer pipeline.
   * Materializes a real portable temp workspace (`nova-stream-engine`) plus companion workspace
   * (`nova-shared-types`) inside `os.tmpdir()` so Code Guard, Project Graph, Code X-Ray cross-file
   * jumps, Orbital Hacker Mode (18 inner + outer zoom rings), Diff scopes, Reasoning Flow,
   * TerminalDrawer, External Project Reads, and Multi-Agent Prompts all work end-to-end.
   */
  runDemoSequence(): void {
    this.clearDemoTimers();

    let workspacePath = join(tmpdir(), 'showcode-demo', 'nova-stream-engine');
    let companionPath = join(tmpdir(), 'showcode-demo', 'nova-shared-types');
    let files: Record<string, DemoFileSpec>;
    let fileTree: FileTreeNode[];
    let protocolPath = join(companionPath, 'src', 'protocol.ts');
    let metricsSchemaPath = join(companionPath, 'src', 'metricsSchema.ts');

    try {
      const generated = ensureDemoWorkspaces();
      workspacePath = generated.workspacePath;
      companionPath = generated.companionPath;
      files = generated.files;
      fileTree = generated.fileTree;
      protocolPath = generated.companionFiles.protocolPath;
      metricsSchemaPath = generated.companionFiles.metricsSchemaPath;
    } catch {
      files = buildDemoFileSpecs();
      fileTree = [];
    }

    const fullPath = (rel: string): string => join(workspacePath, ...rel.split('/'));

    const openRead = (rel: string, lineStart = 1, lineEnd?: number): void => {
      const spec = files[rel];
      if (!spec) return;
      const lines = spec.content.split('\n').length;
      const end = lineEnd ?? Math.min(lines, 18);
      const fp = fullPath(rel);
      this.emitEvent({
        type: 'file:open',
        agent: 'demo',
        workspacePath,
        filePath: fp,
        content: spec.content,
        language: spec.language,
        mode: 'read',
        lineRange: { start: lineStart, end },
      });
      this.emitEvent({
        type: 'file:read',
        agent: 'demo',
        workspacePath,
        filePath: fp,
        content: spec.content,
        lineStart,
        lineEnd: end,
      });
    };

    const createFile = (rel: string): void => {
      const spec = files[rel];
      if (!spec) return;
      this.emitEvent({
        type: 'file:create',
        agent: 'demo',
        workspacePath,
        filePath: fullPath(rel),
        content: spec.content,
        language: spec.language,
      });
    };

    const editFile = (
      rel: string,
      fromContent: string,
      toContent: string,
      summary: string,
      lineStart = 1,
      lineEnd = 16
    ): void => {
      const spec = files[rel];
      if (!spec) return;
      const fp = fullPath(rel);
      const { added, removed } = countDiffLines(fromContent, toContent);
      this.emitEvent({
        type: 'file:open',
        agent: 'demo',
        workspacePath,
        filePath: fp,
        content: fromContent,
        language: spec.language,
        mode: 'edit',
        lineRange: { start: lineStart, end: lineEnd },
      });
      this.emitEvent({
        type: 'file:edit:start',
        agent: 'demo',
        workspacePath,
        filePath: fp,
        lineStart,
        lineEnd,
        summary,
      });
      this.emitEvent({
        type: 'file:edit:apply',
        agent: 'demo',
        workspacePath,
        filePath: fp,
        oldContent: fromContent,
        newContent: toContent,
        linesAdded: added,
        linesRemoved: removed,
        lineStart,
        lineEnd,
      });
    };

    const schedule = (delayMs: number, fn: () => void): void => {
      this.demoTimers.push(setTimeout(fn, delayMs));
    };

    // Stage 0: Workspace detection + Turn 1 start + deep thinking
    schedule(0, () => {
      this.emitEvent({
        type: 'workspace:detected',
        agent: 'demo',
        workspacePath,
        files: fileTree,
      });
      this.emitEvent({
        type: 'turn:start',
        agent: 'demo',
        workspacePath,
        promptSummary: 'Upgrade stream pipeline with metrics, audit security, and verify tests',
        fullText:
          'Audit nova-stream-engine architecture, add LatencyTracker & ThroughputMeter metrics, refactor StreamDispatcher to a bounded 256-frame ring buffer, inspect auth/pipeline security, and run unit tests.',
      });
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'thinking',
        model: 'Gemini 4 Neon',
        message: 'Analyzing StreamDispatcher buffering & latency pipeline...',
        fullText: [
          '1. Inspect stream.config.json, shared contracts, and queue primitives.',
          '2. Map cross-file dependencies across API, pipeline, metrics, and UI badge.',
          '3. Create LatencyTracker, ThroughputMeter, and healthCheck modules.',
          '4. Refactor StreamDispatcher and verify overflow accounting with unit tests.',
        ].join('\n'),
      });
    });

    // Stage 1: Symbol search + config/core reads + cursor spotlight + external companion read
    schedule(600, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'searching',
        model: 'Gemini 4 Neon',
        message: 'Searching StreamDispatcher & auth references...',
      });
      this.emitEvent({
        type: 'agent:search',
        agent: 'demo',
        workspacePath,
        query: 'StreamDispatcher|resolveAuthHeader',
        matchesCount: 8,
      });
      openRead('src/config/stream.config.json', 2, 8);
      openRead('src/core/contracts.ts', 1, 17);
      openRead('src/core/eventQueue.ts', 1, 20);
      openRead('src/utils/ringBuffer.ts', 1, 18);
      this.emitEvent({
        type: 'file:cursor',
        agent: 'demo',
        workspacePath,
        filePath: fullPath('src/core/contracts.ts'),
        line: 7,
        endLine: 12,
      });
      this.emitEvent({
        type: 'workspace:external-read',
        agent: 'demo',
        workspacePath,
        externalWorkspacePath: companionPath,
        externalWorkspaceName: 'nova-shared-types',
        filePath: protocolPath,
        lineStart: 1,
        lineEnd: 9,
      });
      this.emitEvent({
        type: 'workspace:external-read',
        agent: 'demo',
        workspacePath,
        externalWorkspacePath: companionPath,
        externalWorkspaceName: 'nova-shared-types',
        filePath: metricsSchemaPath,
        lineStart: 1,
        lineEnd: 5,
      });
    });

    // Stage 2: Broad multi-language reads (pinned cleanly at top while reading!)
    schedule(2200, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'reading',
        model: 'Gemini 4 Neon',
        message: 'Inspecting API gateway, pipeline, UI badge, and benchmark scripts',
      });
      openRead('src/api/httpClient.ts', 1, 10);
      openRead('src/api/wsGateway.ts', 1, 14);
      openRead('src/pipeline/retryPolicy.ts', 1, 13);
      openRead('src/pipeline/batchRouter.ts', 5, 25);
      openRead('src/ui/StatusBadge.tsx', 1, 12);
      openRead('src/styles/theme.css', 1, 9);
      openRead('scripts/benchmark.py', 1, 11);
      openRead('README.md', 1, 9);
      openRead('src/legacy/oldEmitter.ts', 1, 4);
    });

    // Stage 3: Create new metrics & healthCheck modules (after brief cooldown drop)
    schedule(6000, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'editing',
        model: 'Gemini 4 Neon',
        message: 'Creating LatencyTracker, ThroughputMeter & healthCheck modules',
        fullText: 'Adding rolling-window latency tracker, byte throughput meter, and endpoint health probe.',
      });
      createFile('src/metrics/LatencyTracker.ts');
      createFile('src/metrics/ThroughputMeter.ts');
      createFile('src/core/healthCheck.ts');
    });

    // Stage 4: Turn 1 edits (triggers real diffs + live Code Guard alert on authToken.ts!)
    schedule(7400, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'editing',
        model: 'Gemini 4 Neon',
        message: 'Refactoring StreamDispatcher, pipeline guards, logger & auth token',
        fullText:
          'Bounding queue depth to 256 frames, attaching LatencyTracker metrics, updating backpressure thresholds, and syncing unit tests.',
      });
      editFile(
        'src/core/StreamDispatcher.ts',
        files['src/core/StreamDispatcher.ts']!.content,
        files['src/core/StreamDispatcher.ts']!.editV1!,
        'Add DispatchMetrics and bounded 256-frame ring buffer',
        11,
        34
      );
      editFile(
        'src/pipeline/backpressure.ts',
        files['src/pipeline/backpressure.ts']!.content,
        files['src/pipeline/backpressure.ts']!.editV1!,
        'Adjust backpressure threshold to 80% and guard callback',
        4,
        13
      );
      editFile(
        'src/utils/logger.ts',
        files['src/utils/logger.ts']!.content,
        files['src/utils/logger.ts']!.editV1!,
        'Document logger migration follow-up',
        1,
        4
      );
      editFile(
        'src/security/authToken.ts',
        files['src/security/authToken.ts']!.content,
        files['src/security/authToken.ts']!.editV1!,
        'Check auth token fallback path (triggers live security guard)',
        4,
        10
      );
      editFile(
        'tests/stream.test.ts',
        files['tests/stream.test.ts']!.content,
        files['tests/stream.test.ts']!.editV1!,
        'Assert overflow accounting & stage burst test',
        7,
        18
      );
    });

    // Stage 5: Terminal Run #1 (fails with stderr + exitCode 1)
    schedule(10600, () => {
      const sessionId = 'demo_term_1';
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'running',
        model: 'Gemini 4 Neon',
        message: 'Running unit tests to verify overflow accounting...',
      });
      this.emitEvent({
        type: 'terminal:run',
        agent: 'demo',
        workspacePath,
        sessionId,
        cwd: workspacePath,
        command: 'npm test -- StreamDispatcher LatencyTracker',
      });

      schedule(350, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: '> nova-stream-engine@1.4.0 test',
        });
      });

      schedule(750, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stderr',
          chunk: '✖ TypeError: dispatcher.getDroppedFrames is not a function (tests/stream.test.ts:13)',
          exitCode: 1,
        });
      });
    });

    // Stage 6: Turn 2 — swarm recalls bots, fixes failure, mixes active edit + security alert + active read
    schedule(12800, () => {
      this.emitEvent({
        type: 'turn:start',
        agent: 'demo',
        workspacePath,
        promptSummary: 'Fix droppedFrames test failure, harden secretsLoader, and clean legacy emitter',
        fullText:
          'Resolve the TypeError reported by tests/stream.test.ts, add dropped-frame tracking inside StreamDispatcher, add masking helper in secretsLoader.ts, and remove deprecated src/legacy/oldEmitter.ts.',
      });
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'fixing',
        model: 'Gemini 4 Neon',
        message: 'Fixing StreamDispatcher.getDroppedFrames() & removing oldEmitter.ts',
        fullText: [
          'Detected missing getDroppedFrames() counter after Turn 1 test failure.',
          'Adding droppedFrames eviction accounting in StreamDispatcher.ts,',
          'adding maskSecretValue() in secretsLoader.ts, and deleting deprecated oldEmitter.ts.',
        ].join('\n'),
      });
      editFile(
        'src/core/StreamDispatcher.ts',
        files['src/core/StreamDispatcher.ts']!.editV1!,
        files['src/core/StreamDispatcher.ts']!.editV2!,
        'Track evicted frames and expose getDroppedFrames()',
        12,
        42
      );
      editFile(
        'src/security/secretsLoader.ts',
        files['src/security/secretsLoader.ts']!.content,
        files['src/security/secretsLoader.ts']!.editV1!,
        'Trim env secrets and add maskSecretValue helper',
        3,
        14
      );
      const legacyPath = fullPath('src/legacy/oldEmitter.ts');
      try {
        unlinkSync(legacyPath);
      } catch {
        // Ignore if already removed
      }
      this.emitEvent({
        type: 'file:delete',
        agent: 'demo',
        workspacePath,
        filePath: legacyPath,
      });
      this.emitEvent({
        type: 'workspace:activity-prompt',
        agent: 'demo',
        workspacePath,
        targetWorkspacePath: companionPath,
        targetWorkspaceName: 'nova-shared-types',
        targetAgent: 'claude-code',
        summary: 'Updating shared protocol v2 schema',
      });
      // Re-read StatusBadge alongside active edits so Cinema priority pins: Edit > Security > Read
      openRead('src/ui/StatusBadge.tsx', 1, 12);
    });

    // Stage 7: Terminal Run #2 (passes cleanly + Python benchmark)
    schedule(15600, () => {
      const sessionId = 'demo_term_2';
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'running',
        model: 'Gemini 4 Neon',
        message: 'Re-running test suite and Python benchmark...',
      });
      this.emitEvent({
        type: 'terminal:run',
        agent: 'demo',
        workspacePath,
        sessionId,
        cwd: workspacePath,
        command: 'npm test -- --coverage && python scripts/benchmark.py',
      });

      schedule(350, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: '✔ LatencyTracker averages samples accurately (0.6ms)',
        });
      });

      schedule(750, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: '✔ StreamDispatcher bounds queue at 256 frames & reports droppedFrames=0 (1.1ms)',
        });
      });

      schedule(1150, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: 'nova-bench total=249500 elapsed=0.04ms',
          exitCode: 0,
        });
      });
    });

    // Stage 8: Idle completion result node (after cooldown, all files flow together seamlessly!)
    schedule(17900, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'idle',
        model: 'Gemini 4 Neon',
        message: 'Completed 2-turn upgrade across 22 files — tests passed.',
        fullText: [
          'Demo finished — every ShowCode view is now live with real data:',
          '- Activity Timeline: 2 grouped turns (Sequential & By Turn)',
          '- Reasoning Flow: Prompt, Thinking, Inspect, Edit, Command (exit 1 -> 0), Result',
          '- Code Guard: Security, Reliability, Architecture & Hygiene issues detected live',
          '- Project Graph & Code X-Ray: Real cross-file TS/TSX/JSON/CSS/Python relations',
          '- Orbital Hacker Mode & Grid: 21 active files filling all inner & outer zoom slots',
        ].join('\n'),
      });
    });
  }
}

export const eventBus = new UnifiedEventBus();
