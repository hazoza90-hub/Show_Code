import { useEffect, useRef } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import type { CliAgentId } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { maskPath } from '../../lib/privacyMask';

interface EmbeddedCliTerminalProps {
  sessionId: string;
  agent: CliAgentId | 'shell';
  cwd: string | null;
  initialCommand?: string;
  onRestart?: () => void;
  onCommandFinished?: (exitCode: number) => void;
}

export function EmbeddedCliTerminal({
  sessionId,
  agent,
  cwd,
  initialCommand,
  onRestart,
  onCommandFinished,
}: EmbeddedCliTerminalProps) {
  const { t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const onFinishedRef = useRef(onCommandFinished);
  onFinishedRef.current = onCommandFinished;

  useEffect(() => {
    const el = containerRef.current;
    const api = window.showcode;
    if (!el || !api) return;

    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg-app').trim() || '#0b0e14';
    const fg = cs.getPropertyValue('--text-primary').trim() || '#e5e7eb';
    const accent = cs.getPropertyValue('--accent').trim() || '#60a5fa';

    const term = new XTerm({
      cursorBlink: true,
      convertEol: true,
      scrollback: 5000,
      fontSize: Math.max(11, settings.fontSize - 1),
      fontFamily: `'${settings.fontFamily}', Consolas, monospace`,
      theme: {
        background: bg,
        foreground: fg,
        cursor: accent,
        selectionBackground: 'rgba(96, 165, 250, 0.28)',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);

    try {
      fit.fit();
    } catch {
      // Ignore initial zero-size fit when panel is hidden
    }

    termRef.current = term;
    fitRef.current = fit;

    const runtimeSessionId = `${sessionId}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;

    if (initialCommand) {
      term.writeln(`\x1b[36m$ ${initialCommand}\x1b[0m`);
      term.writeln('\x1b[90mRunning command... interact or follow output below.\x1b[0m\r\n');
    } else {
      term.writeln('\x1b[90mStarting terminal...\x1b[0m');
    }

    const dataDisp = term.onData((data) => {
      api.writeAgentPty(runtimeSessionId, data);
    });

    const unsubData = api.onAgentPtyData((payload) => {
      if (payload.sessionId === runtimeSessionId) {
        term.write(payload.data);
      }
    });

    const unsubExit = api.onAgentPtyExit((payload) => {
      if (payload.sessionId === runtimeSessionId) {
        term.writeln(`\r\n[Exited: ${payload.exitCode}]`);
        onFinishedRef.current?.(payload.exitCode);
      }
    });

    const cols = Math.max(30, term.cols || 80);
    const rows = Math.max(10, term.rows || 24);
    void api.startAgentPty({
      sessionId: runtimeSessionId,
      agent,
      cwd: cwd ?? undefined,
      cols,
      rows,
      initialCommand,
    });

    const initialFitRaf = requestAnimationFrame(() => {
      if (!containerRef.current || containerRef.current.offsetWidth === 0) return;
      try {
        fit.fit();
        api.resizeAgentPty(runtimeSessionId, term.cols, term.rows);
      } catch {
        // Ignore transient resize glitches
      }
    });

    let resizeRaf: number | null = null;
    const ro = new ResizeObserver(() => {
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!containerRef.current || containerRef.current.offsetWidth === 0) return;
        try {
          fit.fit();
          api.resizeAgentPty(runtimeSessionId, term.cols, term.rows);
        } catch {
          // Ignore transient resize glitches
        }
      });
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(initialFitRaf);
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      dataDisp.dispose();
      unsubData();
      unsubExit();
      void api.killAgentPty(runtimeSessionId);
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId, agent, cwd, initialCommand, settings.fontFamily, settings.fontSize]);

  // Update terminal theme live when ShowCode theme changes
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg-app').trim() || '#0b0e14';
    const fg = cs.getPropertyValue('--text-primary').trim() || '#e5e7eb';
    const accent = cs.getPropertyValue('--accent').trim() || '#60a5fa';
    term.options.theme = {
      background: bg,
      foreground: fg,
      cursor: accent,
      selectionBackground: 'rgba(96, 165, 250, 0.28)',
    };
  }, [settings.theme]);

  const maskedCwd = cwd
    ? maskPath(cwd, settings.studio.privacyMasking)
    : t('dockDefaultFolderHome');

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border)',
        }}
      >
        <button
          type="button"
          onClick={() => void window.showcode?.pickWorkspaceFolder()}
          className="flex min-w-0 items-center gap-1.5 rounded border px-2 py-0.5 transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border)',
            color: 'var(--text-secondary)',
          }}
          title={maskedCwd}
        >
          <FolderOpen className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
          <span dir="ltr" className="truncate font-mono text-[10px]">
            {cwd ? maskedCwd.split(/[/\\]/).pop() : t('dockDefaultFolderHome')}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            className="rounded border p-1 opacity-75 transition-opacity hover:opacity-100"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
            title={t('dockCliClear')}
          >
            <Trash2 className="h-3 w-3" />
          </button>
          {onRestart && (
            <button
              type="button"
              onClick={onRestart}
              className="flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
              title={t('dockCliRestart')}
            >
              <RotateCcw className="h-3 w-3" style={{ color: 'var(--accent)' }} />
              <span>{t('dockCliRestart')}</span>
            </button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        dir="ltr"
        className="min-h-0 flex-1 overflow-hidden p-1.5"
        style={{ backgroundColor: 'var(--bg-app)' }}
      />
    </div>
  );
}
