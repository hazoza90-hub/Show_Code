import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type { AgentKind, AgentStatusState, ShowCodeEvent, ShowCodeEventInput } from '../../shared/types/events.ts';
import type {
  AdapterRuntimeStatus,
  AdapterState,
  CliChatSessionTranscript,
  DiscoveredSession,
  SessionLoadMode,
  SessionLoadResult,
  SessionTurnSummary,
} from '../../shared/types/ipc.ts';
import type { AppSettings } from '../../shared/types/settings.ts';
import { eventBus } from '../bus/eventBus.ts';
import {
  FileSnapshotCache,
  detectProjectRoot,
  isExternalDependencyOrCachePath,
  isInternalAgentPath,
  isUnsafeWorkspaceRoot,
  normalizePathKey,
  safeReadTextFile,
  shouldAcceptFsEvent,
} from './fileSnapshotCache.ts';
import { analysisWorkerClient } from './analysisWorkerClient.ts';
import {
  parseSessionHistoryEvents,
  type ParsedSessionHistory,
} from './sessionHistoryParser.ts';
import { sessionWorkerClient } from './sessionWorkerClient.ts';
import {
  countLineDiff,
  createDefaultParserHelpers,
  parseSqliteSessionLocator,
} from './parsers/parserContext.ts';
import {
  isAntigravityTurnStart,
  parseAntigravityLine,
} from './parsers/antigravityParser.ts';
import {
  isClaudeTurnStart,
  parseClaudeJsonlLine,
} from './parsers/claudeCodeParser.ts';
import {
  isCodexTurnStart,
  parseCodexJsonlLine,
} from './parsers/codexParser.ts';
import {
  extractOpenCodeChatTranscript,
  listOpenCodeSessionTurns,
  loadOpenCodeSessionEvents,
  resolveOpenCodeDbPaths,
  resolveZCodeDbPaths,
} from './parsers/opencodeSqliteParser.ts';
import {
  extractHermesChatTranscript,
  listHermesSessionTurns,
  loadHermesSessionEvents,
  resolveHermesDbPaths,
} from './parsers/hermesParser.ts';
import {
  extractZadLoopChatTranscript,
  listZadLoopSessionTurns,
  loadZadLoopSessionEvents,
} from './parsers/zadloopParser.ts';
import {
  extractRecentTurnsJsonlLines,
  extractSessionChatTranscriptFromFile,
  extractSessionTurnSummaries,
  extractSingleTurnJsonlLines,
} from './jsonlTailer.ts';
import { createAntigravityAdapter } from './adapters/antigravityAdapter.ts';
import { createClaudeCodeAdapter } from './adapters/claudeCodeAdapter.ts';
import { createCodexAdapter } from './adapters/codexAdapter.ts';
import { SqliteSessionAdapter } from './adapters/sqliteSessionAdapter.ts';
import { ZadLoopAdapter } from './adapters/zadloopAdapter.ts';
import { UniversalFsAdapter } from './adapters/universalFsAdapter.ts';
import type { JsonlSessionAdapter } from './adapters/jsonlSessionAdapter.ts';
import { LocalEventServer } from './localEventServer.ts';
import { isClaudeHooksInstalled } from './claudeHookInstaller.ts';
import {
  isVscodeBridgeInstalled,
  syncVscodeBridgeExtensionIfInstalled,
  writeVscodeBridgeConfig,
} from './vscodeBridgeInstaller.ts';
import {
  isLocalRecordedTurnStart,
  LocalSessionRecorder,
  parseLocalRecordedLine,
} from './localSessionRecorder.ts';
import {
  discoverAllSessions,
  discoverSessionsForWorkspace,
} from './sessionDiscovery.ts';

interface DedupEntry {
  timestamp: number;
  content?: string;
}

export class AgentOrchestrator {
  private readonly cache = new FileSnapshotCache();
  private readonly recentAgentWrites = new Map<string, DedupEntry>();
  private readonly reconcileTimers = new Map<string, NodeJS.Timeout>();
  private readonly statusListeners = new Set<(status: AdapterRuntimeStatus) => void>();
  private readonly sessionsListeners = new Set<(sessions: DiscoveredSession[]) => void>();
  private readonly historyLoadedListeners = new Set<(result: SessionLoadResult) => void>();
  private readonly sessionRegistry = new Map<string, DiscoveredSession>();

  private antigravityAdapter: JsonlSessionAdapter | null = null;
  private claudeCodeAdapter: JsonlSessionAdapter | null = null;
  private codexAdapter: JsonlSessionAdapter | null = null;
  private opencodeAdapter: SqliteSessionAdapter | null = null;
  private hermesAdapter: SqliteSessionAdapter | null = null;
  private zadloopAdapter: ZadLoopAdapter | null = null;
  private zcodeAdapter: SqliteSessionAdapter | null = null;
  private universalFsAdapter: UniversalFsAdapter | null = null;
  private localServer: LocalEventServer | null = null;
  private readonly localRecorder: LocalSessionRecorder;
  private discoveryTimer: NodeJS.Timeout | null = null;
  private discoveryDebounceTimer: NodeJS.Timeout | null = null;
  private discoveryInFlight = false;
  private discoveryPendingRerun = false;

  private activeWorkspace: string | null = null;
  private activeAgent: AgentKind | null = null;
  private activeAgentBusyInCurrentWorkspace = false;
  private workspaceSelectSeq = 0;
  private pinnedSessionId: string | null = null;
  private readonly lastWorkspaceByAgent = new Map<AgentKind, string>();
  private readonly lastPromptEmitAt = new Map<string, number>();
  private discoveredSessions: DiscoveredSession[] = [];
  private lastSessionsSignature = '';
  private currentSettings: AppSettings | null = null;
  private status: AdapterRuntimeStatus = {
    antigravity: 'off',
    claudeCode: 'off',
    codex: 'off',
    opencode: 'off',
    hermes: 'off',
    zadloop: 'off',
    zcode: 'off',
    vscode: 'off',
    universalFs: 'off',
    localServerPort: null,
    claudeHooksInstalled: false,
    vscodeBridgeInstalled: false,
    activeWorkspace: null,
    pinnedSessionId: null,
  };

  constructor(options?: { localSessionsRoot?: string; localCoalesceMs?: number }) {
    this.localRecorder = new LocalSessionRecorder(
      options?.localSessionsRoot,
      options?.localCoalesceMs !== undefined
        ? { coalesceMs: options.localCoalesceMs }
        : undefined
    );
  }

