import { useState, type ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  ListOrdered,
  Loader2,
  MessageSquareText,
  Network,
  Pin,
  PinOff,
  ScanSearch,
  Variable,
  Waves,
  X,
} from 'lucide-react';
import type {
  FileXrayAnalysis,
  XrayLineRole,
  XraySymbolInfo,
} from '../../../../shared/types/ipc';
import type { TranslationKey } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';

type InspectorScope = 'line-and-fn' | 'fn-only';
type AccordionSectionKey = 'flow' | 'variables' | 'decisions' | 'effects';

interface CodeXrayCardProps {
  analysis: FileXrayAnalysis | null;
  loading: boolean;
  inspectedLine: number;
  xrayEnabled: boolean;
  hoverEnabled?: boolean;
  embedded?: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  onJumpToLocation: (filePath: string, line: number) => void;
  onOpenProjectGraph: (filePath: string) => void;
}

const ROLE_KEY_MAP: Record<XrayLineRole, TranslationKey> = {
  declaration: 'xrayRoleDeclaration',
  return: 'xrayRoleReturn',
  condition: 'xrayRoleCondition',
  loop: 'xrayRoleLoop',
  async: 'xrayRoleAsync',
  state: 'xrayRoleState',
  io: 'xrayRoleIo',
  error: 'xrayRoleError',
  import: 'xrayRoleImport',
  export: 'xrayRoleExport',
  assignment: 'xrayRoleAssignment',
  call: 'xrayRoleCall',
  comment: 'xrayRoleComment',
  other: 'xrayRoleOther',
};

function findBestSymbolForLine(
  symbols: XraySymbolInfo[],
  line: number,
  preferredId: string | null
): XraySymbolInfo | null {
  if (preferredId) {
    const exact = symbols.find((s) => s.id === preferredId);
    if (exact) return exact;
  }
  let best: XraySymbolInfo | null = null;
  let bestSpan = Infinity;
  for (const sym of symbols) {
    if (line >= sym.startLine && line <= sym.endLine) {
      const span = sym.endLine - sym.startLine;
      if (span <= bestSpan) {
        best = sym;
        bestSpan = span;
      }
    }
  }
  return best;
}

interface AccordionBlockProps {
  title: string;
  count: number;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function AccordionBlock({
  title,
  count,
  icon,
  open,
  onToggle,
  children,
}: AccordionBlockProps) {
  return (
    <section
      className="overflow-hidden rounded-lg border"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: open ? 'var(--accent)' : 'var(--border)',
      }}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-start text-[11px] font-semibold transition-colors hover:opacity-90"
        style={{ color: 'var(--text-primary)' }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
          {icon}
          <span className="truncate">{title}</span>
        </span>
        <span
          className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold"
          style={{
            backgroundColor: 'var(--bg-app)',
            color: count > 0 ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {count}
        </span>
      </button>

      {open && (
        <div
          className="border-t px-2.5 py-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
          }}
        >
          {children}
        </div>
      )}
    </section>
  );
}

