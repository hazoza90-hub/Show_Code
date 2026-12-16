import { EventEmitter } from 'node:events';
import type { ShowCodeEvent, ShowCodeEventInput } from '../../shared/types/events';

const MAX_HISTORY = 200;

/**
 * Unified Event Bus that normalizes all agent and watcher activity into a single
 * zero-latency stream for subscribers and the Electron renderer window.
 */
export class UnifiedEventBus extends EventEmitter {
  private sequence = 0;
  private history: ShowCodeEvent[] = [];
  private forwarder: ((event: ShowCodeEvent) => void) | null = null;
  private demoTimers: NodeJS.Timeout[] = [];

  setForwarder(forwarder: ((event: ShowCodeEvent) => void) | null): void {
    this.forwarder = forwarder;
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
   * Plays a realistic 6-step sample sequence through the real Main -> IPC -> Renderer pipeline
   * so Phase 1 can be visually verified end-to-end before Phase 2 agent adapters are wired.
   */
  runDemoSequence(): void {
    this.clearDemoTimers();

    const workspacePath = 'C:\\Users\\dev\\Projects\\nova-stream-engine';
    const sampleOld = [
      "import { EventEmitter } from 'node:events';",
      '',
      'export class StreamDispatcher extends EventEmitter {',
      '  private queue: string[] = [];',
      '',
      '  dispatch(payload: string): void {',
      '    this.queue.push(payload);',
      '    console.log("queued:", payload);',
      '  }',
      '}',
      '',
    ].join('\n');

    const sampleNew = [
      "import { EventEmitter } from 'node:events';",
      '',
      'export interface DispatchMetrics {',
      '  latencyMs: number;',
      '  deliveredAt: number;',
      '}',
      '',
      'export class StreamDispatcher extends EventEmitter {',
      '  private readonly maxBuffer = 256;',
      '  private queue: string[] = [];',
      '',
      '  dispatch(payload: string): DispatchMetrics {',
      '    const started = performance.now();',
      '    if (this.queue.length >= this.maxBuffer) {',
      '      this.queue.shift();',
      '    }',
      '    this.queue.push(payload);',
      "    this.emit('frame', payload);",
      '    return {',
      '      latencyMs: Math.round((performance.now() - started) * 100) / 100,',
      '      deliveredAt: Date.now(),',
      '    };',
      '  }',
      '}',
      '',
    ].join('\n');

    const configSample = [
      '{',
      '  "stream": {',
      '    "zeroLatency": true,',
      '    "maxBufferFrames": 256,',
      '    "transport": "ipc-direct",',
      '    "apiKey": "sk-live-9842a7f91c0e4b2d"',
      '  }',
      '}',
      '',
    ].join('\n');

    const latencyTrackerCode = [
      'export interface LatencySample {',
      '  op: string;',
      '  durationMs: number;',
      '  recordedAt: number;',
      '}',
      '',
      'export class LatencyTracker {',
      '  private samples: LatencySample[] = [];',
      '',
      '  record(op: string, durationMs: number): void {',
      '    this.samples.push({ op, durationMs, recordedAt: Date.now() });',
      '    if (this.samples.length > 100) {',
      '      this.samples.shift();',
      '    }',
      '  }',
      '',
      '  averageMs(): number {',
      '    if (this.samples.length === 0) return 0;',
      '    const sum = this.samples.reduce((acc, s) => acc + s.durationMs, 0);',
      '    return Math.round((sum / this.samples.length) * 100) / 100;',
      '  }',
      '}',
      '',
    ].join('\n');

    const schedule = (delayMs: number, fn: () => void): void => {
      this.demoTimers.push(setTimeout(fn, delayMs));
    };

    schedule(0, () => {
      this.emitEvent({
        type: 'workspace:detected',
        agent: 'demo',
        workspacePath,
        files: [
          {
            name: 'src',
            path: `${workspacePath}\\src`,
            type: 'directory',
            children: [
              {
                name: 'metrics',
                path: `${workspacePath}\\src\\metrics`,
                type: 'directory',
                children: [
                  {
                    name: 'LatencyTracker.ts',
                    path: `${workspacePath}\\src\\metrics\\LatencyTracker.ts`,
                    type: 'file',
                    status: 'idle',
                  },
                ],
              },
              {
                name: 'StreamDispatcher.ts',
                path: `${workspacePath}\\src\\StreamDispatcher.ts`,
                type: 'file',
                status: 'idle',
              },
              {
                name: 'stream.config.json',
                path: `${workspacePath}\\src\\stream.config.json`,
                type: 'file',
                status: 'idle',
              },
            ],
          },
          {
            name: 'package.json',
            path: `${workspacePath}\\package.json`,
            type: 'file',
            status: 'idle',
          },
        ],
      });
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'thinking',
        model: 'Gemini 4 Neon',
        message: 'Analyzing StreamDispatcher buffering & latency pipeline...',
      });
    });

