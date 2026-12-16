import { useId } from 'react';
import type { AgentKind, SessionAgentKind } from '../../../../shared/types/events';
import type { CliAgentId } from '../../../../shared/types/ipc';

export const CLI_AGENT_ITEMS: Array<{
  id: CliAgentId;
  logoAgent: SessionAgentKind;
  shortLabel: string;
  fullName: string;
  installCommand: string;
}> = [
  {
    id: 'claude',
    logoAgent: 'claude-code',
    shortLabel: 'Claude',
    fullName: 'Claude Code CLI',
    installCommand: 'npm install -g @anthropic-ai/claude-code',
  },
  {
    id: 'codex',
    logoAgent: 'codex',
    shortLabel: 'Codex',
    fullName: 'OpenAI Codex CLI',
    installCommand: 'npm install -g @openai/codex',
  },
  {
    id: 'agy',
    logoAgent: 'antigravity',
    shortLabel: 'AGY',
    fullName: 'Antigravity CLI (agy)',
    installCommand:
      typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent)
        ? 'irm https://antigravity.google/cli/install.ps1 | iex'
        : 'curl -fsSL https://antigravity.google/cli/install.sh | sh',
  },
  {
    id: 'opencode',
    logoAgent: 'opencode',
    shortLabel: 'OpenCode',
    fullName: 'OpenCode CLI',
    installCommand: 'npm install -g opencode-ai',
  },
  {
    id: 'hermes',
    logoAgent: 'hermes',
    shortLabel: 'Hermes',
    fullName: 'Hermes Agent CLI',
    installCommand:
      typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent)
        ? 'irm https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.ps1 | iex'
        : 'curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash',
  },
];

export function cliAgentToLogoKind(agent: CliAgentId | string): SessionAgentKind {
  return (
    CLI_AGENT_ITEMS.find((item) => item.id === agent)?.logoAgent ?? 'antigravity'
  );
}

export function getCliAgentMeta(agent: CliAgentId) {
  return CLI_AGENT_ITEMS.find((item) => item.id === agent) ?? CLI_AGENT_ITEMS[0];
}

export function getAgentDisplayName(agent: AgentKind): string {
  switch (agent) {
    case 'antigravity':
      return 'Antigravity';
    case 'claude-code':
      return 'Claude Code';
    case 'codex':
      return 'Codex';
    case 'opencode':
      return 'OpenCode';
    case 'hermes':
      return 'Hermes Agent';
    case 'zadloop':
      return 'ZadLoop';
    case 'zcode':
      return 'ZCode';
    case 'vscode':
      return 'VS Code Live';
    case 'universal-fs':
      return 'Local Editor / FS';
    case 'demo':
      return 'Demo';
    default:
      return 'AI Agent';
  }
}