  configureSettingsForTest(settings: AppSettings): void {
    this.currentSettings = settings;
    if (settings.localSessions) {
      this.localRecorder.configure(settings.localSessions);
    }
  }

  ingestEvents(
    events: ShowCodeEventInput[],
    source: string,
    options?: { skipReconcile?: boolean }
  ): void {
    this.handleIncomingEvents(events, source, options);
  }

  getActiveWorkspaceState(): { activeWorkspace: string | null; activeAgent: AgentKind | null } {
    return {
      activeWorkspace: this.activeWorkspace,
      activeAgent: this.activeAgent,
    };
  }

  onStatusChange(listener: (status: AdapterRuntimeStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onSessionsChange(listener: (sessions: DiscoveredSession[]) => void): () => void {
    this.sessionsListeners.add(listener);
    return () => {
      this.sessionsListeners.delete(listener);
    };
  }

  onHistoryLoaded(listener: (result: SessionLoadResult) => void): () => void {
    this.historyLoadedListeners.add(listener);
    return () => {
      this.historyLoadedListeners.delete(listener);
    };
  }

  private registerSessions(list: DiscoveredSession[]): void {
    for (const sess of list) {
      this.sessionRegistry.set(sess.id, sess);
    }
  }

  getStatus(): AdapterRuntimeStatus {
    return {
      ...this.status,
      claudeHooksInstalled: isClaudeHooksInstalled(),
      vscodeBridgeInstalled: isVscodeBridgeInstalled(),
      pinnedSessionId: this.pinnedSessionId,
    };
  }

  getSessions(): DiscoveredSession[] {
    return this.discoveredSessions;
  }

  private emitStatus(): void {
    const snapshot = this.getStatus();
    for (const listener of this.statusListeners) {
      listener(snapshot);
    }
  }

  private applyDiscoveredSessions(found: DiscoveredSession[], forceEmit = false): void {
    this.registerSessions(found);
    const signature = found
      .map((s) => `${s.id}|${s.workspacePath ?? ''}|${s.isLive ? 1 : 0}|${Math.floor(s.lastActiveAt / 1000)}`)
      .join(';');

    this.discoveredSessions = found;
    if (forceEmit || signature !== this.lastSessionsSignature) {
      this.lastSessionsSignature = signature;
      for (const listener of this.sessionsListeners) {
        listener(found);
      }
    }
  }

  private refreshDiscoveredSessions(forceEmit = false): void {
    this.applyDiscoveredSessions(discoverAllSessions(), forceEmit);
  }

  private async refreshDiscoveredSessionsAsync(forceEmit = false): Promise<void> {
    if (this.discoveryInFlight) {
      this.discoveryPendingRerun = true;
      return;
    }
    this.discoveryInFlight = true;
    try {
      const found = await sessionWorkerClient.discoverAllSessions();
      this.applyDiscoveredSessions(found, forceEmit);
    } catch {
      // Keep previous session list on transient worker errors
    } finally {
      this.discoveryInFlight = false;
      if (this.discoveryPendingRerun) {
        this.discoveryPendingRerun = false;
        this.scheduleSessionDiscovery(200);
      }
    }
  }

  private scheduleSessionDiscovery(delayMs = 350): void {
    if (this.discoveryDebounceTimer) clearTimeout(this.discoveryDebounceTimer);
    this.discoveryDebounceTimer = setTimeout(() => {
      this.discoveryDebounceTimer = null;
      void this.refreshDiscoveredSessionsAsync(false);
    }, delayMs);
  }

  async start(settings: AppSettings): Promise<void> {
    this.currentSettings = settings;
    if (!this.localServer) {
      this.localServer = new LocalEventServer({
        getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
        getTypingMode: () => this.currentSettings?.vscodeBridge?.typingMode ?? 'live',
        onEvents: (events) => this.handleIncomingEvents(events, 'local-api'),
        onPortChange: (port) => {
          this.status.localServerPort = port;
          writeVscodeBridgeConfig(
            port,
            this.currentSettings?.vscodeBridge?.typingMode ?? 'live'
          );
          this.emitStatus();
        },
      });
      await this.localServer.start();
    }

    await this.applySettings(settings);

    void this.refreshDiscoveredSessionsAsync(true);
    if (!this.discoveryTimer) {
      // Event-driven fs.watch adapters trigger instant debounced discovery; this slow off-thread
      // fallback keeps idle CPU near 0% while catching rare missed OS events.
      this.discoveryTimer = setInterval(() => {
        void this.refreshDiscoveredSessionsAsync(false);
      }, 8000);
    }
  }

  async applySettings(settings: AppSettings): Promise<void> {
    this.currentSettings = settings;
    if (settings.localSessions) {
      this.localRecorder.configure(settings.localSessions);
    }
    if (settings.vscodeBridge) {
      writeVscodeBridgeConfig(this.status.localServerPort, settings.vscodeBridge.typingMode);
      if (isVscodeBridgeInstalled()) {
        syncVscodeBridgeExtensionIfInstalled(this.status.localServerPort ?? 47821);
      }
    }
    const mode = settings.connectionMode;
    const manualAgent = settings.manualAgent;

    const wantAg =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'antigravity');
    const wantClaude =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'claude-code');
    const wantCodex =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'codex');
    const wantOpenCode =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'opencode');
    const wantHermes =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'hermes');
    const wantZadLoop =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'zadloop');
    const wantZCode =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'zcode');
    const wantVscode =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'vscode');
    const wantFs =
      mode === 'auto' ||
      mode === 'picker-auto' ||
      (mode === 'manual' && manualAgent === 'universal-fs');

    this.toggleSessionAdapter(
      'antigravity',
      wantAg,
      () =>
        createAntigravityAdapter(
          () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          (events) => this.handleIncomingEvents(events, 'antigravity'),
          (s) => this.updateAdapterState('antigravity', s),
          () => this.scheduleSessionDiscovery()
        )
    );

    this.toggleSessionAdapter(
      'claudeCode',
      wantClaude,
      () =>
        createClaudeCodeAdapter(
          () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          (events) => this.handleIncomingEvents(events, 'claude-code'),
          (s) => this.updateAdapterState('claudeCode', s),
          () => this.scheduleSessionDiscovery()
        )
    );

    this.toggleSessionAdapter(
      'codex',
      wantCodex,
      () =>
        createCodexAdapter(
          () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          (events) => this.handleIncomingEvents(events, 'codex'),
          (s) => this.updateAdapterState('codex', s),
          () => this.scheduleSessionDiscovery()
        )
    );

    this.toggleSqliteAdapter('opencode', wantOpenCode, () =>
      new SqliteSessionAdapter({
        agent: 'opencode',
        resolveDbPaths: resolveOpenCodeDbPaths,
        getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
        onEvents: (events) => this.handleIncomingEvents(events, 'opencode'),
        onStatusChange: (s) => this.updateAdapterState('opencode', s),
      })
    );

    this.toggleSqliteAdapter('hermes', wantHermes, () =>
      new SqliteSessionAdapter({
        agent: 'hermes',
        resolveDbPaths: resolveHermesDbPaths,
        getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
        onEvents: (events) => this.handleIncomingEvents(events, 'hermes'),
        onStatusChange: (s) => this.updateAdapterState('hermes', s),
      })
    );

    this.toggleSqliteAdapter('zcode', wantZCode, () =>
      new SqliteSessionAdapter({
        agent: 'zcode',
        resolveDbPaths: resolveZCodeDbPaths,
        getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
        onEvents: (events) => this.handleIncomingEvents(events, 'zcode'),
        onStatusChange: (s) => this.updateAdapterState('zcode', s),
      })
    );

    if (wantZadLoop) {
      if (!this.zadloopAdapter) {
        this.zadloopAdapter = new ZadLoopAdapter({
          getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          onEvents: (events) => this.handleIncomingEvents(events, 'zadloop'),
          onStatusChange: (s) => this.updateAdapterState('zadloop', s),
        });
        this.zadloopAdapter.start();
      }
    } else if (this.zadloopAdapter) {
      this.zadloopAdapter.stop();
      this.zadloopAdapter = null;
      this.updateAdapterState('zadloop', 'off');
    }

    if (wantFs) {
      if (!this.universalFsAdapter) {
        this.universalFsAdapter = new UniversalFsAdapter({
          cache: this.cache,
          shouldAllowEvent: (filePath) => {
            const filterMode =
              this.currentSettings?.fsFilterMode ?? 'agent-only-when-connected';
            const isManualFs =
              this.currentSettings?.connectionMode === 'manual' &&
              this.currentSettings?.manualAgent === 'universal-fs';
            return shouldAcceptFsEvent(
              filePath,
              filterMode,
              this.hasDedicatedAgentConnected(),
              isManualFs
            );
          },
          shouldSkipDuplicate: (filePath, content) =>
            this.wasRecentlyHandledByAgent(filePath, content),
          onEvents: (events) => this.handleIncomingEvents(events, 'universal-fs'),
          onStatusChange: (s) => this.updateAdapterState('universalFs', s),
        });
      }
      if (this.activeWorkspace) {
        this.universalFsAdapter.start(this.activeWorkspace);
      }
    } else if (this.universalFsAdapter) {
      this.universalFsAdapter.stop();
      this.universalFsAdapter = null;
      this.updateAdapterState('universalFs', 'off');
    }

    if (wantVscode) {
      if (this.status.vscode === 'off') {
        this.updateAdapterState('vscode', 'listening');
      }
    } else {
      this.updateAdapterState('vscode', 'off');
    }

    this.emitStatus();
  }

  listWorkspaceSessions(workspacePath: string): DiscoveredSession[] {
    if (!workspacePath) return [];
    const found = discoverSessionsForWorkspace(workspacePath);
    this.registerSessions(found);
    return found;
  }

  async listWorkspaceSessionsAsync(workspacePath: string): Promise<DiscoveredSession[]> {
    if (!workspacePath) return [];
    const found = await sessionWorkerClient.discoverWorkspaceSessions(workspacePath);
    this.registerSessions(found);
    return found;
  }

  listSessionTurns(sessionId: string): SessionTurnSummary[] {
    let session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.refreshDiscoveredSessions(false);
      session =
        this.sessionRegistry.get(sessionId) ??
        this.discoveredSessions.find((s) => s.id === sessionId);
    }
    if (!session) return [];

    if (session.agent === 'opencode' || session.agent === 'zcode') {
      const loc = parseSqliteSessionLocator(session.sessionFilePath);
      return loc ? listOpenCodeSessionTurns(loc.dbPath, loc.sessionId) : [];
    }
    if (session.agent === 'hermes') {
      const loc = parseSqliteSessionLocator(session.sessionFilePath);
      return loc ? listHermesSessionTurns(loc.dbPath, loc.sessionId) : [];
    }
    if (session.agent === 'zadloop') {
      return listZadLoopSessionTurns(session.sessionFilePath);
    }

    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : session.agent === 'vscode' || session.agent === 'universal-fs'
            ? isLocalRecordedTurnStart
            : isCodexTurnStart;

    const extractPrompt = (entry: unknown): string => {
      if (!entry || typeof entry !== 'object') return '';
      const rec = entry as Record<string, unknown>;
      if (session!.agent === 'vscode' || session!.agent === 'universal-fs') {
        return typeof rec.promptSummary === 'string' ? rec.promptSummary : '';
      }
      if (session!.agent === 'antigravity') {
        const raw = typeof rec.content === 'string' ? rec.content : '';
        return raw
          .replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, '')
          .replace(/<\/?USER_REQUEST>/gi, '')
          .trim();
      }
      if (session!.agent === 'claude-code') {
        const msg = (rec.message as Record<string, unknown>) ?? {};
        if (typeof msg.content === 'string') return msg.content;
        if (Array.isArray(msg.content)) {
          for (const b of msg.content) {
            if (b && typeof b === 'object' && typeof (b as Record<string, unknown>).text === 'string') {
              return String((b as Record<string, unknown>).text);
            }
          }
        }
        return '';
      }
      const payload = (rec.payload as Record<string, unknown>) ?? {};
      if (typeof payload.message === 'string') return payload.message;
      if (typeof payload.content === 'string') return payload.content;
      if (Array.isArray(payload.content)) {
        for (const b of payload.content) {
          if (b && typeof b === 'object' && typeof (b as Record<string, unknown>).text === 'string') {
            return String((b as Record<string, unknown>).text);
          }
        }
      }
      return '';
    };

    return extractSessionTurnSummaries(
      session.sessionFilePath,
      isTurnStart,
      extractPrompt
    );
  }

  getSessionTurnEvents(sessionId: string, turnIndex: number): ShowCodeEvent[] {
    let session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.refreshDiscoveredSessions(false);
      session =
        this.sessionRegistry.get(sessionId) ??
        this.discoveredSessions.find((s) => s.id === sessionId);
    }
    if (!session || turnIndex < 1) return [];

    const helpers = createDefaultParserHelpers(
      this.cache,
      session.workspacePath ?? this.activeWorkspace
    );

    if (
      session.agent === 'opencode' ||
      session.agent === 'zcode' ||
      session.agent === 'hermes' ||
      session.agent === 'zadloop'
    ) {
      let evts: ShowCodeEventInput[] = [];
      if (session.agent === 'opencode' || session.agent === 'zcode') {
        const loc = parseSqliteSessionLocator(session.sessionFilePath);
        if (loc) {
          evts = loadOpenCodeSessionEvents(
            session.agent,
            loc.dbPath,
            loc.sessionId,
            'single-turn',
            helpers,
            turnIndex
          ).events;
        }
      } else if (session.agent === 'hermes') {
        const loc = parseSqliteSessionLocator(session.sessionFilePath);
        if (loc) {
          evts = loadHermesSessionEvents(
            loc.dbPath,
            loc.sessionId,
            'single-turn',
            helpers,
            turnIndex
          ).events;
        }
      } else {
        evts = loadZadLoopSessionEvents(
          session.sessionFilePath,
          'single-turn',
          helpers,
          turnIndex
        ).events;
      }

      const baseTs = Date.now();
      return evts.map((evt, idx) => ({
        ...evt,
        id: `turn_${turnIndex}_${idx + 1}`,
        timestamp: evt.timestamp ?? baseTs + idx + 1,
      })) as ShowCodeEvent[];
    }

    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : session.agent === 'vscode' || session.agent === 'universal-fs'
            ? isLocalRecordedTurnStart
            : isCodexTurnStart;
    const parseEntry =
      session.agent === 'antigravity'
        ? (entry: unknown) => parseAntigravityLine(entry, helpers)
        : session.agent === 'claude-code'
          ? (entry: unknown) => parseClaudeJsonlLine(entry, helpers)
          : session.agent === 'vscode' || session.agent === 'universal-fs'
            ? (entry: unknown) => parseLocalRecordedLine(entry)
            : (entry: unknown) => parseCodexJsonlLine(entry, helpers);

    const single = extractSingleTurnJsonlLines(
      session.sessionFilePath,
      isTurnStart,
      turnIndex
    );
    const out: ShowCodeEvent[] = [];
    const baseTs = Date.now();
    let seq = 0;
    for (const entry of single.entries) {
      const evts = parseEntry(entry);
      for (const evt of evts) {
        seq += 1;
        out.push({
          ...evt,
          id: `turn_${turnIndex}_${seq}`,
          timestamp: evt.timestamp ?? baseTs + seq,
        } as ShowCodeEvent);
      }
    }
    return out;
  }

  readSessionChatTranscript(sessionId: string): CliChatSessionTranscript | null {
    let session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.refreshDiscoveredSessions(false);
      session =
        this.sessionRegistry.get(sessionId) ??
        this.discoveredSessions.find((s) => s.id === sessionId);
    }
    if (!session) return null;

    if (session.agent === 'opencode' || session.agent === 'zcode') {
      const loc = parseSqliteSessionLocator(session.sessionFilePath);
      return loc ? extractOpenCodeChatTranscript(session.agent, loc.dbPath, loc.sessionId) : null;
    }
    if (session.agent === 'hermes') {
      const loc = parseSqliteSessionLocator(session.sessionFilePath);
      return loc ? extractHermesChatTranscript(loc.dbPath, loc.sessionId) : null;
    }
    if (session.agent === 'zadloop') {
      return extractZadLoopChatTranscript(session.sessionFilePath);
    }
    if (session.agent === 'vscode' || session.agent === 'universal-fs') {
      return null;
    }

    return extractSessionChatTranscriptFromFile(
      session.sessionFilePath,
      session.agent,
      session.id,
      session.title || session.workspaceName,
      session.workspacePath
    );
  }

  private prepareSessionForLoad(sessionId: string): DiscoveredSession | null {
    let session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.refreshDiscoveredSessions(false);
      session =
        this.sessionRegistry.get(sessionId) ??
        this.discoveredSessions.find((s) => s.id === sessionId);
    }
    if (!session) return null;

    this.pinnedSessionId = sessionId;
    this.activeAgent = session.agent;

    if (session.workspacePath && existsSync(session.workspacePath) && !isUnsafeWorkspaceRoot(session.workspacePath)) {
      const targetResolved = resolve(session.workspacePath);
      if (session.agent !== 'universal-fs') {
        this.lastWorkspaceByAgent.set(session.agent, targetResolved);
      }
      if (
        !this.activeWorkspace ||
        normalizePathKey(this.activeWorkspace) !== normalizePathKey(targetResolved)
      ) {
        this.selectWorkspace(session.workspacePath, session.agent, {
          skipSeed: true,
          autoLoadSession: false,
        });
      }
    }

    // Pin the matching adapter to continue tailing live from the end without double-hydrating
    this.pinMatchingAdapter(session, false);
    return session;
  }

  private finalizeLoadedSessionHistory(
    session: DiscoveredSession,
    parsed: ParsedSessionHistory,
    mode: SessionLoadMode,
    replayAnimated: boolean
  ): SessionLoadResult {
    const parsedEvents = parsed.events;
    let emitBatch: ShowCodeEventInput[];
    if (replayAnimated) {
      const trimmed = parsedEvents.length > 60 ? parsedEvents.slice(-60) : parsedEvents;
      emitBatch = trimmed.map((evt) => ({ ...evt, hydrated: false }));
    } else {
      emitBatch = parsedEvents.map((evt) => ({ ...evt, hydrated: true }));
      if (emitBatch.length > 0) {
        let lastStatus: AgentStatusState | null = null;
        let lastModel: string | undefined;
        for (const evt of emitBatch) {
          if (evt.type === 'agent:status') {
            lastStatus = evt.status;
            if (evt.model) lastModel = evt.model;
          }
        }
        if (lastStatus !== 'idle') {
          emitBatch.push({
            type: 'agent:status',
            agent: session.agent,
            status: 'idle',
            message: '',
            model: lastModel,
            hydrated: true,
          });
        }
      }
    }

    if (emitBatch.length > 0) {
      this.handleIncomingEvents(emitBatch, session.agent, {
        skipReconcile: true,
        emitAsBatch: !replayAnimated,
      });
    }

    if (session.workspacePath && existsSync(session.workspacePath) && !isUnsafeWorkspaceRoot(session.workspacePath)) {
      const seedSeq = this.workspaceSelectSeq;
      const respectGitignore = this.currentSettings?.codeGuard?.respectGitignore ?? true;
      void this.cache.seedWorkspaceAsync(resolve(session.workspacePath), 1500, {
        respectGitignore,
        shouldCancel: () => this.workspaceSelectSeq !== seedSeq,
      });
    }
    this.emitStatus();

    const result: SessionLoadResult = {
      ok: true,
      sessionId: session.id,
      agent: session.agent,
      workspacePath: session.workspacePath,
      mode,
      loadedTurnIndex: parsed.loadedTurnIndex,
      totalTurns: parsed.totalTurns,
      loadedTurns: parsed.loadedTurns,
      hasMoreTurns: parsed.hasMoreTurns,
      eventCount: emitBatch.length,
    };

    for (const listener of this.historyLoadedListeners) {
      listener(result);
    }
    return result;
  }

  loadSessionHistory(
    sessionId: string,
    mode: SessionLoadMode = 'last-3-turns',
    replayAnimated = false,
    turnIndex?: number
  ): SessionLoadResult {
    const session = this.prepareSessionForLoad(sessionId);
    if (!session) {
      return {
        ok: false,
        sessionId,
        mode,
        totalTurns: 0,
        loadedTurns: 0,
        hasMoreTurns: false,
        eventCount: 0,
      };
    }

    const parsed = parseSessionHistoryEvents(
      session,
      this.activeWorkspace,
      mode,
      turnIndex,
      this.cache
    );
    return this.finalizeLoadedSessionHistory(session, parsed, mode, replayAnimated);
  }

  async loadSessionHistoryAsync(
    sessionId: string,
    mode: SessionLoadMode = 'last-3-turns',
    replayAnimated = false,
    turnIndex?: number
  ): Promise<SessionLoadResult> {
    const session = this.prepareSessionForLoad(sessionId);
    if (!session) {
      return {
        ok: false,
        sessionId,
        mode,
        totalTurns: 0,
        loadedTurns: 0,
        hasMoreTurns: false,
        eventCount: 0,
      };
    }

    const seq = this.workspaceSelectSeq;
    const parsed = await sessionWorkerClient.parseSessionHistory(
      session,
      this.activeWorkspace,
      mode,
      turnIndex
    );
    if (this.workspaceSelectSeq !== seq) {
      return {
        ok: false,
        sessionId,
        mode,
        totalTurns: 0,
        loadedTurns: 0,
        hasMoreTurns: false,
        eventCount: 0,
      };
    }
    return this.finalizeLoadedSessionHistory(session, parsed, mode, replayAnimated);
  }

  selectSession(sessionId: string | null): void {
    this.pinnedSessionId = sessionId;

    if (!sessionId) {
      this.pinMatchingAdapter(null, false);
      this.emitStatus();
      return;
    }

    const session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.pinnedSessionId = null;
      this.emitStatus();
      return;
    }

    if (session.workspacePath && existsSync(session.workspacePath) && !isUnsafeWorkspaceRoot(session.workspacePath)) {
      this.selectWorkspace(session.workspacePath, session.agent, {
        skipSeed: true,
        autoLoadSession: false,
      });
    }
    this.activeAgent = session.agent;

    this.pinMatchingAdapter(session, true);

    if (session.workspacePath && existsSync(session.workspacePath) && !isUnsafeWorkspaceRoot(session.workspacePath)) {
      const seedSeq = this.workspaceSelectSeq;
      const respectGitignore = this.currentSettings?.codeGuard?.respectGitignore ?? true;
      void this.cache.seedWorkspaceAsync(resolve(session.workspacePath), 1500, {
        respectGitignore,
        shouldCancel: () => this.workspaceSelectSeq !== seedSeq,
      });
    }
    this.emitStatus();
  }

  selectWorkspace(
    folderPath: string,
    agentHint?: AgentKind,
    options?: {
      skipSeed?: boolean;
      preserveCache?: boolean;
      autoLoadSession?: boolean;
      clearPin?: boolean;
    }
  ): void {
    if (!folderPath || !existsSync(folderPath) || isUnsafeWorkspaceRoot(folderPath)) return;
    if (options?.clearPin) {
      this.pinnedSessionId = null;
      this.pinMatchingAdapter(null, false);
    }
    const seq = ++this.workspaceSelectSeq;
    const normalized = resolve(folderPath);
    this.activeWorkspace = normalized;
    this.activeAgentBusyInCurrentWorkspace = false;
    this.status.activeWorkspace = normalized;
    if (agentHint && agentHint !== 'universal-fs') {
      this.activeAgent = agentHint;
      this.lastWorkspaceByAgent.set(agentHint, normalized);
    } else if (!options?.skipSeed) {
      this.activeAgent = null;
    }

    const respectGitignore = this.currentSettings?.codeGuard?.respectGitignore ?? true;
    if (!options?.preserveCache) {
      this.cache.clear();
    }

    const agent =
      agentHint ??
      (this.currentSettings?.connectionMode === 'manual'
        ? this.currentSettings.manualAgent
        : 'universal-fs');

    // Emit workspace switch immediately (<15ms) without blocking on disk tree traversal
    eventBus.emitEvent({
      type: 'workspace:detected',
      agent,
      workspacePath: normalized,
    });

    if (this.universalFsAdapter) {
      this.universalFsAdapter.start(normalized);
    }
    this.emitStatus();

    // Populate sidebar file tree in background Worker thread
    void analysisWorkerClient.scanTree(normalized, respectGitignore).then((files) => {
      if (this.workspaceSelectSeq !== seq) return;
      eventBus.emitEvent({
        type: 'workspace:detected',
        agent: this.activeAgent ?? agent,
        workspacePath: normalized,
        files,
      });
    });

    // Warm snapshot cache asynchronously without blocking the main thread
    if (!options?.skipSeed) {
      void this.cache.seedWorkspaceAsync(normalized, 1500, {
        respectGitignore,
        shouldCancel: () => this.workspaceSelectSeq !== seq,
      });
    }

    const behavior = this.currentSettings?.folderOpenSessionBehavior ?? 'auto-load-latest';
    if (options?.autoLoadSession && behavior === 'auto-load-latest') {
      void (async () => {
        const wsSessions = await this.listWorkspaceSessionsAsync(normalized);
        if (this.workspaceSelectSeq !== seq || wsSessions.length === 0) return;
        await this.loadSessionHistoryAsync(wsSessions[0]!.id, 'last-3-turns', false);
      })();
    }
  }

  refreshHookStatus(): void {
    this.emitStatus();
  }

  refreshVscodeBridgeStatus(): void {
    this.emitStatus();
  }

  startNewLocalSession(workspacePath?: string | null): string | null {
    const targetWs = workspacePath ?? this.activeWorkspace;
    const id = this.localRecorder.startNewSession(targetWs);
    this.refreshDiscoveredSessions(true);
    return id;
  }

  stopAll(): void {
    this.localRecorder.flushAll();
    if (this.discoveryDebounceTimer) {
      clearTimeout(this.discoveryDebounceTimer);
      this.discoveryDebounceTimer = null;
    }
    if (this.discoveryTimer) {
      clearInterval(this.discoveryTimer);
      this.discoveryTimer = null;
    }
    for (const timer of this.reconcileTimers.values()) {
      clearTimeout(timer);
    }
    this.reconcileTimers.clear();

    this.antigravityAdapter?.stop();
    this.antigravityAdapter = null;
    this.claudeCodeAdapter?.stop();
    this.claudeCodeAdapter = null;
    this.codexAdapter?.stop();
    this.codexAdapter = null;
    this.opencodeAdapter?.stop();
    this.opencodeAdapter = null;
    this.hermesAdapter?.stop();
    this.hermesAdapter = null;
    this.zadloopAdapter?.stop();
    this.zadloopAdapter = null;
    this.zcodeAdapter?.stop();
    this.zcodeAdapter = null;
    this.universalFsAdapter?.stop();
    this.universalFsAdapter = null;
    this.localServer?.stop();
    this.localServer = null;
    this.activeAgentBusyInCurrentWorkspace = false;
    this.status = {
      antigravity: 'off',
      claudeCode: 'off',
      codex: 'off',
      opencode: 'off',
      hermes: 'off',
      zadloop: 'off',
      zcode: 'off',
      vscode: 'off',
      universalFs: 'off',
      localServerPort: null,
      claudeHooksInstalled: isClaudeHooksInstalled(),
      vscodeBridgeInstalled: isVscodeBridgeInstalled(),
      activeWorkspace: this.activeWorkspace,
      pinnedSessionId: null,
    };
    this.emitStatus();
  }

  private pinMatchingAdapter(session: DiscoveredSession | null, hydrateJsonl: boolean): void {
    this.antigravityAdapter?.pinFile(
      session?.agent === 'antigravity' ? session.sessionFilePath : null,
      hydrateJsonl
    );
    this.claudeCodeAdapter?.pinFile(
      session?.agent === 'claude-code' ? session.sessionFilePath : null,
      hydrateJsonl
    );
    this.codexAdapter?.pinFile(
      session?.agent === 'codex' ? session.sessionFilePath : null,
      hydrateJsonl
    );
    this.zadloopAdapter?.pinFile(
      session?.agent === 'zadloop' ? session.sessionFilePath : null
    );

    const ocLoc =
      session?.agent === 'opencode'
        ? parseSqliteSessionLocator(session.sessionFilePath)
        : null;
    this.opencodeAdapter?.pinSession(ocLoc?.dbPath ?? null, ocLoc?.sessionId ?? null);

    const hermesLoc =
      session?.agent === 'hermes'
        ? parseSqliteSessionLocator(session.sessionFilePath)
        : null;
    this.hermesAdapter?.pinSession(hermesLoc?.dbPath ?? null, hermesLoc?.sessionId ?? null);

    const zcodeLoc =
      session?.agent === 'zcode'
        ? parseSqliteSessionLocator(session.sessionFilePath)
        : null;
    this.zcodeAdapter?.pinSession(zcodeLoc?.dbPath ?? null, zcodeLoc?.sessionId ?? null);
  }

  private toggleSqliteAdapter(
    key: 'opencode' | 'hermes' | 'zcode',
    enabled: boolean,
    factory: () => SqliteSessionAdapter
  ): void {
    const field =
      key === 'opencode'
        ? 'opencodeAdapter'
        : key === 'hermes'
          ? 'hermesAdapter'
          : 'zcodeAdapter';

    if (enabled) {
      if (!this[field]) {
        const adapter = factory();
        this[field] = adapter;
        adapter.start();
      }
    } else if (this[field]) {
      this[field]?.stop();
      this[field] = null;
      this.updateAdapterState(key, 'off');
    }
  }

  private toggleSessionAdapter(
    key: 'antigravity' | 'claudeCode' | 'codex',
    enabled: boolean,
    factory: () => JsonlSessionAdapter
  ): void {
    const field =
      key === 'antigravity'
        ? 'antigravityAdapter'
        : key === 'claudeCode'
          ? 'claudeCodeAdapter'
          : 'codexAdapter';

    if (enabled) {
      if (!this[field]) {
        const adapter = factory();
        this[field] = adapter;
        adapter.start();
      }
    } else if (this[field]) {
      this[field]?.stop();
      this[field] = null;
      this.updateAdapterState(key, 'off');
    }
  }

  private hasDedicatedAgentConnected(): boolean {
    return (
      this.status.antigravity === 'connected' ||
      this.status.claudeCode === 'connected' ||
      this.status.codex === 'connected' ||
      this.status.opencode === 'connected' ||
      this.status.hermes === 'connected' ||
      this.status.zadloop === 'connected' ||
      this.status.zcode === 'connected' ||
      this.status.vscode === 'connected'
    );
  }

  private updateAdapterState(
    key:
      | 'antigravity'
      | 'claudeCode'
      | 'codex'
      | 'opencode'
      | 'hermes'
      | 'zadloop'
      | 'zcode'
      | 'vscode'
      | 'universalFs',
    state: AdapterState
  ): void {
    if (this.status[key] !== state) {
      this.status[key] = state;
      this.emitStatus();
    }
  }

  private markAgentHandled(filePath: string, content?: string): void {
    this.recentAgentWrites.set(normalizePathKey(filePath), {
      timestamp: Date.now(),
      content,
    });
    if (this.recentAgentWrites.size > 100) {
      const oldestKey = this.recentAgentWrites.keys().next().value;
      if (oldestKey) this.recentAgentWrites.delete(oldestKey);
    }
  }

  private wasRecentlyHandledByAgent(filePath: string, content?: string): boolean {
    const key = normalizePathKey(filePath);
    const entry = this.recentAgentWrites.get(key);
    if (!entry) return false;
    if (Date.now() - entry.timestamp > 2500) {
      this.recentAgentWrites.delete(key);
      return false;
    }
    if (content === undefined || entry.content === undefined) {
      return true;
    }
    return entry.content === content;
  }

  /**
   * Verifies 180ms after a dedicated adapter emits an edit/create that the final
   * flushed file on disk matches 100% bit-for-bit, emitting a silent reconciliation if needed.
   */
  private scheduleDiskReconcile(
    filePath: string,
    agent: AgentKind,
    emittedNewContent: string
  ): void {
    const key = normalizePathKey(filePath);
    const existing = this.reconcileTimers.get(key);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.reconcileTimers.delete(key);
      const diskText = safeReadTextFile(filePath);
      if (diskText === null) return;
      if (diskText === emittedNewContent) return;

      this.cache.set(filePath, diskText);
      this.markAgentHandled(filePath, diskText);
      const diff = countLineDiff(emittedNewContent, diskText);
      eventBus.emitEvent({
        type: 'file:edit:apply',
        agent,
        workspacePath: this.activeWorkspace ?? undefined,
        filePath,
        oldContent: emittedNewContent,
        newContent: diskText,
        linesAdded: diff.linesAdded,
        linesRemoved: diff.linesRemoved,
      });
    }, 180);

    this.reconcileTimers.set(key, timer);
  }

  private isSameWorkspace(a: string, b: string): boolean {
    return normalizePathKey(resolve(a)) === normalizePathKey(resolve(b));
  }

  private isPathInsideWorkspace(filePath: string, workspacePath: string): boolean {
    const resolvedFile = normalizePathKey(resolve(filePath));
    const activeNorm = normalizePathKey(resolve(workspacePath));
    return (
      resolvedFile === activeNorm ||
      resolvedFile.startsWith(activeNorm + '/') ||
      resolvedFile.startsWith(activeNorm + '\\')
    );
  }

  private resolveEventWorkspace(evt: ShowCodeEventInput): string | null {
    if ('workspacePath' in evt && evt.workspacePath) {
      const resolved = resolve(evt.workspacePath);
      if (!isUnsafeWorkspaceRoot(resolved) && !isExternalDependencyOrCachePath(resolved)) {
        return resolved;
      }
    }
    if ('filePath' in evt && evt.filePath) {
      if (isInternalAgentPath(evt.filePath) || isExternalDependencyOrCachePath(evt.filePath)) {
        return null;
      }
      if (this.activeWorkspace && this.isPathInsideWorkspace(evt.filePath, this.activeWorkspace)) {
        return resolve(this.activeWorkspace);
      }
      const detected = detectProjectRoot(evt.filePath);
      if (detected && !isUnsafeWorkspaceRoot(detected)) {
        return resolve(detected);
      }
      const parentDir = dirname(resolve(evt.filePath));
      if (!isUnsafeWorkspaceRoot(parentDir) && !isExternalDependencyOrCachePath(parentDir)) {
        return parentDir;
      }
      return null;
    }
    return this.lastWorkspaceByAgent.get(evt.agent) ?? null;
  }

  private maybeEmitActivityPrompt(
    targetWorkspacePath: string,
    targetAgent: AgentKind,
    evt: ShowCodeEventInput
  ): void {
    const resolvedTarget = resolve(targetWorkspacePath);
    const key = `${normalizePathKey(resolvedTarget)}|${targetAgent}`;
    const now = Date.now();
    const prevAt = this.lastPromptEmitAt.get(key) ?? 0;
    if (now - prevAt < 4000) return;
    this.lastPromptEmitAt.set(key, now);
    if (this.lastPromptEmitAt.size > 100) {
      const oldest = this.lastPromptEmitAt.keys().next().value;
      if (oldest) this.lastPromptEmitAt.delete(oldest);
    }

    let summary: string | undefined;
    if ('filePath' in evt && evt.filePath) {
      summary = basename(evt.filePath);
    } else if (evt.type === 'agent:status') {
      summary = evt.message;
    } else if (evt.type === 'turn:start') {
      summary = evt.promptSummary;
    }

    eventBus.emitEvent({
      type: 'workspace:activity-prompt',
      agent: targetAgent,
      workspacePath: this.activeWorkspace ?? resolvedTarget,
      targetWorkspacePath: resolvedTarget,
      targetWorkspaceName: basename(resolvedTarget) || resolvedTarget,
      targetAgent,
      summary,
    });
  }

  private handleIncomingEvents(
    events: ShowCodeEventInput[],
    source: string,
    options?: { skipReconcile?: boolean; emitAsBatch?: boolean }
  ): void {
    const mode = this.currentSettings?.connectionMode ?? 'auto';
    const isolationMode = this.currentSettings?.sessionIsolationMode ?? 'by-project';
    const pinnedAgent = this.pinnedSessionId
      ? (this.sessionRegistry.get(this.pinnedSessionId)?.agent ??
          this.discoveredSessions.find((s) => s.id === this.pinnedSessionId)?.agent ??
          null)
      : null;
    const batchToEmit: ShowCodeEventInput[] = [];

    for (let idx = 0; idx < events.length; idx += 1) {
      const rawEvt = events[idx]!;
      let inheritedWs: string | undefined;
      if (rawEvt.type === 'agent:status' && !rawEvt.workspacePath && rawEvt.status !== 'idle') {
        for (let look = idx + 1; look < events.length; look += 1) {
          const nextEvt = events[look]!;
          if (nextEvt.agent !== rawEvt.agent) continue;
          if (nextEvt.type === 'turn:start' || nextEvt.type === 'agent:status') break;
          const inferredWs = this.resolveEventWorkspace(nextEvt);
          if (inferredWs) {
            inheritedWs = inferredWs;
            break;
          }
        }
      }
      const evt = inheritedWs ? { ...rawEvt, workspacePath: inheritedWs } : rawEvt;
      if (evt.type === 'workspace:detected') {
        if (
          !evt.workspacePath ||
          isExternalDependencyOrCachePath(evt.workspacePath) ||
          isUnsafeWorkspaceRoot(evt.workspacePath)
        ) {
          continue;
        }
        const resolvedWs = resolve(evt.workspacePath);
        if (evt.agent !== 'universal-fs') {
          this.lastWorkspaceByAgent.set(evt.agent, resolvedWs);
        }

        if (!this.activeWorkspace) {
          if (mode === 'auto' || evt.hydrated) {
            this.selectWorkspace(resolvedWs, evt.agent, {
              preserveCache: Boolean(evt.hydrated),
            });
          }
          continue;
        }

        if (!this.isSameWorkspace(resolvedWs, this.activeWorkspace)) {
          if (!evt.hydrated && source !== 'universal-fs' && evt.agent !== 'universal-fs') {
            this.maybeEmitActivityPrompt(resolvedWs, evt.agent, evt);
          }
          continue;
        }

        if (pinnedAgent && source !== 'universal-fs' && evt.agent !== pinnedAgent) {
          if (!evt.hydrated && evt.agent !== 'universal-fs') {
            this.maybeEmitActivityPrompt(resolvedWs, evt.agent, evt);
          }
          continue;
        }

        if (
          isolationMode === 'by-project-and-agent' &&
          this.activeAgent &&
          evt.agent !== this.activeAgent &&
          evt.agent !== 'universal-fs' &&
          source !== 'universal-fs'
        ) {
          if (!evt.hydrated) {
            this.maybeEmitActivityPrompt(resolvedWs, evt.agent, evt);
          }
          continue;
        }

        if (this.activeAgent === null && evt.agent !== 'universal-fs') {
          this.activeAgent = evt.agent;
        }
        continue;
      }

      if ('filePath' in evt && evt.filePath) {
        if (
          isInternalAgentPath(evt.filePath) &&
          (!this.activeWorkspace || !this.isPathInsideWorkspace(evt.filePath, this.activeWorkspace))
        ) {
          continue;
        }

        if (isExternalDependencyOrCachePath(evt.filePath)) {
          if (
            this.activeWorkspace !== null &&
            (evt.type === 'file:read' ||
              (evt.type === 'file:open' && evt.mode === 'read'))
          ) {
            continue;
          }
        }
      }

      const eventWs = this.resolveEventWorkspace(evt);
      if (eventWs && evt.agent !== 'universal-fs') {
        this.lastWorkspaceByAgent.set(evt.agent, eventWs);
      }

      if (!this.activeWorkspace) {
        if (eventWs && (mode === 'auto' || evt.hydrated)) {
          this.selectWorkspace(eventWs, evt.agent, {
            preserveCache: Boolean(evt.hydrated),
          });
        }
      } else {
        if (eventWs && !this.isSameWorkspace(eventWs, this.activeWorkspace)) {
          if (evt.type === 'agent:status' && evt.status === 'idle') {
            if (evt.agent === this.activeAgent && this.activeAgentBusyInCurrentWorkspace) {
              this.activeAgentBusyInCurrentWorkspace = false;
              eventBus.emitEvent({
                type: 'agent:status',
                agent: evt.agent,
                status: 'idle',
                message: '',
                model: evt.model,
                workspacePath: this.activeWorkspace,
              });
            }
            continue;
          }
          if (evt.type === 'agent:status' && evt.status === 'reading' && evt.agent === this.activeAgent) {
            continue;
          }
          if (!evt.hydrated && source !== 'universal-fs' && evt.agent !== 'universal-fs') {
            const isReadOnlyFile =
              'filePath' in evt &&
              evt.filePath &&
              (evt.type === 'file:read' ||
                (evt.type === 'file:open' && evt.mode === 'read'));
            if (isReadOnlyFile && evt.agent === this.activeAgent) {
              eventBus.emitEvent({
                type: 'workspace:external-read',
                agent: evt.agent,
                workspacePath: this.activeWorkspace,
                externalWorkspacePath: eventWs,
                externalWorkspaceName: basename(eventWs) || eventWs,
                filePath: evt.filePath,
                lineStart:
                  evt.type === 'file:read' ? evt.lineStart : evt.lineRange?.start,
                lineEnd:
                  evt.type === 'file:read' ? evt.lineEnd : evt.lineRange?.end,
              });
            } else {
              this.maybeEmitActivityPrompt(eventWs, evt.agent, evt);
            }
          }
          continue;
        }

        if (pinnedAgent && source !== 'universal-fs' && evt.agent !== pinnedAgent) {
          if (!evt.hydrated && evt.agent !== 'universal-fs') {
            this.maybeEmitActivityPrompt(eventWs ?? this.activeWorkspace, evt.agent, evt);
          }
          continue;
        }

        if (
          isolationMode === 'by-project-and-agent' &&
          this.activeAgent &&
          evt.agent !== this.activeAgent &&
          evt.agent !== 'universal-fs' &&
          source !== 'universal-fs'
        ) {
          if (!evt.hydrated) {
            this.maybeEmitActivityPrompt(eventWs ?? this.activeWorkspace, evt.agent, evt);
          }
          continue;
        }

        if (
          !eventWs &&
          this.activeAgent &&
          evt.agent !== this.activeAgent &&
          evt.agent !== 'universal-fs' &&
          source !== 'universal-fs'
        ) {
          continue;
        }

        if (this.activeAgent === null && evt.agent !== 'universal-fs') {
          this.activeAgent = evt.agent;
        }
      }

      if ('filePath' in evt && evt.filePath) {
        if (
          !options?.skipReconcile &&
          !evt.hydrated &&
          source !== 'universal-fs' &&
          (evt.type === 'file:edit:apply' ||
            evt.type === 'file:create' ||
            evt.type === 'file:delete')
        ) {
          const content =
            evt.type === 'file:edit:apply'
              ? evt.newContent
              : evt.type === 'file:create'
                ? evt.content
                : undefined;
          this.markAgentHandled(evt.filePath, content);
          if (content !== undefined && evt.agent !== 'vscode') {
            this.scheduleDiskReconcile(evt.filePath, evt.agent, content);
          }
        }
      }

      if (source === 'local-api' && evt.agent === 'claude-code') {
        this.updateAdapterState('claudeCode', 'connected');
      }
      if (source === 'local-api' && evt.agent === 'vscode') {
        if (this.status.vscode === 'off') {
          continue;
        }
        this.updateAdapterState('vscode', 'connected');
      }

      const candidateWs = evt.workspacePath ?? this.activeWorkspace ?? undefined;
      const safeWs = candidateWs && !isUnsafeWorkspaceRoot(candidateWs) ? candidateWs : undefined;
      const resolvedEvent: ShowCodeEventInput = {
        ...evt,
        workspacePath: safeWs,
      };
      if (resolvedEvent.type === 'agent:status') {
        this.activeAgentBusyInCurrentWorkspace = resolvedEvent.status !== 'idle';
      }
      if (!resolvedEvent.hydrated && (resolvedEvent.agent === 'vscode' || resolvedEvent.agent === 'universal-fs')) {
        this.localRecorder.recordEvents([resolvedEvent]);
      }
      if (options?.emitAsBatch) {
        batchToEmit.push(resolvedEvent);
      } else {
        eventBus.emitEvent(resolvedEvent);
      }
    }

    if (options?.emitAsBatch && batchToEmit.length > 0) {
      eventBus.emitEventsBatch(batchToEmit);
    }
  }
}

export const orchestrator = new AgentOrchestrator();
