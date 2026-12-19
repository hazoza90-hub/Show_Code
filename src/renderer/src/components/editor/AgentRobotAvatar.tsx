import { memo } from 'react';
import type { AgentKind } from '../../../../shared/types/events';
import type { MiniBotTool } from '../../lib/agentPresence';
import { AgentLogo } from '../common/AgentLogo';

export interface AgentRobotAvatarProps {
  agent: AgentKind;
  tool?: MiniBotTool;
  size?: 'mini' | 'mother';
  working?: boolean;
  className?: string;
}

/**
 * Pure Agent-branded SVG robot (no text labels).
 * Chassis, visor eyes, antenna, tool frame, and glow follow the active theme's CSS variables,
 * while the Agent's authentic logo renders on its chest core screen.
 */
export const AgentRobotAvatar = memo(function AgentRobotAvatar({
  agent,
  tool,
  size = 'mini',
  working = false,
  className = '',
}: AgentRobotAvatarProps) {
  const isMother = size === 'mother';
  const bodySize = isMother ? 'h-9 w-9' : 'h-6 w-6';
  const logoSize = isMother ? 'h-4 w-4' : 'h-2.5 w-2.5';

  // Terminal mini-bot has a crisp CRT screen silhouette with `>_`
  if (!isMother && tool === 'terminal') {
    return (
      <div
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center rounded-md border backdrop-blur-sm ${
          working ? 'showcode-companion-type' : 'showcode-companion-float'
        } ${bodySize} ${className}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--accent)',
          boxShadow: '0 0 12px var(--accent-glow), 0 2px 8px rgba(0,0,0,0.45)',
        }}
      >
        <span
          className="pointer-events-none absolute -top-1.5 h-1.5 w-[2px] rounded-full"
          style={{ backgroundColor: 'var(--accent)' }}
        />
        <span
          className="pointer-events-none absolute -top-2 h-1.5 w-1.5 rounded-full live-dot-pulse"
          style={{ backgroundColor: 'var(--accent)' }}
        />
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none">
          <path
            d="M4.5 6.5L8.2 10L4.5 13.5"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="10.2"
            y1="13.5"
            x2="15.5"
            y2="13.5"
            stroke="var(--edit-add)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span
          className="absolute -bottom-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full border"
          style={{ backgroundColor: 'var(--bg-app)', borderColor: 'var(--accent)' }}
        >
          <AgentLogo agent={agent} className="h-2 w-2 shrink-0" />
        </span>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center select-none ${
        working ? 'showcode-companion-type' : 'showcode-companion-float'
      } ${className}`}
    >
      {isMother && working && (
        <span
          className="showcode-presence-ring pointer-events-none absolute inset-[-4px] rounded-2xl border"
          style={{ borderColor: 'var(--accent)' }}
        />
      )}

      {/* Robot Chassis + Antenna + Visor (100% theme-reactive) */}
      <div
        className={`relative flex flex-col items-center justify-center rounded-lg border backdrop-blur-md ${bodySize}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--accent)',
          boxShadow: isMother
            ? '0 0 16px var(--accent-glow), 0 3px 10px rgba(0,0,0,0.42)'
            : '0 0 10px var(--accent-glow), 0 2px 8px rgba(0,0,0,0.4)',
        }}
      >
        <span
          className="pointer-events-none absolute -top-1.5 h-1.5 w-[2px]"
          style={{ backgroundColor: 'var(--accent)' }}
        />
        <span
          className={`pointer-events-none absolute -top-2.5 h-1.5 w-1.5 rounded-full ${
            working ? 'live-dot-pulse' : ''
          }`}
          style={{
            backgroundColor: 'var(--accent)',
            boxShadow: '0 0 6px var(--accent-glow)',
          }}
        />

        <div className={`flex items-center ${isMother ? 'gap-2 mb-0.5' : 'gap-1 mb-[1px]'}`}>
          <span
            className={`rounded-full ${isMother ? 'h-1.5 w-1.5' : 'h-1 w-1'}`}
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 0 4px var(--accent-glow)',
            }}
          />
          <span
            className={`rounded-full ${isMother ? 'h-1.5 w-1.5' : 'h-1 w-1'}`}
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 0 4px var(--accent-glow)',
            }}
          />
        </div>

        {/* Agent's authentic logo on the chest core screen */}
        <div
          className={`flex items-center justify-center rounded border ${
            isMother ? 'p-0.5' : 'p-[1px]'
          }`}
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          <AgentLogo agent={agent} className={`${logoSize} shrink-0`} />
        </div>
      </div>

      {/* Tool badge held by mini bot (lens for read, wrench for edit) */}
      {!isMother && tool && (
        <span
          className="absolute -bottom-1 -right-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: tool === 'lens' ? 'var(--read-glow)' : 'var(--accent)',
            boxShadow: '0 0 6px var(--accent-glow)',
          }}
        >
          {tool === 'lens' ? (
            <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none">
              <circle cx="7" cy="7" r="4.2" stroke="var(--read-glow)" strokeWidth="1.8" />
              <line
                x1="10.2"
                y1="10.2"
                x2="14"
                y2="14"
                stroke="var(--read-glow)"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none">
              <path
                d="M10.8 2.2a3.2 3.2 0 0 0-3.6 4.1L2.6 10.9l2.5 2.5 4.6-4.6a3.2 3.2 0 0 0 4.1-3.6L11.7 7.3 8.7 4.3l2.1-2.1Z"
                stroke="var(--accent)"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      )}
    </div>
  );
});
