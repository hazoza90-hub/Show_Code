import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  EyeOff,
  FileCode2,
  FilePlus2,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardSeverity,
  DeepCheckToolId,
} from '../../../../shared/types/ipc';
import type {
  CodeGuardIgnoredEntry,
  CodeGuardPromptLanguage,
} from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { buildCodeGuardFixPrompt } from '../../lib/codeGuardPrompt';
import { normalizePathForMatch } from '../../lib/fileLabels';
import { maskPath } from '../../lib/privacyMask';

export function CodeGuardView() {
  const { t, language } = useTranslation();
  const isArUi = language === 'ar';
  const settings = useAppStore((s) => s.settings);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const codeGuardReport = useAppStore((s) => s.codeGuardReport);
  const codeGuardLoading = useAppStore((s) => s.codeGuardLoading);
  const codeGuardFocusFile = useAppStore((s) => s.codeGuardFocusFile);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const tabs = useAppStore((s) => s.tabs);
  const closeCodeGuard = useAppStore((s) => s.closeCodeGuard);
  const refreshCodeGuardReport = useAppStore((s) => s.refreshCodeGuardReport);
  const deepCheckReport = useAppStore((s) => s.deepCheckReport);
  const deepCheckRunning = useAppStore((s) => s.deepCheckRunning);
  const deepCheckInstalling = useAppStore((s) => s.deepCheckInstalling);
  const deepCheckInstallLogs = useAppStore((s) => s.deepCheckInstallLogs);
  const deepCheckInstallOutcome = useAppStore((s) => s.deepCheckInstallOutcome);
  const runDeepCodeGuard = useAppStore((s) => s.runDeepCodeGuard);
  const installDeepCodeGuardTool = useAppStore((s) => s.installDeepCodeGuardTool);
  const cancelDeepCodeGuardInstall = useAppStore((s) => s.cancelDeepCodeGuardInstall);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const [scopeFilter, setScopeFilter] = useState<'all' | 'session'>('all');
  const [showIgnoredPanel, setShowIgnoredPanel] = useState(false);
  const [confirmInstallToolId, setConfirmInstallToolId] = useState<DeepCheckToolId | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CodeGuardCategory | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<CodeGuardSeverity | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusFileOnly, setFocusFileOnly] = useState<string | null>(codeGuardFocusFile);
  const [promptLang, setPromptLang] = useState<CodeGuardPromptLanguage>(
    settings.codeGuard?.promptLanguage ?? 'en'
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rulesFileMsg, setRulesFileMsg] = useState<string | null>(null);

  useEffect(() => {
    setFocusFileOnly(codeGuardFocusFile);
  }, [codeGuardFocusFile]);

  const privacy = settings.studio.privacyMasking;
  const allIssues = useMemo(() => {
    const deep = deepCheckReport?.issues ?? [];
    const staticItems = codeGuardReport?.issues ?? [];
    const sevRank: Record<CodeGuardSeverity, number> = { error: 0, warning: 1, info: 2 };
    return [...deep, ...staticItems].sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
  }, [deepCheckReport?.issues, codeGuardReport?.issues]);
  const ignoredIssues = codeGuardReport?.ignoredIssues ?? [];

  const sessionTouchedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const fp of Object.keys(fileChanges)) {
      set.add(normalizePathForMatch(fp));
    }
    for (const tb of tabs) {
      if (tb.mode === 'edit') {
        set.add(normalizePathForMatch(tb.filePath));
      }
    }
    return set;
  }, [fileChanges, tabs]);

  const sessionIssues = useMemo(() => {
    if (sessionTouchedPaths.size === 0) return [];
    return allIssues.filter((iss) => sessionTouchedPaths.has(normalizePathForMatch(iss.filePath)));
  }, [allIssues, sessionTouchedPaths]);

  const scopedIssues = scopeFilter === 'session' ? sessionIssues : allIssues;

  const scopedCounts = useMemo(() => {
    const out = {
      error: 0,
      warning: 0,
      info: 0,
      security: 0,
      reliability: 0,
      architecture: 0,
      hygiene: 0,
    };
    for (const iss of scopedIssues) {
      out[iss.severity] += 1;
      out[iss.category] += 1;
    }
    return out;
  }, [scopedIssues]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const normFocus = focusFileOnly ? normalizePathForMatch(focusFileOnly) : null;
    return scopedIssues.filter((iss) => {
      if (normFocus && normalizePathForMatch(iss.filePath) !== normFocus) return false;
      if (categoryFilter !== 'all' && iss.category !== categoryFilter) return false;
      if (severityFilter !== 'all' && iss.severity !== severityFilter) return false;
      if (q) {
        const hay =
          `${iss.relativePath} ${iss.ruleId} ${iss.titleEn} ${iss.titleAr} ${iss.detailEn} ${iss.detailAr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedIssues, focusFileOnly, categoryFilter, severityFilter, searchQuery]);

  const handleIgnoreIssue = async (iss: CodeGuardIssue) => {
    if (!workspacePath || !window.showcode?.ignoreCodeGuardIssue) return;
    const res = await window.showcode.ignoreCodeGuardIssue(
      workspacePath,
      iss.ruleId,
      iss.relativePath
    );
    setRulesFileMsg(res.message);
    if (res.ok) {
      await refreshCodeGuardReport();
    }
    setTimeout(() => setRulesFileMsg(null), 2600);
  };

  const handleUnignoreIssue = async (entry: CodeGuardIgnoredEntry) => {
    if (!workspacePath || !window.showcode?.unignoreCodeGuardIssue) return;
    const res = await window.showcode.unignoreCodeGuardIssue(
      workspacePath,
      entry.ruleId,
      entry.relativePath
    );
    setRulesFileMsg(res.message);
    if (res.ok) {
      await refreshCodeGuardReport();
    }
    setTimeout(() => setRulesFileMsg(null), 2600);
  };

  const copyIssuesPrompt = async (items: CodeGuardIssue[], badgeKey: string) => {
    if (items.length === 0) return;
    const text = buildCodeGuardFixPrompt(
      items,
      codeGuardReport?.workspaceName ?? 'Project',
      promptLang
    );
    await navigator.clipboard?.writeText(text);
    setCopiedId(badgeKey);
    setTimeout(() => setCopiedId((prev) => (prev === badgeKey ? null : prev)), 1800);
  };

  const handleInitProjectRules = async () => {
    if (!workspacePath || !window.showcode) return;
    const res = await window.showcode.initProjectRulesFile(workspacePath);
    setRulesFileMsg(res.message);
    if (res.ok) {
      await refreshCodeGuardReport();
    }
    setTimeout(() => setRulesFileMsg(null), 3200);
  };

  const handleJumpToIssue = async (iss: CodeGuardIssue) => {
    if (iss.filePath === workspacePath || iss.relativePath === '.') return;
    closeCodeGuard();
    await jumpToFileLine(iss.filePath, iss.line);
  };

  const score = codeGuardReport?.healthScore ?? 100;
  const scoreColor =
    score >= 85
      ? 'var(--edit-add)'
      : score >= 60
        ? '#f59e0b'
        : 'var(--edit-remove)';

  const severityStyles = (sev: CodeGuardSeverity) => {
    if (sev === 'error') {
      return {
        color: 'var(--edit-remove)',
        bg: 'rgba(239, 68, 68, 0.14)',
        border: 'rgba(239, 68, 68, 0.35)',
        Icon: ShieldAlert,
      };
    }
    if (sev === 'warning') {
      return {
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.14)',
        border: 'rgba(245, 158, 11, 0.35)',
        Icon: AlertTriangle,
      };
    }
    return {
      color: 'var(--read-glow)',
      bg: 'rgba(6, 182, 212, 0.12)',
      border: 'rgba(6, 182, 212, 0.3)',
      Icon: Info,
    };
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-editor)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Top Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="text-sm font-bold">{t('codeGuardTitle')}</span>
          {codeGuardReport && (
            <span
              className="rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold"
              style={{
                borderColor: scoreColor,
                color: scoreColor,
                backgroundColor: 'var(--bg-app)',
              }}
            >
              {t('codeGuardScore')}: {score}/100
            </span>
          )}
          {codeGuardReport?.hasProjectRulesFile && (
            <span
              className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
            >
              .showcode-rules.json
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Prompt language quick toggle (EN defaults for accurate agent instructions, AR optional) */}
          <div
            dir="ltr"
            className="flex items-center overflow-hidden rounded-md border text-[10px] font-semibold"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-app)' }}
            title={t('codeGuardPromptLangLabel')}
          >
            {(['en', 'ar'] as CodeGuardPromptLanguage[]).map((pl) => (
              <button
                key={pl}
                type="button"
                onClick={() => setPromptLang(pl)}
                className="px-2 py-1 uppercase transition-colors"
                style={{
                  backgroundColor: promptLang === pl ? 'var(--accent)' : 'transparent',
                  color: promptLang === pl ? '#ffffff' : 'var(--text-secondary)',
                }}
              >
                {pl}
              </button>
            ))}
          </div>

          {filteredIssues.length > 0 && (
            <button
              type="button"
              onClick={() => void copyIssuesPrompt(filteredIssues, '__all__')}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                borderColor: 'var(--accent)',
              }}
            >
              {copiedId === '__all__' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copiedId === '__all__'
                  ? t('codeGuardCopiedBtn')
                  : `${t('codeGuardCopyAllPromptBtn')} (${Math.min(50, filteredIssues.length)})`}
              </span>
            </button>
          )}

          {workspacePath && !codeGuardReport?.hasProjectRulesFile && (
            <button
              type="button"
              onClick={() => void handleInitProjectRules()}
              className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
              title={t('codeGuardCreateRulesTooltip')}
            >
              <FilePlus2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span className="hidden md:inline">{t('codeGuardCreateRulesBtn')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('settingsTooltip')}
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={deepCheckRunning || !workspacePath}
            onClick={() => void runDeepCodeGuard()}
            className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              backgroundColor: 'rgba(168, 85, 247, 0.14)',
              borderColor: 'rgba(168, 85, 247, 0.45)',
              color: '#c084fc',
            }}
            title={t('codeGuardDeepCheckTooltip')}
          >
            <Cpu className={`h-3.5 w-3.5 ${deepCheckRunning ? 'animate-spin' : ''}`} />
            <span>{deepCheckRunning ? t('codeGuardDeepRunning') : t('codeGuardDeepCheckBtn')}</span>
          </button>

          <button
            type="button"
            disabled={codeGuardLoading || !workspacePath}
            onClick={() => void refreshCodeGuardReport()}
            className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium hover:opacity-90 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${codeGuardLoading ? 'animate-spin' : ''}`} />
            <span>{t('codeGuardRescanBtn')}</span>
          </button>

          <button
            type="button"
            onClick={closeCodeGuard}
            className="rounded-md p-1 opacity-75 hover:opacity-100"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {rulesFileMsg && (
        <div
          className="border-b px-4 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--edit-add)',
          }}
        >
          {rulesFileMsg}
        </div>
      )}

      {/* Deep Language Tool Checks Status & Missing-Tool Installer */}
      {deepCheckReport && (
        <div
          className="space-y-2 border-b px-4 py-2 text-[11px]"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, #a855f7 8%)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 font-bold" style={{ color: '#c084fc' }}>
              <Cpu className="h-3.5 w-3.5" />
              <span>{t('codeGuardDeepToolsTitle')}</span>
            </span>
            {deepCheckReport.tools.length === 0 ? (
              <span style={{ color: 'var(--text-muted)' }}>{t('codeGuardDeepNoTools')}</span>
            ) : (
              deepCheckReport.tools.map((tool) => {
                const res = deepCheckReport.results.find((r) => r.toolId === tool.id);
                const status = !tool.installed ? 'missing' : res?.status ?? 'passed';
                const pillColor =
                  status === 'passed'
                    ? 'var(--edit-add)'
                    : status === 'issues'
                      ? '#f59e0b'
                      : status === 'missing'
                        ? '#c084fc'
                        : 'var(--edit-remove)';
                return (
                  <span
                    key={tool.id}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
                    style={{
                      borderColor: pillColor,
                      color: pillColor,
                      backgroundColor: 'var(--bg-app)',
                    }}
                    title={tool.version ? `${tool.version} · ${tool.checkCommandLabel}` : tool.checkCommandLabel}
                  >
                    {status === 'passed' && <CheckCircle2 className="h-2.5 w-2.5" />}
                    {status === 'issues' && <AlertTriangle className="h-2.5 w-2.5" />}
                    {status === 'missing' && <Download className="h-2.5 w-2.5" />}
                    {status === 'error' && <ShieldAlert className="h-2.5 w-2.5" />}
                    <span>{tool.name}</span>
                    <span className="opacity-80">
                      {status === 'passed'
                        ? t('codeGuardDeepPassed')
                        : status === 'issues'
                          ? `${res?.issueCount ?? 0} ${t('codeGuardDeepIssuesSuffix')}`
                          : status === 'missing'
                            ? t('codeGuardDeepMissing')
                            : t('codeGuardDeepError')}
                    </span>
                  </span>
                );
              })
            )}
          </div>

          {deepCheckReport.tools
            .filter((tool) => !tool.installed || deepCheckInstalling[tool.id] || deepCheckInstallOutcome[tool.id])
            .map((tool) => {
              const installing = Boolean(deepCheckInstalling[tool.id]);
              const logs = deepCheckInstallLogs[tool.id] ?? [];
              const outcome = deepCheckInstallOutcome[tool.id];
              const confirming = confirmInstallToolId === tool.id;
              return (
                <div
                  key={`inst_${tool.id}`}
                  className="rounded-lg border p-2.5 text-[11px]"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: outcome?.verified
                      ? 'var(--edit-add)'
                      : 'rgba(168, 85, 247, 0.4)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span style={{ color: 'var(--text-primary)' }}>{tool.name}</span>
                        <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          ({tool.reason})
                        </span>
                        {!outcome?.verified && !tool.installed && (
                          <span style={{ color: '#c084fc' }}>{t('codeGuardDeepMissingTitle')}</span>
                        )}
                        {outcome?.verified && (
                          <span style={{ color: 'var(--edit-add)' }}>
                            ✓ {t('codeGuardDeepVerified')} {outcome.version ? `(${outcome.version})` : ''}
                          </span>
                        )}
                        {outcome && !outcome.verified && !outcome.cancelled && (
                          <span style={{ color: 'var(--edit-remove)' }}>
                            {t('codeGuardDeepNotVerified')}
                          </span>
                        )}
                      </div>
                      {tool.installCommand && (
                        <code
                          dir="ltr"
                          className="block truncate rounded px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          $ {tool.installCommand}
                        </code>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {installing ? (
                        <button
                          type="button"
                          onClick={() => void cancelDeepCodeGuardInstall(tool.id)}
                          className="rounded border px-2 py-1 text-[10px] font-semibold"
                          style={{
                            borderColor: 'var(--edit-remove)',
                            color: 'var(--edit-remove)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          {t('codeGuardDeepCancelBtn')}
                        </button>
                      ) : outcome?.verified || tool.installed ? (
                        <button
                          type="button"
                          onClick={() => void runDeepCodeGuard([tool.id])}
                          className="flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold text-white"
                          style={{
                            backgroundColor: 'var(--edit-add)',
                            borderColor: 'var(--edit-add)',
                          }}
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>{t('codeGuardDeepRecheckBtn')}</span>
                        </button>
                      ) : tool.canAutoInstall && confirming ? (
                        <>
                          <span className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                            {t('codeGuardDeepConfirmTitle')}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmInstallToolId(null);
                              void installDeepCodeGuardTool(tool.id);
                            }}
                            className="rounded border px-2 py-1 text-[10px] font-semibold text-white"
                            style={{
                              backgroundColor: 'var(--accent)',
                              borderColor: 'var(--accent)',
                            }}
                          >
                            {t('codeGuardDeepInstallBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmInstallToolId(null)}
                            className="rounded border px-2 py-1 text-[10px]"
                            style={{
                              borderColor: 'var(--border)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {t('codeGuardDeepCancelBtn')}
                          </button>
                        </>
                      ) : (
                        <>
                          {tool.canAutoInstall && (
                            <button
                              type="button"
                              onClick={() => setConfirmInstallToolId(tool.id)}
                              className="flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold text-white"
                              style={{
                                backgroundColor: '#9333ea',
                                borderColor: '#9333ea',
                              }}
                            >
                              <Download className="h-3 w-3" />
                              <span>{t('codeGuardDeepInstallBtn')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void runDeepCodeGuard([tool.id])}
                            className="rounded border px-2 py-1 text-[10px] font-semibold"
                            style={{
                              borderColor: 'var(--border)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {t('codeGuardDeepRecheckBtn')}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void window.showcode?.openExternalUrl(tool.docsUrl)}
                        className="flex items-center gap-1 rounded border px-2 py-1 text-[10px]"
                        style={{
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <ExternalLink className="h-2.5 w-2.5" />
                        <span>{t('codeGuardDeepDocsBtn')}</span>
                      </button>
                    </div>
                  </div>

                  {logs.length > 0 && (
                    <pre
                      dir="ltr"
                      className="mt-2 max-h-28 overflow-auto rounded border p-2 font-mono text-[10px] leading-snug"
                      style={{
                        backgroundColor: '#05070c',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {logs.join('\n')}
                    </pre>
                  )}
                </div>
              );
            })}
        </div>
      )}

      {/* Filter & Summary Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px]"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Scope Toggle: All Project (default) vs Session Changes Only */}
          <div
            className="flex items-center overflow-hidden rounded-md border text-[10px] font-semibold"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-surface)' }}
          >
            <button
              type="button"
              onClick={() => setScopeFilter('all')}
              className="flex items-center gap-1 px-2 py-0.5 transition-colors"
              style={{
                backgroundColor: scopeFilter === 'all' ? 'var(--accent)' : 'transparent',
                color: scopeFilter === 'all' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <span>{t('codeGuardScopeAll')}</span>
              <span className="font-mono opacity-80">{allIssues.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('session')}
              className="flex items-center gap-1 border-s px-2 py-0.5 transition-colors"
              style={{
                borderColor: 'var(--border)',
                backgroundColor: scopeFilter === 'session' ? 'var(--accent)' : 'transparent',
                color: scopeFilter === 'session' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <span>{t('codeGuardScopeSession')}</span>
              <span className="font-mono opacity-80">{sessionIssues.length}</span>
            </button>
          </div>

          {ignoredIssues.length > 0 && (
            <button
              type="button"
              onClick={() => setShowIgnoredPanel((prev) => !prev)}
              className="flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors"
              style={{
                backgroundColor: showIgnoredPanel ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                borderColor: showIgnoredPanel ? 'var(--accent)' : 'var(--border)',
                color: showIgnoredPanel ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <EyeOff className="h-3 w-3" />
              <span>{t('codeGuardIgnoredTab')}</span>
              <span className="font-mono opacity-80">{ignoredIssues.length}</span>
            </button>
          )}

          <span className="mx-0.5 opacity-30">|</span>

          {(
            [
              { id: 'all', label: t('codeGuardFilterAll'), count: scopedIssues.length },
              {
                id: 'security',
                label: t('codeGuardCatSecurity'),
                count: scopedCounts.security,
              },
              {
                id: 'reliability',
                label: t('codeGuardCatReliability'),
                count: scopedCounts.reliability,
              },
              {
                id: 'architecture',
                label: t('codeGuardCatArchitecture'),
                count: scopedCounts.architecture,
              },
              {
                id: 'hygiene',
                label: t('codeGuardCatHygiene'),
                count: scopedCounts.hygiene,
              },
            ] as Array<{ id: CodeGuardCategory | 'all'; label: string; count: number }>
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className="flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor:
                  categoryFilter === cat.id ? 'var(--accent)' : 'var(--bg-surface)',
                borderColor:
                  categoryFilter === cat.id ? 'var(--accent)' : 'var(--border)',
                color: categoryFilter === cat.id ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <span>{cat.label}</span>
              <span className="font-mono text-[10px] opacity-80">{cat.count}</span>
            </button>
          ))}

          <span className="mx-1 opacity-30">|</span>

          {(['all', 'error', 'warning', 'info'] as Array<CodeGuardSeverity | 'all'>).map(
            (sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className="rounded border px-2 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  backgroundColor:
                    severityFilter === sev ? 'var(--bg-elevated)' : 'transparent',
                  borderColor:
                    severityFilter === sev ? 'var(--accent)' : 'var(--border)',
                  color:
                    severityFilter === sev ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {sev === 'all'
                  ? t('codeGuardFilterAll')
                  : sev === 'error'
                    ? `${t('codeGuardSevError')} (${scopedCounts.error})`
                    : sev === 'warning'
                      ? `${t('codeGuardSevWarning')} (${scopedCounts.warning})`
                      : `${t('codeGuardSevInfo')} (${scopedCounts.info})`}
              </button>
            )
          )}

          {focusFileOnly && (
            <button
              type="button"
              onClick={() => setFocusFileOnly(null)}
              className="flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
            >
              <FileCode2 className="h-3 w-3" />
              <span>{focusFileOnly.split(/[/\\]/).pop()}</span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {codeGuardReport && (
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {codeGuardReport.scannedFiles} {t('codeGuardFilesScanned')}
              {codeGuardReport.excludedMetaFiles > 0
                ? ` · ${codeGuardReport.excludedMetaFiles} ${t('codeGuardFilesExcluded')}`
                : ''}
            </span>
          )}
          <div
            className="flex items-center gap-1.5 rounded-md border px-2 py-0.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
            }}
          >
            <Search className="h-3 w-3 opacity-60" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('codeGuardSearchPlaceholder')}
              className="w-36 bg-transparent text-[11px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
        </div>
      </div>

      {/* Ignored Issues Management Panel */}
      {showIgnoredPanel && ignoredIssues.length > 0 && (
        <div
          className="border-b px-4 py-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {t('codeGuardIgnoredHint')}
            </span>
            <button
              type="button"
              onClick={() => setShowIgnoredPanel(false)}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {ignoredIssues.map((entry) => (
              <div
                key={`${entry.ruleId}:${entry.relativePath}`}
                className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2 font-mono text-[10px]">
                  <span style={{ color: 'var(--accent)' }}>{entry.ruleId}</span>
                  <span className="truncate" dir="ltr" style={{ color: 'var(--text-secondary)' }}>
                    {maskPath(entry.relativePath, privacy)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUnignoreIssue(entry)}
                  className="flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--edit-add)',
                  }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{t('codeGuardRestoreBtn')}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {!workspacePath ? (
          <div
            className="mx-auto mt-12 max-w-md rounded-xl border p-6 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('codeGuardNoWorkspace')}
          </div>
        ) : codeGuardLoading && !codeGuardReport ? (
          <div className="mt-12 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t('codeGuardScanning')}
          </div>
        ) : filteredIssues.length === 0 ? (
          <div
            className="mx-auto mt-12 max-w-md rounded-xl border p-6 text-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--edit-add)',
            }}
          >
            <ShieldCheck
              className="mx-auto mb-2 h-8 w-8"
              style={{ color: 'var(--edit-add)' }}
            />
            <div className="text-sm font-bold">
              {scopeFilter === 'session' ? t('codeGuardSessionCleanTitle') : t('codeGuardCleanTitle')}
            </div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {scopeFilter === 'session' ? t('codeGuardSessionCleanDesc') : t('codeGuardCleanDesc')}
            </div>
            {scopeFilter === 'session' && allIssues.length > 0 && (
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className="mt-3 rounded-md border px-3 py-1 text-[11px] font-semibold hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }}
              >
                {t('codeGuardScopeAll')} ({allIssues.length})
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredIssues.map((iss) => {
              const st = severityStyles(iss.severity);
              const SevIcon = st.Icon;
              const isCopyDone = copiedId === iss.id;
              return (
                <div
                  key={iss.id}
                  className="rounded-xl border p-3 transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            color: st.color,
                            backgroundColor: st.bg,
                            border: `1px solid ${st.border}`,
                          }}
                        >
                          <SevIcon className="h-3 w-3" />
                          {iss.severity}
                        </span>
                        {iss.source === 'deep' && (
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                            style={{
                              color: '#c084fc',
                              backgroundColor: 'rgba(168, 85, 247, 0.16)',
                              border: '1px solid rgba(168, 85, 247, 0.42)',
                            }}
                          >
                            <Cpu className="h-2.5 w-2.5" />
                            <span>
                              {t('codeGuardDeepBadge')}
                              {iss.toolName ? ` · ${iss.toolName}` : ''}
                            </span>
                          </span>
                        )}
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {iss.source === 'deep' && iss.diagnosticCode ? iss.diagnosticCode : iss.ruleId}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleJumpToIssue(iss)}
                          dir="ltr"
                          className="font-mono text-[11px] font-semibold underline decoration-dotted hover:opacity-80"
                          style={{ color: 'var(--accent)' }}
                          title={maskPath(iss.filePath, privacy)}
                        >
                          {maskPath(iss.relativePath, privacy)}:{iss.line}
                        </button>
                      </div>

                      <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                        {isArUi ? iss.titleAr : iss.titleEn}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {isArUi ? iss.detailAr : iss.detailEn}
                      </div>
                      {iss.snippet && (
                        <pre
                          dir="ltr"
                          className="mt-1 overflow-x-auto rounded border px-2 py-1 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {iss.snippet}
                        </pre>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {iss.source !== 'deep' && (
                        <button
                          type="button"
                          onClick={() => void handleIgnoreIssue(iss)}
                          className="flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold opacity-80 hover:opacity-100"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-secondary)',
                          }}
                          title={t('codeGuardIgnoredHint')}
                        >
                          <EyeOff className="h-3 w-3" />
                          <span>{t('codeGuardIgnoreBtn')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void copyIssuesPrompt([iss], iss.id)}
                        className="flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold hover:opacity-90"
                        style={{
                          backgroundColor: isCopyDone ? 'var(--accent)' : 'var(--bg-elevated)',
                          borderColor: isCopyDone ? 'var(--accent)' : 'var(--border)',
                          color: isCopyDone ? '#ffffff' : 'var(--text-primary)',
                        }}
                      >
                        {isCopyDone ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>
                          {isCopyDone ? t('codeGuardCopiedBtn') : t('codeGuardCopyIssuePromptBtn')}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
