import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ShowCodeEventInput } from '../../shared/types/events.ts';
import type { VscodeTypingMode } from '../../shared/types/settings.ts';
import { parseClaudeHookPayload } from './parsers/claudeCodeParser.ts';
import { parseVscodeBridgePayload } from './parsers/vscodeBridgeParser.ts';
import type { ParserHelpers } from './parsers/parserContext.ts';

export interface LocalEventServerOptions {
  getHelpers: () => ParserHelpers;
  getTypingMode?: () => VscodeTypingMode;
  onEvents: (events: ShowCodeEventInput[]) => void;
  onPortChange?: (port: number | null) => void;
}

const DEFAULT_PORTS = [47821, 47822, 47823, 47824, 47825];
const MAX_BODY_BYTES = 2_000_000;

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

export class LocalEventServer {
  private readonly options: LocalEventServerOptions;
  private server: Server | null = null;
  private activePort: number | null = null;

  constructor(options: LocalEventServerOptions) {
    this.options = options;
  }

  getPort(): number | null {
    return this.activePort;
  }

  async start(): Promise<number | null> {
    if (this.server && this.activePort !== null) {
      return this.activePort;
    }

    for (const port of DEFAULT_PORTS) {
      const ok = await this.tryListen(port);
      if (ok) {
        this.activePort = port;
        this.options.onPortChange?.(port);
        return port;
      }
    }

    this.activePort = null;
    this.options.onPortChange?.(null);
    return null;
  }

  stop(): void {
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // Ignore
      }
      this.server = null;
    }
    this.activePort = null;
    this.options.onPortChange?.(null);
  }

  private tryListen(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const srv = createServer((req, res) => {
        void this.handleRequest(req, res);
      });

      const onError = () => {
        srv.removeAllListeners();
        try {
          srv.close();
        } catch {
          // Ignore
        }
        resolve(false);
      };

      srv.once('error', onError);
      srv.listen(port, '127.0.0.1', () => {
        srv.removeListener('error', onError);
        this.server = srv;
        resolve(true);
      });
    });
  }

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const url = req.url ?? '/';

    if (req.method === 'GET' && url === '/health') {
      sendJson(res, 200, { ok: true, app: 'ShowCode', port: this.activePort });
      return;
    }

    if (req.method === 'GET' && url === '/bridge-config') {
      sendJson(res, 200, {
        ok: true,
        port: this.activePort,
        typingMode: this.options.getTypingMode?.() ?? 'live',
      });
      return;
    }

    if (req.method === 'POST' && url === '/event') {
      try {
        const body = await readJsonBody(req);
        if (body && typeof body === 'object' && 'type' in body) {
          const payload = body as ShowCodeEventInput;
          this.options.onEvents([
            {
              ...payload,
              agent: payload.agent ?? 'generic',
            },
          ]);
          sendJson(res, 200, { ok: true });
          return;
        }
        sendJson(res, 400, { ok: false, error: 'Missing event type' });
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
      }
      return;
    }

    if (req.method === 'POST' && url === '/hooks/claude-code') {
      try {
        const body = await readJsonBody(req);
        const events = parseClaudeHookPayload(body, this.options.getHelpers());
        if (events.length > 0) {
          this.options.onEvents(events);
        }
        sendJson(res, 200, { ok: true, emitted: events.length });
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid hook payload' });
      }
      return;
    }

    if (req.method === 'POST' && url === '/hooks/vscode') {
      try {
        const body = await readJsonBody(req);
        const events = parseVscodeBridgePayload(body, this.options.getHelpers());
        if (events.length > 0) {
          this.options.onEvents(events);
        }
        sendJson(res, 200, { ok: true, emitted: events.length });
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid VS Code payload' });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  }
}
