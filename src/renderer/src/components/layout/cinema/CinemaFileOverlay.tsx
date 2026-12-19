import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, GitCompare, X } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { buildUnifiedDiffRows } from '../../../lib/unifiedDiff';
import { maskCodeSecrets, maskPath } from '../../../lib/privacyMask';
import type { CinemaResolvedColors } from './cinemaTheme';

export interface CinemaOverlayTarget {
  filePath: string;
  mode: 'code' | 'diff';
  line?: number;
}

/**
 * In-place Hacker-themed File & Diff overlay rendered INSIDE Cinema Stream so
 * opening/comparing a file never exits Hacker Mode and stays matched to the active theme!
 */
export function CinemaFileOverlay({
  target,
  colors,
  onClose,
  onOpenInEditor,
}: {
  target: CinemaOverlayTarget;
  colors: CinemaResolvedColors;
  onClose: () => void;
  onOpenInEditor: (fp: string, line?: number, diff?: boolean) => void;
}) {
  const { t } = useTranslation();
  const tabs = useAppStore((s) => s.tabs);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const privacy = useAppStore((s) => s.settings.studio.privacyMasking);

  const [viewMode, setViewMode] = useState<'code' | 'diff'>(target.mode);
  const [copied, setCopied] = useState(false);
  const targetLineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setViewMode(target.mode);
  }, [target.filePath, target.mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (target.line && targetLineRef.current) {
      targetLineRef.current.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }, [target.filePath, target.line, viewMode]);

  const tab = useMemo(
    () => tabs.find((tb) => tb.filePath === target.filePath),
    [tabs, target.filePath]
  );
  const change = fileChanges[target.filePath];
  const fileName = target.filePath.split(/[\\/]/).pop() || target.filePath;
  const fullContent = tab?.content || tab?.renderedContent || change?.currentContent || '';

  const diffRows = useMemo(() => {
    if (!change) return [];
    return buildUnifiedDiffRows(change.lastEditBeforeContent, change.currentContent);
  }, [change]);

  const codeLines = useMemo(() => fullContent.replace(/\r\n/g, '\n').split('\n'), [fullContent]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(target.filePath).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
      style={{ backgroundColor: colors.isLight ? 'rgba(15,23,42,0.35)' : 'rgba(0,0,0,0.68)' }}
      onClick={onClose}
      data-cinema-file-overlay="open"
    >
      <div
        className="flex h-[86%] w-full max-w-5xl flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{
          backgroundColor: colors.bg,
          borderColor: colors.primary,
          boxShadow: `0 0 36px ${colors.glow}`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <header
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 font-mono text-xs"
          style={{ backgroundColor: colors.surface, borderColor: colors.border }}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-bold" style={{ color: colors.secondary }}>
                {fileName}
              </span>
              {change && (
                <span className="flex items-center gap-1 text-[10px] tabular-nums">
                  <span style={{ color: '#4ade80' }}>+{change.linesAdded}</span>
                  <span style={{ color: '#f87171' }}>-{change.linesRemoved}</span>
                </span>
              )}
            </div>
            <div
              dir="ltr"
              className="truncate text-[10px] opacity-65"
              style={{ color: colors.secondary }}
            >
              {maskPath(target.filePath, privacy)}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
            <button
              type="button"
              onClick={() => setViewMode('code')}
              className="rounded border px-2 py-1 font-semibold"
              style={{
                borderColor: viewMode === 'code' ? colors.primary : colors.border,
                backgroundColor: viewMode === 'code' ? colors.glow : 'transparent',
                color: colors.secondary,
              }}
            >
              {t('cinemaOverlayCodeTab')}
            </button>
            {change && (
              <button
                type="button"
                onClick={() => setViewMode('diff')}
                className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold"
                style={{
                  borderColor: viewMode === 'diff' ? colors.primary : colors.border,
                  backgroundColor: viewMode === 'diff' ? colors.glow : 'transparent',
                  color: colors.secondary,
                }}
              >
                <GitCompare className="h-3 w-3" />
                <span>{t('cinemaOverlayDiffTab')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold hover:brightness-125"
              style={{ borderColor: colors.border, color: colors.secondary }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? t('cinemaOverlayCopied') : t('cinemaOverlayCopyPath')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenInEditor(target.filePath, target.line, viewMode === 'diff')}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 font-semibold hover:brightness-125"
              style={{ borderColor: colors.border, color: colors.primary }}
            >
              <ExternalLink className="h-3 w-3" />
              <span>{t('cinemaOverlayOpenEditorBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded border p-1 hover:brightness-125"
              style={{ borderColor: colors.border, color: colors.secondary }}
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div dir="ltr" className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[12px] leading-[1.5]">
          {viewMode === 'diff' && diffRows.length > 0 ? (
            <div className="flex flex-col">
              {diffRows.map((row, idx) => {
                const isAdd = row.kind === 'added';
                const isRem = row.kind === 'removed';
                const lineNum = row.newLineNum ?? row.oldLineNum ?? '';
                return (
                  <div
                    key={`d_${idx}`}
                    className={`flex gap-3 px-2 whitespace-pre ${isRem ? 'line-through' : ''}`}
                    style={{
                      backgroundColor: isAdd
                        ? 'rgba(34, 197, 94, 0.16)'
                        : isRem
                          ? 'rgba(239, 68, 68, 0.18)'
                          : 'transparent',
                      color: isAdd ? '#4ade80' : isRem ? '#f87171' : colors.secondary,
                    }}
                  >
                    <span className="w-8 shrink-0 select-none text-end opacity-45">{lineNum}</span>
                    <span className="w-3 shrink-0 select-none font-bold">
                      {isAdd ? '+' : isRem ? '-' : ' '}
                    </span>
                    <span className="flex-1">{maskCodeSecrets(row.text, privacy)}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col">
              {codeLines.map((line, idx) => {
                const lineNum = idx + 1;
                const isFocus = target.line === lineNum;
                return (
                  <div
                    key={`c_${lineNum}`}
                    ref={isFocus ? targetLineRef : undefined}
                    className="flex gap-3 px-2 whitespace-pre"
                    style={{
                      backgroundColor: isFocus ? colors.glow : 'transparent',
                      color: isFocus ? colors.secondary : colors.primary,
                    }}
                  >
                    <span className="w-10 shrink-0 select-none text-end opacity-45">{lineNum}</span>
                    <span className="flex-1">{maskCodeSecrets(line, privacy)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
