import { memo, useMemo } from 'react';
import { PenLine, Search, Trash2 } from 'lucide-react';
import type { AgentKind } from '../../../../../shared/types/events';
import type { AgentPresenceStyle } from '../../../../../shared/types/settings';
import type { ChangeLike, CinemaSnippetBand } from '../../../lib/cinemaWorldMap';
import {
  computeLiveCinemaSteps,
  computePlaybackFrame,
  type CinemaPlaybackAction,
} from '../../../lib/cinemaLivePlayback';
import { maskCodeSecrets } from '../../../lib/privacyMask';
import { AgentLogo } from '../../common/AgentLogo';
import { AgentRobotAvatar } from '../../editor/AgentRobotAvatar';
import type { CinemaResolvedColors } from './cinemaTheme';

/**
 * Compact inline Agent Presence marker placed right behind the active character:
 *   - Follows `settings.agentPresence.style` (`'robot-swarm'` default or `'agent-companion'` circle)
 *   - Lens icon for reading (color-matched to the active Cinema theme!), green for typing, red for deleting
 */
export const CinemaPresenceCursor = memo(function CinemaPresenceCursor({
  styleMode,
  agent,
  action,
  colors,
  compact = false,
}: {
  styleMode: AgentPresenceStyle;
  agent: AgentKind;
  action: Exclude<CinemaPlaybackAction, 'done'>;
  colors: CinemaResolvedColors;
  compact?: boolean;
}) {
  const accent =
    action === 'deleting'
      ? '#ef4444'
      : action === 'typing'
        ? '#22c55e'
        : colors.primary;

  if (styleMode === 'robot-swarm') {
    const tool = action === 'reading' ? 'lens' : 'wrench';
    return (
      <span
        className={`ms-1 inline-flex shrink-0 items-center align-middle transition-transform ${
          compact ? 'scale-75' : 'scale-90'
        }`}
        style={{
          filter: `drop-shadow(0 0 6px ${accent})`,
        }}
        data-cinema-cursor="robot"
        data-cursor-action={action}
        aria-hidden="true"
      >
        <AgentRobotAvatar
          agent={agent}
          tool={tool}
          size="mini"
          working={action !== 'reading'}
        />
      </span>
    );
  }

  return (
    <span
      className={`ms-1 inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1 align-middle backdrop-blur-sm ${
        compact ? 'h-4 text-[8px]' : 'h-5 text-[9px]'
      }`}
      style={{
        backgroundColor: 'rgba(6, 10, 14, 0.86)',
        borderColor: accent,
        boxShadow: `0 0 10px ${accent}`,
        color: accent,
      }}
      data-cinema-cursor="circle"
      data-cursor-action={action}
      aria-hidden="true"
    >
      <AgentLogo agent={agent} className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      {action === 'reading' ? (
        <Search className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      ) : action === 'deleting' ? (
        <Trash2 className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      ) : (
        <PenLine className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      )}
    </span>
  );
});

/**
 * Renders live character-by-character typing (green), progressive strikethrough deleting (red),
 * or line-by-line lens reading directly inside ANY Cinema mode using the view's native style!
 */
export function CinemaLiveLines({
  file,
  change,
  nowMs,
  scrollSpeed,
  agent,
  presenceStyle,
  privacy,
  colors,
  prefixPath,
  compact = false,
  className = '',
}: {
  file: CinemaSnippetBand;
  change: ChangeLike | undefined;
  nowMs: number;
  scrollSpeed: number;
  agent: AgentKind;
  presenceStyle: AgentPresenceStyle;
  privacy: boolean;
  colors: CinemaResolvedColors;
  prefixPath?: string;
  compact?: boolean;
  className?: string;
}) {
  const steps = useMemo(
    () => computeLiveCinemaSteps(file, change),
    [file, change]
  );

  const frame = useMemo(
    () =>
      computePlaybackFrame(
        steps,
        Math.max(0, nowMs - (file.lastActivityAt || nowMs)),
        scrollSpeed
      ),
    [steps, nowMs, file.lastActivityAt, scrollSpeed]
  );

  if (steps.length === 0 || frame.isDone) {
    return null;
  }

  return (
    <div className={`font-mono ${compact ? 'text-[9px] leading-[1.28]' : 'text-[11px] leading-[1.35]'} ${className}`}>
      {frame.renderedSteps.map((row, idx) => {
        if (row.state === 'done' && row.action === 'deleting') return null;
        if (row.state === 'pending' && row.action === 'typing') return null;

        const isActive = row.state === 'active';
        const isTyping = row.action === 'typing';
        const isDeleting = row.action === 'deleting';
        const isReading = row.action === 'reading';

        const color = isDeleting
          ? '#f87171'
          : isTyping
            ? '#4ade80'
            : isActive && isReading
              ? colors.secondary
              : undefined;

        const bg = isActive
          ? isDeleting
            ? 'rgba(239, 68, 68, 0.22)'
            : isTyping
              ? 'rgba(34, 197, 94, 0.16)'
              : colors.isRed
                ? 'rgba(255, 51, 51, 0.16)'
                : colors.isLight
                  ? 'rgba(99, 102, 241, 0.12)'
                  : 'rgba(45, 184, 108, 0.15)'
          : isDeleting
            ? 'rgba(239, 68, 68, 0.12)'
            : 'transparent';

        const clean = maskCodeSecrets(row.text, privacy);

        return (
          <div
            key={`live_${file.tabId}_${idx}_${row.lineNum}`}
            className={`flex items-center overflow-hidden whitespace-nowrap ${
              isDeleting ? 'line-through decoration-red-400' : ''
            } ${isActive ? 'font-semibold' : ''}`}
            style={{
              color,
              backgroundColor: bg,
              textShadow: isActive && color ? `0 0 8px ${color}88` : undefined,
            }}
            data-cinema-live-action={row.action}
            data-cinema-live-state={row.state}
          >
            {prefixPath && (
              <span className="me-1 shrink-0 opacity-65">
                {prefixPath}:{row.lineNum}
              </span>
            )}
            <span className="truncate">{clean || (isDeleting ? ' ' : '')}</span>
            {isActive && (
              <CinemaPresenceCursor
                styleMode={presenceStyle}
                agent={agent}
                action={row.action}
                colors={colors}
                compact={compact}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
