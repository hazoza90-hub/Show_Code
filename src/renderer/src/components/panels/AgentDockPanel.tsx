import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  PanelLeftClose,
  PanelRightClose,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import type { CliAgentId, CliToolStatus } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskPath } from '../../lib/privacyMask';
import { AgentLogo } from '../common/AgentLogo';
import { EmbeddedCliTerminal } from './EmbeddedCliTerminal';

export function AgentDockPanel() {
  const { t, isRtl } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const cliDockOpen = useAppStore((s) => s.cliDockOpen);
  const setCliDockOpen = useAppStore((s) => s.setCliDockOpen);
  const activeCliAgent = useAppStore((s) => s.activeCliAgent);
  const closeCliPanel = useAppStore((s) => s.closeCliPanel);
  const workspacePath = useAppStore((s) => s.workspacePath);

  const side = settings.agentDock.side;
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [cliTools, setCliTools] = useState<CliToolStatus[]>([]);
  const [cliLoading, setCliLoading] = useState(false);
  const [ptyNonce, setPtyNonce] = useState(1);
  const [installingTool, setInstallingTool] = useState<{
    id: CliAgentId;
    command: string;
  } | null>(null);
  const [shellFallbackFor, setShellFallbackFor] = useState<CliAgentId | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const effectiveWidth = Math.min(
    760,
    Math.max(280, dragWidth ?? settings.agentDock.width ?? 420)
  );

  const refreshCliTools = useCallback(async () => {
    if (!window.showcode) return;
    setCliLoading(true);
    try {
      const res = await window.showcode.checkAgentCliTools();
      setCliTools(res);
    } finally {
      setCliLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCliTools();
  }, [refreshCliTools]);

  useEffect(() => {
    setInstallingTool(null);
    setShellFallbackFor(null);
  }, [activeCliAgent]);

  if (!activeCliAgent) {
    return null;
  }

  const activeStatus = cliTools.find((item) => item.id === activeCliAgent) ?? null;
  const fallbackInstallCmd =
    activeCliAgent === 'claude'
      ? 'npm install -g @anthropic-ai/claude-code'
      : activeCliAgent === 'codex'
        ? 'npm install -g @openai/codex'
        : typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent)
          ? 'irm https://antigravity.google/cli/install.ps1 | iex'
          : 'curl -fsSL https://antigravity.google/cli/install.sh | sh';
  const effectiveInstallCommand = activeStatus?.installCommand ?? fallbackInstallCmd;
  const cleanDocsUrl = activeStatus?.docsUrl?.replace(/\.md$/i, '') ?? null;
  const cliTitle =
    activeCliAgent === 'claude'
      ? 'Claude Code CLI'
      : activeCliAgent === 'codex'
        ? 'OpenAI Codex CLI'
        : 'Antigravity CLI (agy)';
  const logoAgent =
    activeCliAgent === 'claude'
      ? 'claude-code'
      : activeCliAgent === 'codex'
        ? 'codex'
        : 'antigravity';

  const maskedWorkspace = workspacePath
    ? maskPath(workspacePath, settings.studio.privacyMasking)
    : null;

  const handleSwapSide = () => {
    void updateSettings({
      agentDock: {
        ...settings.agentDock,
        side: side === 'left' ? 'right' : 'left',
      },
    });
  };

  const handleStartResizeDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveWidth;
    let latestW = startW;

    const onMove = (ev: MouseEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      latestW = Math.min(760, Math.max(280, startW + delta));
      setDragWidth(latestW);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragWidth(null);
      void updateSettings({
        agentDock: {
          ...settings.agentDock,
          width: latestW,
        },
      });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      className={
        cliDockOpen
          ? 'relative flex h-full shrink-0 flex-col overflow-hidden'
          : 'hidden'
      }
      style={{
        width: `${effectiveWidth}px`,
        backgroundColor: 'var(--bg-surface)',
        borderRight: side === 'left' ? '1px solid var(--border)' : undefined,
        borderLeft: side === 'right' ? '1px solid var(--border)' : undefined,
      }}
    >
      {/* Drag Handle on inner edge */}
      <div
        onMouseDown={handleStartResizeDrag}
        className={`absolute top-0 bottom-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-[var(--accent)]/40 ${
          side === 'left' ? 'right-0' : 'left-0'
        }`}
        title={t('dockResizeTooltip')}
      />

      {/* Compact CLI Panel Header */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold">
          <AgentLogo agent={logoAgent} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{cliTitle}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleSwapSide}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-100 opacity-80"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('dockSwapSideTooltip')}
          >
            <ArrowLeftRight className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setCliDockOpen(false)}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-100 opacity-85"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
            title={t('dockHideTooltip')}
          >
            {side === 'left' ? (
              <PanelLeftClose className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            ) : (
              <PanelRightClose className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            )}
            <span>{t('dockHideBtn')}</span>
          </button>

          <button
            type="button"
            onClick={closeCliPanel}
            className="rounded border p-1 opacity-70 transition-opacity hover:opacity-100"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('settingsClose')}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Live CLI Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {installingTool && installingTool.id === activeCliAgent ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <span className="truncate font-semibold" style={{ color: 'var(--accent)' }}>
                {t('dockInstallingLabel')}: {installingTool.command}
              </span>
              <button
                type="button"
                onClick={() => {
                  setInstallingTool(null);
                  void refreshCliTools();
                }}
                className="rounded border px-2 py-0.5 text-[10px] font-semibold"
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
              key={`install-${activeCliAgent}-${ptyNonce}`}
              sessionId={`install-${activeCliAgent}-${ptyNonce}`}
              agent="shell"
              cwd={workspacePath}
              initialCommand={installingTool.command}
              onCommandFinished={() => {
                void refreshCliTools();
              }}
            />
          </div>
        ) : shellFallbackFor === activeCliAgent ? (
          <EmbeddedCliTerminal
            key={`shell-${activeCliAgent}-${ptyNonce}`}
            sessionId={`shell-${activeCliAgent}-${ptyNonce}`}
            agent="shell"
            cwd={workspacePath}
            onRestart={() => setPtyNonce((n) => n + 1)}
          />
        ) : activeStatus?.installed && !activeStatus?.broken ? (
          <EmbeddedCliTerminal
            key={`cli-${activeCliAgent}-${ptyNonce}`}
            sessionId={`cli-${activeCliAgent}-${ptyNonce}`}
            agent={activeCliAgent}
            cwd={workspacePath}
            onRestart={() => setPtyNonce((n) => n + 1)}
          />
        ) : (
          <div
            className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-4 text-center"
            style={{ backgroundColor: 'var(--bg-app)' }}
          >
            <div
              className="w-full max-w-sm space-y-3 rounded-xl border p-4 text-start"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: activeStatus?.broken ? '#f59e0b' : 'var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AgentLogo agent={logoAgent} className="h-5 w-5" />
                  <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                    {cliTitle}
                  </span>
                </div>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: activeStatus?.broken
                      ? 'rgba(245, 158, 11, 0.16)'
                      : 'rgba(239, 68, 68, 0.15)',
                    color: activeStatus?.broken ? '#f59e0b' : 'var(--edit-remove)',
                  }}
                >
                  {activeStatus?.broken ? t('cliChatBrokenTitle') : t('dockNotInstalledBadge')}
                </span>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {activeStatus?.broken ? t('cliChatBrokenDesc') : t('dockNotInstalledDesc')}
              </p>

              {activeStatus?.brokenReason && (
                <div
                  dir="ltr"
                  className="max-h-20 overflow-y-auto rounded border px-2 py-1 font-mono text-[10px] break-all"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--edit-remove)',
                  }}
                >
                  {activeStatus.brokenReason}
                </div>
              )}

              {!workspacePath && (
                <button
                  type="button"
                  onClick={() => void window.showcode?.pickWorkspaceFolder()}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="flex items-center gap-1.5">
                    <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t('dockPickProjectCwd')}</span>
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {maskedWorkspace ?? t('dockDefaultFolderHome')}
                  </span>
                </button>
              )}

              {effectiveInstallCommand ? (
                <>
                  <div
                    dir="ltr"
                    className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 font-mono text-[11px]"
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
                    onClick={() => {
                      setPtyNonce((n) => n + 1);
                      setInstallingTool({
                        id: activeCliAgent,
                        command: effectiveInstallCommand,
                      });
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: activeStatus?.broken ? '#d97706' : 'var(--accent)',
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {activeStatus?.broken ? t('cliChatRepairBtn') : t('dockInstallInsideBtn')}
                    </span>
                  </button>
                </>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {cleanDocsUrl && (
                  <button
                    type="button"
                    onClick={() => void window.showcode?.openExternalUrl(cleanDocsUrl)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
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
                    setShellFallbackFor(activeCliAgent);
                  }}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Terminal className="h-3 w-3" />
                  <span>{t('dockOpenShellBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={cliLoading}
                  onClick={() => void refreshCliTools()}
                  className="flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--accent)',
                  }}
                >
                  <RefreshCw className={`h-3 w-3 ${cliLoading ? 'animate-spin' : ''}`} />
                  <span>{t('dockRecheckBtn')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
