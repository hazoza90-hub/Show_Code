import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { THEMES } from '../../styles/themes';
import {
  buildRealStreamLines,
  computeLiveHackerMetrics,
  getHackerIntensityPreset,
  resolveHackerRainColor,
} from '../../lib/hackerTelemetry';

const RAIN_FRAME_INTERVAL_MS = 50; // ~20 FPS low-CPU cap

function buildDeterministicTokensFromEvents(
  events: ReturnType<typeof buildRealStreamLines>
): string[] {
  const tokens: string[] = [];
  for (const line of events) {
    const cleanHex = line.hex.replace(/^0x/i, '');
    tokens.push(cleanHex);
    if (line.eventType) tokens.push(line.eventType.replace(/:/g, ' '));
    if (line.detail) tokens.push(line.detail);
  }
  return tokens.length > 0 ? tokens : ['0x0000', 'SYS HOOK', 'LISTENING'];
}

/**
 * Renders subtle real-data hex/event stream BEHIND code panes (z-0)
 * ONLY when rainMode === 'background'. Never draws random Japanese glyphs over code.
 */
export const HackerBackgroundStream = memo(function HackerBackgroundStream() {
  const settings = useAppStore((s) => s.settings);
  const events = useAppStore((s) => s.events);
  const activeTabsCount = useAppStore((s) =>
    s.tabs.reduce((count, tab) => count + (tab.animationQueue.length > 0 ? 1 : 0), 0)
  );
  const securityErrorCount = useAppStore((s) => (s.codeGuardLiveAlert?.isSecurityError ? 1 : 0));

  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);
  const intensity = settings.hackerMode.intensity ?? 'medium';
  const rainMode = settings.hackerMode.rainMode ?? 'side-panel';
  const preset = getHackerIntensityPreset(intensity);
  const shouldRender = isHackerVisualActive && rainMode === 'background' && preset.rainEnabled;

  const streamLines = useMemo(() => {
    if (!shouldRender) return [];
    return buildRealStreamLines(events, 24);
  }, [shouldRender, events]);

  const tokens = useMemo(() => buildDeterministicTokensFromEvents(streamLines), [streamLines]);
  const metrics = useMemo(() => {
    if (!shouldRender) return null;
    return computeLiveHackerMetrics(events, activeTabsCount, securityErrorCount);
  }, [shouldRender, events, activeTabsCount, securityErrorCount]);

  const rainColor = metrics ? resolveHackerRainColor(settings.theme, metrics.statusTag) : '#34D37A';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const heatRef = useRef(metrics?.activityHeat ?? 0);
  heatRef.current = metrics?.activityHeat ?? 0;
  const colorRef = useRef(rainColor);
  colorRef.current = rainColor;
  const speedRef = useRef(preset.rainBaseSpeed);
  speedRef.current = preset.rainBaseSpeed;

  useEffect(() => {
    if (!shouldRender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const columnStep = preset.rainColumnStep;
    const fontSize = Math.max(10, Math.min(13, Math.round(columnStep * 0.45)));
    let width = Math.max(1, parent.clientWidth);
    let height = Math.max(1, parent.clientHeight);
    let offsets: number[] = [];

    const resize = () => {
      width = Math.max(1, parent.clientWidth);
      height = Math.max(1, parent.clientHeight);
      canvas.width = width;
      canvas.height = height;
      const cols = Math.max(1, Math.floor(width / columnStep));
      const nextOffsets = new Array<number>(cols);
      for (let i = 0; i < cols; i += 1) {
        nextOffsets[i] = i < offsets.length ? offsets[i] : (i * 37) % Math.max(1, height);
      }
      offsets = nextOffsets;
    };

    resize();

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.font = `600 ${fontSize}px monospace`;
      const activeTokens = tokensRef.current;
      const activeColor = colorRef.current;
      const stepPx = fontSize + 5;

      for (let col = 0; col < offsets.length; col += 1) {
        const token = activeTokens[col % activeTokens.length] ?? '0';
        const x = col * columnStep + 4;
        const baseY = offsets[col]!;
        for (let chIdx = 0; chIdx < token.length; chIdx += 1) {
          const y = baseY - chIdx * stepPx;
          if (y < -stepPx || y > height + stepPx) continue;
          ctx.globalAlpha = chIdx === 0 ? 0.95 : Math.max(0.18, 0.72 - chIdx * 0.08);
          ctx.fillStyle = chIdx === 0 ? '#D4F5DF' : activeColor;
          ctx.fillText(token[chIdx]!, x, y);
        }
      }
      ctx.globalAlpha = 1;
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      drawFrame();
      return;
    }

    let rafId = 0;
    let lastDraw = 0;
    let disposed = false;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => resize())
        : null;
    ro?.observe(parent);

    const frame = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(frame);
      if (now - lastDraw < RAIN_FRAME_INTERVAL_MS) return;
      lastDraw = now;

      const velocity = speedRef.current * (1.2 + heatRef.current * 2.8);
      for (let i = 0; i < offsets.length; i += 1) {
        const nextY = offsets[i]! + velocity * (0.75 + (i % 4) * 0.14);
        offsets[i] = nextY > height + 180 ? -20 : nextY;
      }
      drawFrame();
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [shouldRender, preset.rainColumnStep]);

  if (!shouldRender) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      style={{ opacity: preset.rainOpacity }}
    />
  );
});

