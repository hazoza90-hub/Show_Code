import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Terminal } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';

function StreamedLine({
  text,
  stream,
  instant,
  hackerEnabled,
}: {
  text: string;
  stream: 'cmd' | 'stdout' | 'stderr';
  instant: boolean;
  hackerEnabled: boolean;
}) {
  const [visibleChars, setVisibleChars] = useState(instant ? text.length : 0);

  useEffect(() => {
    if (instant) {
      setVisibleChars(text.length);
      return;
    }

    let current = 0;
    let rafId = 0;
    let last = performance.now();
    const cps = hackerEnabled ? 220 : 110;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      current = Math.min(text.length, current + Math.max(1, Math.floor(cps * dt)));
      setVisibleChars(current);
      if (current < text.length) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [text, instant, hackerEnabled]);

  return (
    <div
      className="whitespace-pre-wrap break-all"
      style={{
        color:
          stream === 'cmd'
            ? 'var(--accent)'
            : stream === 'stderr'
              ? 'var(--edit-remove)'
              : 'var(--text-primary)',
      }}
    >
      {text.slice(0, visibleChars)}
    </div>
  );
}

export function TerminalDrawer() {
  const { t } = useTranslation();
  const terminalLines = useAppStore((s) => s.terminalLines);
  const terminalOpen = useAppStore((s) => s.terminalOpen);
  const setTerminalOpen = useAppStore((s) => s.setTerminalOpen);
  const animationSpeed = useAppStore((s) => s.settings.animationSpeed);
  const hackerEnabled = useAppStore((s) => s.settings.hackerMode.enabled);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current && terminalOpen) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [terminalLines.length, terminalOpen]);

  return (
    <div
      data-terminal-pane="true"
      className="shrink-0 border-t"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      <button
        type="button"
        onClick={() => setTerminalOpen(!terminalOpen)}
        className="flex h-7 w-full items-center justify-between px-3 text-[11px] font-semibold tracking-wider uppercase"
        style={{ color: 'var(--text-secondary)' }}
      >
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span>{t('terminalTitle')}</span>
          {terminalLines.length > 0 && (
            <span
              className="rounded px-1.5 py-0.2 text-[10px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--accent)',
              }}
            >
              {terminalLines.length}
            </span>
          )}
        </div>
        {terminalOpen ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5" />
        )}
      </button>

      {terminalOpen && (
        <div
          ref={scrollRef}
          dir="ltr"
          className="h-36 overflow-y-auto border-t px-3 py-2 font-mono text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          {terminalLines.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>{t('terminalEmpty')}</div>
          ) : (
            terminalLines.map((line) => (
              <StreamedLine
                key={line.id}
                text={line.text}
                stream={line.stream}
                instant={animationSpeed === 0}
                hackerEnabled={hackerEnabled}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}
