import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import {
  ExternalLink,
  Eye,
  FileCode2,
  GitCompare,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import {
  useAppStore,
  type DiffLayoutMode,
  type DiffScopeMode,
  type EditorTab,
  type FileChangeRecord,
} from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { computeLineEdits } from '../../lib/diffEngine';
import { normalizePathForMatch } from '../../lib/fileLabels';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import { playKeyClick } from '../../lib/soundEngine';
import { calculateTypingRate, MonacoTypingController, SCRAMBLE_GLYPHS } from '../../lib/typingEngine';
import { getTokenColor, tokenizeLine } from '../../lib/codeHighlighter';
import type { LiveInlineChange } from '../../lib/liveSpotlight';
import type { PresenceActivity } from '../../lib/agentPresence';
import { applyMonacoLiveSpotlightDecorations } from '../../lib/monacoLiveSpotlight';
import { buildSideBySideRows, buildUnifiedDiffRows } from '../../lib/unifiedDiff';
import { AgentPresenceOverlay } from './AgentPresenceOverlay';

interface TerminalGridPaneProps {
  tab: EditorTab;
  displayName?: string;
  canAnimate: boolean;
  isMaximized?: boolean;
  isInViewport?: boolean;
  inspectedLine?: number | null;
  xrayHintsByLine?: Record<number, string>;
  onInspectPaneLine?: (filePath: string, content: string, line: number) => void;
  onFocusPaneId?: (tabId: string) => void;
  onToggleMaximizeId?: (tabId: string) => void;
  onOpenInReviewId?: (tabId: string) => void;
}

interface CodeLineRowProps {
  line: string;
  lineNum: number;
  rawTerminal: boolean;
  isRemoved: boolean;
  isAdded: boolean;
  isCursorLine: boolean;
  cursorCol: number;
  scramble: string;
  isScanLine: boolean;
  inReadRange: boolean;
  dimmed: boolean;
  isInspected?: boolean;
  xrayHint?: string;
  onClickLineNum?: (lineNum: number) => void;
  liveChange?: LiveInlineChange;
  showDeletedGhosts?: boolean;
  isLiveSpotlightMode?: boolean;
}

function renderSegmentedLiveLine(
  line: string,
  liveChange: LiveInlineChange,
  showDeletedGhosts: boolean,
  rawTerminal: boolean
) {
  const ghostCol =
    showDeletedGhosts && liveChange.deletedGhost
      ? Math.max(0, Math.min(line.length, liveChange.deletedGhost.col - 1))
      : -1;

  const addedSpans = liveChange.addedRanges
    .map((r) => ({
      start: Math.max(0, Math.min(line.length, r.startCol - 1)),
      end: Math.max(0, Math.min(line.length, r.endCol - 1)),
    }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);

  const cuts = new Set<number>([0, line.length]);
  if (ghostCol >= 0) cuts.add(ghostCol);
  for (const r of addedSpans) {
    cuts.add(r.start);
    cuts.add(r.end);
  }
  const sortedCuts = [...cuts].sort((a, b) => a - b);

  const nodes: Array<ReactNode | string> = [];
  let ghostInserted = false;

  const maybeInsertGhost = (pos: number) => {
    if (ghostInserted || ghostCol !== pos || !liveChange.deletedGhost) return;
    ghostInserted = true;
    nodes.push(
      <span key={`ghost_${pos}`} className="showcode-inline-deleted-ghost">
        {liveChange.deletedGhost.text}
      </span>
    );
  };

  for (let i = 0; i < sortedCuts.length - 1; i += 1) {
    const start = sortedCuts[i]!;
    const end = sortedCuts[i + 1]!;
    maybeInsertGhost(start);
    if (end <= start) continue;
    const chunk = line.slice(start, end);
    const isAdded = addedSpans.some((r) => start >= r.start && end <= r.end);
    const renderedChunk = rawTerminal
      ? chunk
      : tokenizeLine(chunk).map((tok, tIdx) => (
          <span key={`${start}_${tIdx}`} style={{ color: getTokenColor(tok.kind) }}>
            {tok.text}
          </span>
        ));

    if (isAdded) {
      nodes.push(
        <span key={`add_${start}`} className="showcode-inline-added">
          {renderedChunk}
        </span>
      );
    } else {
      nodes.push(
        <span key={`norm_${start}`}>{renderedChunk}</span>
      );
    }
  }
  maybeInsertGhost(line.length);
  return nodes;
}

const CodeLineRow = memo(function CodeLineRow({
  line,
  lineNum,
  rawTerminal,
  isRemoved,
  isAdded,
  isCursorLine,
  cursorCol,
  scramble,
  isScanLine,
  inReadRange,
  dimmed,
  isInspected = false,
  xrayHint,
  onClickLineNum,
  liveChange,
  showDeletedGhosts = false,
  isLiveSpotlightMode = false,
}: CodeLineRowProps) {
  const hasInlineAdd =
    liveChange && (liveChange.kind === 'added' || liveChange.addedRanges.length > 0);
  const hasInlineRemoveOnly =
    showDeletedGhosts &&
    liveChange &&
    Boolean(liveChange.deletedGhost) &&
    liveChange.addedRanges.length === 0;

  const lineClass = isInspected
    ? 'showcode-xray-inspected-line'
    : isRemoved || hasInlineRemoveOnly
      ? 'showcode-line-removed'
      : isScanLine
        ? 'showcode-read-scan-line'
        : inReadRange
          ? 'showcode-read-range-bg'
          : isAdded || hasInlineAdd
            ? 'showcode-line-added'
            : isLiveSpotlightMode && isCursorLine
              ? 'showcode-live-cursor-line'
              : '';

  const showAiCaret = !isLiveSpotlightMode && !liveChange && isCursorLine;
  const beforeCursor = showAiCaret ? line.slice(0, cursorCol) : line;
  const afterCursor = showAiCaret ? line.slice(cursorCol) : '';

  return (
    <div
      data-line-idx={lineNum - 1}
      onClick={onClickLineNum ? () => onClickLineNum(lineNum) : undefined}
      className={`orbital-code-row flex min-h-[1.35em] items-start px-1.5 ${onClickLineNum ? 'cursor-pointer hover:bg-white/[0.04]' : ''} ${lineClass} ${
        dimmed
          ? isLiveSpotlightMode
            ? 'showcode-line-spotlight-dimmed'
            : 'showcode-line-dimmed'
          : ''
      }`}
    >
      {!rawTerminal && (
        <span
          className="orbital-line-num me-3 w-7 shrink-0 select-none text-right text-[10px]"
          style={{
            color: isCursorLine ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {lineNum}
        </span>
      )}

      <span
        className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${
          isRemoved ? 'showcode-text-removed' : ''
        }`}
        style={
          rawTerminal
            ? { color: isRemoved ? 'var(--edit-remove)' : 'var(--accent)' }
            : undefined
        }
      >
        {liveChange ? (
          renderSegmentedLiveLine(line, liveChange, showDeletedGhosts, rawTerminal)
        ) : rawTerminal ? (
          beforeCursor
        ) : (
          tokenizeLine(beforeCursor).map((tok, tIdx) => (
            <span key={tIdx} style={{ color: getTokenColor(tok.kind) }}>
              {tok.text}
            </span>
          ))
        )}

        {showAiCaret && (
          <span className={scramble ? 'showcode-matrix-head' : 'showcode-ai-caret'}>
            {scramble || '\u200B'}
          </span>
        )}

        {showAiCaret &&
          afterCursor.length > 0 &&
          (rawTerminal
            ? afterCursor
            : tokenizeLine(afterCursor).map((tok, tIdx) => (
                <span key={`a_${tIdx}`} style={{ color: getTokenColor(tok.kind) }}>
                  {tok.text}
                </span>
              )))}

        {xrayHint && (
          <span className="showcode-xray-hint select-none">
            {'   ← '}
            {xrayHint}
          </span>
        )}
      </span>
    </div>
  );
});

interface TextRenderState {
  lines: string[];
  cursorLine: number; // 0-based
  cursorCol: number;
  scramble: string;
  removedLines: Set<number>;
  addedLines: Set<number>;
  readRange: { start: number; end: number; scanLine: number } | null;
}

function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n/g, '\n') : text;
}

function getOrCreateGridModel(
  filePath: string,
  language: string,
  initialValue: string
): monaco.editor.ITextModel {
  const uri = monaco.Uri.parse(`showcode-grid:///${encodeURIComponent(filePath)}`);
  const existing = monaco.editor.getModel(uri);
  if (existing) {
    if (existing.getLanguageId() !== language) {
      monaco.editor.setModelLanguage(existing, language);
    }
    return existing;
  }
  return monaco.editor.createModel(initialValue, language, uri);
}

const GRID_LINE_WINDOW_THRESHOLD = 160;
const GRID_INITIAL_WINDOW_BEFORE = 40;
const GRID_INITIAL_WINDOW_AFTER = 100;
const GRID_WINDOW_EXPAND_STEP = 160;

function computeInitialLineWindow(focusIdx: number): { start: number; end: number } {
  const safeFocus = Math.max(0, focusIdx);
  const start = Math.max(0, safeFocus - GRID_INITIAL_WINDOW_BEFORE);
  return { start, end: safeFocus + GRID_INITIAL_WINDOW_AFTER };
}

/**
 * Text/Terminal-style 60fps animator for 'terminal-frame' & 'raw-terminal' grid tiles.
 */
function TextGridBody({
  tab,
  displayName,
  canAnimate,
  rawTerminal,
  inspectedLine,
  xrayHintsByLine,
  onInspectLine,
}: {
  tab: EditorTab;
  displayName?: string;
  canAnimate: boolean;
  rawTerminal: boolean;
  inspectedLine?: number | null;
  xrayHintsByLine?: Record<number, string>;
  onInspectLine?: (line: number) => void;
}) {
  const settings = useAppStore((s) => s.settings);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const currentTurnId = useAppStore((s) => s.currentTurnId);
  const consumeTabJob = useAppStore((s) => s.consumeTabJob);
  const clearTabLiveSpotlight = useAppStore((s) => s.clearTabLiveSpotlight);
  const privacy = settings.studio.privacyMasking;
  const focusDimming = settings.studio.focusDimming;
  const agentPresence = settings.agentPresence;
  const headJob = tab.animationQueue[0] ?? null;
  const liveSpotlight = !headJob ? tab.liveSpotlight ?? null : null;
  const [showDeletedGhosts, setShowDeletedGhosts] = useState(false);
  const [presenceCoord, setPresenceCoord] = useState<{
    x: number;
    y: number;
    activity: PresenceActivity;
  } | null>(null);
  const parkedBotRef = useRef<{
    turnId: number;
    x: number;
    y: number;
    activity: PresenceActivity;
  } | null>(null);

  const [renderState, setRenderState] = useState<TextRenderState>(() => {
    const initial = normalizeNewlines(maskCodeSecrets(tab.renderedContent, privacy));
    return {
      lines: initial.length > 0 ? initial.split('\n') : [''],
      cursorLine: -1,
      cursorCol: 0,
      scramble: '',
      removedLines: new Set(),
      addedLines: new Set(),
      readRange: null,
    };
  });

  const [lineWindow, setLineWindow] = useState<{ start: number; end: number }>(() =>
    computeInitialLineWindow(tab.readRange?.start ? tab.readRange.start - 1 : 0)
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const lastScrolledLineRef = useRef<number>(-1);
  const lastSpotlightScrollTickRef = useRef<number>(-1);
  const runningJobIdRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<{ content: string; privacy: boolean }>({
    content: tab.renderedContent,
    privacy,
  });

  useEffect(() => {
    setLineWindow(
      computeInitialLineWindow(tab.readRange?.start ? tab.readRange.start - 1 : 0)
    );
  }, [tab.id]);

  useEffect(() => {
    if (!liveSpotlight) {
      setShowDeletedGhosts(false);
      return;
    }
    const hasGhosts =
      liveSpotlight.deletedLineGhosts.length > 0 ||
      liveSpotlight.lineChanges.some((c) => Boolean(c.deletedGhost));
    setShowDeletedGhosts(hasGhosts);

    const ghostTimer = hasGhosts
      ? setTimeout(() => {
          setShowDeletedGhosts(false);
        }, 700)
      : null;
    const tick = liveSpotlight.tick;
    const tabId = tab.id;
    const idleTimer = setTimeout(() => {
      clearTabLiveSpotlight(tabId, tick);
    }, 2000);

    return () => {
      if (ghostTimer) clearTimeout(ghostTimer);
      clearTimeout(idleTimer);
    };
  }, [tab.id, liveSpotlight?.tick, clearTabLiveSpotlight]);

  // Sync settled content when idle or when privacyMasking toggles; ALWAYS clear stale
  // readRange / cursorLine when a read finishes so dimming never stays stuck!
  useEffect(() => {
    if (headJob) return;
    if (
      lastSyncedRef.current.content === tab.renderedContent &&
      lastSyncedRef.current.privacy === privacy
    ) {
      setRenderState((prev) =>
        prev.readRange !== null || prev.cursorLine >= 0 || prev.scramble
          ? {
              ...prev,
              cursorLine: -1,
              cursorCol: 0,
              scramble: '',
              readRange: null,
            }
          : prev
      );
      return;
    }
    lastSyncedRef.current = { content: tab.renderedContent, privacy };
    const text = normalizeNewlines(maskCodeSecrets(tab.renderedContent, privacy));
    setRenderState({
      lines: text.length > 0 ? text.split('\n') : [''],
      cursorLine: -1,
      cursorCol: 0,
      scramble: '',
      removedLines: new Set(),
      addedLines: new Set(),
      readRange: null,
    });
  }, [tab.renderedContent, privacy, headJob]);

  // Auto-scroll ONLY when the active line number changes (never on every char tick)
  const targetScrollLine =
    liveSpotlight !== null
      ? liveSpotlight.focusLine - 1
      : renderState.cursorLine >= 0
        ? renderState.cursorLine
        : renderState.readRange
          ? renderState.readRange.scanLine - 1
          : -1;

  // Ensure active edit / scan / spotlight line is always inside the windowed slice
  useEffect(() => {
    if (targetScrollLine < 0 || renderState.lines.length <= GRID_LINE_WINDOW_THRESHOLD) {
      return;
    }
    setLineWindow((prev) => {
      if (targetScrollLine >= prev.start + 10 && targetScrollLine <= prev.end - 10) {
        return prev;
      }
      return {
        start: Math.max(0, targetScrollLine - 70),
        end: Math.min(renderState.lines.length, targetScrollLine + 110),
      };
    });
  }, [targetScrollLine, renderState.lines.length]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const total = renderState.lines.length;
      if (total <= GRID_LINE_WINDOW_THRESHOLD) return;
      const el = e.currentTarget;
      const nearTop = el.scrollTop < 120;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
      if (!nearTop && !nearBottom) return;
      setLineWindow((prev) => {
        let nextStart = prev.start;
        let nextEnd = prev.end;
        if (nearTop && prev.start > 0) {
          nextStart = Math.max(0, prev.start - GRID_WINDOW_EXPAND_STEP);
        }
        if (nearBottom && prev.end < total) {
          nextEnd = Math.min(total, prev.end + GRID_WINDOW_EXPAND_STEP);
        }
        if (nextStart === prev.start && nextEnd === prev.end) return prev;
        return { start: nextStart, end: nextEnd };
      });
    },
    [renderState.lines.length]
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || targetScrollLine < 0) return;
    const spotlightTickChanged =
      liveSpotlight !== null && lastSpotlightScrollTickRef.current !== liveSpotlight.tick;
    if (!spotlightTickChanged && lastScrolledLineRef.current === targetScrollLine) return;
    lastScrolledLineRef.current = targetScrollLine;
    if (liveSpotlight !== null) {
      lastSpotlightScrollTickRef.current = liveSpotlight.tick;
    }
    const lineEl = el.querySelector<HTMLElement>(
      `[data-line-idx="${targetScrollLine}"]`
    );
    lineEl?.scrollIntoView({
      block: spotlightTickChanged ? 'center' : 'nearest',
      behavior: spotlightTickChanged ? 'smooth' : 'auto',
    });
  }, [targetScrollLine, liveSpotlight?.tick]);

  // Recall parked mini bot immediately when a NEW agent turn begins
  useEffect(() => {
    if (parkedBotRef.current && parkedBotRef.current.turnId !== currentTurnId) {
      parkedBotRef.current = null;
      setPresenceCoord(null);
    }
  }, [currentTurnId]);

  useEffect(() => {
    if (!agentPresence?.enabled) {
      parkedBotRef.current = null;
      setPresenceCoord(null);
      return;
    }
    const activeLineIdx =
      liveSpotlight !== null
        ? liveSpotlight.focusLine - 1
        : renderState.cursorLine >= 0
          ? renderState.cursorLine
          : renderState.readRange
            ? renderState.readRange.scanLine - 1
            : -1;
    const scrollEl = scrollRef.current;
    if (activeLineIdx < 0 || !scrollEl) {
      // Keep mini robot parked on this file (no dimming!) until a NEW turn starts
      if (
        (agentPresence.style ?? 'robot-swarm') === 'robot-swarm' &&
        parkedBotRef.current?.turnId === currentTurnId
      ) {
        setPresenceCoord({
          x: parkedBotRef.current.x,
          y: parkedBotRef.current.y,
          activity: parkedBotRef.current.activity,
        });
      } else {
        setPresenceCoord(null);
      }
      return;
    }
    const lineEl = scrollEl.querySelector<HTMLElement>(`[data-line-idx="${activeLineIdx}"]`);
    if (!lineEl) {
      return;
    }
    const col =
      liveSpotlight !== null
        ? Math.max(
            0,
            (liveSpotlight.lineChanges.find((c) => c.lineNumber === liveSpotlight.focusLine)
              ?.addedRanges[0]?.endCol ?? 1) - 1
          )
        : renderState.cursorLine >= 0
          ? renderState.cursorCol
          : 0;
    const fontPx = Math.max(11, settings.fontSize - 1);
    const charWidth = fontPx * 0.6;
    const gutterWidth = rawTerminal ? 12 : 46;
    const y = lineEl.offsetTop - scrollEl.scrollTop;
    const x = gutterWidth + Math.min(col, 60) * charWidth;
    const activity: PresenceActivity =
      liveSpotlight !== null
        ? 'editing-live'
        : renderState.readRange !== null
          ? 'reading'
          : 'typing';
    parkedBotRef.current = { turnId: currentTurnId, x, y, activity };
    setPresenceCoord({ x, y, activity });
  }, [
    agentPresence?.enabled,
    agentPresence?.style,
    currentTurnId,
    liveSpotlight?.tick,
    liveSpotlight?.focusLine,
    renderState.cursorLine,
    renderState.cursorCol,
    renderState.readRange?.scanLine,
    rawTerminal,
    settings.fontSize,
  ]);

  // Run head animation job if allowed by concurrency mode
  useEffect(() => {
    if (!headJob || !canAnimate) return;
    if (runningJobIdRef.current === headJob.id) return;
    runningJobIdRef.current = headJob.id;

    let cancelled = false;
    const job = headJob;
    const queuedRemaining = Math.max(0, tab.animationQueue.length - 1);

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));
    const nextFrame = () =>
      new Promise<number>((resolve) => requestAnimationFrame((ts) => resolve(ts)));

    const typeIntoLines = async (
      workingLines: string[],
      insertAtLineIdx: number,
      text: string,
      anchorLineIdx: number,
      removedSet: Set<number>
    ): Promise<void> => {
      if (text.length === 0) return;
      let curLine = insertAtLineIdx;
      let curCol = 0;
      let offset = 0;
      let carry = 0;
      let lastTs = await nextFrame();

      while (!cancelled && offset < text.length) {
        const now = await nextFrame();
        if (cancelled) return;
        const dtSec = Math.min(0.06, Math.max(0.008, (now - lastTs) / 1000));
        lastTs = now;

        const curSettings = useAppStore.getState().settings;
        const rate = calculateTypingRate({
          totalChars: text.length,
          queuedJobs: queuedRemaining,
          animationSpeed: curSettings.animationSpeed,
          speedStrategy: curSettings.speedStrategy,
          hackerEnabled: curSettings.hackerMode.enabled,
        });

        let chunk: string;
        if (rate.instant) {
          chunk = text.slice(offset);
          offset = text.length;
        } else {
          const jitter = curSettings.hackerMode.enabled
            ? 0.85 + Math.random() * 0.35
            : 1;
          carry += rate.charsPerSecond * jitter * dtSec;
          const emit = Math.max(1, Math.floor(carry));
          carry = Math.max(0, carry - emit);
          const nextOffset = Math.min(text.length, offset + emit);
          chunk = text.slice(offset, nextOffset);
          offset = nextOffset;
        }

        const parts = chunk.split('\n');
        const currentLineStr = workingLines[curLine] ?? '';
        workingLines[curLine] =
          currentLineStr.slice(0, curCol) + parts[0] + currentLineStr.slice(curCol);

        if (parts.length > 1) {
          const tail = workingLines[curLine].slice(curCol + parts[0].length);
          workingLines[curLine] = workingLines[curLine].slice(0, curCol + parts[0].length);
          const midLines = parts.slice(1);
          midLines[midLines.length - 1] += tail;
          workingLines.splice(curLine + 1, 0, ...midLines);
          curLine += parts.length - 1;
          curCol = parts[parts.length - 1].length;
        } else {
          curCol += parts[0].length;
        }

        const added = new Set<number>();
        for (let l = anchorLineIdx; l <= curLine; l += 1) {
          added.add(l);
        }

        const scramble =
          curSettings.hackerMode.enabled &&
          curSettings.hackerMode.matrixScramble &&
          offset < text.length
            ? SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)] +
              SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)]
            : '';

        if (curSettings.audio.enabled) {
          playKeyClick(curSettings.audio.volume, curSettings.hackerMode.enabled);
        }

        setRenderState({
          lines: [...workingLines],
          cursorLine: curLine,
          cursorCol: curCol,
          scramble,
          removedLines: new Set(removedSet),
          addedLines: added,
          readRange: null,
        });
      }
    };

    const run = async (): Promise<string> => {
      const curSettings = useAppStore.getState().settings;
      const mask = curSettings.studio.privacyMasking;

      if (job.kind === 'read-scan') {
        const base = normalizeNewlines(maskCodeSecrets(tab.renderedContent, mask));
        const lines = base.length > 0 ? base.split('\n') : [''];
        const start = Math.min(Math.max(1, job.lineStart), lines.length);
        const end = Math.min(Math.max(start, job.lineEnd), lines.length);

        if (curSettings.animationSpeed === 0) {
          setRenderState({
            lines,
            cursorLine: -1,
            cursorCol: 0,
            scramble: '',
            removedLines: new Set(),
            addedLines: new Set(),
            readRange: { start, end, scanLine: start },
          });
          await sleep(260);
        } else {
          const span = Math.max(1, end - start + 1);
          const totalMs =
            Math.min(1500, Math.max(420, span * (curSettings.hackerMode.enabled ? 45 : 95))) /
            Math.max(0.5, curSettings.animationSpeed);
          const started = performance.now();
          while (!cancelled) {
            const progress = Math.min(1, (performance.now() - started) / totalMs);
            const scanLine = Math.min(
              end,
              start + Math.floor(progress * (span - 0.001))
            );
            setRenderState({
              lines,
              cursorLine: -1,
              cursorCol: 0,
              scramble: '',
              removedLines: new Set(),
              addedLines: new Set(),
              readRange: { start, end, scanLine },
            });
            if (progress >= 1) break;
            await nextFrame();
          }
          await sleep(220);
        }
        return base;
      }

      if (job.kind === 'stream-open') {
        const target = normalizeNewlines(maskCodeSecrets(job.targetContent, mask));
        const targetLines = target.split('\n');
        if (curSettings.animationSpeed === 0) {
          return target;
        }
        const budgetMs =
          (curSettings.hackerMode.enabled ? 900 : 1400) /
          Math.max(0.5, curSettings.animationSpeed);
        const started = performance.now();
        let written = 0;
        while (!cancelled && written < targetLines.length) {
          const progress = Math.min(1, (performance.now() - started) / budgetMs);
          written = Math.min(
            targetLines.length,
            Math.max(written + 1, Math.ceil(progress * targetLines.length))
          );
          const slice = targetLines.slice(0, written);
          setRenderState({
            lines: slice,
            cursorLine: slice.length - 1,
            cursorCol: slice[slice.length - 1]?.length ?? 0,
            scramble: '',
            removedLines: new Set(),
            addedLines: new Set(),
            readRange: null,
          });
          if (written >= targetLines.length) break;
          await nextFrame();
        }
        return target;
      }

      if (job.kind === 'create-type') {
        const target = normalizeNewlines(maskCodeSecrets(job.targetContent, mask));
        if (curSettings.animationSpeed === 0) return target;
        const working = [''];
        await typeIntoLines(working, 0, target, 0, new Set());
        return target;
      }

      // edit-diff
      const oldText = normalizeNewlines(maskCodeSecrets(job.oldContent, mask));
      const newText = normalizeNewlines(maskCodeSecrets(job.newContent, mask));
      if (curSettings.animationSpeed === 0) return newText;

      const ops = computeLineEdits(oldText, newText);
      const working = oldText.length > 0 ? oldText.split('\n') : [''];
      let delta = 0;

      for (const op of ops) {
        if (cancelled) return working.join('\n');
        const startIdx = Math.max(0, op.startLine - 1 + delta);
        const style = useAppStore.getState().settings.editReplaceStyle;
        const hackerOn = useAppStore.getState().settings.hackerMode.enabled;
        const removedCount = op.removedLines.length;
        const addedCount = op.addedLines.length;

        if (style === 'inline-diff-then-fade' && removedCount > 0 && addedCount > 0) {
          const remSet = new Set<number>();
          for (let i = 0; i < removedCount; i += 1) remSet.add(startIdx + i);

          const insertIdx = startIdx + removedCount;
          working.splice(insertIdx, 0, '');
          await typeIntoLines(
            working,
            insertIdx,
            op.addedLines.join('\n'),
            insertIdx,
            remSet
          );
          if (cancelled) return working.join('\n');
          await sleep(hackerOn ? 450 : 1000);
          if (cancelled) return working.join('\n');
          working.splice(startIdx, removedCount);
        } else {
          if (removedCount > 0) {
            if (style === 'strike-then-type' || style === 'inline-diff-then-fade') {
              const remSet = new Set<number>();
              for (let i = 0; i < removedCount; i += 1) remSet.add(startIdx + i);
              setRenderState({
                lines: [...working],
                cursorLine: startIdx,
                cursorCol: 0,
                scramble: '',
                removedLines: remSet,
                addedLines: new Set(),
                readRange: null,
              });
              await sleep(hackerOn ? 110 : 280);
              if (cancelled) return working.join('\n');
            }
            working.splice(startIdx, removedCount);
          }

          if (addedCount > 0) {
            if (working.length === 0) {
              working.push('');
            } else {
              working.splice(startIdx, 0, '');
            }
            await typeIntoLines(
              working,
              startIdx,
              op.addedLines.join('\n'),
              startIdx,
              new Set()
            );
            if (cancelled) return working.join('\n');
          }
        }

        delta += addedCount - removedCount;
      }

      return newText;
    };

    run().then((settled) => {
      if (cancelled) return;
      runningJobIdRef.current = null;
      consumeTabJob(tab.id, job.id, settled);
    });

    return () => {
      cancelled = true;
      if (runningJobIdRef.current === job.id) {
        runningJobIdRef.current = null;
      }
    };
  }, [tab.id, headJob?.id, canAnimate, consumeTabJob]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        dir="ltr"
        className="orbital-pane-body flex-1 overflow-auto p-2.5 font-mono leading-relaxed"
        style={{
          backgroundColor: rawTerminal ? 'var(--bg-app)' : 'var(--bg-editor)',
          fontSize: `${Math.max(11, settings.fontSize - 1)}px`,
          fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
        }}
      >
      {rawTerminal && (
        <div
          className="mb-1.5 text-[11px] opacity-75 hacker-phosphor"
          style={{ color: 'var(--accent)' }}
        >
          $ stream --follow {maskPath(tab.filePath, privacy)}
        </div>
      )}

      {(() => {
        const totalLines = renderState.lines.length;
        const focusIdx = targetScrollLine >= 0 ? targetScrollLine : 0;
        let startIdx = 0;
        let endIdx = totalLines;
        if (totalLines > GRID_LINE_WINDOW_THRESHOLD) {
          if (headJob !== null) {
            startIdx = Math.max(0, focusIdx - 80);
            endIdx = Math.min(totalLines, focusIdx + 100);
          } else {
            startIdx = Math.max(0, Math.min(lineWindow.start, totalLines));
            endIdx = Math.min(totalLines, Math.max(lineWindow.end, startIdx + 100));
          }
        }
        const slice =
          startIdx === 0 && endIdx === totalLines
            ? renderState.lines
            : renderState.lines.slice(startIdx, endIdx);
        const hiddenBelow = totalLines - endIdx;
        const liveChangeMap = new Map<number, LiveInlineChange>();
        if (liveSpotlight) {
          for (const c of liveSpotlight.lineChanges) {
            liveChangeMap.set(c.lineNumber, c);
          }
        }
        const liveDimmingOn =
          liveSpotlight !== null && (settings.vscodeBridge?.spotlightDimming ?? true);
        const renderGhostRows = (afterLineNum: number) => {
          if (!liveSpotlight || !showDeletedGhosts) return null;
          const ghosts = liveSpotlight.deletedLineGhosts.filter(
            (g) => g.afterLineNumber === afterLineNum && g.text.trim().length > 0
          );
          if (ghosts.length === 0) return null;
          return ghosts.map((g, gi) => (
            <div
              key={`dlg_${afterLineNum}_${gi}`}
              className="showcode-line-removed showcode-text-removed flex min-h-[1.35em] items-start px-1.5"
            >
              {!rawTerminal && (
                <span className="me-3 w-7 shrink-0 select-none text-right text-[10px]">-</span>
              )}
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{g.text}</span>
            </div>
          ));
        };

        return (
          <>
            {startIdx > 0 && (
              <button
                type="button"
                onClick={() =>
                  setLineWindow((prev) => ({
                    start: Math.max(0, prev.start - GRID_WINDOW_EXPAND_STEP),
                    end: prev.end,
                  }))
                }
                className="block w-full px-1.5 py-0.5 text-left text-[10px] opacity-65 transition-opacity hover:opacity-100 select-none"
                style={{ color: 'var(--text-muted)' }}
              >
                ··· {startIdx} lines above ···
              </button>
            )}
            {startIdx === 0 && renderGhostRows(0)}
            {slice.map((line, relIdx) => {
              const absIdx = startIdx + relIdx;
              const lineNum = absIdx + 1;
              const isRemoved = renderState.removedLines.has(absIdx);
              const isAdded = renderState.addedLines.has(absIdx);
              const liveChange = liveChangeMap.get(lineNum);
              const isCursorLine =
                liveSpotlight !== null
                  ? lineNum === liveSpotlight.focusLine
                  : renderState.cursorLine === absIdx;
              const isScanLine = renderState.readRange?.scanLine === lineNum;
              const inReadRange =
                renderState.readRange !== null &&
                lineNum >= renderState.readRange.start &&
                lineNum <= renderState.readRange.end;

              const isFocused =
                liveSpotlight !== null
                  ? lineNum >= liveSpotlight.focusStartLine &&
                    lineNum <= liveSpotlight.focusEndLine
                  : isCursorLine ||
                    isAdded ||
                    isRemoved ||
                    isScanLine ||
                    inReadRange ||
                    (renderState.cursorLine >= 0 &&
                      Math.abs(absIdx - renderState.cursorLine) <= 2);

              const dimmed =
                liveSpotlight !== null
                  ? liveDimmingOn && !isFocused
                  : focusDimming &&
                    (renderState.cursorLine >= 0 || renderState.readRange !== null) &&
                    !isFocused;

              return (
                <div key={absIdx}>
                  <CodeLineRow
                    line={line}
                    lineNum={lineNum}
                    rawTerminal={rawTerminal}
                    isRemoved={isRemoved}
                    isAdded={isAdded}
                    isCursorLine={isCursorLine}
                    cursorCol={
                      liveSpotlight === null && isCursorLine ? renderState.cursorCol : 0
                    }
                    scramble={
                      liveSpotlight === null && isCursorLine ? renderState.scramble : ''
                    }
                    isScanLine={isScanLine}
                    inReadRange={inReadRange}
                    dimmed={dimmed}
                    isInspected={inspectedLine === lineNum}
                    xrayHint={xrayHintsByLine?.[lineNum]}
                    onClickLineNum={onInspectLine}
                    liveChange={liveChange}
                    showDeletedGhosts={showDeletedGhosts}
                    isLiveSpotlightMode={liveSpotlight !== null}
                  />
                  {renderGhostRows(lineNum)}
                </div>
              );
            })}
            {hiddenBelow > 0 && (
              <button
                type="button"
                onClick={() =>
                  setLineWindow((prev) => ({
                    start: prev.start,
                    end: Math.min(totalLines, prev.end + GRID_WINDOW_EXPAND_STEP),
                  }))
                }
                className="block w-full px-1.5 py-0.5 text-left text-[10px] opacity-65 transition-opacity hover:opacity-100 select-none"
                style={{ color: 'var(--text-muted)' }}
              >
                ··· {hiddenBelow} lines below ···
              </button>
            )}
          </>
        );
      })()}
      </div>
      {(agentPresence?.enabled ?? false) && presenceCoord !== null && (
        <AgentPresenceOverlay
          visible
          compact
          styleMode={agentPresence?.style ?? 'robot-swarm'}
          agent={agentStatus.agent}
          model={agentStatus.model}
          activity={presenceCoord.activity}
          x={presenceCoord.x}
          y={presenceCoord.y}
          containerWidth={scrollRef.current?.clientWidth || 360}
          containerHeight={scrollRef.current?.clientHeight || 240}
          fileName={displayName ?? tab.fileName}
        />
      )}
    </div>
  );
}

