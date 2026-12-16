import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  History,
  Loader2,
  LogIn,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CliAgentId,
  CliAuthStatus,
  CliExecutionMode,
  CliModelOption,
  CliToolStatus,
} from '../../../../shared/types/ipc';
import type { CliChatPosition } from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskPath } from '../../lib/privacyMask';
import {
  AgentLogo,
  CLI_AGENT_ITEMS,
  cliAgentToLogoKind,
  getAgentDisplayName,
  getCliAgentMeta,
} from '../common/AgentLogo';
import { EmbeddedCliTerminal } from './EmbeddedCliTerminal';

interface CliChatPanelProps {
  layout: 'side' | 'bottom';
  side?: 'left' | 'right';
  sizePx?: number;
}

function formatRelTime(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

interface AgentInstallState {
  status: 'running' | 'success' | 'error' | 'cancelled' | 'external';
  command: string;
  startedAt: number;
  logs: Array<{ kind: 'status' | 'stdout' | 'stderr'; text: string }>;
  exitCode?: number;
}

export function CliChatPanel({ layout, side = 'right', sizePx }: CliChatPanelProps) {
  const { t, isRtl } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const workspaceSessions = useAppStore((s) => s.workspaceSessions);
  const cliChatAgent = useAppStore((s) => s.cliChatAgent);
  const setCliChatAgent = useAppStore((s) => s.setCliChatAgent);
  const cliChatMessages = useAppStore((s) => s.cliChatMessages);
  const cliChatHistory = useAppStore((s) => s.cliChatHistory);
  const cliChatModels = useAppStore((s) => s.cliChatModels);
  const cliChatDetectedModels = useAppStore((s) => s.cliChatDetectedModels);
  const cliChatModes = useAppStore((s) => s.cliChatModes);
  const cliChatActiveRequestId = useAppStore((s) => s.cliChatActiveRequestId);
  const setCliChatOpen = useAppStore((s) => s.setCliChatOpen);
  const setCliChatModel = useAppStore((s) => s.setCliChatModel);
  const setCliChatMode = useAppStore((s) => s.setCliChatMode);
  const clearCliChat = useAppStore((s) => s.clearCliChat);
  const selectCliChatConversation = useAppStore((s) => s.selectCliChatConversation);
  const deleteCliChatConversation = useAppStore((s) => s.deleteCliChatConversation);
  const resumeProjectSessionInCliChat = useAppStore(
    (s) => s.resumeProjectSessionInCliChat
  );
  const sendCliChatPrompt = useAppStore((s) => s.sendCliChatPrompt);
  const cancelCliChatRequest = useAppStore((s) => s.cancelCliChatRequest);

  const [input, setInput] = useState('');
  const [tools, setTools] = useState<CliToolStatus[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [authStatus, setAuthStatus] = useState<CliAuthStatus | null>(null);
  const [authChecking, setAuthChecking] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginFeedback, setLoginFeedback] = useState<string | null>(null);
  const [installStates, setInstallStates] = useState<
    Partial<Record<CliAgentId, AgentInstallState>>
  >({});
  const [elapsedTick, setElapsedTick] = useState(() => Date.now());
  const [shellOpenFor, setShellOpenFor] = useState<CliAgentId | null>(null);
  const [loginTerminalCmd, setLoginTerminalCmd] = useState<{
    agent: CliAgentId;
    command: string;
  } | null>(null);
  const [ptyNonce, setPtyNonce] = useState(1);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [agentDropdownOpen, setAgentDropdownOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelsByAgent, setModelsByAgent] = useState<
    Partial<Record<CliAgentId, CliModelOption[]>>
  >({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [customModelInput, setCustomModelInput] = useState('');
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const installLogRef = useRef<HTMLDivElement>(null);
  const agentDropdownRef = useRef<HTMLDivElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const historyPopoverRef = useRef<HTMLDivElement>(null);
  const modelButtonRef = useRef<HTMLButtonElement>(null);
  const modelPopoverRef = useRef<HTMLDivElement>(null);

  const refreshAuth = useCallback(async (agent: CliAgentId) => {
    if (!window.showcode?.checkCliAuthStatus) return;
    setAuthChecking(true);
    try {
      const res = await window.showcode.checkCliAuthStatus(agent);
      setAuthStatus(res);
    } catch {
      setAuthStatus(null);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  const refreshTools = useCallback(async (forceRefresh = false) => {
    if (!window.showcode?.checkAgentCliTools) return;
    setToolsLoading(true);
    try {
      const res = await window.showcode.checkAgentCliTools(forceRefresh);
      setTools(res);
      await refreshAuth(cliChatAgent);
    } catch {
      // Ignore transient errors
    } finally {
      setToolsLoading(false);
    }
  }, [cliChatAgent, refreshAuth]);

  const loadModels = useCallback(async (agent: CliAgentId) => {
    if (!window.showcode?.listCliModels) return;
    setModelsLoading(true);
    try {
      const list = await window.showcode.listCliModels(agent);
      setModelsByAgent((prev) => ({ ...prev, [agent]: list }));
    } catch {
      // Ignore model list fetch failure
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTools(false);
  }, [refreshTools, cliChatAgent]);

  useEffect(() => {
    setLoginFeedback(null);
    setShellOpenFor(null);
    setLoginTerminalCmd(null);
    setModelPickerOpen(false);
  }, [cliChatAgent]);

  useEffect(() => {
    const api = window.showcode;
    if (!api?.onCliInstallEvent) return;
    return api.onCliInstallEvent((evt) => {
      setInstallStates((prev) => {
        const cur = prev[evt.agent];
        const base: AgentInstallState = cur ?? {
          status: 'running',
          command: '',
          startedAt: Date.now(),
          logs: [],
        };
        if (evt.kind === 'done') {
          const nextStatus = evt.cancelled
            ? 'cancelled'
            : (evt.exitCode ?? 0) === 0
              ? 'success'
              : 'error';
          return {
            ...prev,
            [evt.agent]: {
              ...base,
              status: nextStatus,
              exitCode: evt.exitCode,
            },
          };
        }
        const entry = evt.text
          ? {
              kind: evt.kind as 'status' | 'stdout' | 'stderr',
              text: evt.text,
            }
          : null;
        return {
          ...prev,
          [evt.agent]: {
            ...base,
            logs: entry ? [...base.logs.slice(-150), entry] : base.logs,
          },
        };
      });

      if (evt.kind === 'done') {
        void refreshTools(true);
      }
    });
  }, [refreshTools]);

  const activeInstall = installStates[cliChatAgent] ?? null;

  useEffect(() => {
    if (activeInstall?.status !== 'running') return;
    setElapsedTick(Date.now());
    const id = setInterval(() => setElapsedTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeInstall?.status, activeInstall?.startedAt]);

  useEffect(() => {
    if (installLogRef.current) {
      installLogRef.current.scrollTop = installLogRef.current.scrollHeight;
    }
  }, [activeInstall?.logs.length]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !historyButtonRef.current?.contains(target) &&
        !historyPopoverRef.current?.contains(target)
      ) {
        setHistoryOpen(false);
      }
      if (
        !modelButtonRef.current?.contains(target) &&
        !modelPopoverRef.current?.contains(target)
      ) {
        setModelPickerOpen(false);
      }
      if (!agentDropdownRef.current?.contains(target)) {
        setAgentDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [cliChatMessages]);

  const currentToolStatus = tools.find((item) => item.id === cliChatAgent) ?? null;
  const activeAgentMeta = getCliAgentMeta(cliChatAgent);
  const effectiveInstallCommand =
    currentToolStatus?.installCommand ?? activeAgentMeta.installCommand;
  const cleanDocsUrl = currentToolStatus?.docsUrl?.replace(/\.md$/i, '') ?? null;
  const isInstalled = currentToolStatus ? currentToolStatus.installed : true;
  const isBroken = Boolean(currentToolStatus?.installed && currentToolStatus?.broken);
  const selectedModelId = cliChatModels[cliChatAgent] ?? '';
  const detectedModelId = cliChatDetectedModels[cliChatAgent] ?? '';
  const selectedMode: CliExecutionMode = cliChatModes[cliChatAgent] ?? 'default';
  const availableModels = modelsByAgent[cliChatAgent] ?? [];
  const activeModelDisplay =
    availableModels.find((m) => m.id === selectedModelId)?.label ??
    (selectedModelId || detectedModelId || t('cliChatModelDefault'));
  const maskedTargetPath = workspacePath
    ? maskPath(workspacePath, settings.studio.privacyMasking)
    : null;
  const isBusy = cliChatActiveRequestId !== null;
  const filteredMessages = cliChatMessages.filter((m) => m.agent === cliChatAgent);
  const lastMsg = filteredMessages[filteredMessages.length - 1];
  const sawAuthErrorInChat = Boolean(
    lastMsg &&
      lastMsg.role === 'assistant' &&
      /please run \/login|not logged in|invalid api key|api key has expired|expired api key|create a new api key|authentication required|auth login|unauthorized|\b401\b/i.test(
        lastMsg.text
      )
  );
  const showAuthCard =
    isInstalled &&
    !isBroken &&
    ((authStatus !== null && authStatus.agent === cliChatAgent && !authStatus.loggedIn) ||
      sawAuthErrorInChat);
  const showingEmbeddedTerminal =
    activeInstall !== null ||
    shellOpenFor === cliChatAgent ||
    loginTerminalCmd?.agent === cliChatAgent;

  const startInAppInstall = (command: string) => {
    setInstallStates((prev) => ({
      ...prev,
      [cliChatAgent]: {
        status: 'running',
        command,
        startedAt: Date.now(),
        logs: [{ kind: 'status', text: `$ ${command}` }],
      },
    }));
    setElapsedTick(Date.now());
    void window.showcode?.startCliInstall(cliChatAgent, command);
  };

  const launchExternalInstall = (command: string) => {
    setInstallStates((prev) => ({
      ...prev,
      [cliChatAgent]: {
        status: 'external',
        command,
        startedAt: prev[cliChatAgent]?.startedAt ?? Date.now(),
        logs: [
          ...(prev[cliChatAgent]?.logs ?? []),
          { kind: 'status', text: `> External PowerShell: ${command}` },
        ],
      },
    }));
    void window.showcode?.openExternalCliInstall(cliChatAgent, command);
  };

  const handleSignIn = async () => {
    if (!window.showcode?.loginCliAgent || loggingIn) return;
    setLoggingIn(true);
    setLoginFeedback(null);
    try {
      const res = await window.showcode.loginCliAgent(cliChatAgent);
      if (res.requiresInteractiveTerminal && res.interactiveCommand) {
        setPtyNonce((n) => n + 1);
        setLoginTerminalCmd({ agent: cliChatAgent, command: res.interactiveCommand });
        return;
      }
      setAuthStatus({
        agent: cliChatAgent,
        installed: true,
        loggedIn: res.loggedIn,
        message: res.message,
      });
      if (!res.loggedIn && res.message) {
        setLoginFeedback(res.message);
      }
      if (res.authUrl) {
        void window.showcode.openExternalUrl(res.authUrl);
      }
    } finally {
      setLoggingIn(false);
    }
  };

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    setInput('');
    void sendCliChatPrompt(trimmed);
  };

  const setPosition = (pos: CliChatPosition) => {
    void updateSettings({ cliChatPosition: pos });
  };

  const borderClass =
    layout === 'bottom'
      ? 'border-t w-full shrink-0'
      : side === 'left'
        ? 'border-r h-full shrink-0'
        : 'border-l h-full shrink-0';

  const sizeStyle =
    layout === 'bottom'
      ? { height: `${sizePx ?? 240}px` }
      : { width: `${sizePx ?? 320}px` };

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`relative flex flex-col overflow-hidden ${borderClass}`}
      style={{
        ...sizeStyle,
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Crisp 2-Row Header */}
      <div
        className="shrink-0 space-y-1.5 border-b px-2.5 py-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        {/* Row 1: Title + History + New Chat + Instant 3-Position Switcher + Close */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span
              className="truncate text-[11px] font-bold"
              style={{ color: 'var(--text-primary)' }}
            >
              {t('cliChatTitle')}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Saved Chats & Project Sessions History Toggle */}
            <button
              ref={historyButtonRef}
              type="button"
              onClick={() => setHistoryOpen((p) => !p)}
              className="flex items-center gap-1 rounded border px-1.5 py-1 text-[10px] font-semibold transition-colors hover:opacity-90"
              style={{
                backgroundColor: historyOpen ? 'var(--accent)' : 'var(--bg-app)',
                borderColor: historyOpen ? 'var(--accent)' : 'var(--border)',
                color: historyOpen ? '#ffffff' : 'var(--text-secondary)',
              }}
              title={t('cliChatHistoryTooltip')}
              aria-label={t('cliChatHistoryTooltip')}
            >
              <History className="h-3 w-3" />
              {(cliChatHistory.length + workspaceSessions.length) > 0 && (
                <span className="font-mono text-[9px]">
                  {cliChatHistory.length + workspaceSessions.length}
                </span>
              )}
            </button>

            {/* Instant 3-Position Switcher (Left / Bottom / Right) */}
            <div
              dir="ltr"
              className="flex items-center rounded border p-0.5"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
              }}
            >
              <button
                type="button"
                onClick={() => setPosition('left')}
                className="rounded p-1 transition-colors hover:opacity-90"
                style={{
                  backgroundColor:
                    settings.cliChatPosition === 'left' ? 'var(--accent)' : 'transparent',
                  color:
                    settings.cliChatPosition === 'left'
                      ? '#ffffff'
                      : 'var(--text-secondary)',
                }}
                title={t('cliChatPosLeft')}
              >
                <PanelLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setPosition('bottom')}
                className="rounded p-1 transition-colors hover:opacity-90"
                style={{
                  backgroundColor:
                    settings.cliChatPosition === 'bottom' ? 'var(--accent)' : 'transparent',
                  color:
                    settings.cliChatPosition === 'bottom'
                      ? '#ffffff'
                      : 'var(--text-secondary)',
                }}
                title={t('cliChatPosBottom')}
              >
                <PanelBottom className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setPosition('right')}
                className="rounded p-1 transition-colors hover:opacity-90"
                style={{
                  backgroundColor:
                    settings.cliChatPosition === 'right' ? 'var(--accent)' : 'transparent',
                  color:
                    settings.cliChatPosition === 'right'
                      ? '#ffffff'
                      : 'var(--text-secondary)',
                }}
                title={t('cliChatPosRight')}
              >
                <PanelRight className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={clearCliChat}
              className="rounded border p-1 transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
              title={t('cliChatNewBtn')}
            >
              <Plus className="h-3 w-3" />
            </button>

            <button
              type="button"
              onClick={() => setCliChatOpen(false)}
              className="rounded border p-1 transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
              title={t('settingsClose')}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Row 2: Clean Agent Dropdown Selector */}
        <div ref={agentDropdownRef} className="relative">
          <button
            type="button"
            onClick={() => setAgentDropdownOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors hover:opacity-95"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: agentDropdownOpen ? 'var(--accent)' : 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <AgentLogo agent={activeAgentMeta.logoAgent} className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{activeAgentMeta.fullName}</span>
              {currentToolStatus && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: !currentToolStatus.installed
                      ? 'var(--text-muted)'
                      : currentToolStatus.broken
                        ? '#f59e0b'
                        : 'var(--edit-add)',
                  }}
                />
              )}
            </div>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                agentDropdownOpen ? 'rotate-180' : ''
              }`}
              style={{ color: 'var(--text-secondary)' }}
            />
          </button>

          {agentDropdownOpen && (
            <div
              className="absolute inset-x-0 top-9 z-50 rounded-xl border p-1.5 shadow-2xl space-y-1"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent)',
              }}
            >
              {CLI_AGENT_ITEMS.map((opt) => {
                const active = cliChatAgent === opt.id;
                const st = tools.find((item) => item.id === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setCliChatAgent(opt.id);
                      setAgentDropdownOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11px] font-semibold transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AgentLogo agent={opt.logoAgent} className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{opt.fullName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {st && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: !st.installed
                              ? 'var(--text-muted)'
                              : st.broken
                                ? '#f59e0b'
                                : 'var(--edit-add)',
                          }}
                          title={
                            st.broken
                              ? st.brokenReason ?? t('cliChatBrokenTitle')
                              : st.version ?? undefined
                          }
                        />
                      )}
                      {active && <Check className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* In-panel History Drawer (fits cleanly at any panel width without clipping) */}
      {historyOpen && (
        <div
          ref={historyPopoverRef}
          className="absolute inset-x-2 top-[74px] z-40 max-h-[calc(100%-84px)] overflow-y-auto rounded-xl border p-2.5 shadow-2xl space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--accent)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b pb-1.5"
            style={{ borderColor: 'var(--border)' }}
          >
            <span
              className="text-[11px] font-bold"
              style={{ color: 'var(--accent)' }}
            >
              {t('cliChatHistoryTooltip')}
            </span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
              style={{ color: 'var(--text-secondary)' }}
              aria-label={t('settingsClose')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div>
            <div
              className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--accent)' }}
            >
              {t('cliChatHistorySavedTitle')}
            </div>
            {cliChatHistory.length === 0 ? (
              <div
                className="rounded-lg border px-2.5 py-2 text-[11px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-muted)',
                }}
              >
                {t('cliChatHistoryEmpty')}
              </div>
            ) : (
              <div className="space-y-1">
                {cliChatHistory.map((conv) => (
                  <div
                    key={conv.id}
                    className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        selectCliChatConversation(conv.id);
                        setHistoryOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-start hover:opacity-90"
                    >
                      <AgentLogo
                        agent={cliAgentToLogoKind(conv.agent)}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-[11px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {conv.title}
                        </div>
                        <div
                          className="text-[10px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {conv.messages.length} msg · {formatRelTime(conv.updatedAt)}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCliChatConversation(conv.id)}
                      className="rounded p-1 opacity-60 hover:opacity-100"
                      style={{ color: 'var(--edit-remove)' }}
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {workspaceSessions.filter(
            (sess) =>
              sess.agent !== 'zadloop' &&
              sess.agent !== 'zcode' &&
              sess.agent !== 'vscode' &&
              sess.agent !== 'universal-fs'
          ).length > 0 && (
            <div className="border-t pt-2" style={{ borderColor: 'var(--border)' }}>
              <div
                className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('cliChatHistoryProjectTitle')}
              </div>
              <div className="space-y-1">
                {workspaceSessions
                  .filter(
                    (sess) =>
                      sess.agent !== 'zadloop' &&
                      sess.agent !== 'zcode' &&
                      sess.agent !== 'vscode' &&
                      sess.agent !== 'universal-fs'
                  )
                  .slice(0, 15)
                  .map((sess) => (
                  <button
                    key={sess.id}
                    type="button"
                    onClick={() => {
                      setHistoryOpen(false);
                      void resumeProjectSessionInCliChat(sess);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-start text-xs transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <AgentLogo agent={sess.agent} className="h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-[11px] font-semibold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {sess.title || sess.workspaceName}
                      </div>
                      <div
                        className="text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {getAgentDisplayName(sess.agent)} ·{' '}
                        {formatRelTime(sess.lastActiveAt)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Chat Messages Feed OR Clear Installer Card / Shell */}
      {activeInstall ? (
        <div
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-3 text-xs"
          style={{ backgroundColor: 'var(--bg-app)' }}
        >
          {/* Installer Header Card */}
          <div
            className="shrink-0 space-y-2 rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor:
                activeInstall.status === 'running'
                  ? 'var(--accent)'
                  : activeInstall.status === 'success'
                    ? 'var(--edit-add)'
                    : 'var(--edit-remove)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 font-bold">
                {activeInstall.status === 'running' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
                ) : activeInstall.status === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--edit-add)' }} />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--edit-remove)' }} />
                )}
                <span
                  className="truncate"
                  style={{
                    color:
                      activeInstall.status === 'running'
                        ? 'var(--accent)'
                        : activeInstall.status === 'success'
                          ? 'var(--edit-add)'
                          : activeInstall.status === 'external'
                            ? 'var(--text-primary)'
                            : 'var(--edit-remove)',
                  }}
                >
                  {activeInstall.status === 'running'
                    ? t('cliInstallRunning')
                    : activeInstall.status === 'success'
                      ? t('cliInstallDone')
                      : activeInstall.status === 'cancelled'
                        ? t('cliInstallCancelled')
                        : activeInstall.status === 'external'
                          ? t('cliChatNotInstalled')
                          : t('cliInstallFailed')}
                </span>
              </div>

              {activeInstall.status === 'running' && (
                <span
                  dir="ltr"
                  className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  {formatElapsed(elapsedTick - activeInstall.startedAt)}
                </span>
              )}
            </div>

            <div
              dir="ltr"
              className="truncate rounded border px-2 py-1 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
              title={activeInstall.command}
            >
              {activeInstall.command}
            </div>

            {activeInstall.status === 'external' && (
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('cliInstallExternalLaunched')}
              </p>
            )}

            {/* Installer Action Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              {activeInstall.status === 'running' ? (
                <>
                  <button
                    type="button"
                    onClick={() => void window.showcode?.cancelCliInstall(cliChatAgent)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-semibold text-white hover:opacity-90"
                    style={{ backgroundColor: 'var(--edit-remove)' }}
                  >
                    <Square className="h-3 w-3" />
                    <span>{t('cliInstallCancelBtn')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => launchExternalInstall(activeInstall.command)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('cliInstallOpenExternalBtn')}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void window.showcode?.relaunchApp()}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-semibold text-white hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t('cliInstallRelaunchBtn')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInstallStates((prev) => {
                        const next = { ...prev };
                        delete next[cliChatAgent];
                        return next;
                      });
                      void refreshTools(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <RefreshCw className={`h-3 w-3 ${toolsLoading ? 'animate-spin' : ''}`} />
                    <span>{t('dockRecheckBtn')}</span>
                  </button>

                  {activeInstall.status !== 'external' && (
                    <button
                      type="button"
                      onClick={() => launchExternalInstall(activeInstall.command)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>{t('cliInstallOpenExternalBtn')}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Live Readable Log Output Viewport */}
          <div
            ref={installLogRef}
            dir="ltr"
            className="min-h-0 flex-1 overflow-y-auto rounded-xl border p-2.5 font-mono text-[10px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
            }}
          >
            {activeInstall.logs.map((entry, idx) => (
              <div
                key={idx}
                className="whitespace-pre-wrap break-words"
                style={{
                  color:
                    entry.kind === 'status'
                      ? 'var(--accent)'
                      : entry.kind === 'stderr'
                        ? 'var(--edit-remove)'
                        : 'var(--text-primary)',
                }}
              >
                {entry.text}
              </div>
            ))}
            {activeInstall.status === 'running' && activeInstall.logs.length <= 1 && (
              <div className="mt-1.5 italic" style={{ color: 'var(--text-muted)' }}>
                {t('cliInstallWaitingOutput')}
              </div>
            )}
          </div>
        </div>
      ) : loginTerminalCmd?.agent === cliChatAgent ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
              <LogIn className="h-3.5 w-3.5" />
              <span>{t('cliChatLoginTerminalTitle')}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setLoginTerminalCmd(null);
                void refreshTools(true);
              }}
              className="shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              {t('cliChatRecheckAuthBtn')}
            </button>
          </div>
          <EmbeddedCliTerminal
            key={`chat-login-${cliChatAgent}-${ptyNonce}`}
            sessionId={`chat-login-${cliChatAgent}-${ptyNonce}`}
            agent={cliChatAgent}
            cwd={workspacePath}
            initialCommand={loginTerminalCmd.command}
            onRestart={() => setPtyNonce((n) => n + 1)}
          />
        </div>
      ) : shellOpenFor === cliChatAgent ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
              <Terminal className="h-3.5 w-3.5" />
              <span>{t('dockOpenShellBtn')}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShellOpenFor(null);
                void refreshTools(true);
              }}
              className="shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              {t('dockRecheckBtn')}
            </button>
          </div>
          <EmbeddedCliTerminal
            key={`chat-shell-${cliChatAgent}-${ptyNonce}`}
            sessionId={`chat-shell-${cliChatAgent}-${ptyNonce}`}
            agent="shell"
            cwd={workspacePath}
            onRestart={() => setPtyNonce((n) => n + 1)}
          />
        </div>
      ) : (
        <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
          {isBroken && currentToolStatus && (
            <div
              className="space-y-2.5 rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: '#f59e0b',
              }}
            >
              <div className="flex items-center gap-1.5 font-bold" style={{ color: '#f59e0b' }}>
                <Wrench className="h-3.5 w-3.5 shrink-0" />
                <span>{t('cliChatBrokenTitle')}</span>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t('cliChatBrokenDesc')}
              </p>
              {currentToolStatus.brokenReason && (
                <div
                  dir="ltr"
                  className="max-h-20 overflow-y-auto rounded border px-2 py-1 font-mono text-[10px] break-all"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--edit-remove)',
                  }}
                >
                  {currentToolStatus.brokenReason}
                </div>
              )}
              {effectiveInstallCommand && (
                <button
                  type="button"
                  onClick={() => startInAppInstall(effectiveInstallCommand)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: '#d97706' }}
                >
                  <Wrench className="h-3.5 w-3.5" />
                  <span>{t('cliChatRepairBtn')}</span>
                </button>
              )}
              <div className="flex flex-wrap gap-1.5">
                {effectiveInstallCommand && (
                  <button
                    type="button"
                    onClick={() => launchExternalInstall(effectiveInstallCommand)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('cliInstallOpenExternalBtn')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={toolsLoading}
                  onClick={() => void refreshTools(true)}
                  className="flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  <RefreshCw className={`h-3 w-3 ${toolsLoading ? 'animate-spin' : ''}`} />
                  <span>{t('dockRecheckBtn')}</span>
                </button>
              </div>
            </div>
          )}

          {!isInstalled && currentToolStatus && (
            <div
              className="space-y-2.5 rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="font-semibold" style={{ color: 'var(--edit-remove)' }}>
                {t('cliChatNotInstalled')}
              </div>

              {effectiveInstallCommand && (
                <>
                  <div
                    dir="ltr"
                    className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--edit-add)',
                    }}
                  >
                    <span className="truncate">{effectiveInstallCommand}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(effectiveInstallCommand);
                        setCopiedCmd(true);
                        setTimeout(() => setCopiedCmd(false), 1500);
                      }}
                      className="shrink-0 opacity-75 hover:opacity-100"
                      title={t('dockCopyCmd')}
                    >
                      {copiedCmd ? (
                        <Check className="h-3.5 w-3.5" style={{ color: 'var(--edit-add)' }} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => startInAppInstall(effectiveInstallCommand)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('dockInstallInsideBtn')}</span>
                  </button>
                </>
              )}

              <div className="flex flex-wrap gap-1.5">
                {cleanDocsUrl && (
                  <button
                    type="button"
                    onClick={() => void window.showcode?.openExternalUrl(cleanDocsUrl)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('dockOpenDocsBtn')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPtyNonce((n) => n + 1);
                    setShellOpenFor(cliChatAgent);
                  }}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Terminal className="h-3 w-3" />
                  <span>{t('dockOpenShellBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={toolsLoading}
                  onClick={() => void refreshTools(true)}
                  className="flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  <RefreshCw className={`h-3 w-3 ${toolsLoading ? 'animate-spin' : ''}`} />
                  <span>{t('dockRecheckBtn')}</span>
                </button>
              </div>
            </div>
          )}

        {showAuthCard && (
          <div
            className="space-y-2 rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
            }}
          >
            <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent)' }}>
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              <span>{t('cliChatAuthRequiredTitle')}</span>
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t('cliChatAuthRequiredDesc')}
            </p>
            {loginFeedback && (
              <div
                dir="ltr"
                className="max-h-20 overflow-y-auto rounded border px-2 py-1 font-mono text-[10px] break-all"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {loginFeedback}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={loggingIn}
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {loggingIn ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <LogIn className="h-3 w-3" />
                )}
                <span>{loggingIn ? t('cliChatSigningInBtn') : t('cliChatSignInBtn')}</span>
              </button>
              <button
                type="button"
                disabled={authChecking}
                onClick={() => void refreshAuth(cliChatAgent)}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RefreshCw className={`h-3 w-3 ${authChecking ? 'animate-spin' : ''}`} />
                <span>{t('cliChatRecheckAuthBtn')}</span>
              </button>
            </div>
          </div>
        )}

        {filteredMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-6 text-center">
            <Cpu className="h-7 w-7 opacity-70" style={{ color: 'var(--accent)' }} />
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {t('cliChatEmptyTitle')}
            </div>
            <p className="max-w-[240px] text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t('cliChatEmptyDesc')}
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const isUser = msg.role === 'user';
            const thinkingOpen = Boolean(expandedThinking[msg.id]);

            return (
              <div
                key={msg.id}
                className={`rounded-xl border p-2.5 ${
                  isUser ? 'ms-4' : ''
                }`}
                style={{
                  backgroundColor: isUser ? 'var(--bg-elevated)' : 'var(--bg-app)',
                  borderColor: msg.error
                    ? 'var(--edit-remove)'
                    : isUser
                      ? 'var(--accent)'
                      : 'var(--border)',
                }}
              >
                {msg.thinking && (
                  <div className="mb-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedThinking((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                      }
                      className="inline-flex items-center gap-1 text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {thinkingOpen ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                      <span>{t('cliChatThinkingLabel')}</span>
                    </button>
                    {thinkingOpen && (
                      <div
                        className="mt-1 rounded border p-2 text-[11px] whitespace-pre-wrap break-words"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {msg.thinking}
                      </div>
                    )}
                  </div>
                )}

                {msg.tools && msg.tools.length > 0 && (
                  <div dir="ltr" className="mb-1.5 flex flex-wrap gap-1">
                    {msg.tools.map((toolText, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          color: 'var(--read-glow)',
                        }}
                      >
                        <Wrench className="h-2.5 w-2.5" />
                        <span>{toolText}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div
                  className="text-xs leading-relaxed whitespace-pre-wrap break-words"
                  style={{
                    color: msg.error ? 'var(--edit-remove)' : 'var(--text-primary)',
                  }}
                >
                  {msg.text || (msg.streaming ? '···' : '')}
                  {msg.streaming && (
                    <span
                      className="ms-1 inline-block h-2 w-2 rounded-full live-dot-pulse"
                      style={{ backgroundColor: 'var(--accent)' }}
                    />
                  )}
                </div>
              </div>
            );
          })
        )}
        </div>
      )}

      {/* Composer Footer with Explicit Target Folder, Model Switcher & Execution Mode */}
      {!showingEmbeddedTerminal && (
      <div
        className="relative shrink-0 space-y-1.5 border-t p-2.5"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        {/* In-panel Model Picker Popover */}
        {modelPickerOpen && (
          <div
            ref={modelPopoverRef}
            className="absolute inset-x-2 bottom-full mb-1.5 z-40 flex max-h-64 flex-col gap-1.5 overflow-hidden rounded-xl border p-2.5 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--accent)',
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-2 border-b pb-1.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--accent)' }}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('cliChatModelLabel')}</span>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => void loadModels(cliChatAgent)}
                  className="rounded p-0.5 opacity-75 hover:opacity-100"
                  style={{ color: 'var(--accent)' }}
                  title={t('dockRecheckBtn')}
                >
                  <RefreshCw className={`h-3 w-3 ${modelsLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setModelPickerOpen(false)}
                  className="rounded p-0.5 opacity-75 hover:opacity-100"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setCliChatModel(cliChatAgent, null);
                  setModelPickerOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg border px-2 py-1.5 text-start text-[11px] font-semibold"
                style={{
                  backgroundColor: !selectedModelId ? 'var(--accent)' : 'var(--bg-elevated)',
                  borderColor: !selectedModelId ? 'var(--accent)' : 'var(--border)',
                  color: !selectedModelId ? '#ffffff' : 'var(--text-primary)',
                }}
              >
                <span>{t('cliChatModelDefault')}</span>
                {detectedModelId && !selectedModelId && (
                  <span dir="ltr" className="truncate font-mono text-[9px] opacity-85">
                    {detectedModelId}
                  </span>
                )}
              </button>

              {modelsLoading && availableModels.length === 0 && (
                <div
                  className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Loader2 className="h-3 w-3 animate-spin" style={{ color: 'var(--accent)' }} />
                  <span>{t('cliChatModelsLoading')}</span>
                </div>
              )}

              {availableModels.map((m) => {
                const active = selectedModelId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setCliChatModel(cliChatAgent, m.id);
                      setModelPickerOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-start text-[11px] transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg-app)',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? '#ffffff' : 'var(--text-primary)',
                    }}
                  >
                    <span className="truncate font-medium">{m.label}</span>
                    <span dir="ltr" className="shrink-0 font-mono text-[9px] opacity-75">
                      {m.id}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1 border-t pt-1.5" style={{ borderColor: 'var(--border)' }}>
              <input
                dir="ltr"
                type="text"
                value={customModelInput}
                onChange={(e) => setCustomModelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customModelInput.trim()) {
                    setCliChatModel(cliChatAgent, customModelInput.trim());
                    setCustomModelInput('');
                    setModelPickerOpen(false);
                  }
                }}
                placeholder={t('cliChatModelCustomPlaceholder')}
                className="min-w-0 flex-1 rounded border px-2 py-1 font-mono text-[10px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                disabled={!customModelInput.trim()}
                onClick={() => {
                  setCliChatModel(cliChatAgent, customModelInput.trim());
                  setCustomModelInput('');
                  setModelPickerOpen(false);
                }}
                className="shrink-0 rounded px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {t('cliChatModelApplyBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Explicit Target Project Folder Bar */}
        <button
          type="button"
          onClick={() => void window.showcode?.pickWorkspaceFolder()}
          className="flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10px] transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: workspacePath ? 'var(--border)' : '#f59e0b',
            color: workspacePath ? 'var(--text-secondary)' : '#f59e0b',
          }}
          title={maskedTargetPath ?? t('cliChatChangeFolderTooltip')}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <FolderOpen
              className="h-3 w-3 shrink-0"
              style={{ color: workspacePath ? 'var(--accent)' : '#f59e0b' }}
            />
            {workspacePath ? (
              <>
                <span className="shrink-0 font-semibold">{t('cliChatTargetFolderLabel')}:</span>
                <span
                  dir="ltr"
                  className="min-w-0 truncate font-mono font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {maskedTargetPath}
                </span>
              </>
            ) : (
              <span className="truncate font-semibold">{t('cliChatScratchFolderNotice')}</span>
            )}
          </span>
        </button>

        {/* GUI-like Model + Execution Mode Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          <button
            ref={modelButtonRef}
            type="button"
            onClick={() => {
              const nextOpen = !modelPickerOpen;
              setModelPickerOpen(nextOpen);
              if (nextOpen && !modelsByAgent[cliChatAgent] && !modelsLoading) {
                void loadModels(cliChatAgent);
              }
            }}
            className="flex min-w-0 max-w-[58%] items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold transition-colors hover:opacity-90"
            style={{
              backgroundColor: selectedModelId ? 'var(--accent)' : 'var(--bg-app)',
              borderColor: selectedModelId ? 'var(--accent)' : 'var(--border)',
              color: selectedModelId ? '#ffffff' : 'var(--text-primary)',
            }}
            title={activeModelDisplay}
          >
            <Sparkles className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{activeModelDisplay}</span>
            <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-75" />
          </button>

          <div
            className="flex shrink-0 items-center rounded border p-0.5 text-[9px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
            }}
          >
            {(
              [
                { id: 'default', label: t('cliChatModeDefault') },
                { id: 'plan', label: t('cliChatModePlan') },
                { id: 'auto', label: t('cliChatModeAuto') },
              ] as Array<{ id: CliExecutionMode; label: string }>
            ).map((opt) => {
              const active = selectedMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCliChatMode(cliChatAgent, opt.id)}
                  className="rounded px-1.5 py-0.5 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          rows={layout === 'bottom' ? 2 : 3}
          placeholder={t('cliChatPlaceholder')}
          className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:ring-1"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
            color: 'var(--text-primary)',
          }}
        />
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span
            dir="ltr"
            className="min-w-0 truncate font-mono"
            style={{ color: 'var(--text-muted)' }}
          >
            {currentToolStatus?.version ?? (workspacePath ? workspacePath.split(/[/\\]/).pop() : '~')}
          </span>

          {isBusy ? (
            <button
              type="button"
              onClick={() => void cancelCliChatRequest()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white"
              style={{ backgroundColor: 'var(--edit-remove)' }}
            >
              <Square className="h-3 w-3" />
              <span>{t('cliChatStopBtn')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!input.trim() || !isInstalled || isBroken}
              onClick={handleSend}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Send className="h-3 w-3" />
              <span>{t('cliChatSendBtn')}</span>
            </button>
          )}
        </div>
      </div>
      )}
    </aside>
  );
}