    schedule(550, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'reading',
        model: 'Gemini 4 Neon',
        message: 'Scanning src/stream.config.json',
      });
      this.emitEvent({
        type: 'file:open',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\stream.config.json`,
        content: configSample,
        language: 'json',
        mode: 'read',
        lineRange: { start: 2, end: 7 },
      });
      this.emitEvent({
        type: 'file:read',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\stream.config.json`,
        content: configSample,
        lineStart: 2,
        lineEnd: 7,
      });
    });

    schedule(1200, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'editing',
        model: 'Gemini 4 Neon',
        message: 'Creating src/metrics/LatencyTracker.ts',
      });
      this.emitEvent({
        type: 'file:create',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\metrics\\LatencyTracker.ts`,
        content: latencyTrackerCode,
        language: 'typescript',
      });
    });

    schedule(2100, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'editing',
        model: 'Gemini 4 Neon',
        message: 'Refactoring StreamDispatcher.ts with bounded ring buffer & metrics',
      });
      this.emitEvent({
        type: 'file:open',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\StreamDispatcher.ts`,
        content: sampleOld,
        language: 'typescript',
        mode: 'edit',
        lineRange: { start: 3, end: 10 },
      });
      this.emitEvent({
        type: 'file:edit:start',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\StreamDispatcher.ts`,
        lineStart: 3,
        lineEnd: 10,
        summary: 'Add DispatchMetrics and ring-buffer bound',
      });
    });

    schedule(2600, () => {
      this.emitEvent({
        type: 'file:edit:apply',
        agent: 'demo',
        workspacePath,
        filePath: `${workspacePath}\\src\\StreamDispatcher.ts`,
        oldContent: sampleOld,
        newContent: sampleNew,
        linesAdded: 16,
        linesRemoved: 2,
      });
    });

    schedule(5200, () => {
      const sessionId = 'demo_term_1';
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'running',
        model: 'Gemini 4 Neon',
        message: 'Running unit tests to verify zero-latency dispatch',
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
          chunk: '> showcode-demo@1.0.0 test',
        });
      });

      schedule(750, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: '✔ LatencyTracker averages samples accurately (0.6ms)',
        });
      });

      schedule(1150, () => {
        this.emitEvent({
          type: 'terminal:output',
          agent: 'demo',
          workspacePath,
          sessionId,
          stream: 'stdout',
          chunk: '✔ StreamDispatcher bounds queue at 256 frames & emits metrics (1.1ms)',
          exitCode: 0,
        });
      });
    });

    schedule(7200, () => {
      this.emitEvent({
        type: 'agent:status',
        agent: 'demo',
        workspacePath,
        status: 'idle',
        model: 'Gemini 4 Neon',
        message: 'Completed LatencyTracker & StreamDispatcher upgrade — tests passed.',
      });
    });
  }
}

export const eventBus = new UnifiedEventBus();
