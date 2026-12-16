import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { AgentKind, ShowCodeEvent, ShowCodeEventInput } from '../../shared/types/events.ts';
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
  normalizePathKey,
  safeReadTextFile,
  scanWorkspaceTree,
  shouldAcceptFsEvent,
} from './fileSnapshotCache.ts';
import { countLineDiff, createDefaultParserHelpers } from './parsers/parserContext.ts';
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
  extractRecentTurnsJsonlLines,
  extractSessionChatTranscriptFromFile,
  extractSessionTurnSummaries,
  extractSingleTurnJsonlLines,
} from './jsonlTailer.ts';
import { createAntigravityAdapter } from './adapters/antigravityAdapter.ts';
import { createClaudeCodeAdapter } from './adapters/claudeCodeAdapter.ts';
import { createCodexAdapter } from './adapters/codexAdapter.ts';
import { UniversalFsAdapter } from './adapters/universalFsAdapter.ts';
import type { JsonlSessionAdapter } from './adapters/jsonlSessionAdapter.ts';
import { LocalEventServer } from './localEventServer.ts';
import { isClaudeHooksInstalled } from './claudeHookInstaller.ts';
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
  private universalFsAdapter: UniversalFsAdapter | null = null;
  private localServer: LocalEventServer | null = null;
  private discoveryTimer: NodeJS.Timeout | null = null;

  private activeWorkspace: string | null = null;
  private pinnedSessionId: string | null = null;
  private discoveredSessions: DiscoveredSession[] = [];
  private lastSessionsSignature = '';
  private currentSettings: AppSettings | null = null;
  private status: AdapterRuntimeStatus = {
    antigravity: 'off',
    claudeCode: 'off',
    codex: 'off',
    universalFs: 'off',
    localServerPort: null,
    claudeHooksInstalled: false,
    activeWorkspace: null,
    pinnedSessionId: null,
  };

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

  private refreshDiscoveredSessions(forceEmit = false): void {
    const found = discoverAllSessions();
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

  async start(settings: AppSettings): Promise<void> {
    if (!this.localServer) {
      this.localServer = new LocalEventServer({
        getHelpers: () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
        onEvents: (events) => this.handleIncomingEvents(events, 'local-api'),
        onPortChange: (port) => {
          this.status.localServerPort = port;
          this.emitStatus();
        },
      });
      await this.localServer.start();
    }

    await this.applySettings(settings);

    this.refreshDiscoveredSessions(true);
    if (!this.discoveryTimer) {
      this.discoveryTimer = setInterval(() => {
        this.refreshDiscoveredSessions(false);
      }, 4000);
    }
  }

  async applySettings(settings: AppSettings): Promise<void> {
    this.currentSettings = settings;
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
          (s) => this.updateAdapterState('antigravity', s)
        )
    );

    this.toggleSessionAdapter(
      'claudeCode',
      wantClaude,
      () =>
        createClaudeCodeAdapter(
          () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          (events) => this.handleIncomingEvents(events, 'claude-code'),
          (s) => this.updateAdapterState('claudeCode', s)
        )
    );

    this.toggleSessionAdapter(
      'codex',
      wantCodex,
      () =>
        createCodexAdapter(
          () => createDefaultParserHelpers(this.cache, this.activeWorkspace),
          (events) => this.handleIncomingEvents(events, 'codex'),
          (s) => this.updateAdapterState('codex', s)
        )
    );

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

    this.emitStatus();
  }

  listWorkspaceSessions(workspacePath: string): DiscoveredSession[] {
    if (!workspacePath) return [];
    const found = discoverSessionsForWorkspace(workspacePath);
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

    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : isCodexTurnStart;

    const extractPrompt = (entry: unknown): string => {
      if (!entry || typeof entry !== 'object') return '';
      const rec = entry as Record<string, unknown>;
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

    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : isCodexTurnStart;
    const helpers = createDefaultParserHelpers(
      this.cache,
      session.workspacePath ?? this.activeWorkspace
    );
    const parseEntry =
      session.agent === 'antigravity'
        ? (entry: unknown) => parseAntigravityLine(entry, helpers)
        : session.agent === 'claude-code'
          ? (entry: unknown) => parseClaudeJsonlLine(entry, helpers)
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

    return extractSessionChatTranscriptFromFile(
      session.sessionFilePath,
      session.agent,
      session.id,
      session.title || session.workspaceName,
      session.workspacePath
    );
  }

  loadSessionHistory(
    sessionId: string,
    mode: SessionLoadMode = 'last-3-turns',
    replayAnimated = false,
    turnIndex?: number
  ): SessionLoadResult {
    let session =
      this.sessionRegistry.get(sessionId) ??
      this.discoveredSessions.find((s) => s.id === sessionId);
    if (!session) {
      this.refreshDiscoveredSessions(false);
      session =
        this.sessionRegistry.get(sessionId) ??
        this.discoveredSessions.find((s) => s.id === sessionId);
    }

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

    this.pinnedSessionId = sessionId;

    if (session.workspacePath && existsSync(session.workspacePath)) {
      const targetResolved = resolve(session.workspacePath);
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
    if (session.agent === 'antigravity') {
      this.antigravityAdapter?.pinFile(session.sessionFilePath, false);
      this.claudeCodeAdapter?.pinFile(null);
      this.codexAdapter?.pinFile(null);
    } else if (session.agent === 'claude-code') {
      this.claudeCodeAdapter?.pinFile(session.sessionFilePath, false);
      this.antigravityAdapter?.pinFile(null);
      this.codexAdapter?.pinFile(null);
    } else if (session.agent === 'codex') {
      this.codexAdapter?.pinFile(session.sessionFilePath, false);
      this.antigravityAdapter?.pinFile(null);
      this.claudeCodeAdapter?.pinFile(null);
    }

    const isTurnStart =
      session.agent === 'antigravity'
        ? isAntigravityTurnStart
        : session.agent === 'claude-code'
          ? isClaudeTurnStart
          : isCodexTurnStart;
    const helpers = createDefaultParserHelpers(this.cache, this.activeWorkspace);
    const parseEntry =
      session.agent === 'antigravity'
        ? (entry: unknown) => parseAntigravityLine(entry, helpers)
        : session.agent === 'claude-code'
          ? (entry: unknown) => parseClaudeJsonlLine(entry, helpers)
          : (entry: unknown) => parseCodexJsonlLine(entry, helpers);

    let extractedEntries: unknown[];
    let totalTurns: number;
    let loadedTurns: number;
    let hasMoreTurns: boolean;
    let loadedTurnIndex: number | undefined;

    if (mode === 'single-turn' && typeof turnIndex === 'number' && turnIndex >= 1) {
      const single = extractSingleTurnJsonlLines(
        session.sessionFilePath,
        isTurnStart,
        turnIndex
      );
      extractedEntries = single.entries;
      totalTurns = single.totalTurns;
      loadedTurns = single.entries.length > 0 ? 1 : 0;
      hasMoreTurns = single.totalTurns > 1;
      loadedTurnIndex = turnIndex;
    } else {
      const extracted = extractRecentTurnsJsonlLines(
        session.sessionFilePath,
        isTurnStart,
        mode === 'full' ? 'all' : 3
      );
      extractedEntries = extracted.entries;
      totalTurns = extracted.totalTurns;
      loadedTurns = extracted.loadedTurns;
      hasMoreTurns = extracted.hasMoreTurns;
    }

    const parsedEvents: ShowCodeEventInput[] = [];
    for (const entry of extractedEntries) {
      const evts = parseEntry(entry);
      for (const evt of evts) {
        parsedEvents.push(evt);
      }
    }

    let emitBatch: ShowCodeEventInput[];
    if (replayAnimated) {
      const trimmed = parsedEvents.length > 60 ? parsedEvents.slice(-60) : parsedEvents;
      emitBatch = trimmed.map((evt) => ({ ...evt, hydrated: false }));
    } else {
      emitBatch = parsedEvents.map((evt) => ({ ...evt, hydrated: true }));
    }

    if (emitBatch.length > 0) {
      this.handleIncomingEvents(emitBatch, session.agent, { skipReconcile: true });
    }

    if (session.workspacePath && existsSync(session.workspacePath)) {
      this.cache.seedWorkspace(resolve(session.workspacePath), 1500);
    }
    this.emitStatus();

    const result: SessionLoadResult = {
      ok: true,
      sessionId,
      agent: session.agent,
      workspacePath: session.workspacePath,
      mode,
      loadedTurnIndex,
      totalTurns,
      loadedTurns,
      hasMoreTurns,
      eventCount: emitBatch.length,
    };

    for (const listener of this.historyLoadedListeners) {
      listener(result);
    }
    return result;
  }

  selectSession(sessionId: string | null): void {
    this.pinnedSessionId = sessionId;

    if (!sessionId) {
      this.antigravityAdapter?.pinFile(null);
      this.claudeCodeAdapter?.pinFile(null);
      this.codexAdapter?.pinFile(null);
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

    if (session.workspacePath && existsSync(session.workspacePath)) {
      this.selectWorkspace(session.workspacePath, session.agent, {
        skipSeed: true,
        autoLoadSession: false,
      });
    }

    if (session.agent === 'antigravity') {
      this.antigravityAdapter?.pinFile(session.sessionFilePath, true);
      this.claudeCodeAdapter?.pinFile(null);
      this.codexAdapter?.pinFile(null);
    } else if (session.agent === 'claude-code') {
      this.claudeCodeAdapter?.pinFile(session.sessionFilePath, true);
      this.antigravityAdapter?.pinFile(null);
      this.codexAdapter?.pinFile(null);
    } else if (session.agent === 'codex') {
      this.codexAdapter?.pinFile(session.sessionFilePath, true);
      this.antigravityAdapter?.pinFile(null);
      this.claudeCodeAdapter?.pinFile(null);
    }

    if (session.workspacePath && existsSync(session.workspacePath)) {
      this.cache.seedWorkspace(resolve(session.workspacePath), 1500);
    }
    this.emitStatus();
  }

  selectWorkspace(
    folderPath: string,
    agentHint?: AgentKind,
    options?: { skipSeed?: boolean; preserveCache?: boolean; autoLoadSession?: boolean }
  ): void {
    if (!folderPath || !existsSync(folderPath)) return;
    const normalized = resolve(folderPath);
    this.activeWorkspace = normalized;
    this.status.activeWorkspace = normalized;

    if (!options?.preserveCache) {
      this.cache.clear();
    }
    if (!options?.skipSeed) {
      this.cache.seedWorkspace(normalized, 1500);
    }

    const files = scanWorkspaceTree(normalized);
    const agent =
      agentHint ??
      (this.currentSettings?.connectionMode === 'manual'
        ? this.currentSettings.manualAgent
        : 'universal-fs');

    eventBus.emitEvent({
      type: 'workspace:detected',
      agent,
      workspacePath: normalized,
      files,
    });

    if (this.universalFsAdapter) {
      this.universalFsAdapter.start(normalized);
    }
    this.emitStatus();

    const behavior = this.currentSettings?.folderOpenSessionBehavior ?? 'auto-load-latest';
    if (options?.autoLoadSession && behavior === 'auto-load-latest') {
      const wsSessions = this.listWorkspaceSessions(normalized);
      if (wsSessions.length > 0) {
        this.loadSessionHistory(wsSessions[0].id, 'last-3-turns', false);
      }
    }
  }

  refreshHookStatus(): void {
    this.emitStatus();
  }

  stopAll(): void {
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
    this.universalFsAdapter?.stop();
    this.universalFsAdapter = null;
    this.localServer?.stop();
    this.localServer = null;
    this.status = {
      antigravity: 'off',
      claudeCode: 'off',
      codex: 'off',
      universalFs: 'off',
      localServerPort: null,
      claudeHooksInstalled: isClaudeHooksInstalled(),
      activeWorkspace: this.activeWorkspace,
      pinnedSessionId: null,
    };
    this.emitStatus();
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
      this.status.codex === 'connected'
    );
  }

  private updateAdapterState(
    key: 'antigravity' | 'claudeCode' | 'codex' | 'universalFs',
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

  private handleIncomingEvents(
    events: ShowCodeEventInput[],
    source: string,
    options?: { skipReconcile?: boolean }
  ): void {
    const mode = this.currentSettings?.connectionMode ?? 'auto';
    const pinnedAgent = this.pinnedSessionId
      ? (this.sessionRegistry.get(this.pinnedSessionId)?.agent ??
          this.discoveredSessions.find((s) => s.id === this.pinnedSessionId)?.agent ??
          null)
      : null;

    for (const evt of events) {
      if (pinnedAgent && source !== 'universal-fs' && evt.agent !== pinnedAgent) {
        continue;
      }

      if (evt.type === 'workspace:detected') {
        if (
          evt.workspacePath &&
          !isExternalDependencyOrCachePath(evt.workspacePath) &&
          (mode === 'auto' || !this.activeWorkspace)
        ) {
          this.selectWorkspace(evt.workspacePath, evt.agent);
        }
        continue;
      }

      if ('filePath' in evt && evt.filePath) {
        if (
          isInternalAgentPath(evt.filePath) &&
          (!this.activeWorkspace ||
            !resolve(evt.filePath)
              .toLowerCase()
              .startsWith(resolve(this.activeWorkspace).toLowerCase()))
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

        if (
          (mode === 'picker-auto' || mode === 'manual' || this.pinnedSessionId !== null) &&
          this.activeWorkspace &&
          !resolve(evt.filePath)
            .toLowerCase()
            .startsWith(resolve(this.activeWorkspace).toLowerCase())
        ) {
          continue;
        }

        if (
          mode === 'auto' &&
          !isInternalAgentPath(evt.filePath) &&
          !isExternalDependencyOrCachePath(evt.filePath)
        ) {
          const resolvedFile = normalizePathKey(resolve(evt.filePath));
          const activeNorm = this.activeWorkspace
            ? normalizePathKey(resolve(this.activeWorkspace))
            : null;
          const isInsideActive =
            activeNorm !== null &&
            (resolvedFile === activeNorm ||
              resolvedFile.startsWith(activeNorm + '/') ||
              resolvedFile.startsWith(activeNorm + '\\'));
          if (!this.activeWorkspace || (this.pinnedSessionId === null && !isInsideActive)) {
            const detectedRoot = detectProjectRoot(evt.filePath);
            if (!this.activeWorkspace) {
              if (detectedRoot !== null) {
                this.selectWorkspace(detectedRoot, evt.agent, {
                  preserveCache: Boolean(evt.hydrated),
                });
              }
            } else if (
              this.pinnedSessionId === null &&
              detectedRoot !== null &&
              normalizePathKey(detectedRoot) !== activeNorm
            ) {
              if (
                evt.type === 'file:read' ||
                (evt.type === 'file:open' && evt.mode === 'read')
              ) {
                eventBus.emitEvent({
                  type: 'workspace:external-read',
                  agent: evt.agent,
                  workspacePath: this.activeWorkspace,
                  externalWorkspacePath: detectedRoot,
                  externalWorkspaceName: basename(detectedRoot) || detectedRoot,
                  filePath: evt.filePath,
                  lineStart:
                    evt.type === 'file:read' ? evt.lineStart : evt.lineRange?.start,
                  lineEnd:
                    evt.type === 'file:read' ? evt.lineEnd : evt.lineRange?.end,
                });
                continue;
              }
              if (
                evt.type === 'file:edit:apply' ||
                evt.type === 'file:create' ||
                evt.type === 'file:edit:start' ||
                (evt.type === 'file:open' && evt.mode === 'edit')
              ) {
                this.selectWorkspace(detectedRoot, evt.agent, {
                  preserveCache: Boolean(evt.hydrated),
                });
              }
            }
          }
        }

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
          if (content !== undefined) {
            this.scheduleDiskReconcile(evt.filePath, evt.agent, content);
          }
        }
      }

      if (source === 'local-api' && evt.agent === 'claude-code') {
        this.updateAdapterState('claudeCode', 'connected');
      }

      eventBus.emitEvent({
        ...evt,
        workspacePath: evt.workspacePath ?? this.activeWorkspace ?? undefined,
      });
    }
  }
}

export const orchestrator = new AgentOrchestrator();
