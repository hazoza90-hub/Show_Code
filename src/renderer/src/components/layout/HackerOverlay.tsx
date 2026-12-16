import { useAppStore } from '../../store/useAppStore';
import { THEMES } from '../../styles/themes';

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
          '[0xA4F01C] SYS_HOOK :: LISTENING',
          '[0xA4F02E] ANTIGRAVITY_BUS :: READY',
          '[0xA4F042] CODEX_STREAM :: ARMED',
          '[0xA4F05A] CLAUDE_CODE :: ARMED',
          '[0xA4F07F] FS_WATCHER :: ZERO_LATENCY',
        ];

  const streamText = telemetryItems.join('   ///   ');

  return (
    <div
      dir="ltr"
      className="pointer-events-none shrink-0 overflow-hidden border-t py-0.5 font-mono text-[10px] tracking-widest opacity-80"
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
  const theme = THEMES[settings.theme];
  const isHackerVisualActive = Boolean(theme?.isHacker || settings.hackerMode.enabled);

  if (!isHackerVisualActive || !settings.hackerScanlines) {
    return null;
  }

  return <div className="hacker-scanlines pointer-events-none absolute inset-0 z-40" />;
}
