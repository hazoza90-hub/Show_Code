import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Clapperboard,
  Cpu,
  History,
  Keyboard,
  Palette,
  Search,
  ShieldCheck,
  Sliders,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type {
  AgentPresenceStyle,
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
  GridAnimationBudget,
  GridColumns,
  GridMaxPanes,
  GridOverflowMode,
  GridPaneStyle,
  GridTypingConcurrency,
  CinemaActiveMode,
  CinemaFlowMode,
  CinemaViewStyle,
  HackerIntensity,
  HackerLayoutMode,
  HackerRainMode,
  OrbitalOverflowMode,
  LocalSessionSplitMode,
  ParallelMode,
  ReasoningFlowPosition,
  SessionGroupBy,
  SessionIsolationMode,
  SessionListFilter,
  SessionLoadRevealMode,
  SessionSwitchBehavior,
  SpeedStrategy,
  ThemeId,
  TimelineDetailView,
  VscodeSpotlightScope,
  VscodeTypingMode,
} from '../../../../shared/types/settings';
import { DEFAULT_SETTINGS } from '../../../../shared/constants/defaults';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { THEME_LIST } from '../../styles/themes';
import { playKeyClick, playTaskComplete } from '../../lib/soundEngine';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { searchSettingsIndex } from '../../lib/settingsSearch';

type SettingsTab =
  | 'general'
  | 'agents'
  | 'sessions'
  | 'appearance'
  | 'hacker'
  | 'typing'
  | 'studio'
  | 'codeGuard';

