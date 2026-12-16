import { useState } from 'react';
import {
  Clapperboard,
  Cpu,
  Palette,
  Sliders,
  Volume2,
  X,
} from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type {
  AnimationSpeed,
  AspectRatioPreset,
  ConnectionMode,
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
  ParallelMode,
  SessionGroupBy,
  SessionListFilter,
  SessionSwitchBehavior,
  SpeedStrategy,
  ThemeId,
  TimelineDetailView,
} from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { THEME_LIST } from '../../styles/themes';
import { playKeyClick, playTaskComplete } from '../../lib/soundEngine';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';

type SettingsTab = 'general' | 'appearance' | 'behavior' | 'studio' | 'audio';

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
        backgroundColor: 'var(--bg-elevated)',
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

  if (!settingsOpen) {
    return null;
  }

  const tabs: { id: SettingsTab; label: string; icon: typeof Sliders }[] = [
    { id: 'general', label: t('tabGeneral'), icon: Cpu },
    { id: 'appearance', label: t('tabAppearance'), icon: Palette },
    { id: 'behavior', label: t('tabBehavior'), icon: Sliders },
    { id: 'studio', label: t('tabStudio'), icon: Clapperboard },
    { id: 'audio', label: t('tabAudio'), icon: Volume2 },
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
  const manualAgents: AgentKind[] = ['antigravity', 'codex', 'claude-code', 'universal-fs'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="flex h-[600px] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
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
          {/* Left Tabs */}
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
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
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
            {activeTab === 'general' && (
              <>
                <div
                  className="rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="text-sm font-semibold">{t('settingLanguage')}</div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingLanguageDesc')}
                  </div>
                  <div className="mt-3 flex gap-2">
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
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingConnectionMode')}
                  </div>
                  <div className="space-y-2">
                    {connectionOptions.map((opt) => {
                      const active = settings.connectionMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ connectionMode: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="text-sm font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {settings.connectionMode === 'manual' && (
                  <div
                    className="rounded-xl border p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="mb-2 text-sm font-semibold">{t('settingManualAgent')}</div>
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

                {/* Live Agent Listeners & Claude Code 1-Click Hooks */}
                <div
                  className="space-y-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                      {t('liveAdaptersTitle')}
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {t('localApiLabel')}:{' '}
                      {adapterStatus.localServerPort
                        ? `127.0.0.1:${adapterStatus.localServerPort}`
                        : 'OFF'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { agent: 'antigravity', state: adapterStatus.antigravity },
                        { agent: 'claude-code', state: adapterStatus.claudeCode },
                        { agent: 'codex', state: adapterStatus.codex },
                        { agent: 'universal-fs', state: adapterStatus.universalFs },
                      ] as { agent: AgentKind; state: string }[]
                    ).map((item) => {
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
                </div>

                {/* Embedded Agent Dock (Side Panel) */}
                <div
                  className="space-y-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    {t('settingAgentDockSection')}
                  </div>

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

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t('settingAgentDockSide')}
                    </span>
                    <div className="flex gap-2">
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
                          className="rounded-lg border px-3 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor:
                              settings.agentDock.side === pos.id
                                ? 'var(--accent)'
                                : 'var(--bg-surface)',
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

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                      {t('settingAgentDockRatio')}
                    </span>
                    <div className="flex gap-1.5">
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
                          className="rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold"
                          style={{
                            backgroundColor:
                              settings.agentDock.splitRatio === pct
                                ? 'var(--accent)'
                                : 'var(--bg-surface)',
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

                {/* Build Artifact & Universal FS Filter Mode */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingFsFilterMode')}
                  </div>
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
                    ).map((opt) => {
                      const active = settings.fsFilterMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ fsFilterMode: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Multi-Agent Session Switcher Settings */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingSessionSwitchBehavior')}
                  </div>
                  <div className="space-y-2">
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
                    ).map((opt) => {
                      const active = settings.sessionSwitchBehavior === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ sessionSwitchBehavior: opt.id })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingSessionFilter')}
                  </div>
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
                    ).map((opt) => {
                      const active = settings.sessionListFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ sessionListFilter: opt.id })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingSessionGroupBy')}
                  </div>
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
                    ).map((opt) => {
                      const active = settings.sessionGroupBy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ sessionGroupBy: opt.id })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Project Folder Open Session Behavior */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingFolderOpenSession')}
                  </div>
                  <div className="space-y-2">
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
                    ).map((opt) => {
                      const active = settings.folderOpenSessionBehavior === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ folderOpenSessionBehavior: opt.id })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Project Sessions Menu Mode (Sessions + Turns vs Sessions Only) */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingSessionPickerTurns')}
                  </div>
                  <div className="space-y-2">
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
                    ].map((opt) => {
                      const active = settings.sessionPickerShowTurns === opt.val;
                      return (
                        <button
                          key={String(opt.val)}
                          type="button"
                          onClick={() =>
                            void updateSettings({ sessionPickerShowTurns: opt.val })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* CLI AI Chat Panel Position */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingCliChatPosition')}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'right', title: t('cliChatPosRightLabel') },
                        { id: 'left', title: t('cliChatPosLeftLabel') },
                        { id: 'bottom', title: t('cliChatPosBottomLabel') },
                      ] as const
                    ).map((opt) => {
                      const active = settings.cliChatPosition === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ cliChatPosition: opt.id })
                          }
                          className="rounded-xl border p-2.5 text-start text-xs font-semibold transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                            color: active ? 'var(--accent)' : 'var(--text-primary)',
                          }}
                        >
                          {opt.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Event Timeline Click Behavior */}
                <div>
                  <div
                    className="mb-2 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t('settingTimelineDetailView')}
                  </div>
                  <div className="space-y-2">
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
                    ).map((opt) => {
                      const active = settings.timelineDetailView === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            void updateSettings({ timelineDetailView: opt.id })
                          }
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div
                            className="text-sm font-semibold"
                            style={{
                              color: active ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {opt.title}
                          </div>
                          <div
                            className="mt-0.5 text-xs"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Code X-Ray Hover Mode (Optional — Click-only by default) */}
                <div
                  className="flex items-center justify-between rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="pe-4">
                    <div className="text-sm font-semibold">{t('settingXrayHover')}</div>
                    <div
                      className="mt-0.5 text-xs"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t('settingXrayHoverDesc')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        xrayHoverEnabled: !settings.xrayHoverEnabled,
                      })
                    }
                    className="h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors"
                    style={{
                      backgroundColor: settings.xrayHoverEnabled
                        ? 'var(--accent)'
                        : 'var(--bg-app)',
                    }}
                    aria-label={t('settingXrayHover')}
                  >
                    <div
                      className={`h-5 w-5 rounded-full bg-white transition-transform ${
                        settings.xrayHoverEnabled
                          ? 'ltr:translate-x-5 rtl:-translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            {activeTab === 'appearance' && (
              <>
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingTheme')}
                  </div>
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
                          <div className="flex items-center gap-2 min-w-0">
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
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                    {t('settingHackerSection')}
                  </div>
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

                <div
                  className="rounded-xl border p-3.5 space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('settingFontFamily')}</div>
                    <div className="flex flex-wrap gap-2">
                      {fonts.map((font) => (
                        <button
                          key={font}
                          type="button"
                          onClick={() => void updateSettings({ fontFamily: font })}
                          className="rounded-lg border px-3 py-1 text-xs font-mono"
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

                  <div className="flex items-center justify-between gap-4">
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
                </div>

                <ToggleRow
                  label={t('settingLigatures')}
                  checked={settings.fontLigatures}
                  onChange={(val) => void updateSettings({ fontLigatures: val })}
                />
              </>
            )}

            {activeTab === 'behavior' && (
              <>
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingFileOpenAnim')}
                  </div>
                  <div className="space-y-2">
                    {fileOpenOptions.map((opt) => {
                      const active = settings.fileOpenAnimation === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ fileOpenAnimation: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="text-sm font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingEditReplaceStyle')}
                  </div>
                  <div className="space-y-2">
                    {editReplaceOptions.map((opt) => {
                      const active = settings.editReplaceStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ editReplaceStyle: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="text-sm font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingSpeedStrategy')}
                  </div>
                  <div className="space-y-2">
                    {speedStrategyOptions.map((opt) => {
                      const active = settings.speedStrategy === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ speedStrategy: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="text-sm font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingParallelMode')}
                  </div>
                  <div className="space-y-2">
                    {parallelOptions.map((opt) => {
                      const active = settings.parallelMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void updateSettings({ parallelMode: opt.id })}
                          className="w-full rounded-xl border p-3 text-start transition-colors"
                          style={{
                            backgroundColor: active
                              ? 'var(--bg-elevated)'
                              : 'var(--bg-app)',
                            borderColor: active ? 'var(--accent)' : 'var(--border)',
                          }}
                        >
                          <div className="text-sm font-semibold" style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}>
                            {opt.title}
                          </div>
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Terminal Grid (Multi-Pane Wall) Settings */}
                <div
                  className="space-y-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    className="text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--accent)' }}
                  >
                    {t('settingTerminalGridSection')}
                  </div>

                  {/* Overflow Mode */}
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('gridOverflowLabel')}</div>
                    <div className="space-y-2">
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
                      ).map((opt) => {
                        const active = settings.terminalGrid.overflowMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  overflowMode: opt.id,
                                },
                              })
                            }
                            className="w-full rounded-xl border p-2.5 text-start transition-colors"
                            style={{
                              backgroundColor: active
                                ? 'var(--bg-elevated)'
                                : 'var(--bg-surface)',
                              borderColor: active ? 'var(--accent)' : 'var(--border)',
                            }}
                          >
                            <div
                              className="text-xs font-semibold"
                              style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                            >
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Columns per Row */}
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

                  {/* Max Panes */}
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
                              className="rounded-lg border px-3 py-1 text-xs font-semibold"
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

                  {/* Pane Style */}
                  <div>
                    <div className="mb-1.5 text-xs font-semibold">{t('gridPaneStyleLabel')}</div>
                    <div className="space-y-2">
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
                      ).map((opt) => {
                        const active = settings.terminalGrid.paneStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  paneStyle: opt.id,
                                },
                              })
                            }
                            className="w-full rounded-xl border p-2.5 text-start transition-colors"
                            style={{
                              backgroundColor: active
                                ? 'var(--bg-elevated)'
                                : 'var(--bg-surface)',
                              borderColor: active ? 'var(--accent)' : 'var(--border)',
                            }}
                          >
                            <div
                              className="text-xs font-semibold"
                              style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                            >
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Include Shell Tile */}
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

                  {/* Typing Concurrency */}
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
                      ).map((opt) => {
                        const active = settings.terminalGrid.typingConcurrency === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  typingConcurrency: opt.id,
                                },
                              })
                            }
                            className="w-full rounded-xl border p-2.5 text-start transition-colors"
                            style={{
                              backgroundColor: active
                                ? 'var(--bg-elevated)'
                                : 'var(--bg-surface)',
                              borderColor: active ? 'var(--accent)' : 'var(--border)',
                            }}
                          >
                            <div
                              className="text-xs font-semibold"
                              style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                            >
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Pane Focus Tracking */}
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
                      ).map((opt) => {
                        const active = settings.terminalGrid.activePaneFocus === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              void updateSettings({
                                terminalGrid: {
                                  ...settings.terminalGrid,
                                  activePaneFocus: opt.id,
                                },
                              })
                            }
                            className="w-full rounded-xl border p-2.5 text-start transition-colors"
                            style={{
                              backgroundColor: active
                                ? 'var(--bg-elevated)'
                                : 'var(--bg-surface)',
                              borderColor: active ? 'var(--accent)' : 'var(--border)',
                            }}
                          >
                            <div
                              className="text-xs font-semibold"
                              style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                            >
                              {opt.title}
                            </div>
                            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div
                  className="rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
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

                <div
                  className="rounded-xl border p-3.5 space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-4">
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
                      className="w-40 accent-[var(--accent)]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4">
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
                      className="w-40 accent-[var(--accent)]"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    {t('settingPanels')}
                  </div>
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
              </>
            )}

            {activeTab === 'studio' && (
              <>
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
                <div
                  className="rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="mb-2 text-sm font-semibold">{t('settingAspectRatio')}</div>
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

                {/* Code X-Ray Hover Mode (Optional — Click-only by default) */}
                <div
                  className="flex items-center justify-between rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="pe-4">
                    <div className="text-sm font-semibold">{t('settingXrayHover')}</div>
                    <div
                      className="mt-0.5 text-xs"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t('settingXrayHoverDesc')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({
                        xrayHoverEnabled: !settings.xrayHoverEnabled,
                      })
                    }
                    className="h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors"
                    style={{
                      backgroundColor: settings.xrayHoverEnabled
                        ? 'var(--accent)'
                        : 'var(--bg-app)',
                    }}
                    aria-label={t('settingXrayHover')}
                  >
                    <div
                      className={`h-5 w-5 rounded-full bg-white transition-transform ${
                        settings.xrayHoverEnabled
                          ? 'ltr:translate-x-5 rtl:-translate-x-5'
                          : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            {activeTab === 'audio' && (
              <>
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
                  className="rounded-xl border p-3.5 flex items-center justify-between gap-4"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <span className="text-sm font-semibold">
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
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }}
                  >
                    {t('testSound')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
