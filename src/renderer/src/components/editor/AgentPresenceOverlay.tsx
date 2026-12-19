import { memo } from 'react';
import { Eye, PenLine } from 'lucide-react';
import type { AgentKind } from '../../../../shared/types/events';
import type { AgentPresenceStyle } from '../../../../shared/types/settings';
import {
  clampPresenceCoords,
  resolveAgentPresenceBadgeLabel,
  resolveMiniBotTool,
  type PresenceActivity,
} from '../../lib/agentPresence';
import { AgentLogo } from '../common/AgentLogo';
import { AgentRobotAvatar } from './AgentRobotAvatar';

export interface AgentPresenceOverlayProps {
  visible: boolean;
  styleMode: AgentPresenceStyle;
  agent: AgentKind;
  model?: string | null;
  activity: PresenceActivity;
  x: number;
  y: number;
  containerWidth: number;
  containerHeight: number;
  compact?: boolean;
  fileName?: string;
}

export const AgentPresenceOverlay = memo(function AgentPresenceOverlay({
  visible,
  styleMode,
  agent,
  model,
  activity,
  x,
  y,
  containerWidth,
  containerHeight,
  compact = false,
  fileName,
}: AgentPresenceOverlayProps) {
  if (!visible) return null;

  const isReading = activity === 'reading';

  // Primary mode: compact agent-colored mini robot carrying lens / wrench / terminal
  // Optional floating filename label sits cleanly ABOVE the robot's head (hidden on tile hover)
  if (styleMode === 'robot-swarm') {
    const tool = resolveMiniBotTool(activity);
    const botSize = 30;
    const pos = clampPresenceCoords(
      x + 12,
      Math.max(4, y - 16),
      containerWidth,
      containerHeight,
      botSize,
      botSize
    );
    return (
      <div
        aria-hidden="true"
        className="showcode-presence-overlay pointer-events-none absolute top-0 left-0 z-30 flex flex-col items-center select-none"
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        }}
      >
        {fileName && (
          <span
            className="orbital-robot-label mb-0.5 max-w-[130px] truncate rounded border px-1.5 py-0 font-mono text-[8.5px] font-semibold leading-tight shadow-sm backdrop-blur-sm"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 88%, transparent)',
              borderColor: 'color-mix(in srgb, var(--accent) 55%, transparent)',
              color: 'var(--text-primary)',
            }}
          >
            {fileName}
          </span>
        )}
        <AgentRobotAvatar
          agent={agent}
          tool={tool}
          size="mini"
          working={!isReading}
        />
      </div>
    );
  }

  // Secondary mode: sleek glowing theme-reactive emblem + name/model pill
  const { primary, secondary } = resolveAgentPresenceBadgeLabel(agent, model);
  const badgeWidth = compact ? (secondary ? 168 : 124) : secondary ? 228 : 148;
  const badgeHeight = 40;
  const pos = clampPresenceCoords(x, y, containerWidth, containerHeight, badgeWidth, badgeHeight);

  return (
    <div
      aria-hidden="true"
      className="showcode-presence-overlay pointer-events-none absolute top-0 left-0 z-30 flex items-center gap-1.5 select-none"
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
      }}
    >
      <div
        className={`relative flex shrink-0 items-center justify-center rounded-full border backdrop-blur-md ${
          isReading ? 'showcode-companion-float' : 'showcode-companion-type'
        } ${compact ? 'h-7 w-7' : 'h-8 w-8'}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--accent)',
          boxShadow: '0 0 14px var(--accent-glow), 0 4px 12px rgba(0,0,0,0.4)',
        }}
      >
        <span
          className="showcode-presence-ring pointer-events-none absolute inset-0 rounded-full border"
          style={{ borderColor: 'var(--accent)' }}
        />
        <AgentLogo agent={agent} className={compact ? 'h-4 w-4 shrink-0' : 'h-5 w-5 shrink-0'} />
      </div>

      <div
        className="flex min-w-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono shadow-lg backdrop-blur-md"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--accent)',
          boxShadow: '0 4px 14px rgba(0,0,0,0.4), 0 0 10px var(--accent-glow)',
        }}
      >
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full live-dot-pulse"
          style={{ backgroundColor: isReading ? 'var(--read-glow)' : 'var(--accent)' }}
        />
        <span
          className={`truncate font-bold ${compact ? 'text-[9.5px]' : 'text-[10.5px]'}`}
          style={{ color: 'var(--text-primary)' }}
        >
          {primary}
        </span>
        {secondary && (
          <span
            className={`max-w-[110px] truncate rounded px-1 py-0.2 ${
              compact ? 'hidden sm:inline text-[8.5px]' : 'text-[9.5px]'
            }`}
            style={{
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
            }}
          >
            {secondary}
          </span>
        )}
        {isReading ? (
          <Eye className="h-3 w-3 shrink-0" style={{ color: 'var(--read-glow)' }} />
        ) : (
          <PenLine className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
        )}
      </div>
    </div>
  );
});