export function AgentLogo({
  agent,
  className = 'h-4 w-4 shrink-0',
}: {
  agent: AgentKind;
  className?: string;
}) {
  const gradId = useId();

  if (agent === 'antigravity') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="Antigravity"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#6366F1" />
            <stop offset="100%" stopColor="#A855F7" />
          </linearGradient>
        </defs>
        <ellipse
          cx="12"
          cy="14.2"
          rx="9.5"
          ry="3.6"
          transform="rotate(-16 12 14.2)"
          stroke={`url(#${gradId})`}
          strokeWidth="1.5"
          strokeOpacity="0.8"
        />
        <path
          d="M12 3.2L18.4 19.6H15.2L13.7 15.6H10.3L8.8 19.6H5.6L12 3.2ZM12 8.2L10.8 12.6H13.2L12 8.2Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  if (agent === 'claude-code') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="Claude Code"
      >
        <g stroke="#D97757" strokeWidth="2.1" strokeLinecap="round">
          <line x1="12" y1="2.5" x2="12" y2="9.2" />
          <line x1="12" y1="14.8" x2="12" y2="21.5" />
          <line x1="2.5" y1="12" x2="9.2" y2="12" />
          <line x1="14.8" y1="12" x2="21.5" y2="12" />
          <line x1="5.2" y1="5.2" x2="9.8" y2="9.8" />
          <line x1="14.2" y1="14.2" x2="18.8" y2="18.8" />
          <line x1="18.8" y1="5.2" x2="14.2" y2="9.8" />
          <line x1="9.8" y1="14.2" x2="5.2" y2="18.8" />
          <line x1="7.4" y1="3.4" x2="10.4" y2="9.2" />
          <line x1="13.6" y1="14.8" x2="16.6" y2="20.6" />
          <line x1="20.6" y1="7.4" x2="14.8" y2="10.4" />
          <line x1="9.2" y1="13.6" x2="3.4" y2="16.6" />
        </g>
        <circle cx="12" cy="12" r="2.2" fill="#D97757" />
      </svg>
    );
  }

  if (agent === 'codex') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-label="Codex"
      >
        <g stroke="#10A37F" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3.2a4.1 4.1 0 0 1 3.55 2.05l2.7 4.68A4.1 4.1 0 0 1 18.25 14l-2.7 4.68A4.1 4.1 0 0 1 12 20.8a4.1 4.1 0 0 1-3.55-2.12L5.75 14A4.1 4.1 0 0 1 5.75 9.93l2.7-4.68A4.1 4.1 0 0 1 12 3.2Z" />
          <path d="M12 3.2v5.4l4.7 2.7" />
          <path d="M18.25 9.93l-4.65 2.68v5.42" />
          <path d="M15.55 18.68l-4.68-2.7-4.68 2.7" />
          <path d="M5.75 14l4.68-2.7V5.9" />
          <path d="M8.45 5.25l4.68 2.7 4.68-2.7" />
          <path d="M5.75 9.93l4.65 2.68-4.65 2.7" />
        </g>
        <circle cx="12" cy="12" r="2.1" fill="#10A37F" />
      </svg>
    );
  }

  if (agent === 'opencode') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="OpenCode">
        <rect x="3" y="3" width="18" height="18" rx="4.5" stroke="#38BDF8" strokeWidth="1.8" />
        <path d="M9.2 8.5L6.5 12l2.7 3.5" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14.8 8.5L17.5 12l-2.7 3.5" stroke="#22D3EE" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="1.4" fill="#38BDF8" />
      </svg>
    );
  }

  if (agent === 'hermes') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="Hermes Agent">
        <circle cx="12" cy="12" r="9.2" stroke="#F59E0B" strokeWidth="1.7" />
        <path d="M8 7.5v9M16 7.5v9M8 12h8" stroke="#FBBF24" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M17.2 5.4l2.4-1.4-1 2.8" fill="#F59E0B" />
      </svg>
    );
  }

  if (agent === 'zadloop') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="ZadLoop">
        <rect x="2.5" y="2.5" width="19" height="19" rx="4.5" fill="#0B2239" stroke="#1E3A5F" strokeWidth="1.2" />
        <path
          d="M7 7.5h10L7.5 16.5h9.5"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17" cy="7.5" r="2.2" fill="#F97316" />
      </svg>
    );
  }

  if (agent === 'vscode') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="VS Code">
        <path
          d="M17.6 3.1L9.7 10.3L5.1 6.8L3.2 7.8V16.2L5.1 17.2L9.7 13.7L17.6 20.9L20.8 19.3V4.7L17.6 3.1Z"
          fill="#007ACC"
          fillOpacity="0.18"
          stroke="#22A6F2"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path d="M17.6 3.1V20.9L20.8 19.3V4.7L17.6 3.1Z" fill="#007ACC" />
      </svg>
    );
  }

  if (agent === 'zcode') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-label="ZCode">
        <polygon points="12,2.8 20,7.4 20,16.6 12,21.2 4,16.6 4,7.4" stroke="#8B5CF6" strokeWidth="1.8" strokeLinejoin="round" />
        <path
          d="M8.5 8.5h7l-7 7h7"
          stroke="#C4B5FD"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Universal FS / Demo / Generic AI Agent: crisp radar-filesystem node SVG
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-label={getAgentDisplayName(agent)}
    >
      <circle
        cx="12"
        cy="12"
        r="8.8"
        stroke="#38BDF8"
        strokeOpacity="0.35"
        strokeWidth="1.5"
        strokeDasharray="3 2.5"
      />
      <path
        d="M6.5 9.2A1.7 1.7 0 0 1 8.2 7.5H10.7L12.1 9H15.8A1.7 1.7 0 0 1 17.5 10.7V15.3A1.7 1.7 0 0 1 15.8 17H8.2A1.7 1.7 0 0 1 6.5 15.3V9.2Z"
        stroke="#38BDF8"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="15.8" cy="15.3" r="2.2" fill="#22C55E" />
    </svg>
  );
}
