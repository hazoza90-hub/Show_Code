import { readFileSync, statSync } from 'node:fs';
import type { ShowCodeEventInput } from '../../../shared/types/events.ts';
import type { AdapterState } from '../../../shared/types/ipc.ts';
import type { ParserHelpers } from '../parsers/parserContext.ts';
import {
  decodeZstdFramesFromBuffer,
  findZadLoopSessionFiles,
  parseZadLoopEntry,
  type ZadLoopParseState,
} from '../parsers/zadloopParser.ts';

const LIVE_WINDOW_MS = 10 * 60_000;

export interface ZadLoopAdapterConfig {
  getHelpers: () => ParserHelpers;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onStatusChange?: (state: AdapterState) => void;
  pollIntervalMs?: number;
}

/**
 * Live polling & incremental multi-frame ZSTD tailer for ZadLoop `session.v4.jsonl.zstd` files.
 */
export class ZadLoopAdapter {
  private readonly config: ZadLoopAdapterConfig;
  private timer: NodeJS.Timeout | null = null;
  private state: AdapterState = 'off';
  private currentFile: string | null = null;
  private pinnedFile: string | null = null;
  private byteOffset = 0;
  private parseState: ZadLoopParseState = { cwd: null };

  constructor(config: ZadLoopAdapterConfig) {
    this.config = config;
  }

  getState(): AdapterState {
    return this.state;
  }

  private setState(next: AdapterState): void {
    if (this.state !== next) {
      this.state = next;
      this.config.onStatusChange?.(next);
    }
  }

  pinFile(filePath: string | null): void {
    this.pinnedFile = filePath;
    this.currentFile = null;
    this.byteOffset = 0;
    this.parseState = { cwd: null };
    if (this.timer) this.pollNow();
  }

  start(): void {
    if (this.timer) return;
    this.setState('listening');
    this.pollNow();
    this.timer = setInterval(() => this.pollNow(), this.config.pollIntervalMs ?? 1500);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.currentFile = null;
    this.byteOffset = 0;
    this.parseState = { cwd: null };
    this.setState('off');
  }

  private pollNow(): void {
    const target = this.pinnedFile ?? findZadLoopSessionFiles()[0]?.filePath ?? null;
    if (!target) {
      this.setState('listening');
      return;
    }

    let size = 0;
    let mtimeMs = 0;
    try {
      const st = statSync(target);
      size = st.size;
      mtimeMs = st.mtimeMs;
    } catch {
      return;
    }

    if (Date.now() - mtimeMs < LIVE_WINDOW_MS) {
      this.setState('connected');
    } else {
      this.setState('listening');
    }

    if (target !== this.currentFile || size < this.byteOffset) {
      this.currentFile = target;
      this.parseState = { cwd: null };
      // Read initial entries only to capture session cwd & model without dumping historical edits
      try {
        const buf = readFileSync(target);
        const decoded = decodeZstdFramesFromBuffer(buf);
        for (const e of decoded.entries) {
          if (e.type === 'session' && typeof e.cwd === 'string' && e.cwd) {
            this.parseState.cwd = e.cwd;
          } else if (e.type === 'subagent/descriptor') {
            const d = (e.data as Record<string, unknown>) ?? {};
            if (typeof d.agentModel === 'string' && d.agentModel) {
              this.parseState.model = d.agentModel;
            }
          }
        }
        this.byteOffset = decoded.consumedBytes;
      } catch {
        this.byteOffset = size;
      }
      return;
    }

    if (size <= this.byteOffset) return;

    try {
      const fullBuf = readFileSync(target);
      const delta = fullBuf.subarray(this.byteOffset);
      const decoded = decodeZstdFramesFromBuffer(delta);
      this.byteOffset += decoded.consumedBytes;
      if (decoded.entries.length === 0) return;

      const helpers = this.config.getHelpers();
      const events: ShowCodeEventInput[] = [];
      for (const e of decoded.entries) {
        events.push(...parseZadLoopEntry(e, this.parseState, helpers));
      }
      if (events.length > 0) {
        this.setState('connected');
        this.config.onEvents(events);
      }
    } catch {
      // Ignore transient read while file is being written
    }
  }
}
