import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Move,
  PanelBottom,
  PanelRight,
  X,
} from 'lucide-react';
import type { ReasoningFlowPosition } from '../../../../shared/types/settings';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import {
  buildReasoningTurnFlows,
  type ReasoningFlowNode,
  type ReasoningNodeKind,
} from '../../lib/reasoningFlow';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { REASONING_STAGE_STYLE as STAGE_STYLE } from './reasoningStageStyle';

const FLOAT_STORAGE_KEY = 'showcode.reasoningFloat.v2';
const FLOAT_MIN_W = 240;
const FLOAT_MIN_H = 170;

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function loadFloatRect(): FloatRect {
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FLOAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatRect>;
        if (
          typeof parsed.x === 'number' &&
          typeof parsed.y === 'number' &&
          typeof parsed.w === 'number' &&
          typeof parsed.h === 'number'
        ) {
          return {
            x: Math.max(12, Math.min(window.innerWidth - 200, parsed.x)),
            y: Math.max(40, Math.min(window.innerHeight - 120, parsed.y)),
            w: Math.max(FLOAT_MIN_W, Math.min(window.innerWidth - 24, parsed.w)),
            h: Math.max(FLOAT_MIN_H, Math.min(window.innerHeight - 56, parsed.h)),
          };
        }
      }
    }
  } catch {
    // Ignore storage issues
  }
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
  return {
    x: Math.max(24, Math.round(vw - 392)),
    y: 78,
    w: 360,
    h: Math.min(340, Math.max(FLOAT_MIN_H, vh - 140)),
  };
}

interface ReasoningFlowViewProps {
  layout: ReasoningFlowPosition;
  sizePx?: number;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = d.getHours();
  const mm = d.getMinutes();
  const ss = d.getSeconds();
  return `${hh < 10 ? '0' : ''}${hh}:${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`;
}

