import { useEffect, useRef, useState } from 'react';
import Editor, { DiffEditor, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import {
  Check,
  Copy,
  FolderOpen,
  GitCompare,
  Network,
  Play,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type { FileXrayAnalysis } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { normalizePathForMatch } from '../../lib/fileLabels';
import { applyMonacoLiveSpotlightDecorations } from '../../lib/monacoLiveSpotlight';
import { MonacoTypingController } from '../../lib/typingEngine';
import { maskCodeSecrets, maskPath } from '../../lib/privacyMask';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';
import { AgentPresenceOverlay } from './AgentPresenceOverlay';
import { CodeXrayCard } from './CodeXrayCard';
import type { PresenceActivity } from '../../lib/agentPresence';
import appIconUrl from '../../assets/app-icon.png';

function getOrCreateTabModel(
  filePath: string,
  language: string,
  initialValue: string
): monaco.editor.ITextModel {
  const uri = monaco.Uri.parse(`showcode:///${encodeURIComponent(filePath)}`);
  const existing = monaco.editor.getModel(uri);
  if (existing) {
    if (existing.getLanguageId() !== language) {
      monaco.editor.setModelLanguage(existing, language);
    }
    return existing;
  }
  return monaco.editor.createModel(initialValue, language, uri);
}

export function CodeViewport({ paused = false }: { paused?: boolean }) {
  const { t, isRtl, language } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const workspacePath = useAppStore((s) => s.workspacePath);
  const adapterStatus = useAppStore((s) => s.adapterStatus);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const manualPausedFollow = useAppStore((s) => s.manualPausedFollow);
  const setManualPausedFollow = useAppStore((s) => s.setManualPausedFollow);
  const consumeTabJob = useAppStore((s) => s.consumeTabJob);
  const clearTabLiveSpotlight = useAppStore((s) => s.clearTabLiveSpotlight);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const diffViewOpen = useAppStore((s) => s.diffViewOpen);
  const diffLayout = useAppStore((s) => s.diffLayout);
  const diffScope = useAppStore((s) => s.diffScope);
  const setDiffViewOpen = useAppStore((s) => s.setDiffViewOpen);
  const setDiffLayout = useAppStore((s) => s.setDiffLayout);
  const setDiffScope = useAppStore((s) => s.setDiffScope);
  const openProjectGraph = useAppStore((s) => s.openProjectGraph);
  const openCodeGuard = useAppStore((s) => s.openCodeGuard);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);
  const xrayEnabled = useAppStore((s) => s.xrayEnabled);
  const setXrayEnabled = useAppStore((s) => s.setXrayEnabled);
  const pendingJumpLocation = useAppStore((s) => s.pendingJumpLocation);
  const jumpToFileLine = useAppStore((s) => s.jumpToFileLine);
  const clearPendingJump = useAppStore((s) => s.clearPendingJump);
  const highlightedReadRange = useAppStore((s) => s.highlightedReadRange);
  const clearHighlightedReadRange = useAppStore((s) => s.clearHighlightedReadRange);

  const [editorReady, setEditorReady] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [xrayAnalysis, setXrayAnalysis] = useState<FileXrayAnalysis | null>(null);
  const [xrayLoading, setXrayLoading] = useState(false);
  const [inspectedLine, setInspectedLine] = useState<number | null>(null);
  const [xrayPinned, setXrayPinned] = useState(false);
  const [containerWidth, setContainerWidth] = useState(960);
  const [presenceCoord, setPresenceCoord] = useState<{
    x: number;
    y: number;
    activity: PresenceActivity;
  } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const editorBoxRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const controllerRef = useRef<MonacoTypingController | null>(null);
  const runningJobIdRef = useRef<string | null>(null);
  const lastTabIdRef = useRef<string | null>(null);
  const xrayCacheRef = useRef<Map<string, FileXrayAnalysis>>(new Map());
  const xrayHintsDecorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const xrayActiveLineDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const readHighlightDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const liveSpotlightDecorationsRef =
    useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const lastSpotlightTickRef = useRef<number>(-1);
  const mouseDisposablesRef = useRef<monaco.IDisposable[]>([]);
  const hoverThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeChange = activeTab ? fileChanges[activeTab.filePath] ?? null : null;
  const showDiffEditor = Boolean(diffViewOpen && activeChange);
  const headJob = activeTab?.animationQueue[0] ?? null;

  const xrayEnabledRef = useRef(xrayEnabled);
  xrayEnabledRef.current = xrayEnabled;
  const xrayHoverEnabledRef = useRef(settings.xrayHoverEnabled);
  xrayHoverEnabledRef.current = settings.xrayHoverEnabled;
  const xrayPinnedRef = useRef(xrayPinned);
  xrayPinnedRef.current = xrayPinned;
  const showDiffEditorRef = useRef(showDiffEditor);
  showDiffEditorRef.current = showDiffEditor;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (typeof w === 'number' && w > 0) {
        setContainerWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [Boolean(activeTab)]);

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    const controller = new MonacoTypingController();
    controller.attach(editor);
    controller.setPresenceListener((pt) => {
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
    controllerRef.current = controller;
    xrayHintsDecorationsRef.current = editor.createDecorationsCollection([]);
    xrayActiveLineDecorationsRef.current = editor.createDecorationsCollection([]);
    readHighlightDecorationsRef.current = editor.createDecorationsCollection([]);
    liveSpotlightDecorationsRef.current = editor.createDecorationsCollection([]);

    for (const d of mouseDisposablesRef.current) d.dispose();
    mouseDisposablesRef.current = [
      editor.onMouseDown((e) => {
        if (showDiffEditorRef.current) return;
        const line = e.target.position?.lineNumber;
        if (!line) return;
        const targetType = e.target.type;
        if (
          targetType === monaco.editor.MouseTargetType.CONTENT_TEXT ||
          targetType === monaco.editor.MouseTargetType.CONTENT_EMPTY ||
          targetType === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
        ) {
          setInspectedLine(line);
        }
      }),
      editor.onMouseMove((e) => {
        if (
          !xrayEnabledRef.current ||
          !xrayHoverEnabledRef.current ||
          xrayPinnedRef.current ||
          showDiffEditorRef.current
        ) {
          return;
        }
        const line = e.target.position?.lineNumber;
        if (!line) return;
        if (hoverThrottleRef.current) return;
        hoverThrottleRef.current = setTimeout(() => {
          hoverThrottleRef.current = null;
        }, 90);
        setInspectedLine((prev) => (prev === line ? prev : line));
      }),
    ];

    setEditorReady(true);
  };

  // Reset live editor state cleanly when tabs clear or DiffEditor mounts in its place
  useEffect(() => {
    if (!activeTab || showDiffEditor) {
      controllerRef.current?.setPresenceListener(null);
      controllerRef.current?.detach();
      controllerRef.current = null;
      setPresenceCoord(null);
      xrayHintsDecorationsRef.current?.clear();
      xrayHintsDecorationsRef.current = null;
      xrayActiveLineDecorationsRef.current?.clear();
      xrayActiveLineDecorationsRef.current = null;
      readHighlightDecorationsRef.current?.clear();
      readHighlightDecorationsRef.current = null;
      liveSpotlightDecorationsRef.current?.clear();
      liveSpotlightDecorationsRef.current = null;
      lastSpotlightTickRef.current = -1;
      for (const d of mouseDisposablesRef.current) d.dispose();
      mouseDisposablesRef.current = [];
      editorRef.current = null;
      runningJobIdRef.current = null;
      lastTabIdRef.current = null;
      setEditorReady(false);
      if (!activeTab) {
        for (const m of monaco.editor.getModels()) {
          m.dispose();
        }
      }
    }
  }, [activeTab, showDiffEditor]);

  useEffect(() => {
    return () => {
      if (hoverThrottleRef.current) {
        clearTimeout(hoverThrottleRef.current);
        hoverThrottleRef.current = null;
      }
      for (const d of mouseDisposablesRef.current) d.dispose();
      mouseDisposablesRef.current = [];
      xrayHintsDecorationsRef.current?.clear();
      xrayActiveLineDecorationsRef.current?.clear();
      readHighlightDecorationsRef.current?.clear();
      liveSpotlightDecorationsRef.current?.clear();
      controllerRef.current?.setPresenceListener(null);
      controllerRef.current?.detach();
      controllerRef.current = null;
      setPresenceCoord(null);
      editorRef.current = null;
    };
  }, []);

  // Reset inspected line when switching files unless jumping to a specific caller/callee line
  const lastInspectedFileRef = useRef<string | null>(null);
  useEffect(() => {
    const filePath = activeTab?.filePath ?? null;
    if (lastInspectedFileRef.current === filePath) return;
    lastInspectedFileRef.current = filePath;
    const isJumpTarget =
      filePath &&
      pendingJumpLocation &&
      normalizePathForMatch(filePath) === normalizePathForMatch(pendingJumpLocation.filePath);
    if (!isJumpTarget) {
      setInspectedLine(null);
      setXrayPinned(false);
    }
  }, [activeTab?.filePath, pendingJumpLocation]);

  // Fetch static Code X-Ray analysis for the active file (debounced + cached)
  useEffect(() => {
    if (!activeTab || showDiffEditor || !window.showcode?.inspectFileXray) {
      if (!activeTab) setXrayAnalysis(null);
      return;
    }

    const content = activeTab.content ?? '';
    const headSlice = content.slice(0, 64);
    const tailSlice = content.slice(-64);
    const cacheKey = `${workspacePath ?? ''}|${activeTab.filePath}|${content.length}|${headSlice}|${tailSlice}`;
    const cached = xrayCacheRef.current.get(cacheKey);
    if (cached) {
      setXrayAnalysis(cached);
      setXrayLoading(false);
      return;
    }

    let cancelled = false;
    setXrayLoading(true);
    const timer = setTimeout(() => {
      void window.showcode
        ?.inspectFileXray(workspacePath, activeTab.filePath, content)
        .then((res) => {
          if (cancelled || !res) return;
          if (xrayCacheRef.current.size >= 30) {
            const oldestKey = xrayCacheRef.current.keys().next().value;
            if (oldestKey) xrayCacheRef.current.delete(oldestKey);
          }
          xrayCacheRef.current.set(cacheKey, res);
          setXrayAnalysis(res);
          setXrayLoading(false);
        })
        .catch(() => {
          if (!cancelled) setXrayLoading(false);
        });
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [workspacePath, activeTab?.filePath, activeTab?.content, showDiffEditor]);

  // Render inline end-of-line X-Ray hints in Monaco when X-Ray mode is toggled ON
  useEffect(() => {
    const collection = xrayHintsDecorationsRef.current;
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!collection || !editor || !model || !xrayEnabled || !xrayAnalysis || showDiffEditor) {
      collection?.clear();
      return;
    }

    const maxLineCount = model.getLineCount();
    const isAr = language === 'ar';
    const decorations: monaco.editor.IModelDeltaDecoration[] = [];
    const decoratedLines = new Set<number>();

    for (const sym of xrayAnalysis.symbols) {
      if (sym.startLine < 1 || sym.startLine > maxLineCount) continue;
      if (decorations.length >= 160) break;
      const hint = isAr ? sym.hintAr : sym.hintEn;
      if (!hint) continue;
      const lineLen = model.getLineMaxColumn(sym.startLine);
      decoratedLines.add(sym.startLine);
      decorations.push({
        range: new monaco.Range(sym.startLine, lineLen, sym.startLine, lineLen),
        options: {
          after: {
            content: `   ← ${hint}`,
            inlineClassName: 'showcode-xray-symbol-hint',
          },
        },
      });
    }

    const highlightRoles = new Set([
      'return',
      'state',
      'io',
      'error',
      'condition',
      'loop',
      'async',
    ]);
    for (const lineEntry of Object.values(xrayAnalysis.lines)) {
      if (decorations.length >= 160) break;
      if (!highlightRoles.has(lineEntry.role)) continue;
      if (decoratedLines.has(lineEntry.line)) continue;
      if (lineEntry.line < 1 || lineEntry.line > maxLineCount) continue;
      const hint = isAr ? lineEntry.hintAr : lineEntry.hintEn;
      if (!hint) continue;
      const lineLen = model.getLineMaxColumn(lineEntry.line);
      decoratedLines.add(lineEntry.line);
      decorations.push({
        range: new monaco.Range(lineEntry.line, lineLen, lineEntry.line, lineLen),
        options: {
          after: {
            content: `   ← ${hint}`,
            inlineClassName: 'showcode-xray-hint',
          },
        },
      });
    }

    collection.set(decorations);
  }, [
    xrayEnabled,
    xrayAnalysis,
    editorReady,
    activeTab?.id,
    activeTab?.renderedContent,
    showDiffEditor,
    language,
  ]);

  // Highlight inspected line when Code X-Ray card is open
  useEffect(() => {
    const collection = xrayActiveLineDecorationsRef.current;
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!collection || !editor || !model || inspectedLine === null || showDiffEditor) {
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
  }, [inspectedLine, editorReady, showDiffEditor, activeTab?.id]);

  // Jump to requested file + line when user clicks a Caller/Callee link
  useEffect(() => {
    if (
      !pendingJumpLocation ||
      !activeTab ||
      !editorReady ||
      showDiffEditor ||
      normalizePathForMatch(activeTab.filePath) !==
        normalizePathForMatch(pendingJumpLocation.filePath)
    ) {
      return;
    }
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;

    const targetLine = Math.max(
      1,
      Math.min(pendingJumpLocation.line, model.getLineCount())
    );
    editor.revealLineInCenter(targetLine, monaco.editor.ScrollType.Smooth);
    editor.setPosition({ lineNumber: targetLine, column: 1 });
    setInspectedLine(targetLine);
    clearPendingJump();
  }, [pendingJumpLocation, activeTab?.filePath, editorReady, showDiffEditor, clearPendingJump]);

  // Highlight persistent read-range (e.g. L30-100 clicked from Live Timeline EventDetailModal)
  useEffect(() => {
    const collection = readHighlightDecorationsRef.current;
    const model = editorRef.current?.getModel();
    if (
      !collection ||
      !model ||
      !activeTab ||
      showDiffEditor ||
      !highlightedReadRange ||
      normalizePathForMatch(highlightedReadRange.filePath) !==
        normalizePathForMatch(activeTab.filePath)
    ) {
      collection?.clear();
      return;
    }

    const maxLines = model.getLineCount();
    const start = Math.max(1, Math.min(highlightedReadRange.startLine, maxLines));
    const end = Math.max(start, Math.min(highlightedReadRange.endLine, maxLines));
    collection.set([
      {
        range: new monaco.Range(start, 1, end, 1),
        options: {
          isWholeLine: true,
          className: 'showcode-read-range-bg',
          linesDecorationsClassName: 'showcode-read-scan-line',
        },
      },
    ]);
  }, [
    highlightedReadRange,
    activeTab?.filePath,
    activeTab?.renderedContent,
    editorReady,
    showDiffEditor,
  ]);

  useEffect(() => {
    if (paused || !editorReady) return;
    const rafId = requestAnimationFrame(() => {
      editorRef.current?.layout();
    });
    return () => cancelAnimationFrame(rafId);
  }, [paused, editorReady]);

  // Synchronize model and run animation jobs without @monaco-editor/react path races
  useEffect(() => {
    if (!editorReady || !activeTab || showDiffEditor) return;
    const editor = editorRef.current;
    const controller = controllerRef.current;
    if (!editor || !controller) return;

    if (paused) {
      controller.cancel();
      runningJobIdRef.current = null;
      return;
    }

    const tabSwitched = lastTabIdRef.current !== activeTab.id;
    if (tabSwitched) {
      controller.cancel();
      runningJobIdRef.current = null;
      lastTabIdRef.current = activeTab.id;
    }

    const privacy = settings.studio.privacyMasking;
    const initialMasked = maskCodeSecrets(activeTab.renderedContent, privacy);
    const model = getOrCreateTabModel(activeTab.filePath, activeTab.language, initialMasked);

    if (editor.getModel() !== model) {
      editor.setModel(model);
    }

    if (!headJob) {
      if (model.getValue() !== initialMasked) {
        model.setValue(initialMasked);
      }
      return;
    }

    if (runningJobIdRef.current === headJob.id) return;
    runningJobIdRef.current = headJob.id;

    // Prepare exact starting buffer before job animates
    if (headJob.kind === 'read-scan') {
      if (model.getValue() !== initialMasked) {
        model.setValue(initialMasked);
      }
    } else if (headJob.kind === 'edit-diff') {
      const maskedOld = maskCodeSecrets(headJob.oldContent, privacy);
      if (model.getValue() !== maskedOld) {
        model.setValue(maskedOld);
      }
    }

    let cancelled = false;
    const tabId = activeTab.id;
    const jobId = headJob.id;
    const queuedRemaining = Math.max(0, activeTab.animationQueue.length - 1);

    controller
      .runJob(
        headJob,
        queuedRemaining,
        () => useAppStore.getState().settings,
        () => !useAppStore.getState().manualPausedFollow
      )
      .then((settled) => {
        if (cancelled) return;
        runningJobIdRef.current = null;
        consumeTabJob(tabId, jobId, settled);
      });

    return () => {
      cancelled = true;
      if (runningJobIdRef.current === jobId) {
        controller.cancel();
        runningJobIdRef.current = null;
      }
    };
  }, [
    editorReady,
    activeTab?.id,
    activeTab?.language,
    activeTab?.renderedContent,
    headJob?.id,
    showDiffEditor,
    paused,
    settings.studio.privacyMasking,
    consumeTabJob,
  ]);

  // Apply instant 1:1 VS Code live spotlight decorations, smooth scroll, red ghosts (700ms) & idle clear (2000ms)
  useEffect(() => {
    const collection = liveSpotlightDecorationsRef.current;
    const editor = editorRef.current;
    const spotlight = activeTab?.liveSpotlight ?? null;
    if (
      !editorReady ||
      !editor ||
      !collection ||
      !activeTab ||
      showDiffEditor ||
      paused ||
      headJob ||
      !spotlight
    ) {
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

    const tabId = activeTab.id;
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
    activeTab?.id,
    activeTab?.renderedContent,
    activeTab?.liveSpotlight?.tick,
    headJob?.id,
    showDiffEditor,
    paused,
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
    const spotlight = activeTab?.liveSpotlight ?? null;
    if (!editorReady || !editor || showDiffEditor || paused || headJob || !spotlight) {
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
    activeTab?.id,
    activeTab?.liveSpotlight?.tick,
    headJob?.id,
    showDiffEditor,
    paused,
  ]);

  useEffect(() => {
    if (!headJob && !activeTab?.liveSpotlight) {
      setPresenceCoord(null);
    }
  }, [headJob?.id, activeTab?.liveSpotlight?.tick]);

  const handlePickFolder = async () => {
    await window.showcode?.pickWorkspaceFolder();
  };

  const handleTriggerDemo = async () => {
    await window.showcode?.triggerDemo();
  };

  if (!activeTab) {
    return (
      <div
        className="relative flex flex-1 flex-col items-center justify-center overflow-y-auto p-8"
        style={{ backgroundColor: 'var(--bg-editor)' }}
      >
        <div
          className="w-full max-w-xl rounded-2xl border p-8 text-center shadow-2xl"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            boxShadow: '0 0 40px var(--accent-glow)',
          }}
        >
          <div
            className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
              boxShadow: '0 0 20px var(--accent-glow)',
            }}
          >
            <img
              src={appIconUrl}
              alt="ShowCode"
              className="h-10 w-10 object-contain"
              draggable={false}
            />
          </div>

          <h1
            className="mb-2 text-2xl font-bold tracking-tight hacker-phosphor"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('welcomeTitle')}
          </h1>

          <p
            className="mx-auto mb-6 max-w-md text-sm leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t('welcomeSubtitle')}
          </p>

          {/* Active Listeners Badges */}
          <div className="mb-6">
            <div
              className="mb-2 text-[11px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('listeningTargets')}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(
                [
                  { agent: 'antigravity', state: adapterStatus.antigravity },
                  { agent: 'codex', state: adapterStatus.codex },
                  { agent: 'claude-code', state: adapterStatus.claudeCode },
                  { agent: 'universal-fs', state: adapterStatus.universalFs },
                ] as { agent: AgentKind; state: string }[]
              ).map(({ agent, state }) => {
                const dotColor =
                  state === 'connected'
                    ? 'var(--edit-add)'
                    : state === 'listening'
                      ? 'var(--accent)'
                      : 'var(--text-muted)';
                return (
                  <span
                    key={agent}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: state === 'connected' ? 'var(--edit-add)' : 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <AgentLogo agent={agent} className="h-3.5 w-3.5 shrink-0" />
                    <span>{getAgentDisplayName(agent)}</span>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${state !== 'off' ? 'live-dot-pulse' : ''}`}
                      style={{ backgroundColor: dotColor }}
                    />
                  </span>
                );
              })}
            </div>
          </div>

          {/* Primary Actions */}
          <div
            className={`flex flex-wrap items-center justify-center gap-3 ${
              isRtl ? 'flex-row-reverse' : ''
            }`}
          >
            <button
              type="button"
              onClick={handleTriggerDemo}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:scale-[1.02] active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--accent)',
                boxShadow: '0 0 18px var(--accent-glow)',
              }}
            >
              <Play className="h-4 w-4" />
              <span>{t('previewDemo')}</span>
            </button>

            <button
              type="button"
              onClick={handlePickFolder}
              className="inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-semibold transition-colors hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <FolderOpen className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              <span>{t('pickFolder')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={viewportRef}
      dir="ltr"
      onWheel={() => {
        if (!manualPausedFollow) setManualPausedFollow(true);
      }}
      onMouseDown={() => {
        if (!manualPausedFollow) setManualPausedFollow(true);
      }}
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
      style={{ backgroundColor: 'var(--bg-editor)' }}
    >
      {/* Active File Header Strip (Read / Edit indicator + Diff Controls) */}
      <div
        className="flex h-8 items-center justify-between gap-2 overflow-hidden border-b px-2.5 font-mono text-[11px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate">
            {maskPath(activeTab.filePath, settings.studio.privacyMasking)}
          </span>
          {activeChange && (
            <span
              className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color:
                  activeChange.changeType === 'created'
                    ? 'var(--edit-add)'
                    : activeChange.changeType === 'deleted'
                      ? 'var(--edit-remove)'
                      : 'var(--accent)',
              }}
            >
              {activeChange.changeType === 'created'
                ? t('changeBadgeNew')
                : activeChange.changeType === 'deleted'
                  ? t('changeBadgeDel')
                  : t('changeBadgeMod')}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {showDiffEditor && activeChange && (
            <>
              {/* Side-by-Side vs Inline toggle */}
              <div
                className="flex items-center rounded border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setDiffLayout('side-by-side')}
                  className="rounded px-1.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor:
                      diffLayout === 'side-by-side' ? 'var(--accent)' : 'transparent',
                    color:
                      diffLayout === 'side-by-side' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {t('diffSideBySide')}
                </button>
                <button
                  type="button"
                  onClick={() => setDiffLayout('inline')}
                  className="rounded px-1.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor:
                      diffLayout === 'inline' ? 'var(--accent)' : 'transparent',
                    color:
                      diffLayout === 'inline' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {t('diffInline')}
                </button>
              </div>

              {/* Session Baseline vs Last Edit Scope toggle */}
              <div
                className="flex items-center rounded border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setDiffScope('session')}
                  className="rounded px-1.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor:
                      diffScope === 'session' ? 'var(--accent)' : 'transparent',
                    color:
                      diffScope === 'session' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {t('diffScopeSession')}
                </button>
                <button
                  type="button"
                  onClick={() => setDiffScope('last-edit')}
                  className="rounded px-1.5 py-0.5 font-semibold"
                  style={{
                    backgroundColor:
                      diffScope === 'last-edit' ? 'var(--accent)' : 'transparent',
                    color:
                      diffScope === 'last-edit' ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {t('diffScopeLastEdit')}
                </button>
              </div>
            </>
          )}

          {activeChange && (
            <button
              type="button"
              onClick={() => setDiffViewOpen(!diffViewOpen)}
              className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors"
              style={{
                backgroundColor: showDiffEditor ? 'var(--accent)' : 'var(--bg-elevated)',
                borderColor: showDiffEditor ? 'var(--accent)' : 'var(--border)',
                color: showDiffEditor ? '#ffffff' : 'var(--text-primary)',
              }}
            >
              <GitCompare className="h-3 w-3" />
              <span>{showDiffEditor ? t('diffLiveView') : t('diffToggle')}</span>
            </button>
          )}

          {/* Quick File Actions: Code X-Ray, Connections Graph, Reveal in Explorer, Copy Path */}
          {!showDiffEditor && (
            <button
              type="button"
              onClick={() => setXrayEnabled(!xrayEnabled)}
              className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors hover:opacity-90"
              style={{
                backgroundColor: xrayEnabled ? 'var(--accent)' : 'var(--bg-elevated)',
                borderColor: xrayEnabled ? 'var(--accent)' : 'var(--border)',
                color: xrayEnabled ? '#ffffff' : 'var(--text-primary)',
                boxShadow: xrayEnabled ? '0 0 10px var(--accent-glow)' : 'none',
              }}
              title={t('xrayToggleTooltip')}
            >
              <ScanSearch
                className="h-3 w-3 shrink-0"
                style={{ color: xrayEnabled ? '#ffffff' : 'var(--accent)' }}
              />
              <span className="hidden sm:inline">{t('xrayToggleBtn')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openProjectGraph(activeTab.filePath)}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('actionFileConnections')}
          >
            <Network className="h-3 w-3" style={{ color: 'var(--accent)' }} />
          </button>

          {(() => {
            const tabIssues =
              codeGuardFileIssues[normalizePathForMatch(activeTab.filePath)] ?? [];
            const hasErr = tabIssues.some((i) => i.severity === 'error');
            return (
              <button
                type="button"
                onClick={() => openCodeGuard(activeTab.filePath)}
                className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor:
                    tabIssues.length > 0
                      ? hasErr
                        ? 'var(--edit-remove)'
                        : '#f59e0b'
                      : 'var(--border)',
                  color:
                    tabIssues.length > 0
                      ? hasErr
                        ? 'var(--edit-remove)'
                        : '#f59e0b'
                      : 'var(--text-secondary)',
                }}
                title={t('codeGuardTooltip')}
              >
                <ShieldCheck className="h-3 w-3" style={{ color: tabIssues.length > 0 ? (hasErr ? 'var(--edit-remove)' : '#f59e0b') : 'var(--accent)' }} />
                {tabIssues.length > 0 && <span className="font-mono">{tabIssues.length}</span>}
              </button>
            );
          })()}

          <button
            type="button"
            onClick={() => void window.showcode?.revealInExplorer(activeTab.filePath)}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('actionRevealFolder')}
          >
            <FolderOpen className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(activeTab.filePath);
              setCopiedPath(true);
              setTimeout(() => setCopiedPath(false), 1200);
            }}
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: copiedPath ? 'var(--edit-add)' : 'var(--text-secondary)',
            }}
            title={t('actionCopyPath')}
          >
            {copiedPath ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>

          {!showDiffEditor &&
            highlightedReadRange &&
            normalizePathForMatch(highlightedReadRange.filePath) ===
              normalizePathForMatch(activeTab.filePath) && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'rgba(6, 182, 212, 0.14)',
                  borderColor: 'var(--read-glow)',
                  color: 'var(--read-glow)',
                }}
              >
                <span>
                  L{highlightedReadRange.startLine}–{highlightedReadRange.endLine}
                </span>
                <button
                  type="button"
                  onClick={clearHighlightedReadRange}
                  className="rounded p-0.2 opacity-80 hover:opacity-100"
                  title={t('clearReadHighlightTooltip')}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            )}

          {!showDiffEditor && activeTab.readRange && (
            <span
              className="hidden md:inline shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: activeTab.mode === 'edit' ? 'var(--edit-add)' : 'var(--read-glow)',
              }}
            >
              {activeTab.mode === 'edit' ? t('editingFile') : t('readingLines')}{' '}
              {activeTab.readRange.start}–{activeTab.readRange.end}
            </span>
          )}
        </div>
      </div>

      <div ref={editorBoxRef} className="relative h-[calc(100%-2rem)] w-full">
        {showDiffEditor && activeChange ? (
          <DiffEditor
            original={maskCodeSecrets(
              diffScope === 'last-edit'
                ? activeChange.lastEditBeforeContent
                : activeChange.sessionOriginalContent,
              settings.studio.privacyMasking
            )}
            modified={maskCodeSecrets(
              activeChange.currentContent,
              settings.studio.privacyMasking
            )}
            language={activeTab.language}
            theme={settings.theme}
            options={{
              readOnly: true,
              renderSideBySide: diffLayout === 'side-by-side',
              fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
              fontSize: settings.fontSize,
              fontLigatures: settings.fontLigatures,
              smoothScrolling: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              originalEditable: false,
            }}
          />
        ) : (
          <Editor
            theme={settings.theme}
            onMount={handleMount}
            options={{
              readOnly: true,
              domReadOnly: true,
              fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
              fontSize: settings.fontSize,
              fontLigatures: settings.fontLigatures,
              smoothScrolling: true,
              cursorSmoothCaretAnimation: 'on',
              minimap: {
                enabled: settings.displayMode === 'review' && containerWidth >= 760,
              },
              scrollBeyondLastLine: false,
              lineNumbersMinChars: 3,
              padding: { top: 12, bottom: 16 },
              renderLineHighlight: 'all',
              automaticLayout: true,
            }}
          />
        )}
        {!showDiffEditor &&
          (settings.agentPresence?.enabled ?? false) &&
          presenceCoord !== null && (
            <AgentPresenceOverlay
              visible
              styleMode={settings.agentPresence?.style ?? 'robot-swarm'}
              agent={agentStatus.agent}
              model={agentStatus.model}
              activity={presenceCoord.activity}
              x={presenceCoord.x}
              y={presenceCoord.y}
              containerWidth={editorBoxRef.current?.clientWidth || containerWidth}
              containerHeight={editorBoxRef.current?.clientHeight || 420}
            />
          )}
      </div>

      {/* Contextual Floating Code X-Ray Inspector Card */}
      {!showDiffEditor && inspectedLine !== null && (
        <CodeXrayCard
          analysis={xrayAnalysis}
          loading={xrayLoading}
          inspectedLine={inspectedLine}
          xrayEnabled={xrayEnabled}
          hoverEnabled={settings.xrayHoverEnabled}
          pinned={xrayPinned}
          onTogglePin={() => setXrayPinned((p) => !p)}
          onClose={() => {
            setInspectedLine(null);
            setXrayPinned(false);
          }}
          onJumpToLocation={(filePath, line) => {
            void jumpToFileLine(filePath, line);
          }}
          onOpenProjectGraph={(filePath) => openProjectGraph(filePath)}
        />
      )}

      {/* Floating Resume Live Follow Button */}
      {manualPausedFollow && (
        <button
          type="button"
          onClick={() => setManualPausedFollow(false)}
          className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold text-white shadow-xl transition-transform hover:scale-105"
          style={{
            backgroundColor: 'var(--accent)',
            borderColor: 'var(--border)',
            boxShadow: '0 0 14px var(--accent-glow)',
          }}
        >
          <RotateCcw className="h-3 w-3" />
          <span>{t('resumeFollow')}</span>
        </button>
      )}
    </div>
  );
}
