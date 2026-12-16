import { useState, type ReactNode } from 'react';
import {
  Clapperboard,
  Cpu,
  History,
  Keyboard,
  Palette,
  ShieldCheck,
  Sliders,
  Volume2,
  X,
} from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type {
  AnimationSpeed,
  AspectRatioPreset,
  CodeGuardAlertMode,
  CodeGuardPromptLanguage,
  CodeGuardRuleId,
  ConnectionMode,
  DisplayMode,
  EditReplaceStyle,
  FileOpenAnimationMode,
  FolderOpenSessionBehavior,
  FontFamily,
  FsFilterMode,
  GridActivePaneFocus,
  GridColumns,
  GridMaxPanes,
  GridOverflowMode,
  GridPaneStyle,
  GridTypingConcurrency,
  LocalSessionSplitMode,
  ParallelMode,
  SessionGroupBy,
  SessionIsolationMode,
  SessionListFilter,
  SessionSwitchBehavior,
  SpeedStrategy,
  ThemeId,
  TimelineDetailView,
  VscodeSpotlightScope,
  VscodeTypingMode,
} from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { THEME_LIST } from '../../styles/themes';
import { playKeyClick, playTaskComplete } from '../../lib/soundEngine';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';

type SettingsTab =
  | 'general'
  | 'agents'
  | 'sessions'
  | 'appearance'
  | 'typing'
  | 'studio'
  | 'codeGuard';

function SectionCard({
  title,
  subtitle,
  rightSlot,
  accentTitle = false,
  children,
}: {
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  accentTitle?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: accentTitle ? 'var(--accent)' : 'var(--text-secondary)' }}
          >
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {subtitle}
            </p>
          )}
        </div>
        {rightSlot}
      </div>
      {children}
    </section>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div
      className="flex items-center justify-between gap-4 rounded-xl border p-3"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="min-w-0">
        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        {description && (
          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        dir="ltr"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent)' : 'var(--border)',
        }}
      >
        <span
          className="block h-5 w-5 rounded-full bg-white shadow transition-transform"
          style={{
            transform: checked ? 'translateX(22px)' : 'translateX(2px)',
          }}
        />
      </button>
    </div>
  );
}

function OptionButton({
  active,
  title,
  desc,
  onClick,
}: {
  active: boolean;
  title: string;
  desc?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border p-3 text-start transition-colors"
      style={{
        backgroundColor: active ? 'var(--bg-app)' : 'var(--bg-surface)',
        borderColor: active ? 'var(--accent)' : 'var(--border)',
      }}
    >
      <div
        className="text-xs font-semibold"
        style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
      >
        {title}
      </div>
      {desc && (
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {desc}
        </div>
      )}
    </button>
  );
}