export function ReasoningFlowView({ layout, sizePx }: ReasoningFlowViewProps) {
  const { t } = useTranslation();
  const events = useAppStore((s) => s.events);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const privacy = useAppStore((s) => s.settings.studio.privacyMasking);
  const focusTick = useAppStore((s) => s.reasoningFlowFocusTick);
  const closeReasoningFlow = useAppStore((s) => s.closeReasoningFlow);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);

  const turns = useMemo(
    () => buildReasoningTurnFlows(events, agentStatus),
    [events, agentStatus]
  );

  const [selectedTurnIndex, setSelectedTurnIndex] = useState<number>(
    () => turns[turns.length - 1]?.turnIndex ?? 1
  );
  const [expandedNodeIds, setExpandedNodeIds] = useState<Record<string, boolean>>({});
  const [floatRect, setFloatRect] = useState<FloatRect>(loadFloatRect);

  useEffect(() => {
    if (layout !== 'floating') return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(FLOAT_STORAGE_KEY, JSON.stringify(floatRect));
      }
    } catch {
      // Ignore storage issues
    }
  }, [layout, floatRect]);

  const startFloatDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (layout !== 'floating') return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = floatRect;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - Math.min(origin.w, 220), origin.x + (ev.clientX - startX))
      );
      const nextY = Math.max(
        38,
        Math.min(window.innerHeight - 80, origin.y + (ev.clientY - startY))
      );
      setFloatRect((prev) => ({ ...prev, x: Math.round(nextX), y: Math.round(nextY) }));
    };
    const onUp = () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startFloatResize = (e: ReactPointerEvent<HTMLDivElement>, edge: ResizeEdge) => {
    if (layout !== 'floating') return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = floatRect;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let nextX = origin.x;
      let nextY = origin.y;
      let nextW = origin.w;
      let nextH = origin.h;

      if (edge.includes('e')) {
        nextW = Math.max(FLOAT_MIN_W, Math.min(window.innerWidth - origin.x - 8, origin.w + dx));
      }
      if (edge.includes('s')) {
        nextH = Math.max(FLOAT_MIN_H, Math.min(window.innerHeight - origin.y - 8, origin.h + dy));
      }
      if (edge.includes('w')) {
        const rightEdge = origin.x + origin.w;
        nextX = Math.max(8, Math.min(rightEdge - FLOAT_MIN_W, origin.x + dx));
        nextW = rightEdge - nextX;
      }
      if (edge.includes('n')) {
        const bottomEdge = origin.y + origin.h;
        nextY = Math.max(38, Math.min(bottomEdge - FLOAT_MIN_H, origin.y + dy));
        nextH = bottomEdge - nextY;
      }

      setFloatRect({
        x: Math.round(nextX),
        y: Math.round(nextY),
        w: Math.round(nextW),
        h: Math.round(nextH),
      });
    };
    const onUp = () => {
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  useEffect(() => {
    if (turns.length === 0) return;
    if (!turns.some((tr) => tr.turnIndex === selectedTurnIndex)) {
      setSelectedTurnIndex(turns[turns.length - 1]!.turnIndex);
    }
  }, [turns, selectedTurnIndex]);

  // Jump directly to the latest turn & active reasoning node when opened from Mother Robot pill
  useEffect(() => {
    if (focusTick <= 0 || turns.length === 0) return;
    const latestTurn = turns[turns.length - 1]!;
    setSelectedTurnIndex(latestTurn.turnIndex);
    const targetNode =
      [...latestTurn.nodes].reverse().find((n) => n.isLive) ??
      latestTurn.nodes[latestTurn.nodes.length - 1];
    if (!targetNode) return;
    setExpandedNodeIds((prev) => ({ ...prev, [targetNode.id]: true }));
    const timer = window.setTimeout(() => {
      const safeId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(targetNode.id)
          : targetNode.id;
      const el = document.querySelector<HTMLElement>(`[data-reasoning-node-id="${safeId}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusTick, turns.length]);

  const activeTurn =
    turns.find((tr) => tr.turnIndex === selectedTurnIndex) ??
    turns[turns.length - 1] ??
    null;

  const stageLabel: Record<ReasoningNodeKind, string> = {
    prompt: t('reasoningFlowStagePrompt'),
    thinking: t('reasoningFlowStageThinking'),
    inspect: t('reasoningFlowStageInspect'),
    edit: t('reasoningFlowStageEdit'),
    command: t('reasoningFlowStageCommand'),
    result: t('reasoningFlowStageResult'),
  };

  const toggleNode = (id: string) => {
    setExpandedNodeIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenFile = (filePath: string, line?: number) => {
    if (layout === 'fullscreen') closeReasoningFlow();
    void jumpToFileLine(filePath, line ?? 1);
  };

  const containerClass =
    layout === 'fullscreen'
      ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
      : layout === 'floating'
        ? 'fixed z-50 flex flex-col overflow-hidden rounded-2xl border shadow-2xl'
        : layout === 'side'
          ? 'flex h-full shrink-0 flex-col overflow-hidden border-s'
          : 'flex shrink-0 flex-col overflow-hidden border-t';

  const containerDimensionsStyle =
    layout === 'floating'
      ? {
          left: `${floatRect.x}px`,
          top: `${floatRect.y}px`,
          width: `${floatRect.w}px`,
          height: `${floatRect.h}px`,
          boxShadow: '0 18px 48px rgba(0, 0, 0, 0.58), 0 0 22px var(--accent-glow)',
        }
      : layout === 'side'
        ? { width: `${sizePx ?? 380}px` }
        : layout === 'bottom'
          ? { height: `${sizePx ?? 280}px` }
          : undefined;

  const renderNodeBody = (node: ReasoningFlowNode) => {
    const isExpanded = Boolean(expandedNodeIds[node.id]);
    const text = node.fullText ?? '';
    const isLongText = text.length > 220 || text.split('\n').length > 3;

    return (
      <div className="space-y-2">
        {(node.kind === 'prompt' || node.kind === 'thinking' || node.kind === 'result') && text && (
          <div>
            <div
              dir="auto"
              className={`whitespace-pre-wrap break-words text-xs leading-relaxed ${
                isExpanded ? 'max-h-72 overflow-y-auto' : 'line-clamp-3'
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              {maskCodeSecrets(maskPath(text, privacy), privacy)}
            </div>
            {isLongText && (
              <button
                type="button"
                onClick={() => toggleNode(node.id)}
                className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold hover:opacity-80"
                style={{ color: STAGE_STYLE[node.kind].color }}
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" />
                    <span>{t('reasoningFlowCollapseThought')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" />
                    <span>{t('reasoningFlowExpandThought')}</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {node.files && node.files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {node.files.map((f) => (
              <button
                key={`${node.id}_${f.filePath}_${f.action}`}
                type="button"
                onClick={() => handleOpenFile(f.filePath, f.line)}
                className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
                title={maskPath(f.filePath, privacy)}
              >
                <span className="max-w-[190px] truncate">{f.fileName}</span>
                {f.action === 'read' && f.line !== undefined && (
                  <span style={{ color: '#38bdf8' }}>
                    L{f.line}
                    {f.lineEnd && f.lineEnd !== f.line ? `-${f.lineEnd}` : ''}
                  </span>
                )}
                {f.action === 'edit' && (
                  <>
                    {f.linesAdded !== undefined && (
                      <span className="font-bold" style={{ color: 'var(--edit-add)' }}>
                        +{f.linesAdded}
                      </span>
                    )}
                    {f.linesRemoved !== undefined && (
                      <span className="font-bold" style={{ color: 'var(--edit-remove)' }}>
                        -{f.linesRemoved}
                      </span>
                    )}
                  </>
                )}
                {f.action === 'create' && (
                  <span className="font-bold" style={{ color: 'var(--edit-add)' }}>
                    NEW
                  </span>
                )}
                {f.action === 'delete' && (
                  <span className="font-bold" style={{ color: 'var(--edit-remove)' }}>
                    DEL
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {node.commands && node.commands.length > 0 && (
          <div className="space-y-1.5">
            {node.commands.map((cmd, idx) => (
              <div
                key={`${node.id}_cmd_${idx}`}
                className="rounded-md border px-2.5 py-1.5 font-mono text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="min-w-0 flex-1 truncate" style={{ color: '#f59e0b' }}>
                    $ {maskCodeSecrets(cmd.command, privacy)}
                  </span>
                  {cmd.exitCode !== undefined && (
                    <span
                      className="shrink-0 rounded px-1 py-0 text-[9px] font-bold"
                      style={{
                        color: cmd.exitCode === 0 ? 'var(--edit-add)' : 'var(--edit-remove)',
                        backgroundColor:
                          cmd.exitCode === 0
                            ? 'rgba(16, 185, 129, 0.14)'
                            : 'rgba(239, 68, 68, 0.14)',
                      }}
                    >
                      exit {cmd.exitCode}
                    </span>
                  )}
                </div>
                {cmd.output && isExpanded && (
                  <pre
                    dir="ltr"
                    className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words text-[9.5px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {maskCodeSecrets(cmd.output, privacy)}
                  </pre>
                )}
              </div>
            ))}
            {node.commands.some((c) => Boolean(c.output)) && (
              <button
                type="button"
                onClick={() => toggleNode(node.id)}
                className="text-[10px] font-semibold hover:opacity-80"
                style={{ color: '#f59e0b' }}
              >
                {isExpanded ? t('reasoningFlowCollapseThought') : t('reasoningFlowExpandThought')}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={containerClass}
      style={{
        backgroundColor: 'var(--bg-editor)',
        borderColor: layout === 'floating' ? 'var(--accent)' : 'var(--border)',
        color: 'var(--text-primary)',
        ...containerDimensionsStyle,
      }}
    >
      {/* Header (draggable in floating mode) */}
      <div
        onPointerDown={startFloatDrag}
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${
          layout === 'floating' ? 'cursor-move select-none' : ''
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'rgba(168, 85, 247, 0.14)',
              borderColor: 'rgba(168, 85, 247, 0.4)',
            }}
          >
            <Brain className="h-4 w-4" style={{ color: '#a855f7' }} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-bold">{t('reasoningFlowTitle')}</span>
              <AgentLogo agent={activeTurn?.agent ?? agentStatus.agent} className="h-3.5 w-3.5 shrink-0" />
              {agentStatus.status !== 'idle' && (
                <span className="h-2 w-2 rounded-full live-dot-pulse" style={{ backgroundColor: '#a855f7' }} />
              )}
            </div>
            {layout === 'fullscreen' && (
              <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {t('reasoningFlowSubtitle')}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Quick Layout Switcher */}
          <div
            className="flex items-center overflow-hidden rounded-md border text-[10px]"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-app)' }}
          >
            {(
              [
                { id: 'fullscreen', Icon: Maximize2, label: t('reasoningFlowPosFullscreen') },
                { id: 'side', Icon: PanelRight, label: t('reasoningFlowPosSide') },
                { id: 'bottom', Icon: PanelBottom, label: t('reasoningFlowPosBottom') },
                { id: 'floating', Icon: Move, label: t('reasoningFlowPosFloating') },
              ] as Array<{ id: ReasoningFlowPosition; Icon: typeof Maximize2; label: string }>
            ).map(({ id, Icon, label }) => {
              const active = layout === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => void updateSettings({ reasoningFlowPosition: id })}
                  className="inline-flex items-center gap-1 px-2 py-1 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                  }}
                  title={label}
                >
                  <Icon className="h-3 w-3" />
                  {layout === 'fullscreen' && <span className="hidden sm:inline">{label}</span>}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={closeReasoningFlow}
            className="rounded-md p-1 opacity-75 hover:opacity-100"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Turn Switcher + Live Metrics */}
      {turns.length > 0 && activeTurn && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-1.5 text-[10px]"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1">
            {turns.slice(-8).map((tr) => {
              const active = tr.turnIndex === activeTurn.turnIndex;
              return (
                <button
                  key={tr.turnIndex}
                  type="button"
                  onClick={() => setSelectedTurnIndex(tr.turnIndex)}
                  className="rounded border px-2 py-0.5 font-mono font-bold transition-colors"
                  style={{
                    backgroundColor: active ? '#a855f7' : 'var(--bg-surface)',
                    borderColor: active ? '#a855f7' : 'var(--border)',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                  }}
                  title={tr.promptSummary}
                >
                  #{tr.turnIndex}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 font-mono">
            <span style={{ color: '#a855f7' }}>● {activeTurn.stats.thoughts}</span>
            <span style={{ color: '#38bdf8' }}>● {activeTurn.stats.reads}</span>
            <span style={{ color: 'var(--edit-add)' }}>● {activeTurn.stats.edits}</span>
            <span style={{ color: '#f59e0b' }}>● {activeTurn.stats.commands}</span>
          </div>
        </div>
      )}

      {/* Flow Pipeline Canvas */}
      <div className="flex-1 overflow-y-auto p-4">
        {!activeTurn ? (
          <div
            className="mx-auto mt-8 max-w-md rounded-xl border p-6 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <Brain className="mx-auto mb-2 h-8 w-8 opacity-60" style={{ color: '#a855f7' }} />
            <p>{t('reasoningFlowEmpty')}</p>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-0">
            {activeTurn.nodes.map((node, idx) => {
              const st = STAGE_STYLE[node.kind];
              const StageIcon = st.Icon;
              const isLast = idx === activeTurn.nodes.length - 1;
              return (
                <div
                  key={node.id}
                  data-reasoning-node-id={node.id}
                  className="relative flex gap-3 pb-3.5"
                >
                  {/* Glowing Pipeline Spine */}
                  <div className="relative flex flex-col items-center">
                    <div
                      className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                        node.isLive ? 'live-dot-pulse' : ''
                      }`}
                      style={{
                        backgroundColor: st.bg,
                        borderColor: st.border,
                        boxShadow: node.isLive ? `0 0 18px ${st.color}` : 'none',
                      }}
                    >
                      <StageIcon className="h-4 w-4" style={{ color: st.color }} />
                    </div>
                    {!isLast && (
                      <div
                        className="mt-1 w-0.5 flex-1 rounded-full"
                        style={{
                          background: `linear-gradient(to bottom, ${st.color}, ${
                            STAGE_STYLE[activeTurn.nodes[idx + 1]!.kind].color
                          })`,
                          opacity: 0.45,
                        }}
                      />
                    )}
                  </div>

                  {/* Stage Card */}
                  <div
                    className="min-w-0 flex-1 rounded-xl border p-3 transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: node.isLive ? st.color : 'var(--border)',
                      boxShadow: node.isLive ? `0 0 20px ${st.bg}` : 'none',
                    }}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                          style={{ backgroundColor: st.bg, color: st.color }}
                        >
                          {stageLabel[node.kind]}
                        </span>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {getAgentDisplayName(node.agent)}
                        </span>
                      </div>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {formatClock(node.timestamp)}
                      </span>
                    </div>
                    {renderNodeBody(node)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {layout === 'floating' && (
        <>
          <div onPointerDown={(e) => startFloatResize(e, 'n')} className="absolute inset-x-3 top-0 z-20 h-1.5 cursor-ns-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 's')} className="absolute inset-x-3 bottom-0 z-20 h-1.5 cursor-ns-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 'w')} className="absolute inset-y-3 left-0 z-20 w-1.5 cursor-ew-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 'e')} className="absolute inset-y-3 right-0 z-20 w-1.5 cursor-ew-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 'nw')} className="absolute top-0 left-0 z-30 h-3.5 w-3.5 cursor-nwse-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 'ne')} className="absolute top-0 right-0 z-30 h-3.5 w-3.5 cursor-nesw-resize" />
          <div onPointerDown={(e) => startFloatResize(e, 'sw')} className="absolute bottom-0 left-0 z-30 h-3.5 w-3.5 cursor-nesw-resize" />
          <div
            onPointerDown={(e) => startFloatResize(e, 'se')}
            aria-label="Resize floating reasoning window"
            className="absolute right-0 bottom-0 z-30 h-4 w-4 cursor-nwse-resize opacity-85 hover:opacity-100"
            style={{
              background:
                'linear-gradient(135deg, transparent 44%, var(--accent) 48%, transparent 56%, var(--accent) 70%, var(--accent) 100%)',
            }}
          />
        </>
      )}
    </div>
  );
}
