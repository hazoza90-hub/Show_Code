import type { AgentKind } from '../../../shared/types/events';

export type PresenceActivity = 'typing' | 'reading' | 'editing-live' | 'terminal';
export type MiniBotTool = 'lens' | 'wrench' | 'terminal';

export function resolveMiniBotTool(activity: PresenceActivity): MiniBotTool {
  if (activity === 'reading') return 'lens';
  if (activity === 'terminal') return 'terminal';
  return 'wrench';
}

export interface FlightVector {
  startX: number;
  startY: number;
  midX: number;
  midY: number;
  endX: number;
  endY: number;
}

export function computeFlightVector(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): FlightVector {
  const arcLift = Math.min(72, Math.max(24, Math.abs(toX - fromX) * 0.14));
  return {
    startX: Math.round(fromX),
    startY: Math.round(fromY),
    midX: Math.round((fromX + toX) / 2),
    midY: Math.round(Math.min(fromY, toY) - arcLift),
    endX: Math.round(toX),
    endY: Math.round(toY),
  };
}

const AGENT_DISPLAY_NAMES: Record<string, string> = {
  antigravity: 'Antigravity',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  hermes: 'Hermes Agent',
  zadloop: 'ZadLoop',
  zcode: 'ZCode',
  vscode: 'VS Code Live',
  'universal-fs': 'Local Editor / FS',
  demo: 'Demo',
};

export function getAgentAccentColor(agent: AgentKind): string {
  switch (agent) {
    case 'antigravity':
      return '#6366F1';
    case 'claude-code':
      return '#D97757';
    case 'codex':
      return '#10A37F';
    case 'opencode':
      return '#38BDF8';
    case 'hermes':
      return '#F59E0B';
    case 'zadloop':
      return '#8B5CF6';
    case 'zcode':
      return '#EC4899';
    case 'vscode':
      return '#007ACC';
    default:
      return '#22D3EE';
  }
}

export function formatPresenceModelShort(model?: string | null): string | null {
  if (!model) return null;
  const clean = model.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length <= 24 ? clean : `${clean.slice(0, 23).trimEnd()}…`;
}

export function resolveAgentPresenceBadgeLabel(
  agent: AgentKind,
  model?: string | null
): { primary: string; secondary: string | null } {
  return {
    primary: AGENT_DISPLAY_NAMES[agent] ?? 'AI Agent',
    secondary: formatPresenceModelShort(model),
  };
}

export function clampPresenceCoords(
  x: number,
  y: number,
  containerWidth: number,
  containerHeight: number,
  badgeWidth = 190,
  badgeHeight = 36
): { x: number; y: number; flipAbove: boolean } {
  const safeW = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 640;
  const safeH = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 400;
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;

  const minX = 8;
  const maxX = Math.max(minX, safeW - badgeWidth - 8);
  const clampedX = Math.min(Math.max(minX, Math.round(safeX)), Math.round(maxX));

  const belowY = safeY + 20;
  const flipAbove = belowY + badgeHeight > safeH - 6 && safeY - badgeHeight - 6 >= 4;
  const rawY = flipAbove ? safeY - badgeHeight - 6 : belowY;
  const maxY = Math.max(4, safeH - badgeHeight - 4);
  const clampedY = Math.min(Math.max(4, Math.round(rawY)), Math.round(maxY));

  return {
    x: clampedX,
    y: clampedY,
    flipAbove,
  };
}