function SectionCard({
  sectionId,
  highlighted = false,
  title,
  subtitle,
  rightSlot,
  accentTitle = false,
  children,
}: {
  sectionId?: string;
  highlighted?: boolean;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  accentTitle?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      data-settings-section={sectionId}
      className="space-y-3 rounded-xl border p-4 transition-all"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: highlighted ? 'var(--accent)' : 'var(--border)',
        boxShadow: highlighted ? '0 0 0 2px var(--accent-glow), 0 0 20px var(--accent-glow)' : 'none',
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
  const settingsInitialTab = useAppStore((s) => s.settingsInitialTab);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const settings = useAppStore((s) => s.settings);
  const adapterStatus = useAppStore((s) => s.adapterStatus);
  const setAdapterStatus = useAppStore((s) => s.setAdapterStatus);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleHackerMode = useAppStore((s) => s.toggleHackerMode);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  useEffect(() => {
    if (settingsOpen && settingsInitialTab) {
      setActiveTab(settingsInitialTab);
    }
  }, [settingsOpen, settingsInitialTab]);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [hookFeedback, setHookFeedback] = useState<string | null>(null);
  const [notifTestMsg, setNotifTestMsg] = useState<string | null>(null);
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
    { id: 'hacker', label: t('tabHackerMode'), icon: Zap },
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

  const searchResults = searchSettingsIndex(searchQuery);

  const handleJumpToSetting = (tab: SettingsTab, sectionId: string) => {
    setActiveTab(tab);
    setSearchQuery('');
    setHighlightedSection(sectionId);
    setTimeout(() => {
      const target = contentScrollRef.current?.querySelector<HTMLElement>(
        `[data-settings-section="${sectionId}"]`
      );
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    setTimeout(() => {
      setHighlightedSection((prev) => (prev === sectionId ? null : prev));
    }, 1700);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="flex h-[680px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        {/* Header + Real-Time Settings Search */}
        <div
          className="relative flex h-14 shrink-0 items-center justify-between gap-3 border-b px-5"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 className="shrink-0 text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {t('settingsTitle')}
          </h2>

          <div className="relative max-w-sm flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 opacity-60"
              style={{ color: 'var(--text-secondary)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('settingsSearchPlaceholder')}
              className="w-full rounded-lg border py-1.5 ps-8 pe-7 text-xs outline-none transition-colors focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 end-2 -translate-y-1/2 opacity-60 hover:opacity-100"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}

            {searchQuery.trim().length > 0 && (
              <div
                className="absolute top-[calc(100%+6px)] inset-x-0 z-50 max-h-72 overflow-y-auto rounded-xl border p-1.5 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent)',
                }}
              >
                {searchResults.length === 0 ? (
                  <div className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t('settingsSearchNoResults')}
                  </div>
                ) : (
                  searchResults.map((res) => {
                    const tabLabel = tabs.find((tb) => tb.id === res.tab)?.label ?? res.tab;
                    return (
                      <button
                        key={res.id}
                        type="button"
                        onClick={() => handleJumpToSetting(res.tab, res.sectionId)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-white/[0.06]"
                      >
                        <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                          {language === 'ar' ? res.titleAr : res.titleEn}
                        </span>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            color: 'var(--accent)',
                          }}
                        >
                          {tabLabel}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors hover:opacity-80"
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
          <div ref={contentScrollRef} className="flex-1 space-y-4 overflow-y-auto p-5">
            {/* 1. GENERAL */}
            {activeTab === 'general' && (
              <>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <SectionCard
                  sectionId="general-language"
                  highlighted={highlightedSection === 'general-language'}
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
                  sectionId="general-mode"
                  highlighted={highlightedSection === 'general-mode'}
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

                </div>

                <SectionCard
                  sectionId="general-panels"
                  highlighted={highlightedSection === 'general-panels'}
                  title={t('settingPanels')}
                >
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

                <SectionCard
                  sectionId="general-background"
                  highlighted={highlightedSection === 'general-background'}
                  title={t('settingBackgroundTitle')}
                  subtitle={t('settingBackgroundDesc')}
                  accentTitle
                >
                  <div className="space-y-2">
                    <ToggleRow
                      label={t('settingBackgroundEnabled')}
                      description={t('settingBackgroundEnabledDesc')}
                      checked={Boolean(settings.backgroundMonitoring?.enabled)}
                      onChange={(val) =>
                        void updateSettings({
                          backgroundMonitoring: {
                            ...(settings.backgroundMonitoring ?? {
                              enabled: false,
                              launchAtStartup: false,
                              notificationsEnabled: true,
                            }),
                            enabled: val,
                          },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('settingBackgroundStartup')}
                      description={t('settingBackgroundStartupDesc')}
                      checked={Boolean(settings.backgroundMonitoring?.launchAtStartup)}
                      onChange={(val) =>
                        void updateSettings({
                          backgroundMonitoring: {
                            ...(settings.backgroundMonitoring ?? {
                              enabled: false,
                              launchAtStartup: false,
                              notificationsEnabled: true,
                            }),
                            launchAtStartup: val,
                          },
                        })
                      }
                    />
                    <ToggleRow
                      label={t('settingBackgroundNotify')}
                      description={t('settingBackgroundNotifyDesc')}
                      checked={settings.backgroundMonitoring?.notificationsEnabled ?? true}
                      onChange={(val) =>
                        void updateSettings({
                          backgroundMonitoring: {
                            ...(settings.backgroundMonitoring ?? {
                              enabled: false,
                              launchAtStartup: false,
                              notificationsEnabled: true,
                            }),
                            notificationsEnabled: val,
                          },
                        })
                      }
                    />
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          void (async () => {
                            if (typeof window === 'undefined' || !window.showcode?.testBackgroundNotification) return;
                            const res = await window.showcode.testBackgroundNotification();
                            setNotifTestMsg(res.message);
                          })();
                        }}
                        className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }}
                      >
                        {t('settingBackgroundTestBtn')}
                      </button>
                      {notifTestMsg && (
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {notifTestMsg}
                        </span>
                      )}
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* 2. AGENTS & DOCKING */}
            {activeTab === 'agents' && (
              <>
                <SectionCard
                  sectionId="agents-connection"
                  highlighted={highlightedSection === 'agents-connection'}
                  title={t('settingConnectionMode')}
                  accentTitle
                >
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
                <SectionCard
                  sectionId="agents-vscode"
                  highlighted={highlightedSection === 'agents-vscode'}
                  title={t('vscodeBridgeTitle')}
                  accentTitle
                >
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

                <SectionCard
                  sectionId="agents-fs"
                  highlighted={highlightedSection === 'agents-fs'}
                  title={t('settingFsFilterMode')}
                >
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

                <SectionCard
                  sectionId="agents-dock"
                  highlighted={highlightedSection === 'agents-dock'}
                  title={t('settingAgentDockSection')}
                  accentTitle
                >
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

                <SectionCard
                  sectionId="agents-cli"
                  highlighted={highlightedSection === 'agents-cli'}
                  title={t('settingCliChatPosition')}
                >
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
                <SectionCard
                  sectionId="sessions-archive"
                  highlighted={highlightedSection === 'sessions-archive'}
                  title={t('sectionSessionArchive')}
                  accentTitle
                >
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
                    <div className="mb-1.5 text-xs font-semibold">{t('settingSessionRevealMode')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'progressive',
                            title: t('sessionRevealProgressive'),
                            desc: t('sessionRevealProgressiveDesc'),
                          },
                          {
                            id: 'instant',
                            title: t('sessionRevealInstant'),
                            desc: t('sessionRevealInstantDesc'),
                          },
                        ] as { id: SessionLoadRevealMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.sessionLoadRevealMode ?? 'progressive') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({ sessionLoadRevealMode: opt.id })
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

                <SectionCard
                  sectionId="sessions-local"
                  highlighted={highlightedSection === 'sessions-local'}
                  title={t('localSessionsSectionTitle')}
                  accentTitle
                >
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

                <SectionCard
                  sectionId="sessions-review"
                  highlighted={highlightedSection === 'sessions-review'}
                  title={t('sectionReviewInspection')}
                >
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

                  <div>
                    <div className="mb-1 text-xs font-semibold">{t('settingReasoningFlowPos')}</div>
                    <p className="mb-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingReasoningFlowPosDesc')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {(
                        [
                          { id: 'fullscreen', title: t('reasoningFlowPosFullscreen') },
                          { id: 'side', title: t('reasoningFlowPosSide') },
                          { id: 'bottom', title: t('reasoningFlowPosBottom') },
                          { id: 'floating', title: t('reasoningFlowPosFloating') },
                        ] as { id: ReasoningFlowPosition; title: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.reasoningFlowPosition ?? 'fullscreen') === opt.id}
                          title={opt.title}
                          desc=""
                          onClick={() =>
                            void updateSettings({ reasoningFlowPosition: opt.id })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <ToggleRow
                    label={t('settingReasoningFlowToolbarBtn')}
                    description={t('settingReasoningFlowToolbarBtnDesc')}
                    checked={settings.reasoningFlowToolbarButton ?? true}
                    onChange={(val) =>
                      void updateSettings({ reasoningFlowToolbarButton: val })
                    }
                  />
                </SectionCard>

                <SectionCard
                  sectionId="sessions-presence"
                  highlighted={highlightedSection === 'sessions-presence'}
                  title={t('settingsGroupAgentPresence')}
                  accentTitle
                >
                  <ToggleRow
                    label={t('settingAgentPresence')}
                    description={t('settingAgentPresenceDesc')}
                    checked={settings.agentPresence?.enabled ?? false}
                    onChange={(val) =>
                      void updateSettings({
                        agentPresence: {
                          ...(settings.agentPresence ?? DEFAULT_SETTINGS.agentPresence),
                          enabled: val,
                        },
                      })
                    }
                  />

                  <div>
                    <div className="mb-1 text-xs font-semibold">{t('settingAgentPresenceStyle')}</div>
                    <p className="mb-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingAgentPresenceStyleDesc')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'robot-swarm',
                            title: t('agentPresenceStyleRobotSwarm'),
                            desc: t('agentPresenceStyleRobotSwarmDesc'),
                          },
                          {
                            id: 'agent-companion',
                            title: t('agentPresenceStyleCompanion'),
                            desc: t('agentPresenceStyleCompanionDesc'),
                          },
                        ] as { id: AgentPresenceStyle; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={
                            (settings.agentPresence?.style ?? 'robot-swarm') === opt.id
                          }
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              agentPresence: {
                                ...(settings.agentPresence ?? DEFAULT_SETTINGS.agentPresence),
                                style: opt.id,
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* 4. APPEARANCE & HACKER */}
            {activeTab === 'appearance' && (
              <>
                <SectionCard
                  sectionId="appearance-theme"
                  highlighted={highlightedSection === 'appearance-theme'}
                  title={t('settingTheme')}
                >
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

                <SectionCard
                  sectionId="appearance-typography"
                  highlighted={highlightedSection === 'appearance-typography'}
                  title={t('sectionTypography')}
                >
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
              </>
            )}

            {/* 4b. DEDICATED HACKER MODE TAB */}
            {activeTab === 'hacker' && (
              <>
                <SectionCard
                  sectionId="appearance-hacker"
                  highlighted={highlightedSection === 'appearance-hacker'}
                  title={t('settingHackerSection')}
                  accentTitle
                >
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

                  {/* Hacker Layout Mode: Orbital Swarm vs Cinema Stream */}
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="mb-1 text-xs font-semibold">{t('hackerLayoutLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          { id: 'orbital', title: t('hackerLayoutOrbital'), desc: t('settingOrbitalOverflowDesc') },
                          { id: 'cinema-stream', title: t('hackerLayoutCinema'), desc: t('settingCinemaFlowDesc') },
                        ] as { id: HackerLayoutMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.layoutMode ?? 'orbital') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, layoutMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  {/* Cinema Stream Style, Theme Sync, Scroll Speed & Framing */}
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="mb-1 text-xs font-semibold">{t('settingCinemaFlowLabel')}</div>
                    <p className="mb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingCinemaFlowDesc')}
                    </p>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(
                        [
                          { id: 'world-grid', title: t('cinemaStyleWorldGrid'), desc: '' },
                          { id: 'path-flood', title: t('cinemaStylePathFlood'), desc: '' },
                          { id: 'multi-wall', title: t('cinemaStyleMultiWall'), desc: '' },
                          { id: 'vuln-matrix', title: t('cinemaStyleVulnMatrix'), desc: '' },
                        ] as { id: CinemaViewStyle; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.cinemaViewStyle ?? 'world-grid') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, cinemaViewStyle: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>

                    <div className="mt-2">
                      <ToggleRow
                        label={t('cinemaSyncThemeLabel')}
                        description={t('cinemaSyncThemeDesc')}
                        checked={settings.hackerMode.cinemaSyncTheme ?? true}
                        onChange={(checked) =>
                          void updateSettings({
                            hackerMode: { ...settings.hackerMode, cinemaSyncTheme: checked },
                          })
                        }
                      />
                    </div>

                    <div
                      className="mt-2 rounded-xl border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                        <span>{t('cinemaScrollSpeedLabel')}</span>
                        <span
                          className="font-mono tabular-nums"
                          style={{ color: 'var(--accent)' }}
                        >
                          {Math.max(0.2, Math.min(8, settings.hackerMode.cinemaScrollSpeed ?? 1)).toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={8}
                        step={0.2}
                        value={Math.max(0.2, Math.min(8, settings.hackerMode.cinemaScrollSpeed ?? 1))}
                        aria-label={t('cinemaScrollSpeedLabel')}
                        onChange={(e) => {
                          const nextSpeed = Number(e.target.value);
                          if (!Number.isFinite(nextSpeed)) return;
                          void updateSettings({
                            hackerMode: {
                              ...settings.hackerMode,
                              cinemaScrollSpeed: Math.max(0.2, Math.min(8, Number(nextSpeed.toFixed(1)))),
                            },
                          });
                        }}
                        className="h-1.5 w-full cursor-pointer"
                        style={{ accentColor: 'var(--accent)' }}
                      />
                    </div>

                    <div
                      className="mt-2 rounded-xl border px-3 py-2"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
                        <span>{t('cinemaAgentSpeedLabel')}</span>
                        <span
                          className="font-mono tabular-nums"
                          style={{ color: 'var(--accent)' }}
                        >
                          {Math.max(0.2, Math.min(4, settings.hackerMode.cinemaAgentSpeed ?? 1)).toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={4}
                        step={0.2}
                        value={Math.max(0.2, Math.min(4, settings.hackerMode.cinemaAgentSpeed ?? 1))}
                        aria-label={t('cinemaAgentSpeedLabel')}
                        onChange={(e) => {
                          const nextSpeed = Number(e.target.value);
                          if (!Number.isFinite(nextSpeed)) return;
                          void updateSettings({
                            hackerMode: {
                              ...settings.hackerMode,
                              cinemaAgentSpeed: Math.max(0.2, Math.min(4, Number(nextSpeed.toFixed(1)))),
                            },
                          });
                        }}
                        className="h-1.5 w-full cursor-pointer"
                        style={{ accentColor: 'var(--accent)' }}
                      />
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <div className="mb-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          {t('cinemaPathFloodTiltLabel')}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            active={(settings.hackerMode.pathFloodTilt ?? true) === true}
                            title={t('cinemaPathFloodTiltTilted')}
                            desc=""
                            onClick={() =>
                              void updateSettings({
                                hackerMode: { ...settings.hackerMode, pathFloodTilt: true },
                              })
                            }
                          />
                          <OptionButton
                            active={(settings.hackerMode.pathFloodTilt ?? true) === false}
                            title={t('cinemaPathFloodTiltFlat')}
                            desc=""
                            onClick={() =>
                              void updateSettings({
                                hackerMode: { ...settings.hackerMode, pathFloodTilt: false },
                              })
                            }
                          />
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          {t('cinemaMultiWallViewLabel')}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <OptionButton
                            active={(settings.hackerMode.multiWallPerspective ?? true) === true}
                            title={t('cinemaMultiWall3d')}
                            desc=""
                            onClick={() =>
                              void updateSettings({
                                hackerMode: { ...settings.hackerMode, multiWallPerspective: true },
                              })
                            }
                          />
                          <OptionButton
                            active={(settings.hackerMode.multiWallPerspective ?? true) === false}
                            title={t('cinemaMultiWallFlat')}
                            desc=""
                            onClick={() =>
                              void updateSettings({
                                hackerMode: { ...settings.hackerMode, multiWallPerspective: false },
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          { id: 'columns', title: t('cinemaFlowColumns'), desc: t('cinemaFlowColumnsDesc') },
                          { id: 'horizontal-wall', title: t('cinemaFlowHorizontal'), desc: t('cinemaFlowHorizontalDesc') },
                        ] as { id: CinemaFlowMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.cinemaFlowMode ?? 'columns') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, cinemaFlowMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>

                    <div className="mt-2">
                      <div className="mb-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                        {t('cinemaActiveModeLabel')}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(
                          [
                            {
                              id: 'pin-top',
                              title: t('cinemaActiveModePinTop'),
                              desc: t('cinemaActiveModePinTopDesc'),
                            },
                            {
                              id: 'cycle-priority',
                              title: t('cinemaActiveModeCycle'),
                              desc: t('cinemaActiveModeCycleDesc'),
                            },
                          ] as { id: CinemaActiveMode; title: string; desc: string }[]
                        ).map((opt) => (
                          <OptionButton
                            key={opt.id}
                            active={(settings.hackerMode.cinemaActiveMode ?? 'pin-top') === opt.id}
                            title={opt.title}
                            desc={opt.desc}
                            onClick={() =>
                              void updateSettings({
                                hackerMode: { ...settings.hackerMode, cinemaActiveMode: opt.id },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="mb-1 text-xs font-semibold">{t('settingHackerIntensity')}</div>
                    <p className="mb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingHackerIntensityDesc')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          { id: 'light', title: t('hackerIntensityLight'), desc: t('hackerIntensityLightDesc') },
                          { id: 'medium', title: t('hackerIntensityMedium'), desc: t('hackerIntensityMediumDesc') },
                          { id: 'cinema', title: t('hackerIntensityCinema'), desc: t('hackerIntensityCinemaDesc') },
                        ] as { id: HackerIntensity; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.intensity ?? 'medium') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, intensity: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="mb-1 text-xs font-semibold">{t('settingHackerRainMode')}</div>
                    <p className="mb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingHackerRainModeDesc')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          { id: 'side-panel', title: t('hackerRainModeSidePanel'), desc: t('hackerRainModeSidePanelDesc') },
                          { id: 'background', title: t('hackerRainModeBackground'), desc: t('hackerRainModeBackgroundDesc') },
                        ] as { id: HackerRainMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.rainMode ?? 'side-panel') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, rainMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                    <div className="mb-1 text-xs font-semibold">{t('settingOrbitalOverflow')}</div>
                    <p className="mb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('settingOrbitalOverflowDesc')}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          { id: 'replace-oldest', title: t('orbitalOverflowReplaceOldest'), desc: t('orbitalOverflowReplaceOldestDesc') },
                          { id: 'zoom-canvas', title: t('orbitalOverflowZoomCanvas'), desc: t('orbitalOverflowZoomCanvasDesc') },
                        ] as { id: OrbitalOverflowMode; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.hackerMode.orbitalOverflowMode ?? 'replace-oldest') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              hackerMode: { ...settings.hackerMode, orbitalOverflowMode: opt.id },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* 5. TYPING & TERMINAL GRID */}
            {activeTab === 'typing' && (
              <>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <SectionCard
                    sectionId="typing-speed"
                    highlighted={highlightedSection === 'typing-speed'}
                    title={t('settingsGroupSpeedStrategy')}
                    accentTitle
                  >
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
                      <div className="grid grid-cols-1 gap-2">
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
                  </SectionCard>

                  <SectionCard
                    sectionId="typing-parallel"
                    highlighted={highlightedSection === 'typing-parallel'}
                    title={t('settingsGroupParallelActivity')}
                  >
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

                    <div className="border-t pt-3 space-y-2.5" style={{ borderColor: 'var(--border)' }}>
                      <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        {t('sectionTabsTiming')}
                      </div>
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
                </div>

                <SectionCard
                  sectionId="typing-style"
                  highlighted={highlightedSection === 'typing-style'}
                  title={t('settingsGroupFileEditStyle')}
                >
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                  </div>
                </SectionCard>

                <SectionCard
                  sectionId="typing-grid"
                  highlighted={highlightedSection === 'typing-grid'}
                  title={t('settingTerminalGridSection')}
                  accentTitle
                >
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

                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('gridAnimBudgetLabel')}</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          {
                            id: 'smooth-6',
                            title: t('gridAnimBudgetSmooth'),
                            desc: t('gridAnimBudgetSmoothDesc'),
                          },
                          {
                            id: 'unlimited',
                            title: t('gridAnimBudgetUnlimited'),
                            desc: t('gridAnimBudgetUnlimitedDesc'),
                          },
                        ] as { id: GridAnimationBudget; title: string; desc: string }[]
                      ).map((opt) => (
                        <OptionButton
                          key={opt.id}
                          active={(settings.terminalGrid.animationBudget ?? 'smooth-6') === opt.id}
                          title={opt.title}
                          desc={opt.desc}
                          onClick={() =>
                            void updateSettings({
                              terminalGrid: {
                                ...settings.terminalGrid,
                                animationBudget: opt.id,
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                </SectionCard>
              </>
            )}

            {/* 6. STUDIO & AUDIO */}
            {activeTab === 'studio' && (
              <>
                <SectionCard
                  sectionId="studio-main"
                  highlighted={highlightedSection === 'studio-main'}
                  title={t('tabStudio')}
                  accentTitle
                >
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
                  sectionId="guard-main"
                  highlighted={highlightedSection === 'guard-main'}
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
                    label={t('cgAutoScanOnOpenLabel')}
                    description={t('cgAutoScanOnOpenDesc')}
                    checked={settings.codeGuard?.autoScanOnOpen ?? true}
                    onChange={(autoScanOnOpen) =>
                      void updateSettings({
                        codeGuard: { ...settings.codeGuard, autoScanOnOpen },
                      })
                    }
                  />

                  <ToggleRow
                    label={t('cgRespectGitignoreLabel')}
                    description={t('cgRespectGitignoreDesc')}
                    checked={settings.codeGuard?.respectGitignore ?? true}
                    onChange={(respectGitignore) =>
                      void updateSettings({
                        codeGuard: { ...settings.codeGuard, respectGitignore },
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

                <SectionCard
                  sectionId="guard-thresholds"
                  highlighted={highlightedSection === 'guard-thresholds'}
                  title={t('cgSectionThresholds')}
                >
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
                      {
                        key: 'maxDuplicateLines' as const,
                        label: t('cgMaxDuplicateLines'),
                        val: settings.codeGuard?.maxDuplicateLines ?? 25,
                        min: 10,
                        max: 200,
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

                <SectionCard
                  sectionId="guard-rules"
                  highlighted={highlightedSection === 'guard-rules'}
                  title={t('cgSectionRules')}
                >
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
