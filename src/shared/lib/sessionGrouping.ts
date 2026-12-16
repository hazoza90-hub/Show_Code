import type { DiscoveredSession } from '../types/ipc.ts';
import type { SessionListFilter } from '../types/settings.ts';

const ACTIVE_FILTER_WINDOW_MS = 10 * 60_000;

export function filterSessions(
  sessions: DiscoveredSession[],
  filter: SessionListFilter,
  now = Date.now()
): DiscoveredSession[] {
  if (filter === 'active-only') {
    return sessions.filter((s) => now - s.lastActiveAt <= ACTIVE_FILTER_WINDOW_MS);
  }

  const perAgentCount: Record<string, number> = {};
  const result: DiscoveredSession[] = [];
  for (const s of sessions) {
    const count = perAgentCount[s.agent] ?? 0;
    if (count < 5) {
      perAgentCount[s.agent] = count + 1;
      result.push(s);
    }
  }
  return result;
}

export function groupSessionsByAgent(
  sessions: DiscoveredSession[]
): Array<{ agent: DiscoveredSession['agent']; sessions: DiscoveredSession[] }> {
  const order: DiscoveredSession['agent'][] = [
    'antigravity',
    'claude-code',
    'codex',
    'opencode',
    'hermes',
    'zadloop',
    'zcode',
    'vscode',
    'universal-fs',
  ];
  return order
    .map((agent) => ({
      agent,
      sessions: sessions.filter((s) => s.agent === agent),
    }))
    .filter((g) => g.sessions.length > 0);
}

export function groupSessionsByProject(
  sessions: DiscoveredSession[]
): Array<{
  projectKey: string;
  projectName: string;
  workspacePath: string | null;
  sessions: DiscoveredSession[];
}> {
  const map = new Map<
    string,
    {
      projectKey: string;
      projectName: string;
      workspacePath: string | null;
      sessions: DiscoveredSession[];
    }
  >();

  for (const s of sessions) {
    const key = s.workspacePath
      ? s.workspacePath.toLowerCase()
      : `unknown:${s.agent}`;
    let group = map.get(key);
    if (!group) {
      group = {
        projectKey: key,
        projectName: s.workspaceName,
        workspacePath: s.workspacePath,
        sessions: [],
      };
      map.set(key, group);
    }
    group.sessions.push(s);
  }

  return Array.from(map.values()).sort(
    (a, b) => (b.sessions[0]?.lastActiveAt ?? 0) - (a.sessions[0]?.lastActiveAt ?? 0)
  );
}
