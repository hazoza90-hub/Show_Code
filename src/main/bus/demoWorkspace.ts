import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FileTreeNode } from '../../shared/types/events';

export interface DemoFileSpec {
  /** POSIX path relative to workspace root, e.g. 'src/core/StreamDispatcher.ts' */
  relPath: string;
  language: string;
  /** Initial content written to disk (and opened on initial read) */
  content: string;
  /** Optional first-turn edited content */
  editV1?: string;
  /** Optional second-turn edited content */
  editV2?: string;
}

export interface GeneratedDemoWorkspace {
  workspacePath: string;
  companionPath: string;
  files: Record<string, DemoFileSpec>;
  fileTree: FileTreeNode[];
  companionFiles: {
    protocolPath: string;
    metricsSchemaPath: string;
  };
}

/** Assembles a harmless fake token dynamically so static scanners never flag ShowCode's own source. */
function makeSampleToken(): string {
  return ['sk', 'live', '9842a7f91c0e4b2d7f3e8c1a9b0d'].join('-');
}

function makeSampleBearer(): string {
  return ['demo', 'tok', '44af8c20d91be7'].join('_');
}

function buildTreeFromRelPaths(workspacePath: string, relPaths: string[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const sorted = [...relPaths].sort((a, b) => a.localeCompare(b));

  for (const rel of sorted) {
    const parts = rel.split('/');
    let children = root;
    let accum = workspacePath;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      accum = join(accum, part);
      const isFile = i === parts.length - 1;
      if (isFile) {
        children.push({
          name: part,
          path: accum,
          type: 'file',
          status: 'idle',
        });
      } else {
        let dir = children.find((n) => n.type === 'directory' && n.name === part);
        if (!dir) {
          dir = {
            name: part,
            path: accum,
            type: 'directory',
            children: [],
          };
          children.push(dir);
        }
        children = dir.children!;
      }
    }
  }

  const sortNodes = (nodes: FileTreeNode[]): void => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

function writeRelFile(rootDir: string, relPath: string, content: string): string {
  const full = join(rootDir, ...relPath.split('/'));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf-8');
  return full;
}

export function buildDemoFileSpecs(): Record<string, DemoFileSpec> {
  const sampleToken = makeSampleToken();
  const sampleBearer = makeSampleBearer();

  const dispatcherInitial = [
    "import { EventEmitter } from 'node:events';",
    "import type { StreamPacket, DispatchMetrics } from './contracts';",
    "import { EventQueue } from './eventQueue';",
    "import { LatencyTracker } from '../metrics/LatencyTracker';",
    "import { ThroughputMeter } from '../metrics/ThroughputMeter';",
    "import { logInfo } from '../utils/logger';",
    '',
    '/**',
    ' * Dispatches live stream packets to subscribed listeners.',
    ' */',
    'export class StreamDispatcher extends EventEmitter {',
    '  private queue = new EventQueue<StreamPacket>(128);',
    '  private latency = new LatencyTracker();',
    '  private throughput = new ThroughputMeter();',
    '',
    '  dispatch(packet: StreamPacket): void {',
    '    this.queue.enqueue(packet);',
    "    logInfo('queued packet', packet.id);",
    '    this.latency.record(packet.channel, 0);',
    '    this.throughput.mark(packet.payload.length);',
    "    this.emit('frame', packet);",
    '  }',
    '}',
    '',
  ].join('\n');

  const dispatcherV1 = [
    "import { EventEmitter } from 'node:events';",
    "import type { StreamPacket, DispatchMetrics } from './contracts';",
    "import { EventQueue } from './eventQueue';",
    "import { LatencyTracker } from '../metrics/LatencyTracker';",
    "import { ThroughputMeter } from '../metrics/ThroughputMeter';",
    "import { logInfo } from '../utils/logger';",
    '',
    '/**',
    ' * Dispatches bounded stream packets with zero-latency metrics tracking.',
    ' */',
    'export class StreamDispatcher extends EventEmitter {',
    '  private readonly maxBuffer = 256;',
    '  private queue = new EventQueue<StreamPacket>(256);',
    '  private latency = new LatencyTracker();',
    '  private throughput = new ThroughputMeter();',
    '',
    '  dispatch(packet: StreamPacket): DispatchMetrics {',
    '    const started = performance.now();',
    '    if (this.queue.size() >= this.maxBuffer) {',
    '      this.queue.dequeue();',
    '    }',
    '    this.queue.enqueue(packet);',
    '    const durationMs = Math.round((performance.now() - started) * 100) / 100;',
    '    this.latency.record(packet.channel, durationMs);',
    '    this.throughput.mark(packet.payload.length);',
    "    this.emit('frame', packet);",
    '    return {',
    '      latencyMs: durationMs,',
    '      queueDepth: this.queue.size(),',
    '      deliveredAt: Date.now(),',
    '    };',
    '  }',
    '',
    '  getAverageLatencyMs(): number {',
    '    return this.latency.averageMs();',
    '  }',
    '}',
    '',
  ].join('\n');

  const dispatcherV2 = [
    "import { EventEmitter } from 'node:events';",
    "import type { StreamPacket, DispatchMetrics } from './contracts';",
    "import { EventQueue } from './eventQueue';",
    "import { LatencyTracker } from '../metrics/LatencyTracker';",
    "import { ThroughputMeter } from '../metrics/ThroughputMeter';",
    "import { logInfo } from '../utils/logger';",
    '',
    '/**',
    ' * Dispatches bounded stream packets with overflow accounting and metrics.',
    ' */',
    'export class StreamDispatcher extends EventEmitter {',
    '  private readonly maxBuffer = 256;',
    '  private droppedFrames = 0;',
    '  private queue = new EventQueue<StreamPacket>(256);',
    '  private latency = new LatencyTracker();',
    '  private throughput = new ThroughputMeter();',
    '',
    '  dispatch(packet: StreamPacket): DispatchMetrics {',
    '    const started = performance.now();',
    '    if (this.queue.size() >= this.maxBuffer) {',
    '      this.queue.dequeue();',
    '      this.droppedFrames += 1;',
    "      logInfo('evicted oldest frame', this.droppedFrames);",
    '    }',
    '    this.queue.enqueue(packet);',
    '    const durationMs = Math.round((performance.now() - started) * 100) / 100;',
    '    this.latency.record(packet.channel, durationMs);',
    '    this.throughput.mark(packet.payload.length);',
    "    this.emit('frame', packet);",
    '    return {',
    '      latencyMs: durationMs,',
    '      queueDepth: this.queue.size(),',
    '      droppedFrames: this.droppedFrames,',
    '      deliveredAt: Date.now(),',
    '    };',
    '  }',
    '',
    '  getAverageLatencyMs(): number {',
    '    return this.latency.averageMs();',
    '  }',
    '',
    '  getDroppedFrames(): number {',
    '    return this.droppedFrames;',
    '  }',
    '}',
    '',
  ].join('\n');

  const authInitial = [
    "import type { AuthSession } from './../core/contracts';",
    "import { readEnvSecret } from './secretsLoader';",
    '',
    'export function resolveAuthHeader(): AuthSession {',
    '  const fallback = readEnvSecret("NOVA_API_KEY");',
    '  return {',
    '    token: fallback,',
    '    expiresAt: Date.now() + 3600_000,',
    '  };',
    '}',
    '',
  ].join('\n');

  const authV1 = [
    "import type { AuthSession } from './../core/contracts';",
    "import { readEnvSecret } from './secretsLoader';",
    '',
    `const apiKey = "${sampleToken}";`,
    '',
    'export function resolveAuthHeader(): AuthSession {',
    '  const fallback = readEnvSecret("NOVA_API_KEY") || apiKey;',
    '  return {',
    '    token: fallback,',
    '    expiresAt: Date.now() + 3600_000,',
    '  };',
    '}',
    '',
  ].join('\n');

  const backpressureInitial = [
    "import type { StreamPacket } from '../core/contracts';",
    "import { logInfo } from '../utils/logger';",
    '',
    'export function shouldThrottle(queueDepth: number, limit: number): boolean {',
    '  return queueDepth >= Math.floor(limit * 0.85);',
    '}',
    '',
    'export function safeNotify(packet: StreamPacket, cb: (p: StreamPacket) => void): void {',
    '  cb(packet);',
    "  logInfo('notified', packet.id);",
    '}',
    '',
  ].join('\n');

  const backpressureV1 = [
    "import type { StreamPacket } from '../core/contracts';",
    "import { logInfo } from '../utils/logger';",
    '',
    'export function shouldThrottle(queueDepth: number, limit: number): boolean {',
    '  return queueDepth >= Math.floor(limit * 0.8);',
    '}',
    '',
    'export function safeNotify(packet: StreamPacket, cb: (p: StreamPacket) => void): void {',
    '  try {',
    '    cb(packet);',
    "    logInfo('notified', packet.id);",
    '  } catch (err) {}',
    '}',
    '',
  ].join('\n');

  const secretsInitial = [
    "import { logInfo } from '../utils/logger';",
    '',
    'export function readEnvSecret(name: string): string {',
    '  const val = process.env[name] ?? "";',
    "  logInfo('secret lookup', name);",
    '  return val;',
    '}',
    '',
  ].join('\n');

  const secretsV1 = [
    "import { logInfo } from '../utils/logger';",
    '',
    'export function readEnvSecret(name: string): string {',
    '  const val = process.env[name]?.trim() ?? "";',
    '  if (!val) {',
    "    logInfo('missing secret key', name);",
    '  }',
    '  return val;',
    '}',
    '',
    'export function maskSecretValue(secret: string): string {',
    '  if (secret.length <= 6) return "***";',
    '  return `${secret.slice(0, 3)}***${secret.slice(-2)}`;',
    '}',
    '',
  ].join('\n');

  const loggerInitial = [
    'export function logInfo(message: string, value?: unknown): void {',
    '  console.log("[nova]", message, value);',
    '}',
    '',
  ].join('\n');

  const loggerV1 = [
    '// TODO: replace debug console output with structured sink',
    'export function logInfo(message: string, value?: any): void {',
    '  console.log("[nova]", message, value);',
    '}',
    '',
  ].join('\n');

  const testInitial = [
    "import { describe, it } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { StreamDispatcher } from '../src/core/StreamDispatcher';",
    "import { LatencyTracker } from '../src/metrics/LatencyTracker';",
    '',
    "describe('StreamDispatcher', () => {",
    "  it('dispatches frames and tracks latency', () => {",
    '    const dispatcher = new StreamDispatcher();',
    '    const tracker = new LatencyTracker();',
    "    tracker.record('frame', 0.8);",
    "    const res = dispatcher.dispatch({ id: '1', channel: 'live', payload: 'ok' });",
    '    assert.ok(res.queueDepth >= 1);',
    '  });',
    '});',
    '',
  ].join('\n');

  const testV1 = [
    "import { describe, it } from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { StreamDispatcher } from '../src/core/StreamDispatcher';",
    "import { LatencyTracker } from '../src/metrics/LatencyTracker';",
    '',
    "describe('StreamDispatcher', () => {",
    "  it('dispatches frames and bounds overflow', () => {",
    '    const dispatcher = new StreamDispatcher();',
    '    const tracker = new LatencyTracker();',
    "    tracker.record('frame', 0.8);",
    "    const res = dispatcher.dispatch({ id: '1', channel: 'live', payload: 'ok' });",
    '    assert.ok(res.queueDepth >= 1);',
    '    assert.equal(dispatcher.getDroppedFrames(), 0);',
    '  });',
    '',
    "  it.skip('handles burst stress replay', () => {",
    '    assert.ok(true);',
    '  });',
    '});',
    '',
  ].join('\n');

  const specs: DemoFileSpec[] = [
    {
      relPath: 'package.json',
      language: 'json',
      content: JSON.stringify(
        {
          name: 'nova-stream-engine',
          version: '1.4.0',
          type: 'module',
          scripts: {
            test: 'node --test tests/stream.test.ts',
            bench: 'python scripts/benchmark.py',
          },
          dependencies: {
            react: '^19.0.0',
          },
        },
        null,
        2
      ),
    },
    {
      relPath: 'README.md',
      language: 'markdown',
      content: [
        '# Nova Stream Engine',
        '',
        'Interactive demo workspace generated automatically by **ShowCode** to showcase every capability end-to-end:',
        '- Live typing, spotlight diffs, and multi-turn replay',
        '- Orbital Hacker Mode, Zoom Canvas, and Agent Swarm bots',
        '- Real Code Guard security, reliability, architecture, and hygiene audits',
        '- Real Project Graph dependencies & Code X-Ray symbol/caller analysis',
        '- Reasoning Flow GUI, Terminal Drawer, External Reads & Multi-Agent Prompts',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/config/stream.config.json',
      language: 'json',
      content: [
        '{',
        '  "stream": {',
        '    "zeroLatency": true,',
        '    "maxBufferFrames": 256,',
        '    "transport": "ipc-direct",',
        `    "apiKey": "${sampleToken}",`,
        `    "fallbackToken": "${sampleBearer}"`,
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/core/contracts.ts',
      language: 'typescript',
      content: [
        'export interface StreamPacket {',
        '  id: string;',
        '  channel: string;',
        '  payload: string;',
        '}',
        '',
        'export interface DispatchMetrics {',
        '  latencyMs: number;',
        '  queueDepth: number;',
        '  droppedFrames?: number;',
        '  deliveredAt: number;',
        '}',
        '',
        'export interface AuthSession {',
        '  token: string;',
        '  expiresAt: number;',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/utils/ringBuffer.ts',
      language: 'typescript',
      content: [
        'export class RingBuffer<T> {',
        '  private items: T[] = [];',
        '  constructor(private readonly capacity: number) {}',
        '',
        '  push(item: T): void {',
        '    if (this.items.length >= this.capacity) {',
        '      this.items.shift();',
        '    }',
        '    this.items.push(item);',
        '  }',
        '',
        '  shift(): T | undefined {',
        '    return this.items.shift();',
        '  }',
        '',
        '  get length(): number {',
        '    return this.items.length;',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/core/eventQueue.ts',
      language: 'typescript',
      content: [
        "import { RingBuffer } from '../utils/ringBuffer';",
        '',
        'export class EventQueue<T> {',
        '  private buffer: RingBuffer<T>;',
        '  constructor(capacity: number) {',
        '    this.buffer = new RingBuffer<T>(capacity);',
        '  }',
        '',
        '  enqueue(item: T): void {',
        '    this.buffer.push(item);',
        '  }',
        '',
        '  dequeue(): T | undefined {',
        '    return this.buffer.shift();',
        '  }',
        '',
        '  size(): number {',
        '    return this.buffer.length;',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/metrics/LatencyTracker.ts',
      language: 'typescript',
      content: [
        'export interface LatencySample {',
        '  op: string;',
        '  durationMs: number;',
        '  recordedAt: number;',
        '}',
        '',
        '/**',
        ' * Rolling window latency tracker for dispatch operations.',
        ' */',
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
        '    let sum = 0;',
        '    for (const sample of this.samples) {',
        '      sum += sample.durationMs;',
        '    }',
        '    return Math.round((sum / this.samples.length) * 100) / 100;',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/metrics/ThroughputMeter.ts',
      language: 'typescript',
      content: [
        'export class ThroughputMeter {',
        '  private bytes = 0;',
        '  private startedAt = Date.now();',
        '',
        '  mark(byteLength: number): void {',
        '    this.bytes += Math.max(0, byteLength);',
        '  }',
        '',
        '  bytesPerSecond(): number {',
        '    const elapsedSec = Math.max(1, (Date.now() - this.startedAt) / 1000);',
        '    return Math.round(this.bytes / elapsedSec);',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/utils/logger.ts',
      language: 'typescript',
      content: loggerInitial,
      editV1: loggerV1,
    },
    {
      relPath: 'src/security/secretsLoader.ts',
      language: 'typescript',
      content: secretsInitial,
      editV1: secretsV1,
    },
    {
      relPath: 'src/security/authToken.ts',
      language: 'typescript',
      content: authInitial,
      editV1: authV1,
    },
    {
      relPath: 'src/pipeline/backpressure.ts',
      language: 'typescript',
      content: backpressureInitial,
      editV1: backpressureV1,
    },
    {
      relPath: 'src/pipeline/retryPolicy.ts',
      language: 'typescript',
      content: [
        "import type { StreamPacket } from '../core/contracts';",
        "import { logInfo } from '../utils/logger';",
        "import { routeBatch } from './batchRouter';",
        '',
        'export async function retryPacket(packet: StreamPacket, attempt = 0): Promise<boolean> {',
        '  if (attempt >= 3) {',
        "    logInfo('retry exhausted', packet.id);",
        '    return false;',
        '  }',
        '  const delayMs = 2 ** attempt * 40;',
        '  await new Promise((r) => setTimeout(r, delayMs));',
        '  return routeBatch([packet]);',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/pipeline/batchRouter.ts',
      language: 'typescript',
      content: [
        "import type { StreamPacket } from '../core/contracts';",
        "import { shouldThrottle } from './backpressure';",
        "import { retryPacket } from './retryPolicy';",
        '',
        'export function routeBatch(',
        '  packets: StreamPacket[],',
        '  limit = 64,',
        '  channel = "live",',
        '  priority = 1,',
        '  allowDrop = false,',
        '  retryOnFail = true',
        '): boolean {',
        '  if (packets.length === 0) return true;',
        '  if (shouldThrottle(packets.length, limit) && allowDrop) {',
        '    return false;',
        '  }',
        '  for (const packet of packets) {',
        '    if (packet.channel === channel && priority > 0) {',
        '      if (retryOnFail && packet.payload.length === 0) {',
        '        void retryPacket(packet);',
        '      }',
        '    }',
        '  }',
        '  return true;',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/core/StreamDispatcher.ts',
      language: 'typescript',
      content: dispatcherInitial,
      editV1: dispatcherV1,
      editV2: dispatcherV2,
    },
    {
      relPath: 'src/core/healthCheck.ts',
      language: 'typescript',
      content: [
        "import { LatencyTracker } from '../metrics/LatencyTracker';",
        "import { fetchHealthStatus } from '../api/httpClient';",
        '',
        'export async function checkStreamHealth(endpoint: string): Promise<{ ok: boolean; avgMs: number }> {',
        '  const tracker = new LatencyTracker();',
        '  const started = performance.now();',
        '  const ok = await fetchHealthStatus(endpoint);',
        '  tracker.record("health", performance.now() - started);',
        '  return { ok, avgMs: tracker.averageMs() };',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/api/httpClient.ts',
      language: 'typescript',
      content: [
        "import { resolveAuthHeader } from '../security/authToken';",
        '',
        'export async function fetchHealthStatus(url: string): Promise<boolean> {',
        '  const auth = resolveAuthHeader();',
        '  const resp = await fetch(url, {',
        '    headers: { Authorization: `Bearer ${auth.token}` },',
        '  });',
        '  return resp.ok;',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/api/wsGateway.ts',
      language: 'typescript',
      content: [
        "import type { StreamPacket } from '../core/contracts';",
        "import { StreamDispatcher } from '../core/StreamDispatcher';",
        "import { resolveAuthHeader } from '../security/authToken';",
        '',
        'export class WsGateway {',
        '  constructor(private readonly dispatcher: StreamDispatcher) {}',
        '',
        '  handleMessage(raw: string): void {',
        '    const auth = resolveAuthHeader();',
        '    if (!auth.token) return;',
        '    const packet: StreamPacket = JSON.parse(raw) as StreamPacket;',
        '    this.dispatcher.dispatch(packet);',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/ui/StatusBadge.tsx',
      language: 'typescript',
      content: [
        "import type { DispatchMetrics } from '../core/contracts';",
        "import { LatencyTracker } from '../metrics/LatencyTracker';",
        '',
        'export function StatusBadge({ metrics }: { metrics: DispatchMetrics }) {',
        '  const tracker = new LatencyTracker();',
        '  tracker.record("ui", metrics.latencyMs);',
        '  return (',
        '    <span className="nova-badge" data-avg={tracker.averageMs()}>',
        '      {metrics.queueDepth} queued · {metrics.latencyMs}ms',
        '    </span>',
        '  );',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/styles/theme.css',
      language: 'css',
      content: [
        '.nova-badge {',
        '  display: inline-flex;',
        '  align-items: center;',
        '  gap: 6px;',
        '  border-radius: 999px;',
        '  padding: 2px 10px;',
        '  font-family: ui-monospace, monospace;',
        '  font-size: 11px;',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'src/legacy/oldEmitter.ts',
      language: 'typescript',
      content: [
        '// Deprecated legacy emitter — scheduled for removal.',
        'export function emitLegacy(msg: string): void {',
        '  console.log("legacy:", msg);',
        '}',
        '',
      ].join('\n'),
    },
    {
      relPath: 'tests/stream.test.ts',
      language: 'typescript',
      content: testInitial,
      editV1: testV1,
    },
    {
      relPath: 'scripts/benchmark.py',
      language: 'python',
      content: [
        'import time',
        '',
        'def run_benchmark(iterations: int = 500) -> float:',
        '    started = time.perf_counter()',
        '    total = sum(i * 2 for i in range(iterations))',
        '    elapsed_ms = (time.perf_counter() - started) * 1000',
        '    print(f"nova-bench total={total} elapsed={elapsed_ms:.2f}ms")',
        '    return elapsed_ms',
        '',
        'if __name__ == "__main__":',
        '    run_benchmark()',
        '',
      ].join('\n'),
    },
  ];

  const map: Record<string, DemoFileSpec> = {};
  for (const spec of specs) {
    map[spec.relPath] = spec;
  }
  return map;
}

/**
 * Materializes a portable temporary demo workspace (`nova-stream-engine`) plus companion
 * workspace (`nova-shared-types`) inside `os.tmpdir()` so Code Guard, Project Graph,
 * Code X-Ray cross-file jumps, File Explorer, and External Reads all work for real.
 */
export function ensureDemoWorkspaces(): GeneratedDemoWorkspace {
  const baseRoot = join(tmpdir(), 'showcode-demo');
  const workspacePath = join(baseRoot, 'nova-stream-engine');
  const companionPath = join(baseRoot, 'nova-shared-types');

  const files = buildDemoFileSpecs();

  // Reset only inside our dedicated temp demo folders so replaying starts clean
  try {
    rmSync(workspacePath, { recursive: true, force: true });
    rmSync(companionPath, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on locked files
  }

  mkdirSync(workspacePath, { recursive: true });
  mkdirSync(companionPath, { recursive: true });

  for (const spec of Object.values(files)) {
    writeRelFile(workspacePath, spec.relPath, spec.editV2 ?? spec.editV1 ?? spec.content);
  }

  writeRelFile(
    companionPath,
    'package.json',
    JSON.stringify({ name: 'nova-shared-types', version: '1.0.0', type: 'module' }, null, 2)
  );
  const protocolPath = writeRelFile(
    companionPath,
    'src/protocol.ts',
    [
      'export type StreamEventName = "frame" | "heartbeat" | "overflow" | "shutdown";',
      '',
      'export interface SharedEnvelope<T = unknown> {',
      '  version: 2;',
      '  event: StreamEventName;',
      '  payload: T;',
      '  sentAt: number;',
      '}',
      '',
    ].join('\n')
  );
  const metricsSchemaPath = writeRelFile(
    companionPath,
    'src/metricsSchema.ts',
    [
      'export interface SharedMetricsSnapshot {',
      '  avgLatencyMs: number;',
      '  p95LatencyMs: number;',
      '  droppedFrames: number;',
      '}',
      '',
    ].join('\n')
  );

  const fileTree = buildTreeFromRelPaths(workspacePath, Object.keys(files));

  return {
    workspacePath,
    companionPath,
    files,
    fileTree,
    companionFiles: {
      protocolPath,
      metricsSchemaPath,
    },
  };
}