export function CodeXrayCard({
  analysis,
  loading,
  inspectedLine,
  xrayEnabled,
  hoverEnabled = false,
  embedded = false,
  pinned,
  onTogglePin,
  onClose,
  onJumpToLocation,
  onOpenProjectGraph,
}: CodeXrayCardProps) {
  const { t, language, isRtl } = useTranslation();
  const [scope, setScope] = useState<InspectorScope>('line-and-fn');
  // Collapsed by default so the user expands only the sections they want
  const [openSections, setOpenSections] = useState<
    Partial<Record<AccordionSectionKey, boolean>>
  >({});
  const isAr = language === 'ar';

  const toggleSection = (key: AccordionSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const lineInsight = analysis?.lines[inspectedLine] ?? null;
  const containingSymbol = analysis
    ? findBestSymbolForLine(analysis.symbols, inspectedLine, lineInsight?.symbolId ?? null)
    : null;
  const isLiveHoverActive = xrayEnabled && hoverEnabled;

  const containerClassName = embedded
    ? 'flex h-full w-full flex-col overflow-hidden rounded-xl border shadow-xl'
    : 'absolute top-10 right-3 z-30 flex max-h-[calc(100%-3.5rem)] w-[370px] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md';

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className={containerClassName}
      style={{
        backgroundColor: embedded
          ? 'var(--bg-surface)'
          : 'color-mix(in srgb, var(--bg-surface) 95%, transparent)',
        borderColor: pinned ? 'var(--accent)' : 'var(--border)',
        boxShadow: embedded ? undefined : '0 14px 36px rgba(0, 0, 0, 0.45)',
      }}
    >
      {/* Card Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <ScanSearch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <span
            className="truncate text-xs font-bold"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('xrayCardTitle')}
          </span>
          <span
            dir="ltr"
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-app)',
              color: 'var(--read-glow)',
            }}
          >
            L{inspectedLine}
          </span>
          <span
            className="shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium"
            style={{
              backgroundColor: isLiveHoverActive ? 'rgba(99, 102, 241, 0.14)' : 'var(--bg-app)',
              borderColor: isLiveHoverActive ? 'var(--accent)' : 'var(--border)',
              color: isLiveHoverActive ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            {isLiveHoverActive ? t('xrayHoverBadge') : t('xrayClickBadge')}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!embedded && (
            <button
              type="button"
              onClick={onTogglePin}
              className="rounded border p-1 transition-colors hover:opacity-90"
              style={{
                backgroundColor: pinned ? 'var(--accent)' : 'var(--bg-app)',
                borderColor: pinned ? 'var(--accent)' : 'var(--border)',
                color: pinned ? '#ffffff' : 'var(--text-secondary)',
              }}
              title={pinned ? t('xrayUnpinTooltip') : t('xrayPinTooltip')}
            >
              {pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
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

      {/* Scope Toggle Inside Inspector Card */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div
          className="grid w-full grid-cols-2 rounded-lg border p-0.5 text-[10px]"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          <button
            type="button"
            onClick={() => setScope('line-and-fn')}
            className="rounded-md px-2 py-1 font-semibold transition-colors"
            style={{
              backgroundColor: scope === 'line-and-fn' ? 'var(--accent)' : 'transparent',
              color: scope === 'line-and-fn' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            {t('xrayScopeLineFn')}
          </button>
          <button
            type="button"
            onClick={() => setScope('fn-only')}
            className="rounded-md px-2 py-1 font-semibold transition-colors"
            style={{
              backgroundColor: scope === 'fn-only' ? 'var(--accent)' : 'transparent',
              color: scope === 'fn-only' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            {t('xrayScopeFnOnly')}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {loading && !analysis && (
          <div
            className="flex items-center justify-center gap-2 py-8 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} />
            <span>{t('xrayAnalyzing')}</span>
          </div>
        )}

        {/* Section 1: Selected Line Breakdown */}
        {analysis && scope === 'line-and-fn' && (
          <section
            className="space-y-2 rounded-lg border p-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[10px] font-bold tracking-wide uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('xrayLineSection')}
              </span>
              {lineInsight && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    color: 'var(--accent)',
                  }}
                >
                  {t(ROLE_KEY_MAP[lineInsight.role])}
                </span>
              )}
            </div>

            {lineInsight ? (
              <>
                <pre
                  dir="ltr"
                  className="overflow-x-auto rounded border px-2 py-1 font-mono text-[11px] leading-snug"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {lineInsight.code}
                </pre>

                <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  {isAr ? lineInsight.summaryAr : lineInsight.summaryEn}
                </p>

                {lineInsight.valueExpr && (
                  <div
                    className="rounded border px-2 py-1.5"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="mb-0.5 text-[10px] font-semibold"
                      style={{ color: 'var(--read-glow)' }}
                    >
                      {t('xrayValueLabel')}
                    </div>
                    <div
                      dir="ltr"
                      className="truncate font-mono text-[11px]"
                      style={{ color: 'var(--text-primary)' }}
                      title={lineInsight.valueExpr}
                    >
                      {lineInsight.valueExpr}
                    </div>
                  </div>
                )}

                {(isAr ? lineInsight.doesNotAr : lineInsight.doesNotEn) && (
                  <div
                    className="flex items-start gap-1.5 text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Ban
                      className="mt-0.5 h-3 w-3 shrink-0"
                      style={{ color: 'var(--edit-remove)' }}
                    />
                    <span>
                      <strong style={{ color: 'var(--text-muted)' }}>
                        {t('xrayLineScopeNote')}:
                      </strong>{' '}
                      {isAr ? lineInsight.doesNotAr : lineInsight.doesNotEn}
                    </span>
                  </div>
                )}

                {lineInsight.calls.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {lineInsight.calls.map((c, idx) => {
                      const clickable = Boolean(c.targetFilePath && c.targetLine);
                      return clickable ? (
                        <button
                          key={`${c.name}_${idx}`}
                          type="button"
                          onClick={() => onJumpToLocation(c.targetFilePath!, c.targetLine!)}
                          dir="ltr"
                          className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--accent)',
                            color: 'var(--text-primary)',
                          }}
                          title={`${c.targetFilePath}:${c.targetLine}`}
                        >
                          <ArrowUpRight className="h-2.5 w-2.5" style={{ color: 'var(--accent)' }} />
                          <span>{c.name}()</span>
                        </button>
                      ) : (
                        <span
                          key={`${c.name}_${idx}`}
                          dir="ltr"
                          className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {c.name}()
                        </span>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t('xrayEmptyLine')}
              </p>
            )}
          </section>
        )}

        {/* Section 2: Containing Function / Block */}
        {analysis && (
          <section
            className="space-y-2.5 rounded-lg border p-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[10px] font-bold tracking-wide uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                {t('xraySymbolSection')}
              </span>
              {containingSymbol && (
                <span
                  dir="ltr"
                  className="font-mono text-[10px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  L{containingSymbol.startLine}–L{containingSymbol.endLine}
                </span>
              )}
            </div>

            {containingSymbol ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    dir="ltr"
                    className="rounded px-1.5 py-0.5 font-mono text-[11px] font-bold"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      color: 'var(--read-glow)',
                    }}
                  >
                    {containingSymbol.name}
                  </span>
                  <span
                    className="rounded border px-1.5 py-0.5 text-[10px] uppercase"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {containingSymbol.kind}
                  </span>
                  {containingSymbol.isAsync && (
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'rgba(6, 182, 212, 0.14)',
                        color: 'var(--read-glow)',
                      }}
                    >
                      async
                    </span>
                  )}
                  {containingSymbol.isExported && (
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'rgba(16, 185, 129, 0.14)',
                        color: 'var(--edit-add)',
                      }}
                    >
                      export
                    </span>
                  )}
                </div>

                {containingSymbol.docComment && (
                  <div
                    className="space-y-0.5 rounded border px-2 py-1.5"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="flex items-center gap-1 text-[10px] font-semibold"
                      style={{ color: 'var(--read-glow)' }}
                    >
                      <MessageSquareText className="h-3 w-3" />
                      <span>{t('xrayDocCommentLabel')}</span>
                    </div>
                    <p
                      className="text-[11px] leading-snug italic"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {containingSymbol.docComment}
                    </p>
                  </div>
                )}

                <div
                  dir="ltr"
                  className="overflow-x-auto rounded border px-2 py-1 font-mono text-[10px]"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {containingSymbol.signature}
                </div>

                <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  {isAr ? containingSymbol.summaryAr : containingSymbol.summaryEn}
                </p>

                {containingSymbol.params.length > 0 && (
                  <div className="space-y-1">
                    <div
                      className="text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('xrayParamsLabel')}
                    </div>
                    <div dir="ltr" className="flex flex-wrap gap-1">
                      {containingSymbol.params.map((p, idx) => (
                        <span
                          key={`${p.name}_${idx}`}
                          className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {p.name}
                          {p.type ? `: ${p.type}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {(containingSymbol.returnType ||
                  containingSymbol.returnExpressions.length > 0) && (
                  <div className="space-y-1">
                    <div
                      className="text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('xrayReturnsLabel')}
                      {containingSymbol.returnType ? (
                        <span dir="ltr" className="ms-1.5 font-mono" style={{ color: 'var(--read-glow)' }}>
                          → {containingSymbol.returnType}
                        </span>
                      ) : null}
                    </div>
                    {containingSymbol.returnExpressions.length > 0 && (
                      <div dir="ltr" className="space-y-1">
                        {containingSymbol.returnExpressions.map((expr, idx) => (
                          <div
                            key={`${idx}_${expr}`}
                            className="truncate rounded border px-2 py-0.5 font-mono text-[10px]"
                            style={{
                              backgroundColor: 'var(--bg-app)',
                              borderColor: 'var(--border)',
                              color: 'var(--edit-add)',
                            }}
                            title={expr}
                          >
                            return {expr}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {(isAr ? containingSymbol.doesListAr : containingSymbol.doesListEn).length > 0 && (
                  <div className="space-y-1">
                    <div
                      className="text-[10px] font-semibold"
                      style={{ color: 'var(--edit-add)' }}
                    >
                      {t('xrayDoesLabel')}
                    </div>
                    <ul className="space-y-1">
                      {(isAr ? containingSymbol.doesListAr : containingSymbol.doesListEn).map(
                        (item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-[11px]"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <CheckCircle2
                              className="mt-0.5 h-3 w-3 shrink-0"
                              style={{ color: 'var(--edit-add)' }}
                            />
                            <span>{item}</span>
                          </li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {(isAr ? containingSymbol.doesNotListAr : containingSymbol.doesNotListEn).length >
                  0 && (
                  <div className="space-y-1">
                    <div
                      className="text-[10px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('xrayDoesNotLabel')}
                    </div>
                    <ul className="space-y-1">
                      {(isAr ? containingSymbol.doesNotListAr : containingSymbol.doesNotListEn).map(
                        (item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Ban
                              className="mt-0.5 h-3 w-3 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            />
                            <span>{item}</span>
                          </li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {/* Compact Metrics Row */}
                <div
                  className="flex flex-wrap items-center gap-2 border-t pt-2 text-[10px]"
                  style={{
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span>
                    {containingSymbol.metrics.lines} {t('xrayMetricLines')}
                  </span>
                  <span>•</span>
                  <span>
                    {containingSymbol.metrics.branches} {t('xrayMetricBranches')}
                  </span>
                  <span>•</span>
                  <span>
                    {containingSymbol.metrics.loops} {t('xrayMetricLoops')}
                  </span>
                  <span>•</span>
                  <span>
                    {containingSymbol.metrics.awaits} {t('xrayMetricAwaits')}
                  </span>
                  <span>•</span>
                  <span>
                    {containingSymbol.metrics.returns} {t('xrayMetricReturns')}
                  </span>
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {t('xrayTopLevelScope')}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {t('xrayTopLevelDesc')}
                </p>
              </div>
            )}
          </section>
        )}

        {/* Section 3: Collapsible Deep-Dive Accordions (Collapsed by Default) */}
        {analysis && containingSymbol && (
          <>
            {/* Accordion 1: Step-by-Step Execution Flow */}
            <AccordionBlock
              title={t('xrayExecFlowTitle')}
              count={containingSymbol.executionSteps.length}
              icon={<ListOrdered className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
              open={Boolean(openSections.flow)}
              onToggle={() => toggleSection('flow')}
            >
              {containingSymbol.executionSteps.length > 0 ? (
                <div className="space-y-1.5">
                  {containingSymbol.executionSteps.map((step, idx) => (
                    <button
                      key={`${step.line}_${idx}`}
                      type="button"
                      onClick={() => onJumpToLocation(analysis.filePath, step.line)}
                      className="flex w-full items-start gap-2 rounded border px-2 py-1 text-start text-[11px] transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <span
                        dir="ltr"
                        className="mt-0.5 shrink-0 font-mono text-[10px] font-bold"
                        style={{ color: 'var(--read-glow)' }}
                      >
                        L{step.line}
                      </span>
                      <span className="min-w-0 flex-1 leading-snug" style={{ color: 'var(--text-primary)' }}>
                        {isAr ? step.textAr : step.textEn}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoItems')}
                </p>
              )}
            </AccordionBlock>

            {/* Accordion 2: Variable Data Flow */}
            <AccordionBlock
              title={t('xrayVariablesTitle')}
              count={containingSymbol.variables.length}
              icon={<Variable className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--read-glow)' }} />}
              open={Boolean(openSections.variables)}
              onToggle={() => toggleSection('variables')}
            >
              {containingSymbol.variables.length > 0 ? (
                <div className="space-y-1.5">
                  {containingSymbol.variables.map((v, idx) => (
                    <div
                      key={`${v.name}_${idx}`}
                      className="space-y-1 rounded border px-2 py-1.5"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          dir="ltr"
                          className="font-mono text-[11px] font-bold"
                          style={{ color: 'var(--read-glow)' }}
                        >
                          {v.name}
                        </span>
                        <div className="flex items-center gap-1">
                          {v.returned && (
                            <span
                              className="rounded px-1.5 py-0.2 text-[9px] font-bold"
                              style={{
                                backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                color: 'var(--edit-add)',
                              }}
                            >
                              {t('xrayVarReturnedBadge')}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onJumpToLocation(analysis.filePath, v.declaredLine)}
                            dir="ltr"
                            className="rounded border px-1 py-0.2 font-mono text-[10px] hover:opacity-90"
                            style={{
                              borderColor: 'var(--border)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {t('xrayVarDeclaredAt')} L{v.declaredLine}
                          </button>
                        </div>
                      </div>
                      <div
                        dir="ltr"
                        className="truncate font-mono text-[10px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title={v.initExpr}
                      >
                        = {v.initExpr}
                      </div>
                      {v.usedLines.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px]">
                          <span style={{ color: 'var(--text-muted)' }}>
                            {t('xrayVarUsedAt')}:
                          </span>
                          {v.usedLines.map((ul) => (
                            <button
                              key={ul}
                              type="button"
                              onClick={() => onJumpToLocation(analysis.filePath, ul)}
                              dir="ltr"
                              className="rounded px-1 py-0.2 font-mono hover:opacity-90"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--accent)',
                              }}
                            >
                              L{ul}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoItems')}
                </p>
              )}
            </AccordionBlock>

            {/* Accordion 3: Branches & Decision Paths */}
            <AccordionBlock
              title={t('xrayDecisionsTitle')}
              count={containingSymbol.decisionPaths.length}
              icon={<GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--edit-add)' }} />}
              open={Boolean(openSections.decisions)}
              onToggle={() => toggleSection('decisions')}
            >
              {containingSymbol.decisionPaths.length > 0 ? (
                <div className="space-y-1.5">
                  {containingSymbol.decisionPaths.map((dp, idx) => (
                    <button
                      key={`${dp.line}_${idx}`}
                      type="button"
                      onClick={() => onJumpToLocation(analysis.filePath, dp.line)}
                      className="flex w-full flex-col gap-1 rounded border px-2 py-1.5 text-start transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          dir="ltr"
                          className="shrink-0 font-mono text-[10px] font-bold"
                          style={{ color: 'var(--read-glow)' }}
                        >
                          L{dp.line}
                        </span>
                        <span
                          dir="ltr"
                          className="truncate font-mono text-[10px]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {dp.condition}
                        </span>
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--edit-add)' }}>
                        → {isAr ? dp.outcomeAr : dp.outcomeEn}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoItems')}
                </p>
              )}
            </AccordionBlock>

            {/* Accordion 4: Exact Side Effects */}
            <AccordionBlock
              title={t('xraySideEffectsTitle')}
              count={containingSymbol.sideEffects.length}
              icon={<Waves className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
              open={Boolean(openSections.effects)}
              onToggle={() => toggleSection('effects')}
            >
              {containingSymbol.sideEffects.length > 0 ? (
                <div className="space-y-1.5">
                  {containingSymbol.sideEffects.map((eff, idx) => (
                    <button
                      key={`${eff.line}_${idx}`}
                      type="button"
                      onClick={() => onJumpToLocation(analysis.filePath, eff.line)}
                      className="flex w-full items-start justify-between gap-2 rounded border px-2 py-1.5 text-start text-[11px] transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="font-mono text-[10px] font-bold"
                            style={{ color: 'var(--read-glow)' }}
                          >
                            L{eff.line}
                          </span>
                          <span
                            dir="ltr"
                            className="rounded px-1 py-0.2 font-mono text-[9px] font-bold uppercase"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              color: 'var(--accent)',
                            }}
                          >
                            {eff.kind}
                          </span>
                          <span
                            dir="ltr"
                            className="truncate font-mono text-[10px] font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {eff.target}
                          </span>
                        </div>
                        <div
                          className="truncate text-[10px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {isAr ? eff.detailAr : eff.detailEn}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoItems')}
                </p>
              )}
            </AccordionBlock>

            {/* Callers */}
            <section
              className="space-y-1.5 rounded-lg border p-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="flex items-center gap-1 text-[10px] font-bold tracking-wide uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <ArrowDownLeft className="h-3 w-3" style={{ color: 'var(--read-glow)' }} />
                  <span>{t('xrayCallersLabel')}</span>
                </span>
                <span
                  className="rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    color:
                      containingSymbol.callers.length > 0
                        ? 'var(--read-glow)'
                        : 'var(--text-muted)',
                  }}
                >
                  {containingSymbol.callers.length}
                </span>
              </div>

              {containingSymbol.callers.length > 0 ? (
                <div className="space-y-1">
                  {containingSymbol.callers.map((caller, idx) => (
                    <button
                      key={`${caller.filePath}:${caller.line}:${idx}`}
                      type="button"
                      onClick={() => onJumpToLocation(caller.filePath, caller.line)}
                      className="flex w-full flex-col gap-0.5 rounded border px-2 py-1 text-left transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--bg-app)',
                        borderColor: 'var(--border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          dir="ltr"
                          className="truncate font-mono text-[10px] font-semibold"
                          style={{ color: 'var(--read-glow)' }}
                        >
                          {caller.fileName}:{caller.line}
                        </span>
                      </div>
                      <div
                        dir="ltr"
                        className="truncate font-mono text-[10px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {caller.snippet}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoCallers')}
                </p>
              )}
            </section>

            {/* Callees */}
            <section
              className="space-y-1.5 rounded-lg border p-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="flex items-center gap-1 text-[10px] font-bold tracking-wide uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <ArrowUpRight className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                  <span>{t('xrayCalleesLabel')}</span>
                </span>
                <span
                  className="rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    color:
                      containingSymbol.callees.length > 0
                        ? 'var(--accent)'
                        : 'var(--text-muted)',
                  }}
                >
                  {containingSymbol.callees.length}
                </span>
              </div>

              {containingSymbol.callees.length > 0 ? (
                <div dir="ltr" className="flex flex-wrap gap-1">
                  {containingSymbol.callees.map((callee, idx) => {
                    const clickable = Boolean(callee.targetFilePath && callee.targetLine);
                    return clickable ? (
                      <button
                        key={`${callee.name}_${idx}`}
                        type="button"
                        onClick={() =>
                          onJumpToLocation(callee.targetFilePath!, callee.targetLine!)
                        }
                        className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          borderColor:
                            callee.origin === 'same-file'
                              ? 'var(--edit-add)'
                              : 'var(--accent)',
                          color: 'var(--text-primary)',
                        }}
                        title={`${callee.targetFilePath}:${callee.targetLine}`}
                      >
                        <span>{callee.name}()</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          L{callee.targetLine}
                        </span>
                      </button>
                    ) : (
                      <span
                        key={`${callee.name}_${idx}`}
                        className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                        }}
                        title={callee.packageName ?? callee.origin}
                      >
                        {callee.name}()
                        {callee.packageName ? ` · ${callee.packageName}` : ''}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t('xrayNoCallees')}
                </p>
              )}
            </section>
          </>
        )}
      </div>

      {/* Footer: File Imports/ImportedBy Quick Link */}
      {analysis && (
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5 text-[10px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <span>
            {t('xrayFileLinksFooter')}: {analysis.fileImports.length} → / ←{' '}
            {analysis.fileImportedBy.length}
          </span>
          <button
            type="button"
            onClick={() => onOpenProjectGraph(analysis.filePath)}
            className="inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
              color: 'var(--accent)',
            }}
          >
            <Network className="h-3 w-3" />
            <span>{t('actionFileConnections')}</span>
          </button>
        </div>
      )}
    </aside>
  );
}
