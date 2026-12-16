import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileCode2,
  FilePlus2,
  Info,
  RefreshCw,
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
} from '../../../../shared/types/ipc';
import type { CodeGuardPromptLanguage } from '../../../../shared/types/settings';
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
  const closeCodeGuard = useAppStore((s) => s.closeCodeGuard);
  const refreshCodeGuardReport = useAppStore((s) => s.refreshCodeGuardReport);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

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
  const allIssues = codeGuardReport?.issues ?? [];

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const normFocus = focusFileOnly ? normalizePathForMatch(focusFileOnly) : null;
    return allIssues.filter((iss) => {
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
  }, [allIssues, focusFileOnly, categoryFilter, severityFilter, searchQuery]);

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
                  : `${t('codeGuardCopyAllPromptBtn')} (${Math.min(30, filteredIssues.length)})`}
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

      {/* Filter & Summary Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px]"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: t('codeGuardFilterAll'), count: allIssues.length },
              {
                id: 'security',
                label: t('codeGuardCatSecurity'),
                count: codeGuardReport?.counts.byCategory.security ?? 0,
              },
              {
                id: 'reliability',
                label: t('codeGuardCatReliability'),
                count: codeGuardReport?.counts.byCategory.reliability ?? 0,
              },
              {
                id: 'architecture',
                label: t('codeGuardCatArchitecture'),
                count: codeGuardReport?.counts.byCategory.architecture ?? 0,
              },
              {
                id: 'hygiene',
                label: t('codeGuardCatHygiene'),
                count: codeGuardReport?.counts.byCategory.hygiene ?? 0,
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
                    ? `${t('codeGuardSevError')} (${codeGuardReport?.counts.error ?? 0})`
                    : sev === 'warning'
                      ? `${t('codeGuardSevWarning')} (${codeGuardReport?.counts.warning ?? 0})`
                      : `${t('codeGuardSevInfo')} (${codeGuardReport?.counts.info ?? 0})`}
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
            <div className="text-sm font-bold">{t('codeGuardCleanTitle')}</div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t('codeGuardCleanDesc')}
            </div>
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
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {iss.ruleId}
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
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