/**
 * Full Monaco Editor instance inside a grid tile when paneStyle === 'monaco-split'.
 */
function MonacoGridBody({
  tab,
  displayName,
  canAnimate,
  inspectedLine,
  xrayHintsByLine,
  onInspectLine,
}: {
  tab: EditorTab;
  displayName?: string;
  canAnimate: boolean;
  inspectedLine?: number | null;
  xrayHintsByLine?: Record<number, string>;
  onInspectLine?: (line: number) => void;
}) {
  const settings = useAppStore((s) => s.settings);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const xrayEnabled = useAppStore((s) => s.xrayEnabled);
  const consumeTabJob = useAppStore((s) => s.consumeTabJob);
  const clearTabLiveSpotlight = useAppStore((s) => s.clearTabLiveSpotlight);
  const [editorReady, setEditorReady] = useState(false);
  const [presenceCoord, setPresenceCoord] = useState<{
    x: number;
    y: number;
    activity: PresenceActivity;
  } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const controllerRef = useRef<MonacoTypingController | null>(null);
  const runningJobIdRef = useRef<string | null>(null);
  const hintsDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const inspectedDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const liveSpotlightDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const lastSpotlightTickRef = useRef<number>(-1);
  const mouseDisposablesRef = useRef<monaco.IDisposable[]>([]);
  const hoverThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onInspectLineRef = useRef(onInspectLine);
  onInspectLineRef.current = onInspectLine;
  const hoverLiveRef = useRef(xrayEnabled && settings.xrayHoverEnabled);
  hoverLiveRef.current = xrayEnabled && settings.xrayHoverEnabled;

  const headJob = tab.animationQueue[0] ?? null;

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    const ctrl = new MonacoTypingController();
    ctrl.attach(editor);
    ctrl.setPresenceListener((pt) => {
      if (!pt) {
        setPresenceCoord(null);
        return;
      }
      if (!useAppStore.getState().settings.agentPresence?.enabled) {
        return;
      }
      try {
        const visiblePos = editor.getScrolledVisiblePosition({
          lineNumber: pt.line,
          column: pt.col,
        });
        if (!visiblePos) {
          setPresenceCoord(null);
          return;
        }
        setPresenceCoord({
          x: visiblePos.left,
          y: visiblePos.top,
          activity: pt.activity,
        });
      } catch {
        setPresenceCoord(null);
      }
    });
    controllerRef.current = ctrl;
    hintsDecorationsRef.current = editor.createDecorationsCollection([]);
    inspectedDecorationsRef.current = editor.createDecorationsCollection([]);
    liveSpotlightDecorationsRef.current = editor.createDecorationsCollection([]);

    for (const d of mouseDisposablesRef.current) d.dispose();
    mouseDisposablesRef.current = [
      editor.onMouseDown((e) => {
        const line = e.target.position?.lineNumber;
        if (!line) return;
        const targetType = e.target.type;
        if (
          targetType === monaco.editor.MouseTargetType.CONTENT_TEXT ||
          targetType === monaco.editor.MouseTargetType.CONTENT_EMPTY ||
          targetType === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
        ) {
          onInspectLineRef.current?.(line);
        }
      }),
      editor.onMouseMove((e) => {
        if (!hoverLiveRef.current) return;
        const line = e.target.position?.lineNumber;
        if (!line || hoverThrottleRef.current) return;
        hoverThrottleRef.current = setTimeout(() => {
          hoverThrottleRef.current = null;
        }, 90);
        onInspectLineRef.current?.(line);
      }),
    ];

    setEditorReady(true);
  };

  useEffect(() => {
    const filePath = tab.filePath;
    return () => {
      if (hoverThrottleRef.current) {
        clearTimeout(hoverThrottleRef.current);
        hoverThrottleRef.current = null;
      }
      for (const d of mouseDisposablesRef.current) d.dispose();
      mouseDisposablesRef.current = [];
      hintsDecorationsRef.current?.clear();
      inspectedDecorationsRef.current?.clear();
      liveSpotlightDecorationsRef.current?.clear();
      lastSpotlightTickRef.current = -1;
      controllerRef.current?.setPresenceListener(null);
      controllerRef.current?.detach();
      controllerRef.current = null;
      setPresenceCoord(null);
      const editor = editorRef.current;
      if (editor) {
        editor.setModel(null);
        editorRef.current = null;
      }
      const uri = monaco.Uri.parse(`showcode-grid:///${encodeURIComponent(filePath)}`);
      monaco.editor.getModel(uri)?.dispose();
    };
  }, [tab.filePath]);

  useEffect(() => {
    const collection = hintsDecorationsRef.current;
    const model = editorRef.current?.getModel();
    if (!collection || !model || !xrayHintsByLine) {
      collection?.clear();
      return;
    }
    const maxLine = model.getLineCount();
    const decorations: monaco.editor.IModelDeltaDecoration[] = [];
    for (const [lineStr, hint] of Object.entries(xrayHintsByLine)) {
      const lineNum = Number(lineStr);
      if (!Number.isFinite(lineNum) || lineNum < 1 || lineNum > maxLine || !hint) continue;
      if (decorations.length >= 120) break;
      const col = model.getLineMaxColumn(lineNum);
      decorations.push({
        range: new monaco.Range(lineNum, col, lineNum, col),
        options: {
          after: {
            content: `   ← ${hint}`,
            inlineClassName: 'showcode-xray-hint',
          },
        },
      });
    }
    collection.set(decorations);
  }, [editorReady, xrayHintsByLine, tab.renderedContent]);

  useEffect(() => {
    const collection = inspectedDecorationsRef.current;
    const model = editorRef.current?.getModel();
    if (!collection || !model || !inspectedLine) {
      collection?.clear();
      return;
    }
    const clamped = Math.max(1, Math.min(inspectedLine, model.getLineCount()));
    collection.set([
      {
        range: new monaco.Range(clamped, 1, clamped, 1),
        options: {
          isWholeLine: true,
          className: 'showcode-xray-inspected-line',
        },
      },
    ]);
  }, [editorReady, inspectedLine]);

  useEffect(() => {
    if (!editorReady || !editorRef.current || !controllerRef.current) return;
    const editor = editorRef.current;
    const controller = controllerRef.current;

    const privacy = settings.studio.privacyMasking;
    const maskedRendered = maskCodeSecrets(tab.renderedContent, privacy);
    const model = getOrCreateGridModel(tab.filePath, tab.language, maskedRendered);

    if (editor.getModel() !== model) {
      editor.setModel(model);
    }

    if (!headJob || !canAnimate) {
      if (!headJob && model.getValue() !== maskedRendered) {
        model.setValue(maskedRendered);
      }
      return;
    }

    if (runningJobIdRef.current === headJob.id) return;
    runningJobIdRef.current = headJob.id;

    if (headJob.kind === 'read-scan' && model.getValue() !== maskedRendered) {
      model.setValue(maskedRendered);
    } else if (headJob.kind === 'edit-diff') {
      const maskedOld = maskCodeSecrets(headJob.oldContent, privacy);
      if (model.getValue() !== maskedOld) {
        model.setValue(maskedOld);
      }
    }

    let cancelled = false;
    const queuedRemaining = Math.max(0, tab.animationQueue.length - 1);

    controller
      .runJob(
        headJob,
        queuedRemaining,
        () => useAppStore.getState().settings,
        () => true
      )
      .then((settled) => {
        if (cancelled) return;
        runningJobIdRef.current = null;
        consumeTabJob(tab.id, headJob.id, settled);
      });

    return () => {
      cancelled = true;
      if (runningJobIdRef.current === headJob.id) {
        controller.cancel();
        runningJobIdRef.current = null;
      }
    };
  }, [
    editorReady,
    tab.id,
    tab.language,
    tab.renderedContent,
    headJob?.id,
    canAnimate,
    settings.studio.privacyMasking,
    consumeTabJob,
  ]);

  useEffect(() => {
    const collection = liveSpotlightDecorationsRef.current;
    const editor = editorRef.current;
    const spotlight = tab.liveSpotlight ?? null;
    if (!editorReady || !editor || !collection || headJob || !spotlight) {
      collection?.clear();
      return;
    }

    const spotlightDimming = settings.vscodeBridge?.spotlightDimming ?? true;
    const isNewTick = lastSpotlightTickRef.current !== spotlight.tick;
    lastSpotlightTickRef.current = spotlight.tick;

    const hasGhosts =
      spotlight.deletedLineGhosts.length > 0 ||
      spotlight.lineChanges.some((c) => Boolean(c.deletedGhost));

    applyMonacoLiveSpotlightDecorations(editor, collection, spotlight, {
      spotlightDimming,
      showDeletedGhosts: hasGhosts,
      shouldScroll: isNewTick,
    });

    const ghostTimer = hasGhosts
      ? setTimeout(() => {
          applyMonacoLiveSpotlightDecorations(editor, collection, spotlight, {
            spotlightDimming,
            showDeletedGhosts: false,
            shouldScroll: false,
          });
        }, 700)
      : null;

    const tabId = tab.id;
    const tick = spotlight.tick;
    const idleTimer = setTimeout(() => {
      clearTabLiveSpotlight(tabId, tick);
    }, 2000);

    return () => {
      if (ghostTimer) clearTimeout(ghostTimer);
      clearTimeout(idleTimer);
    };
  }, [
    editorReady,
    tab.id,
    tab.renderedContent,
    tab.liveSpotlight?.tick,
    headJob?.id,
    settings.vscodeBridge?.spotlightDimming,
    clearTabLiveSpotlight,
  ]);

  useEffect(() => {
    const enabled = settings.agentPresence?.enabled ?? false;
    if (!enabled) {
      setPresenceCoord(null);
      return;
    }
    const editor = editorRef.current;
    const spotlight = tab.liveSpotlight ?? null;
    if (!editorReady || !editor || headJob || !spotlight) {
      if (!headJob && !spotlight) setPresenceCoord(null);
      return;
    }
    const focusLine = spotlight.focusLine;
    const focusCol = Math.max(
      1,
      spotlight.lineChanges.find((c) => c.lineNumber === focusLine)?.addedRanges[0]?.endCol ?? 1
    );
    try {
      const visiblePos = editor.getScrolledVisiblePosition({
        lineNumber: focusLine,
        column: focusCol,
      });
      if (visiblePos) {
        setPresenceCoord({
          x: visiblePos.left,
          y: visiblePos.top,
          activity: 'editing-live',
        });
      } else {
        setPresenceCoord(null);
      }
    } catch {
      setPresenceCoord(null);
    }
  }, [
    settings.agentPresence?.enabled,
    editorReady,
    tab.id,
    tab.liveSpotlight?.tick,
    headJob?.id,
  ]);

  return (
    <div ref={boxRef} dir="ltr" className="relative min-h-0 flex-1 overflow-hidden">
      <Editor
        theme={settings.theme}
        onMount={handleMount}
        options={{
          readOnly: true,
          domReadOnly: true,
          fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
          fontSize: Math.max(11, settings.fontSize - 1),
          fontLigatures: settings.fontLigatures,
          smoothScrolling: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          lineNumbersMinChars: 3,
          padding: { top: 8, bottom: 8 },
          automaticLayout: true,
        }}
      />
      {(settings.agentPresence?.enabled ?? false) && presenceCoord !== null && (
        <AgentPresenceOverlay
          visible
          compact
          styleMode={settings.agentPresence?.style ?? 'robot-swarm'}
          agent={agentStatus.agent}
          model={agentStatus.model}
          activity={presenceCoord.activity}
          x={presenceCoord.x}
          y={presenceCoord.y}
          containerWidth={boxRef.current?.clientWidth || 360}
          containerHeight={boxRef.current?.clientHeight || 240}
          fileName={displayName ?? tab.fileName}
        />
      )}
    </div>
  );
}