export function SettingsModal() {
  const { t, language } = useTranslation();
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const adapterStatus = useAppStore((s) => s.adapterStatus);
  const setAdapterStatus = useAppStore((s) => s.setAdapterStatus);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleHackerMode = useAppStore((s) => s.toggleHackerMode);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [hookFeedback, setHookFeedback] = useState<string | null>(null);
  const [vscodeFeedback, setVscodeFeedback] = useState<string | null>(null);
  const [localSessionFeedback, setLocalSessionFeedback] = useState<string | null>(null);
  const [rulesFileFeedback, setRulesFileFeedback] = useState<string | null>(null);
  const refreshCodeGuardReport = useAppStore((s) => s.refreshCodeGuardReport);
  const workspacePath = useAppStore((s) => s.workspacePath);

  if (!settingsOpen) {
    return null;
  }

  const tabs: { id: SettingsTab; label: string; icon: typeof Sliders }[] = [
    { id: 'general', label: t('tabGeneral'), icon: Sliders },
    { id: 'agents', label: t('tabAgentsDocking'), icon: Cpu },
    { id: 'sessions', label: t('tabSessionsReview'), icon: History },
    { id: 'appearance', label: t('tabAppearance'), icon: Palette },
    { id: 'typing', label: t('tabTypingGrid'), icon: Keyboard },
    { id: 'codeGuard', label: t('tabCodeGuard'), icon: ShieldCheck },
    { id: 'studio', label: t('tabStudioAudio'), icon: Clapperboard },
  ];

  const connectionOptions: { id: ConnectionMode; title: string; desc: string }[] = [
    { id: 'auto', title: t('connAuto'), desc: t('connAutoDesc') },
    { id: 'picker-auto', title: t('connPickerAuto'), desc: t('connPickerAutoDesc') },
    { id: 'manual', title: t('connManual'), desc: t('connManualDesc') },
  ];

  const parallelOptions: { id: ParallelMode; title: string; desc: string }[] = [
    { id: 'multi-pane', title: t('parallelMultiPane'), desc: t('parallelMultiPaneDesc') },
    { id: 'single-queue', title: t('parallelSingleQueue'), desc: t('parallelSingleQueueDesc') },
    { id: 'latest-only', title: t('parallelLatestOnly'), desc: t('parallelLatestOnlyDesc') },
  ];

  const fileOpenOptions: { id: FileOpenAnimationMode; title: string; desc: string }[] = [
    { id: 'edit-only', title: t('fileOpenEditOnly'), desc: t('fileOpenEditOnlyDesc') },
    { id: 'stream-all', title: t('fileOpenStreamAll'), desc: t('fileOpenStreamAllDesc') },
    { id: 'hacker-only-stream', title: t('fileOpenHackerOnly'), desc: t('fileOpenHackerOnlyDesc') },
  ];

  const editReplaceOptions: { id: EditReplaceStyle; title: string; desc: string }[] = [
    { id: 'strike-then-type', title: t('editStyleStrike'), desc: t('editStyleStrikeDesc') },
    { id: 'inline-diff-then-fade', title: t('editStyleInlineDiff'), desc: t('editStyleInlineDiffDesc') },
    { id: 'instant-clear-then-type', title: t('editStyleInstantClear'), desc: t('editStyleInstantClearDesc') },
  ];

  const speedStrategyOptions: { id: SpeedStrategy; title: string; desc: string }[] = [
    { id: 'adaptive', title: t('speedAdaptive'), desc: t('speedAdaptiveDesc') },
    { id: 'fixed', title: t('speedFixed'), desc: t('speedFixedDesc') },
  ];

  const speeds: AnimationSpeed[] = [0.5, 1, 2, 4, 0];
  const fonts: FontFamily[] = ['JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas'];
  const manualAgents: AgentKind[] = [
    'antigravity',
    'claude-code',
    'codex',
    'opencode',
    'hermes',
    'zadloop',
    'zcode',
    'vscode',
    'universal-fs',
  ];

  const liveAdapters: { agent: AgentKind; state: string }[] = [
    { agent: 'antigravity', state: adapterStatus.antigravity },
    { agent: 'claude-code', state: adapterStatus.claudeCode },
    { agent: 'codex', state: adapterStatus.codex },
    { agent: 'opencode', state: adapterStatus.opencode },
    { agent: 'hermes', state: adapterStatus.hermes },
    { agent: 'zadloop', state: adapterStatus.zadloop },
    { agent: 'zcode', state: adapterStatus.zcode },
    { agent: 'vscode', state: adapterStatus.vscode },
    { agent: 'universal-fs', state: adapterStatus.universalFs },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="flex h-[640px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        {/* Header */}
        <div
          className="flex h-13 shrink-0 items-center justify-between border-b px-5"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {t('settingsTitle')}
          </h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors hover:opacity-80"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="h-3.5 w-3.5" />
            <span>{t('settingsClose')}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Topic Navigation Sidebar */}
          <nav
            className="w-52 shrink-0 space-y-1 border-e p-3"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
            }}
          >
            {tabs.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className="flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Content */}
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {/* 1. GENERAL */}
            {activeTab === 'general' && (
              <>
                <SectionCard
                  title={t('settingLanguage')}
                  subtitle={t('settingLanguageDesc')}
                >
                  <div className="flex gap-2">
                    {[
                      { code: 'en' as const, label: 'English' },
                      { code: 'ar' as const, label: 'العربية' },
                    ].map((lang) => (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => void updateSettings({ language: lang.code })}
                        className="rounded-lg border px-4 py-1.5 text-xs font-semibold"
                        style={{
                          backgroundColor:
                            settings.language === lang.code
                              ? 'var(--accent)'
                              : 'var(--bg-surface)',
                          borderColor:
                            settings.language === lang.code
                              ? 'var(--accent)'
                              : 'var(--border)',
                          color:
                            settings.language === lang.code
                              ? '#ffffff'
                              : 'var(--text-primary)',
                        }}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard
                  title={t('settingDisplayMode')}
                  subtitle={t('settingDisplayModeDesc')}
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        { id: 'review', label: t('modeReview') },
                        { id: 'cinematic', label: t('modeCinematic') },
                        { id: 'terminal-grid', label: t('modeTerminalGrid') },
                      ] as { id: DisplayMode; label: string }[]
                    ).map((opt) => (
                      <OptionButton
                        key={opt.id}
                        active={settings.displayMode === opt.id}
                        title={opt.label}
                        onClick={() => void updateSettings({ displayMode: opt.id })}
                      />
                    ))}
                  </div>
                </SectionCard>

                <SectionCard title={t('settingPanels')}>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <ToggleRow
                      label={t('panelFileTree')}
                      checked={settings.panels.fileTree}
                      onChange={(val) =>
                        void updateSettings({
                          panels: { ...settings.panels, fileTree: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('panelTimeline')}
                      checked={settings.panels.timeline}
                      onChange={(val) =>
                        void updateSettings({
                          panels: { ...settings.panels, timeline: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('panelTerminal')}
                      checked={settings.panels.terminal}
                      onChange={(val) =>
                        void updateSettings({
                          panels: { ...settings.panels, terminal: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('panelStatusCard')}
                      checked={settings.panels.statusCard}
                      onChange={(val) =>
                        void updateSettings({
                          panels: { ...settings.panels, statusCard: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('panelStatsBar')}
                      checked={settings.panels.statsBar}
                      onChange={(val) =>
                        void updateSettings({
                          panels: { ...settings.panels, statsBar: val },
                        })
                      }
                    />
                  </div>
                </SectionCard>
              </>
            )}

            {/* 2. AGENTS & DOCKING */}
            {activeTab === 'agents' && (
              <>
                <SectionCard title={t('settingConnectionMode')} accentTitle>
                  <div className="space-y-2">
                    {connectionOptions.map((opt) => (
                      <OptionButton
                        key={opt.id}
                        active={settings.connectionMode === opt.id}
                        title={opt.title}
                        desc={opt.desc}
                        onClick={() => void updateSettings({ connectionMode: opt.id })}
                      />
                    ))}
                  </div>

                  {settings.connectionMode === 'manual' && (
                    <div
                      className="mt-3 border-t pt-3"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="mb-2 text-xs font-semibold">{t('settingManualAgent')}</div>
                      <div className="flex flex-wrap gap-2">
                        {manualAgents.map((ag) => (
                          <button
                            key={ag}
                            type="button"
                            onClick={() => void updateSettings({ manualAgent: ag })}
                            className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                            style={{
                              backgroundColor:
                                settings.manualAgent === ag
                                  ? 'var(--accent)'
                                  : 'var(--bg-surface)',
                              borderColor:
                                settings.manualAgent === ag
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              color:
                                settings.manualAgent === ag
                                  ? '#ffffff'
                                  : 'var(--text-primary)',
                            }}
                          >
                            <AgentLogo agent={ag} className="h-3.5 w-3.5 shrink-0" />
                            <span>{getAgentDisplayName(ag)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </SectionCard>

                <SectionCard
                  title={t('liveAdaptersTitle')}
                  accentTitle
                  rightSlot={
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {t('localApiLabel')}:{' '}
                      {adapterStatus.localServerPort
                        ? `127.0.0.1:${adapterStatus.localServerPort}`
                        : 'OFF'}
                    </span>
                  }
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {liveAdapters.map((item) => {
                      const dotColor =
                        item.state === 'connected'
                          ? 'var(--edit-add)'
                          : item.state === 'listening'
                            ? 'var(--accent)'
                            : 'var(--text-muted)';
                      const stateLabel =
                        item.state === 'connected'
                          ? t('adapterConnected')
                          : item.state === 'listening'
                            ? t('adapterListening')
                            : t('adapterOff');

                      return (
                        <div
                          key={item.agent}
                          className="flex items-center justify-between rounded-lg border px-2.5 py-2 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <span className="flex items-center gap-1.5 font-semibold">
                            <AgentLogo agent={item.agent} className="h-3.5 w-3.5 shrink-0" />
                            <span>{getAgentDisplayName(item.agent)}</span>
                          </span>
                          <span className="flex items-center gap-1.5 text-[11px]" style={{ color: dotColor }}>
                            <span
                              className={`h-2 w-2 rounded-full ${item.state === 'connected' ? 'live-dot-pulse' : ''}`}
                              style={{ backgroundColor: dotColor }}
                            />
                            {stateLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* 1-Click Claude Code Hooks Installer */}
                  <div
                    className="flex items-center justify-between gap-3 rounded-lg border p-2.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <span>{t('claudeHooksTitle')}</span>
                        {adapterStatus.claudeHooksInstalled && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                            style={{
                              backgroundColor: 'var(--accent-glow)',
                              color: 'var(--accent)',
                            }}
                          >
                            {t('claudeHooksInstalledBadge')}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('claudeHooksDesc')}
                      </div>
                      {hookFeedback && (
                        <div className="mt-1 font-mono text-[10px]" style={{ color: 'var(--accent)' }}>
                          {hookFeedback}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = adapterStatus.claudeHooksInstalled
                          ? await window.showcode?.uninstallClaudeHooks()
                          : await window.showcode?.installClaudeHooks();
                        if (res) {
                          setHookFeedback(res.message);
                          const fresh = await window.showcode?.getAdapterStatus();
                          if (fresh) setAdapterStatus(fresh);
                        }
                      }}
                      className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: adapterStatus.claudeHooksInstalled
                          ? 'var(--bg-elevated)'
                          : 'var(--accent)',
                        borderColor: adapterStatus.claudeHooksInstalled
                          ? 'var(--border)'
                          : 'var(--accent)',
                        color: adapterStatus.claudeHooksInstalled
                          ? 'var(--text-primary)'
                          : '#ffffff',
                      }}
                    >
                      {adapterStatus.claudeHooksInstalled
                        ? t('claudeHooksUninstall')
                        : t('claudeHooksInstall')}
                    </button>
                  </div>
                </SectionCard>

                {/* VS Code Live Bridge Installer & Typing Mode */}
                <SectionCard title={t('vscodeBridgeTitle')} accentTitle>
                  <div
                    className="flex items-center justify-between gap-3 rounded-lg border p-2.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <AgentLogo agent="vscode" className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('vscodeBridgeTitle')}</span>
                        {adapterStatus.vscodeBridgeInstalled && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                            style={{
                              backgroundColor: 'var(--accent-glow)',
                              color: 'var(--accent)',
                            }}
                          >
                            {t('vscodeBridgeInstalledBadge')}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {t('vscodeBridgeDesc')}
                      </div>
                      {vscodeFeedback && (
                        <div className="mt-1 font-mono text-[10px]" style={{ color: 'var(--accent)' }}>
                          {vscodeFeedback}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = adapterStatus.vscodeBridgeInstalled
                          ? await window.showcode?.uninstallVscodeBridge()
                          : await window.showcode?.installVscodeBridge();
                        if (res) {
                          setVscodeFeedback(res.message);
                          const fresh = await window.showcode?.getAdapterStatus();
                          if (fresh) setAdapterStatus(fresh);
                        }
                      }}
                      className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: adapterStatus.vscodeBridgeInstalled
                          ? 'var(--bg-elevated)'
                          : 'var(--accent)',
                        borderColor: adapterStatus.vscodeBridgeInstalled
                          ? 'var(--border)'
                          : 'var(--accent)',
                        color: adapterStatus.vscodeBridgeInstalled
                          ? 'var(--text-primary)'
                          : '#ffffff',
                      }}
                    >
                      {adapterStatus.vscodeBridgeInstalled
                        ? t('vscodeBridgeUninstallBtn')
                        : t('vscodeBridgeInstallBtn')}
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('vscodeTypingModeLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'live',
                            title: t('vscodeTypingModeLive'),
                            desc: t('vscodeTypingModeLiveDesc'),
                          },
                          {
                            id: 'on-pause-or-save',
                            title: t('vscodeTypingModePauseOrSave'),
                            desc: t('vscodeTypingModePauseOrSaveDesc'),
                          },
                        ] as { id: VscodeTypingMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.vscodeBridge?.typingMode ?? 'live') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              vscodeBridge: { ...settings.vscodeBridge, typingMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 space-y-3">
                    <ToggleRow
                      label={t('vscodeSpotlightDimmingLabel')}
                      description={t('vscodeSpotlightDimmingDesc')}
                      checked={settings.vscodeBridge?.spotlightDimming ?? true}
                      onChange={(spotlightDimming) =>
                        void updateSettings({
                          vscodeBridge: {
                            ...settings.vscodeBridge,
                            spotlightDimming,
                          },
                        })
                      }
                    />

                    <div>
                      <div className="mb-1.5 text-xs font-semibold">
                        {t('vscodeSpotlightScopeLabel')}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(
                          [
                            {
                              id: 'function',
                              title: t('vscodeSpotlightScopeFunction'),
                              desc: t('vscodeSpotlightScopeFunctionDesc'),
                            },
                            {
                              id: 'line',
                              title: t('vscodeSpotlightScopeLine'),
                              desc: t('vscodeSpotlightScopeLineDesc'),
                            },
                          ] as { id: VscodeSpotlightScope; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={
                              (settings.vscodeBridge?.spotlightScope ?? 'function') === opt.id
                            }
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({
                                vscodeBridge: {
                                  ...settings.vscodeBridge,
                                  spotlightScope: opt.id,
                                },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('settingFsFilterMode')}>
                  <div className="space-y-2">
                    {(
                      [
                        {
                          id: 'agent-only-when-connected',
                          title: t('fsFilterAgentOnly'),
                          desc: t('fsFilterAgentOnlyDesc'),
                        },
                        {
                          id: 'ignore-build-artifacts',
                          title: t('fsFilterIgnoreBuild'),
                          desc: t('fsFilterIgnoreBuildDesc'),
                        },
                        {
                          id: 'show-all',
                          title: t('fsFilterShowAll'),
                          desc: t('fsFilterShowAllDesc'),
                        },
                      ] as { id: FsFilterMode; title: string; desc: string }[]
                    ).map((opt) => (
                      <OptionButton
                        key={opt.id}
                        active={settings.fsFilterMode === opt.id}
                        title={opt.title}
                        desc={opt.desc}
                        onClick={() => void updateSettings({ fsFilterMode: opt.id })}
                      />
                    ))}
                  </div>
                </SectionCard>

                <SectionCard title={t('settingAgentDockSection')} accentTitle>
                  <ToggleRow
                    label={t('settingAgentDockOpenDefault')}
                    description={t('settingAgentDockOpenDefaultDesc')}
                    checked={settings.agentDock.openByDefault}
                    onChange={(openByDefault) =>
                      void updateSettings({
                        agentDock: { ...settings.agentDock, openByDefault },
                      })
                    }
                  />

                  <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('settingAgentDockSide')}
                      </span>
                      <div className="flex gap-1.5">
                        {(
                          [
                            { id: 'left', label: t('settingAgentDockSideLeft') },
                            { id: 'right', label: t('settingAgentDockSideRight') },
                          ] as const
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => {
                              void updateSettings({
                                agentDock: { ...settings.agentDock, side: pos.id },
                              });
                              void window.showcode?.dockUpdateLayout(
                                pos.id,
                                settings.agentDock.splitRatio
                              );
                            }}
                            className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                            style={{
                              backgroundColor:
                                settings.agentDock.side === pos.id
                                  ? 'var(--accent)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                settings.agentDock.side === pos.id
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              color:
                                settings.agentDock.side === pos.id
                                  ? '#ffffff'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('settingAgentDockRatio')}
                      </span>
                      <div className="flex gap-1">
                        {([30, 35, 40, 50] as const).map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              void updateSettings({
                                agentDock: { ...settings.agentDock, splitRatio: pct },
                              });
                              void window.showcode?.dockUpdateLayout(
                                settings.agentDock.side,
                                pct
                              );
                            }}
                            className="rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold"
                            style={{
                              backgroundColor:
                                settings.agentDock.splitRatio === pct
                                  ? 'var(--accent)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                settings.agentDock.splitRatio === pct
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              color:
                                settings.agentDock.splitRatio === pct
                                  ? '#ffffff'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('settingCliChatPosition')}>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'right', title: t('cliChatPosRightLabel') },
                        { id: 'left', title: t('cliChatPosLeftLabel') },
                        { id: 'bottom', title: t('cliChatPosBottomLabel') },
                      ] as const
                    ).map((opt) => (
                      <OptionButton
                        key={opt.id}
                        active={settings.cliChatPosition === opt.id}
                        title={opt.title}
                        onClick={() => void updateSettings({ cliChatPosition: opt.id })}
                      />
                    ))}
                  </div>
                </SectionCard>
              </>
            )}

            {/* 3. SESSIONS & REVIEW */}
            {activeTab === 'sessions' && (
              <>
                <SectionCard title={t('sectionSessionArchive')} accentTitle>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingFolderOpenSession')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'auto-load-latest',
                            title: t('folderOpenAutoLoad'),
                            desc: t('folderOpenAutoLoadDesc'),
                          },
                          {
                            id: 'manual-pick',
                            title: t('folderOpenManualPick'),
                            desc: t('folderOpenManualPickDesc'),
                          },
                        ] as { id: FolderOpenSessionBehavior; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.folderOpenSessionBehavior === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ folderOpenSessionBehavior: opt.id })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingSessionSwitchBehavior')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'preserve-per-session',
                            title: t('sessionPreserveHistory'),
                            desc: t('sessionPreserveHistoryDesc'),
                          },
                          {
                            id: 'reset-on-switch',
                            title: t('sessionResetOnSwitch'),
                            desc: t('sessionResetOnSwitchDesc'),
                          },
                        ] as { id: SessionSwitchBehavior; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.sessionSwitchBehavior === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ sessionSwitchBehavior: opt.id })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingSessionIsolation')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'by-project',
                            title: t('sessionIsolationByProject'),
                            desc: t('sessionIsolationByProjectDesc'),
                          },
                          {
                            id: 'by-project-and-agent',
                            title: t('sessionIsolationByAgent'),
                            desc: t('sessionIsolationByAgentDesc'),
                          },
                        ] as { id: SessionIsolationMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.sessionIsolationMode ?? 'by-project') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ sessionIsolationMode: opt.id })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-xs font-semibold">{t('settingSessionFilter')}</div>
                      <div className="space-y-2">
                        {(
                          [
                            {
                              id: 'recent-5',
                              title: t('sessionFilterRecent'),
                              desc: t('sessionFilterRecentDesc'),
                            },
                            {
                              id: 'active-only',
                              title: t('sessionFilterLive'),
                              desc: t('sessionFilterLiveDesc'),
                            },
                          ] as { id: SessionListFilter; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={settings.sessionListFilter === opt.id}
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({ sessionListFilter: opt.id })
                            }
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-xs font-semibold">{t('settingSessionGroupBy')}</div>
                      <div className="space-y-2">
                        {(
                          [
                            {
                              id: 'by-agent',
                              title: t('sessionGroupByAgent'),
                              desc: t('sessionGroupByAgentDesc'),
                            },
                            {
                              id: 'by-project',
                              title: t('sessionGroupByProject'),
                              desc: t('sessionGroupByProjectDesc'),
                            },
                          ] as { id: SessionGroupBy; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={settings.sessionGroupBy === opt.id}
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({ sessionGroupBy: opt.id })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingSessionPickerTurns')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {[
                        {
                          val: true,
                          title: t('sessionPickerTurnsOn'),
                          desc: t('sessionPickerTurnsOnDesc'),
                        },
                        {
                          val: false,
                          title: t('sessionPickerTurnsOff'),
                          desc: t('sessionPickerTurnsOffDesc'),
                        },
                      ].map((opt) => (
                        <OptionButton
                          key={String(opt.val)}
                          active={settings.sessionPickerShowTurns === opt.val}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ sessionPickerShowTurns: opt.val })
                          }
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('localSessionsSectionTitle')} accentTitle>
                  <ToggleRow
                    label={t('localSessionsEnableLabel')}
                    description={t('localSessionsEnableDesc')}
                    checked={settings.localSessions?.enabled ?? true}
                    onChange={(enabled) =>
                      void updateSettings({
                        localSessions: { ...settings.localSessions, enabled },
                      })
                    }
                  />

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('localSessionsSplitModeLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'idle-or-reopen',
                            title: t('localSessionsSplitIdle'),
                            desc: t('localSessionsSplitIdleDesc'),
                          },
                          {
                            id: 'never',
                            title: t('localSessionsSplitNever'),
                            desc: t('localSessionsSplitNeverDesc'),
                          },
                        ] as { id: LocalSessionSplitMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.localSessions?.splitMode ?? 'idle-or-reopen') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              localSessions: { ...settings.localSessions, splitMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  {(settings.localSessions?.splitMode ?? 'idle-or-reopen') === 'idle-or-reopen' && (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('localSessionsIdleMinutesLabel')}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {([15, 30, 60, 120] as const).map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              void updateSettings({
                                localSessions: { ...settings.localSessions, idleMinutes: mins },
                              })
                            }
                            className="rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold"
                            style={{
                              backgroundColor:
                                (settings.localSessions?.idleMinutes ?? 30) === mins
                                  ? 'var(--accent)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                (settings.localSessions?.idleMinutes ?? 30) === mins
                                  ? 'var(--accent)'
                                  : 'var(--border)',
                              color:
                                (settings.localSessions?.idleMinutes ?? 30) === mins
                                  ? '#ffffff'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {mins}m
                          </button>
                        ))}
                        <input
                          dir="ltr"
                          type="number"
                          min={1}
                          max={1440}
                          value={settings.localSessions?.idleMinutes ?? 30}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val >= 1) {
                              void updateSettings({
                                localSessions: {
                                  ...settings.localSessions,
                                  idleMinutes: Math.min(1440, Math.round(val)),
                                },
                              });
                            }
                          }}
                          className="w-16 rounded-lg border px-2 py-1 text-center font-mono text-[11px] outline-none"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {localSessionFeedback ? (
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                        {localSessionFeedback}
                      </span>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.showcode?.startNewLocalSession(workspacePath);
                        if (res?.ok) {
                          setLocalSessionFeedback(t('localSessionsNewStartedMsg'));
                          setTimeout(() => setLocalSessionFeedback(null), 3000);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: '#ffffff',
                      }}
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>{t('localSessionsStartNewBtn')}</span>
                    </button>
                  </div>
                </SectionCard>

                <SectionCard title={t('sectionReviewInspection')}>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingTimelineDetailView')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'modal',
                            title: t('timelineDetailModal'),
                            desc: t('timelineDetailModalDesc'),
                          },
                          {
                            id: 'inline',
                            title: t('timelineDetailInline'),
                            desc: t('timelineDetailInlineDesc'),
                          },
                        ] as { id: TimelineDetailView; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.timelineDetailView === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ timelineDetailView: opt.id })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <ToggleRow
                    label={t('settingXrayHover')}
                    description={t('settingXrayHoverDesc')}
                    checked={settings.xrayHoverEnabled}
                    onChange={(val) => void updateSettings({ xrayHoverEnabled: val })}
                  />
                </SectionCard>
              </>
            )}

            {/* 4. APPEARANCE & HACKER */}
            {activeTab === 'appearance' && (
              <>
                <SectionCard title={t('settingTheme')}>
                  <div className="grid grid-cols-2 gap-2">
                    {THEME_LIST.map((theme) => {
                      const active = settings.theme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => void updateSettings({ theme: theme.id as ThemeId })}
                          className="flex items-center justify-between rounded-xl border p-2.5 text-start transition-all"
                          style={{
                            backgroundColor: theme.cssVars['--bg-surface'],
                            borderColor: active
                              ? theme.cssVars['--accent']
                              : theme.cssVars['--border'],
                            boxShadow: active
                              ? `0 0 12px ${theme.cssVars['--accent-glow']}`
                              : 'none',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-4 w-4 shrink-0 rounded-full border"
                              style={{
                                backgroundColor: theme.cssVars['--accent'],
                                borderColor: theme.cssVars['--text-primary'],
                              }}
                            />
                            <span
                              className="truncate text-xs font-semibold"
                              style={{ color: theme.cssVars['--text-primary'] }}
                            >
                              {language === 'ar' ? theme.nameAr : theme.nameEn}
                            </span>
                          </div>
                          {theme.isHacker && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                              style={{
                                backgroundColor: theme.cssVars['--accent-glow'],
                                color: theme.cssVars['--accent'],
                              }}
                            >
                              {t('hackerTag')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </SectionCard>

                <SectionCard title={t('sectionTypography')}>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingFontFamily')}</div>
                    <div className="flex flex-wrap gap-2">
                      {fonts.map((font) => (
                        <button
                          key={font}
                          type="button"
                          onClick={() => void updateSettings({ fontFamily: font })}
                          className="rounded-lg border px-3 py-1 font-mono text-xs"
                          style={{
                            backgroundColor:
                              settings.fontFamily === font
                                ? 'var(--accent)'
                                : 'var(--bg-surface)',
                            borderColor:
                              settings.fontFamily === font
                                ? 'var(--accent)'
                                : 'var(--border)',
                            color:
                              settings.fontFamily === font
                                ? '#ffffff'
                                : 'var(--text-primary)',
                          }}
                        >
                          {font}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 pt-1">
                    <span className="text-xs font-semibold">
                      {t('settingFontSize')}: {settings.fontSize}px
                    </span>
                    <input
                      type="range"
                      min={11}
                      max={24}
                      value={settings.fontSize}
                      onChange={(e) =>
                        void updateSettings({ fontSize: Number(e.target.value) })
                      }
                      className="w-44 accent-[var(--accent)]"
                    />
                  </div>

                  <ToggleRow
                    label={t('settingLigatures')}
                    checked={settings.fontLigatures}
                    onChange={(val) => void updateSettings({ fontLigatures: val })}
                  />
                </SectionCard>

                <SectionCard title={t('settingHackerSection')} accentTitle>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <ToggleRow
                      label={t('settingHackerEnabled')}
                      description={t('settingHackerEnabledDesc')}
                      checked={settings.hackerMode.enabled}
                      onChange={() => void toggleHackerMode()}
                    />
                    <ToggleRow
                      label={t('settingHackerAutoTheme')}
                      description={t('settingHackerAutoThemeDesc')}
                      checked={settings.hackerMode.autoSwitchTheme}
                      onChange={(val) =>
                        void updateSettings({
                          hackerMode: { ...settings.hackerMode, autoSwitchTheme: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('settingHackerMatrix')}
                      description={t('settingHackerMatrixDesc')}
                      checked={settings.hackerMode.matrixScramble}
                      onChange={(val) =>
                        void updateSettings({
                          hackerMode: { ...settings.hackerMode, matrixScramble: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('settingHackerOpsLayout')}
                      description={t('settingHackerOpsLayoutDesc')}
                      checked={settings.hackerMode.operationsLayout}
                      onChange={(val) =>
                        void updateSettings({
                          hackerMode: { ...settings.hackerMode, operationsLayout: val },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('settingHackerScanlines')}
                      description={t('settingHackerScanlinesDesc')}
                      checked={settings.hackerScanlines}
                      onChange={(val) => void updateSettings({ hackerScanlines: val })}
                    />
                    <ToggleRow
                      label={t('settingHackerCascade')}
                      description={t('settingHackerCascadeDesc')}
                      checked={settings.hackerCascade}
                      onChange={(val) => void updateSettings({ hackerCascade: val })}
                    />
                  </div>
                </SectionCard>
              </>
            )}

            {/* 5. TYPING & TERMINAL GRID */}
            {activeTab === 'typing' && (
              <>
                <SectionCard title={t('sectionAnimationPlayback')} accentTitle>
                  <div>
                    <div className="mb-2 text-xs font-semibold">{t('settingAnimationSpeed')}</div>
                    <div className="flex flex-wrap gap-2">
                      {speeds.map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => void updateSettings({ animationSpeed: spd })}
                          className="rounded-lg border px-3 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor:
                              settings.animationSpeed === spd
                                ? 'var(--accent)'
                                : 'var(--bg-surface)',
                            borderColor:
                              settings.animationSpeed === spd
                                ? 'var(--accent)'
                                : 'var(--border)',
                            color:
                              settings.animationSpeed === spd
                                ? '#ffffff'
                                : 'var(--text-primary)',
                          }}
                        >
                          {spd === 0 ? t('speedInstant') : `${spd}x`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingSpeedStrategy')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {speedStrategyOptions.map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.speedStrategy === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() => void updateSettings({ speedStrategy: opt.id })}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingFileOpenAnim')}</div>
                    <div className="space-y-2">
                      {fileOpenOptions.map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.fileOpenAnimation === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() => void updateSettings({ fileOpenAnimation: opt.id })}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingEditReplaceStyle')}</div>
                    <div className="space-y-2">
                      {editReplaceOptions.map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.editReplaceStyle === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() => void updateSettings({ editReplaceStyle: opt.id })}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingParallelMode')}</div>
                    <div className="space-y-2">
                      {parallelOptions.map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.parallelMode === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() => void updateSettings({ parallelMode: opt.id })}
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('sectionTabsTiming')}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold">
                        {t('settingReadClose')}: {settings.readTabCloseSeconds}s
                      </span>
                      <input
                        type="range"
                        min={2}
                        max={30}
                        value={settings.readTabCloseSeconds}
                        onChange={(e) =>
                          void updateSettings({
                            readTabCloseSeconds: Number(e.target.value),
                          })
                        }
                        className="w-32 accent-[var(--accent)]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold">
                        {t('settingMaxEditTabs')}: {settings.maxEditTabs}
                      </span>
                      <input
                        type="range"
                        min={3}
                        max={12}
                        value={settings.maxEditTabs}
                        onChange={(e) =>
                          void updateSettings({ maxEditTabs: Number(e.target.value) })
                        }
                        className="w-32 accent-[var(--accent)]"
                      />
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('settingTerminalGridSection')} accentTitle>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('gridOverflowLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'replace-oldest',
                            title: t('gridOverflowReplace'),
                            desc: t('gridOverflowReplaceDesc'),
                          },
                          {
                            id: 'scrollable',
                            title: t('gridOverflowScroll'),
                            desc: t('gridOverflowScrollDesc'),
                          },
                        ] as { id: GridOverflowMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.terminalGrid.overflowMode === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                overflowMode: opt.id,
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-xs font-semibold">{t('gridColumnsLabel')}</div>
                      <div className="flex flex-wrap gap-2">
                        {(['auto', 2, 3, 4] as GridColumns[]).map((col) => {
                          const active = (settings.terminalGrid.columns ?? 'auto') === col;
                          return (
                            <button
                              key={String(col)}
                              type="button"
                              onClick={() =>
                                void updateSettings({
                                  terminalGrid: {
                                    ...settings.terminalGrid,
                                    columns: col,
                                  },
                                })
                              }
                              className="rounded-lg border px-3 py-1 text-xs font-semibold"
                              style={{
                                backgroundColor: active ? 'var(--accent)' : 'var(--bg-surface)',
                                borderColor: active ? 'var(--accent)' : 'var(--border)',
                                color: active ? '#ffffff' : 'var(--text-primary)',
                              }}
                            >
                              {col === 'auto' ? t('gridColAuto') : col}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {settings.terminalGrid.overflowMode === 'replace-oldest' && (
                      <div>
                        <div className="mb-1.5 text-xs font-semibold">{t('gridMaxPanesLabel')}</div>
                        <div className="flex flex-wrap gap-2">
                          {([2, 3, 4, 6, 8] as GridMaxPanes[]).map((count) => {
                            const active = settings.terminalGrid.maxPanes === count;
                            return (
                              <button
                                key={count}
                                type="button"
                                onClick={() =>
                                  void updateSettings({
                                    terminalGrid: {
                                      ...settings.terminalGrid,
                                      maxPanes: count,
                                    },
                                  })
                                }
                                className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                                style={{
                                  backgroundColor: active ? 'var(--accent)' : 'var(--bg-surface)',
                                  borderColor: active ? 'var(--accent)' : 'var(--border)',
                                  color: active ? '#ffffff' : 'var(--text-primary)',
                                }}
                              >
                                {count} {count === 4 ? '(2×2)' : count === 6 ? '(3×2)' : count === 8 ? '(4×2)' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('gridPaneStyleLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          {
                            id: 'terminal-frame',
                            title: t('gridStyleFrame'),
                            desc: t('gridStyleFrameDesc'),
                          },
                          {
                            id: 'raw-terminal',
                            title: t('gridStyleRaw'),
                            desc: t('gridStyleRawDesc'),
                          },
                          {
                            id: 'monaco-split',
                            title: t('gridStyleMonaco'),
                            desc: t('gridStyleMonacoDesc'),
                          },
                        ] as { id: GridPaneStyle; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={settings.terminalGrid.paneStyle === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                paneStyle: opt.id,
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <ToggleRow
                    label={t('gridIncludeShell')}
                    description={t('gridIncludeShellDesc')}
                    checked={settings.terminalGrid.includeTerminalPane}
                    onChange={(val) =>
                      void updateSettings({
                        terminalGrid: {
                          ...settings.terminalGrid,
                          includeTerminalPane: val,
                        },
                      })
                    }
                  />

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-xs font-semibold">{t('gridConcurrencyLabel')}</div>
                      <div className="space-y-2">
                        {(
                          [
                            {
                              id: 'parallel',
                              title: t('gridConcParallel'),
                              desc: t('gridConcParallelDesc'),
                            },
                            {
                              id: 'sequential',
                              title: t('gridConcSequential'),
                              desc: t('gridConcSequentialDesc'),
                            },
                          ] as { id: GridTypingConcurrency; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={settings.terminalGrid.typingConcurrency === opt.id}
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  typingConcurrency: opt.id,
                                },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-xs font-semibold">{t('gridActiveFocusLabel')}</div>
                      <div className="space-y-2">
                        {(
                          [
                            {
                              id: 'auto-scroll',
                              title: t('gridFocusAutoScroll'),
                              desc: t('gridFocusAutoScrollDesc'),
                            },
                            {
                              id: 'bring-to-top',
                              title: t('gridFocusBringToTop'),
                              desc: t('gridFocusBringToTopDesc'),
                            },
                          ] as { id: GridActivePaneFocus; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={settings.terminalGrid.activePaneFocus === opt.id}
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  activePaneFocus: opt.id,
                                },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* 6. STUDIO & AUDIO */}
            {activeTab === 'studio' && (
              <>
                <SectionCard title={t('tabStudio')} accentTitle>
                  <ToggleRow
                    label={t('settingPrivacyMask')}
                    description={t('settingPrivacyMaskDesc')}
                    checked={settings.studio.privacyMasking}
                    onChange={(val) =>
                      void updateSettings({
                        studio: { ...settings.studio, privacyMasking: val },
                      })
                    }
                  />
                  <ToggleRow
                    label={t('settingAestheticFrame')}
                    description={t('settingAestheticFrameDesc')}
                    checked={settings.studio.aestheticFrame}
                    onChange={(val) =>
                      void updateSettings({
                        studio: { ...settings.studio, aestheticFrame: val },
                      })
                    }
                  />
                  <ToggleRow
                    label={t('settingFocusDimming')}
                    description={t('settingFocusDimmingDesc')}
                    checked={settings.studio.focusDimming}
                    onChange={(val) =>
                      void updateSettings({
                        studio: { ...settings.studio, focusDimming: val },
                      })
                    }
                  />
                  <div>
                    <div className="mb-2 text-xs font-semibold">{t('settingAspectRatio')}</div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'full', label: t('ratioFull') },
                          { id: '16:9', label: t('ratio169') },
                          { id: '9:16', label: t('ratio916') },
                        ] as { id: AspectRatioPreset; label: string }[]
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              studio: { ...settings.studio, aspectRatio: preset.id },
                            })
                          }
                          className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                          style={{
                            backgroundColor:
                              settings.studio.aspectRatio === preset.id
                                ? 'var(--accent)'
                                : 'var(--bg-surface)',
                            borderColor:
                              settings.studio.aspectRatio === preset.id
                                ? 'var(--accent)'
                                : 'var(--border)',
                            color:
                              settings.studio.aspectRatio === preset.id
                                ? '#ffffff'
                                : 'var(--text-primary)',
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title={t('tabAudio')}
                  rightSlot={<Volume2 className="h-4 w-4" style={{ color: 'var(--accent)' }} />}
                >
                  <ToggleRow
                    label={t('settingAudioEnabled')}
                    description={t('settingAudioEnabledDesc')}
                    checked={settings.audio.enabled}
                    onChange={(val) =>
                      void updateSettings({
                        audio: { ...settings.audio, enabled: val },
                      })
                    }
                  />
                  <div
                    className="flex items-center justify-between gap-4 rounded-xl border p-3"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <span className="text-xs font-semibold">
                      {t('settingAudioVolume')}: {settings.audio.volume}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.audio.volume}
                      onChange={(e) =>
                        void updateSettings({
                          audio: { ...settings.audio, volume: Number(e.target.value) },
                        })
                      }
                      className="w-40 accent-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        playKeyClick(settings.audio.volume, settings.hackerMode.enabled);
                        setTimeout(() => playTaskComplete(settings.audio.volume), 140);
                      }}
                      className="rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                      }}
                    >
                      {t('testSound')}
                    </button>
                  </div>
                </SectionCard>
              </>
            )}

            {activeTab === 'codeGuard' && (
              <>
                <SectionCard
                  title={t('cgSectionCore')}
                  rightSlot={<ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} />}
                >
                  <ToggleRow
                    label={t('cgEnableLabel')}
                    description={t('cgEnableDesc')}
                    checked={settings.codeGuard?.enabled ?? true}
                    onChange={(enabled) =>
                      void updateSettings({
                        codeGuard: { ...settings.codeGuard, enabled },
                      })
                    }
                  />

                  <ToggleRow
                    label={t('cgLiveScanLabel')}
                    description={t('cgLiveScanDesc')}
                    checked={settings.codeGuard?.liveScanEnabled ?? true}
                    onChange={(liveScanEnabled) =>
                      void updateSettings({
                        codeGuard: { ...settings.codeGuard, liveScanEnabled },
                      })
                    }
                  />

                  <ToggleRow
                    label={t('cgExcludeMetaLabel')}
                    description={t('cgExcludeMetaDesc')}
                    checked={settings.codeGuard?.excludeMetaAndGenerated ?? true}
                    onChange={(excludeMetaAndGenerated) =>
                      void updateSettings({
                        codeGuard: { ...settings.codeGuard, excludeMetaAndGenerated },
                      })
                    }
                  />

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('cgAlertModeLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'quiet-security-only',
                            title: t('cgAlertQuiet'),
                            desc: t('cgAlertQuietDesc'),
                          },
                          {
                            id: 'toast-all',
                            title: t('cgAlertToastAll'),
                            desc: t('cgAlertToastAllDesc'),
                          },
                        ] as { id: CodeGuardAlertMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={
                            (settings.codeGuard?.liveAlertMode ?? 'quiet-security-only') === opt.id
                          }
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              codeGuard: { ...settings.codeGuard, liveAlertMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">
                      {t('cgPromptLangDefaultLabel')}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'en', title: 'English (Default)' },
                          { id: 'ar', title: 'العربية (Arabic)' },
                        ] as { id: CodeGuardPromptLanguage; title: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.codeGuard?.promptLanguage ?? 'en') === opt.id}
                          title={opt.title}
                          onClick={() =>
                            void updateSettings({
                              codeGuard: { ...settings.codeGuard, promptLanguage: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>

                <SectionCard title={t('cgSectionThresholds')}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        key: 'maxFileLinesWarn' as const,
                        label: t('cgMaxFileWarn'),
                        val: settings.codeGuard?.maxFileLinesWarn ?? 400,
                        min: 100,
                        max: 3000,
                      },
                      {
                        key: 'maxFileLinesError' as const,
                        label: t('cgMaxFileError'),
                        val: settings.codeGuard?.maxFileLinesError ?? 700,
                        min: 150,
                        max: 5000,
                      },
                      {
                        key: 'maxFunctionLines' as const,
                        label: t('cgMaxFuncLines'),
                        val: settings.codeGuard?.maxFunctionLines ?? 70,
                        min: 15,
                        max: 400,
                      },
                      {
                        key: 'maxNestingDepth' as const,
                        label: t('cgMaxNesting'),
                        val: settings.codeGuard?.maxNestingDepth ?? 5,
                        min: 2,
                        max: 12,
                      },
                      {
                        key: 'maxParameters' as const,
                        label: t('cgMaxParams'),
                        val: settings.codeGuard?.maxParameters ?? 6,
                        min: 2,
                        max: 15,
                      },
                      {
                        key: 'maxFanOut' as const,
                        label: t('cgMaxFanOut'),
                        val: settings.codeGuard?.maxFanOut ?? 15,
                        min: 3,
                        max: 60,
                      },
                    ].map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <span className="text-xs font-medium">{item.label}</span>
                        <input
                          type="number"
                          min={item.min}
                          max={item.max}
                          value={item.val}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n)) {
                              void updateSettings({
                                codeGuard: {
                                  ...settings.codeGuard,
                                  [item.key]: Math.max(item.min, Math.min(item.max, Math.round(n))),
                                },
                              });
                            }
                          }}
                          className="w-20 rounded border px-2 py-1 text-center font-mono text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard title={t('cgSectionRules')}>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        'hardcoded-secret',
                        'env-not-gitignored',
                        'hardcoded-machine-path',
                        'dangerous-eval-exec',
                        'empty-catch',
                        'ai-placeholder',
                        'type-safety-bypass',
                        'debug-leftover',
                        'max-file-lines',
                        'max-function-lines',
                        'max-nesting-depth',
                        'max-parameters',
                        'circular-dependency',
                        'high-fan-out',
                        'missing-gitignore',
                        'missing-readme',
                        'missing-lockfile',
                        'missing-tests',
                        'orphan-file',
                      ] as CodeGuardRuleId[]
                    ).map((ruleId) => {
                      const disabledList = settings.codeGuard?.disabledRules ?? [];
                      const isRuleOn = !disabledList.includes(ruleId);
                      return (
                        <button
                          key={ruleId}
                          type="button"
                          onClick={() => {
                            const nextDisabled = isRuleOn
                              ? [...disabledList, ruleId]
                              : disabledList.filter((r) => r !== ruleId);
                            void updateSettings({
                              codeGuard: {
                                ...settings.codeGuard,
                                disabledRules: nextDisabled,
                              },
                            });
                          }}
                          className="flex items-center justify-between rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition-colors"
                          style={{
                            backgroundColor: isRuleOn ? 'var(--bg-surface)' : 'var(--bg-app)',
                            borderColor: isRuleOn ? 'var(--accent)' : 'var(--border)',
                            color: isRuleOn ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          <span>{ruleId}</span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                            style={{
                              backgroundColor: isRuleOn ? 'var(--accent)' : 'var(--bg-elevated)',
                              color: isRuleOn ? '#ffffff' : 'var(--text-muted)',
                            }}
                          >
                            {isRuleOn ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </SectionCard>

                {workspacePath && (
                  <SectionCard title={t('cgRulesFileSection')}>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {t('cgRulesFileDesc')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.showcode?.initProjectRulesFile(workspacePath);
                          if (res) {
                            setRulesFileFeedback(res.message);
                            if (res.ok) await refreshCodeGuardReport();
                            setTimeout(() => setRulesFileFeedback(null), 3200);
                          }
                        }}
                        className="rounded-lg border px-3 py-1.5 text-xs font-semibold hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }}
                      >
                        {t('cgRulesCreateNowBtn')}
                      </button>
                      {rulesFileFeedback && (
                        <span className="text-xs" style={{ color: 'var(--edit-add)' }}>
                          {rulesFileFeedback}
                        </span>
                      )}
                    </div>
                  </SectionCard>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