export function HackerCascadeBar() {
  const settings = useAppStore((s) => s.settings);
  const events = useAppStore((s) => s.events);
  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);

  if (!isHackerVisualActive || !settings.hackerCascade) {
    return null;
  }

  const telemetryItems =
    events.length > 0
      ? events.slice(0, 12).map((evt) => {
          const hex = evt.timestamp.toString(16).toUpperCase().slice(-6);
          return `[0x${hex}] ${evt.agent.toUpperCase()} :: ${evt.type}`;
        })
      : [
          '[0x000001] SYS_HOOK :: LISTENING',
          '[0x000002] ANTIGRAVITY_BUS :: READY',
          '[0x000003] CODEX_STREAM :: ARMED',
          '[0x000004] CLAUDE_CODE :: ARMED',
          '[0x000005] FS_WATCHER :: READY',
        ];

  const streamText = telemetryItems.join('   ///   ');

  return (
    <div
      dir="ltr"
      className="pointer-events-none relative z-10 shrink-0 overflow-hidden border-t py-0.5 font-mono text-[10px] tracking-widest opacity-85"
      style={{
        backgroundColor: 'var(--bg-app)',
        borderColor: 'var(--border)',
        color: 'var(--accent)',
      }}
    >
      <div className="hacker-cascade-track hacker-phosphor">
        <span className="px-4">{streamText}</span>
        <span className="px-4">{streamText}</span>
      </div>
    </div>
  );
}

export function HackerOverlay() {
  const settings = useAppStore((s) => s.settings);
  const events = useAppStore((s) => s.events);
  const codeGuardLiveAlert = useAppStore((s) => s.codeGuardLiveAlert);

  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);
  const intensity = settings.hackerMode.intensity ?? 'medium';
  const preset = getHackerIntensityPreset(intensity);

  const [pulseSeq, setPulseSeq] = useState(0);
  const [glitchSeq, setGlitchSeq] = useState(0);

  const lastEditIdRef = useRef<string | null | undefined>(undefined);
  const lastAlertIdRef = useRef<string | null | undefined>(undefined);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const glitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isHackerVisualActive || !preset.pulseOnEdit) {
      lastEditIdRef.current = undefined;
      return;
    }
    const newestEdit = events.find(
      (evt) => evt.type === 'file:edit:apply' || evt.type === 'file:create'
    );
    const newestId = newestEdit?.id ?? null;
    if (lastEditIdRef.current === undefined) {
      lastEditIdRef.current = newestId;
      return;
    }
    if (newestId && newestId !== lastEditIdRef.current) {
      lastEditIdRef.current = newestId;
      setPulseSeq((n) => n + 1);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = setTimeout(() => {
        setPulseSeq(0);
      }, 400);
    }
  }, [isHackerVisualActive, preset.pulseOnEdit, events]);

  useEffect(() => {
    if (!isHackerVisualActive || !preset.glitchOnAlert) {
      lastAlertIdRef.current = undefined;
      return;
    }
    const alertId = codeGuardLiveAlert?.isSecurityError ? codeGuardLiveAlert.id : null;
    if (lastAlertIdRef.current === undefined) {
      lastAlertIdRef.current = alertId;
      return;
    }
    if (alertId && alertId !== lastAlertIdRef.current) {
      lastAlertIdRef.current = alertId;
      setGlitchSeq((n) => n + 1);
      if (glitchTimerRef.current) clearTimeout(glitchTimerRef.current);
      glitchTimerRef.current = setTimeout(() => {
        setGlitchSeq(0);
      }, 470);
    }
  }, [isHackerVisualActive, preset.glitchOnAlert, codeGuardLiveAlert]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      if (glitchTimerRef.current) clearTimeout(glitchTimerRef.current);
    };
  }, []);

  if (!isHackerVisualActive) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-40 overflow-hidden"
    >
      {/* Subtle CRT Vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at center, transparent 58%, rgba(0, 0, 0, ${preset.vignetteOpacity}) 100%)`,
        }}
      />

      {/* CRT Scanlines */}
      {settings.hackerScanlines && (
        <div
          className="hacker-scanlines pointer-events-none absolute inset-0"
          style={{ opacity: preset.scanlinesOpacity }}
        />
      )}

      {/* Interactive Edit Pulse */}
      {pulseSeq > 0 && (
        <div
          key={`pulse-${pulseSeq}`}
          className="showcode-hacker-edit-pulse pointer-events-none absolute inset-0"
        />
      )}

      {/* Interactive Security Alert Glitch */}
      {glitchSeq > 0 && (
        <div
          key={`glitch-${glitchSeq}`}
          className="showcode-hacker-alert-glitch pointer-events-none absolute inset-0"
        />
      )}
    </div>
  );
}