function PaneDiffBody({
  change,
  layout,
  scope,
}: {
  change: FileChangeRecord;
  layout: DiffLayoutMode;
  scope: DiffScopeMode;
}) {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const privacy = settings.studio.privacyMasking;

  const oldText = maskCodeSecrets(
    scope === 'last-edit' ? change.lastEditBeforeContent : change.sessionOriginalContent,
    privacy
  );
  const newText = maskCodeSecrets(change.currentContent, privacy);

  const fontStyle = {
    fontSize: `${Math.max(11, settings.fontSize - 2)}px`,
    fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
  };

  if (layout === 'side-by-side') {
    const pairs = buildSideBySideRows(oldText, newText);
    return (
      <div
        dir="ltr"
        className="orbital-pane-body flex min-h-0 flex-1 flex-col overflow-auto font-mono leading-relaxed"
        style={{ backgroundColor: 'var(--bg-editor)', ...fontStyle }}
      >
        <div
          className="sticky top-0 z-10 grid grid-cols-2 border-b text-[10px] font-semibold uppercase"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          <div className="border-r px-2 py-0.5" style={{ borderColor: 'var(--border)' }}>
            {t('diffOriginalLabel')}
          </div>
          <div className="px-2 py-0.5">{t('diffModifiedLabel')}</div>
        </div>

        <div className="divide-y divide-transparent">
          {pairs.map((pair, idx) => (
            <div key={idx} className="grid grid-cols-2">
              {/* Left (Old) */}
              <div
                className="flex min-w-0 border-r px-1.5"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor:
                    pair.left?.kind === 'removed'
                      ? 'rgba(239, 68, 68, 0.14)'
                      : 'transparent',
                }}
              >
                <span
                  className="me-2 w-6 shrink-0 select-none text-right text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {pair.left?.oldLineNum ?? ''}
                </span>
                <span
                  className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                  style={{
                    color:
                      pair.left?.kind === 'removed'
                        ? 'var(--edit-remove)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {pair.left ? `${pair.left.kind === 'removed' ? '- ' : '  '}${pair.left.text}` : ''}
                </span>
              </div>

              {/* Right (New) */}
              <div
                className="flex min-w-0 px-1.5"
                style={{
                  backgroundColor:
                    pair.right?.kind === 'added'
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'transparent',
                }}
              >
                <span
                  className="me-2 w-6 shrink-0 select-none text-right text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {pair.right?.newLineNum ?? ''}
                </span>
                <span
                  className="min-w-0 flex-1 whitespace-pre-wrap break-words"
                  style={{
                    color:
                      pair.right?.kind === 'added'
                        ? 'var(--edit-add)'
                        : 'var(--text-primary)',
                  }}
                >
                  {pair.right ? `${pair.right.kind === 'added' ? '+ ' : '  '}${pair.right.text}` : ''}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const rows = buildUnifiedDiffRows(oldText, newText);
  return (
    <div
      dir="ltr"
      className="orbital-pane-body min-h-0 flex-1 overflow-auto p-1.5 font-mono leading-relaxed"
      style={{ backgroundColor: 'var(--bg-editor)', ...fontStyle }}
    >
      {rows.map((row, idx) => {
        const bg =
          row.kind === 'removed'
            ? 'rgba(239, 68, 68, 0.15)'
            : row.kind === 'added'
              ? 'rgba(16, 185, 129, 0.14)'
              : 'transparent';
        const fg =
          row.kind === 'removed'
            ? 'var(--edit-remove)'
            : row.kind === 'added'
              ? 'var(--edit-add)'
              : 'var(--text-primary)';
        const prefix = row.kind === 'removed' ? '-' : row.kind === 'added' ? '+' : ' ';

        return (
          <div
            key={idx}
            className="flex items-start px-1.5"
            style={{ backgroundColor: bg }}
          >
            <span
              className="w-6 shrink-0 select-none text-right text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {row.oldLineNum ?? ''}
            </span>
            <span
              className="me-2 w-6 shrink-0 select-none text-right text-[10px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {row.newLineNum ?? ''}
            </span>
            <span className="me-1.5 select-none font-bold" style={{ color: fg }}>
              {prefix}
            </span>
            <span
              className="min-w-0 flex-1 whitespace-pre-wrap break-words"
              style={{ color: fg }}
            >
              {row.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Ultra-lightweight preview body for offscreen grid tiles when 50-100+ files are open.
 * Avoids mounting Monaco editors or heavy token spans until scrolled into view or clicked.
 */
function LightweightOffscreenBody({
  tab,
  canAnimate,
  rawTerminal,
}: {
  tab: EditorTab;
  canAnimate: boolean;
  rawTerminal: boolean;
}) {
  const privacy = useAppStore((s) => s.settings.studio.privacyMasking);
  const fontSize = useAppStore((s) => s.settings.fontSize);
  const fontFamily = useAppStore((s) => s.settings.fontFamily);
  const typingConcurrency = useAppStore((s) => s.settings.terminalGrid.typingConcurrency);
  const consumeTabJob = useAppStore((s) => s.consumeTabJob);
  const headJob = tab.animationQueue[0] ?? null;

  useEffect(() => {
    if (!headJob) return;
    if (!canAnimate && typingConcurrency !== 'parallel') return;
    const settled =
      headJob.kind === 'edit-diff'
        ? headJob.newContent
        : headJob.kind === 'create-type' || headJob.kind === 'stream-open'
          ? headJob.targetContent
          : tab.renderedContent;
    consumeTabJob(tab.id, headJob.id, settled);
  }, [tab.id, tab.renderedContent, headJob?.id, canAnimate, typingConcurrency, consumeTabJob]);

  const masked = normalizeNewlines(maskCodeSecrets(tab.renderedContent, privacy));
  const { allLines, previewLines } = useMemo(() => {
    const lines = masked.length > 0 ? masked.split('\n') : [''];
    return { allLines: lines, previewLines: lines.slice(0, 24) };
  }, [masked]);

  return (
    <div
      dir="ltr"
      className="orbital-pane-body min-h-0 flex-1 overflow-hidden p-2.5 font-mono leading-relaxed"
      style={{
        backgroundColor: rawTerminal ? 'var(--bg-app)' : 'var(--bg-editor)',
        fontSize: `${Math.max(11, fontSize - 1)}px`,
        fontFamily: `'${fontFamily}', Consolas, monospace`,
        color: rawTerminal ? 'var(--accent)' : 'var(--text-primary)',
      }}
    >
      {previewLines.map((line, idx) => (
        <div key={idx} className="orbital-code-row flex min-h-[1.35em] items-start px-1.5">
          {!rawTerminal && (
            <span
              className="orbital-line-num w-8 shrink-0 pr-2 text-right text-[10px] select-none"
              style={{ color: 'var(--text-muted)' }}
            >
              {idx + 1}
            </span>
          )}
          <span
            className="min-w-0 flex-1 whitespace-pre-wrap break-words"
            style={rawTerminal ? { color: 'var(--accent)' } : undefined}
          >
            {rawTerminal
              ? line
              : tokenizeLine(line).map((tok, tIdx) => (
                  <span key={tIdx} style={{ color: getTokenColor(tok.kind) }}>
                    {tok.text}
                  </span>
                ))}
          </span>
        </div>
      ))}
      {allLines.length > 24 && (
        <div
          className="mt-1.5 text-[10px] opacity-65 select-none"
          style={{ color: 'var(--text-muted)' }}
        >
          ··· {allLines.length} lines total ···
        </div>
      )}
    </div>
  );
}

export const TerminalGridPane = memo(function TerminalGridPane({
  tab,
  displayName,
  canAnimate,
  isMaximized = false,
  isInViewport = true,
  inspectedLine = null,
  xrayHintsByLine,
  onInspectPaneLine,
  onFocusPaneId,
  onToggleMaximizeId,
  onOpenInReviewId,
}: TerminalGridPaneProps) {
  const onInspectLine = useCallback(
    (line: number) => {
      onInspectPaneLine?.(tab.filePath, tab.content, line);
    },
    [onInspectPaneLine, tab.filePath, tab.content]
  );
  const stableOnInspectLine = onInspectPaneLine ? onInspectLine : undefined;
  const onFocusPane = onFocusPaneId ? () => onFocusPaneId(tab.id) : undefined;
  const onToggleMaximize = onToggleMaximizeId ? () => onToggleMaximizeId(tab.id) : undefined;
  const onOpenInReview = onOpenInReviewId ? () => onOpenInReviewId(tab.id) : undefined;
  const { t } = useTranslation();
  const paneStyle = useAppStore((s) => s.settings.terminalGrid.paneStyle);
  const privacy = useAppStore((s) => s.settings.studio.privacyMasking);
  const closeTab = useAppStore((s) => s.closeTab);
  const openCodeGuard = useAppStore((s) => s.openCodeGuard);
  const fileGuardIssues = useAppStore(
    (s) => s.codeGuardFileIssues[normalizePathForMatch(tab.filePath)]
  );
  const change = useAppStore((s) => s.fileChanges[tab.filePath]);
  const globalDiffLayout = useAppStore((s) => s.diffLayout);
  const globalDiffScope = useAppStore((s) => s.diffScope);

  const [showDiff, setShowDiff] = useState(false);
  const [localLayout, setLocalLayout] = useState<DiffLayoutMode>(globalDiffLayout);
  const [localScope, setLocalScope] = useState<DiffScopeMode>(globalDiffScope);

  const isBusy = tab.animationQueue.length > 0;
  const isEdit = tab.mode === 'edit';
  const isRaw = paneStyle === 'raw-terminal';

  return (
    <div
      data-pane-id={tab.id}
      onMouseDown={onFocusPane}
      className="hacker-pane-frame flex min-h-0 flex-col overflow-hidden rounded-xl border transition-colors duration-150"
      style={{
        backgroundColor: isRaw ? 'var(--bg-app)' : 'var(--bg-surface)',
        borderColor: isBusy ? 'var(--accent)' : 'var(--border)',
        boxShadow: isBusy ? '0 0 18px var(--accent-glow)' : 'none',
        ...(!isMaximized
          ? {
              contentVisibility: 'auto' as const,
              containIntrinsicSize: 'auto 270px',
            }
          : {}),
      }}
    >
      {/* Pane Header (double-click to Maximize/Restore) */}
      <div
        dir="ltr"
        onDoubleClick={onToggleMaximize}
        className={`orbital-pane-header flex h-7 shrink-0 items-center justify-between gap-1.5 border-b px-2 font-mono text-[11px] ${isBusy ? 'orbital-pane-header-busy' : ''}`}
        style={{
          backgroundColor: isRaw ? 'var(--bg-app)' : 'var(--bg-elevated)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          {isRaw ? (
            <Terminal className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
          ) : isEdit ? (
            <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--edit-add)' }} />
          ) : (
            <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--read-glow)' }} />
          )}
          <span
            className="truncate font-semibold"
            style={{ color: isRaw ? 'var(--accent)' : 'var(--text-primary)' }}
            title={maskPath(tab.filePath, privacy)}
          >
            {isRaw ? `[${displayName ?? tab.fileName}]` : displayName ?? tab.fileName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {fileGuardIssues && fileGuardIssues.length > 0 && (() => {
            const hasErr = fileGuardIssues.some((i) => i.severity === 'error');
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openCodeGuard(tab.filePath);
                }}
                className="flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[9px] font-bold hover:opacity-90"
                style={{
                  backgroundColor: hasErr
                    ? 'rgba(239, 68, 68, 0.16)'
                    : 'rgba(245, 158, 11, 0.16)',
                  color: hasErr ? 'var(--edit-remove)' : '#f59e0b',
                }}
                title={`${fileGuardIssues.length} Code Guard`}
              >
                <ShieldAlert className="h-2.5 w-2.5" />
                <span>{fileGuardIssues.length}</span>
              </button>
            );
          })()}

          {isBusy && (
            <span
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
              style={{
                backgroundColor: 'var(--accent-glow)',
                color: 'var(--accent)',
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full live-dot-pulse"
                style={{ backgroundColor: 'var(--accent)' }}
              />
              {canAnimate ? t('liveBadge') : 'QUEUED'}
            </span>
          )}

          {(() => {
            const addedCount = change ? Math.max(tab.linesAdded, change.linesAdded) : tab.linesAdded;
            const removedCount = change
              ? Math.max(tab.linesRemoved, change.linesRemoved)
              : tab.linesRemoved;
            const isModified = addedCount > 0 || removedCount > 0;
            return (
              <span
                className={`flex items-center gap-1 text-[10px] tabular-nums ${isModified ? 'font-semibold' : 'opacity-60'}`}
                title={isModified ? `+${addedCount} / -${removedCount}` : t('readOnlyTab')}
              >
                <span style={{ color: 'var(--edit-add)' }}>+{addedCount}</span>
                <span style={{ color: 'var(--edit-remove)' }}>-{removedCount}</span>
              </span>
            );
          })()}

          {change && (
            <button
              type="button"
              onClick={() => setShowDiff((prev) => !prev)}
              className="orbital-pane-actions flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold transition-colors"
              style={{
                backgroundColor: showDiff ? 'var(--accent)' : 'var(--bg-surface)',
                borderColor: showDiff ? 'var(--accent)' : 'var(--border)',
                color: showDiff ? '#ffffff' : 'var(--text-primary)',
              }}
              title={t('diffToggle')}
            >
              <GitCompare className="h-2.5 w-2.5" />
              <span>{showDiff ? t('diffLiveView') : t('diffToggle')}</span>
            </button>
          )}

          {onOpenInReview && (
            <button
              type="button"
              onClick={onOpenInReview}
              className="orbital-pane-actions rounded p-0.5 opacity-65 transition-opacity hover:opacity-100"
              title={t('openInReviewTooltip')}
              aria-label={t('openInReviewTooltip')}
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          )}

          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              className="orbital-pane-actions rounded p-0.5 opacity-65 transition-opacity hover:opacity-100"
              title={isMaximized ? t('paneRestoreTooltip') : t('paneMaximizeTooltip')}
              aria-label={isMaximized ? t('paneRestoreTooltip') : t('paneMaximizeTooltip')}
            >
              {isMaximized ? (
                <Minimize2 className="h-3 w-3" style={{ color: 'var(--accent)' }} />
              ) : (
                <Maximize2 className="h-3 w-3" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => closeTab(tab.id)}
            className="orbital-pane-actions rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
            aria-label={`Close ${tab.fileName}`}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Diff Sub-Toolbar inside tile when Diff is active */}
      {showDiff && change && (
        <div
          dir="ltr"
          className="flex shrink-0 items-center justify-between gap-2 border-b px-2 py-1 font-mono text-[10px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLocalLayout('side-by-side')}
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                backgroundColor:
                  localLayout === 'side-by-side' ? 'var(--accent)' : 'transparent',
                color:
                  localLayout === 'side-by-side' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {t('diffSideBySide')}
            </button>
            <button
              type="button"
              onClick={() => setLocalLayout('inline')}
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                backgroundColor:
                  localLayout === 'inline' ? 'var(--accent)' : 'transparent',
                color: localLayout === 'inline' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {t('diffInline')}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLocalScope('session')}
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                backgroundColor:
                  localScope === 'session' ? 'var(--accent)' : 'transparent',
                color: localScope === 'session' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {t('diffScopeSession')}
            </button>
            <button
              type="button"
              onClick={() => setLocalScope('last-edit')}
              className="rounded px-1.5 py-0.5 font-semibold"
              style={{
                backgroundColor:
                  localScope === 'last-edit' ? 'var(--accent)' : 'transparent',
                color:
                  localScope === 'last-edit' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              {t('diffScopeLastEdit')}
            </button>
          </div>
        </div>
      )}

      {/* Pane Body */}
      {showDiff && change ? (
        <PaneDiffBody change={change} layout={localLayout} scope={localScope} />
      ) : !isInViewport && !isMaximized ? (
        <LightweightOffscreenBody
          tab={tab}
          canAnimate={canAnimate}
          rawTerminal={isRaw}
        />
      ) : paneStyle === 'monaco-split' ? (
        <MonacoGridBody
          tab={tab}
          displayName={displayName}
          canAnimate={canAnimate}
          inspectedLine={inspectedLine}
          xrayHintsByLine={xrayHintsByLine}
          onInspectLine={stableOnInspectLine}
        />
      ) : (
        <TextGridBody
          tab={tab}
          displayName={displayName}
          canAnimate={canAnimate}
          rawTerminal={isRaw}
          inspectedLine={inspectedLine}
          xrayHintsByLine={xrayHintsByLine}
          onInspectLine={stableOnInspectLine}
        />
      )}
    </div>
  );
});
