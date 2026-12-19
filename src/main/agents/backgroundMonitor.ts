import { basename, resolve } from 'node:path';
import type { AgentKind, ShowCodeEvent } from '../../shared/types/events.ts';
import type { AppSettings, Language } from '../../shared/types/settings.ts';

const NOTIFIABLE_EVENT_TYPES = new Set<ShowCodeEvent['type']>([
  'turn:start',
  'file:read',
  'file:open',
  'file:edit:start',
  'file:edit:apply',
  'file:create',
  'file:delete',
  'terminal:run',
  'workspace:activity-prompt',
  'workspace:external-read',
]);

function normalizeKey(wsPath: string): string {
  const clean = resolve(wsPath).replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? clean.toLowerCase() : clean;
}

export interface BackgroundNotifDecision {
  notify: boolean;
  workspacePath: string;
  workspaceName: string;
  agent: AgentKind;
  title: string;
  body: string;
}

export function resolveNotificationTarget(
  event: ShowCodeEvent
): { workspacePath: string; agent: AgentKind } | null {
  if (event.hydrated) return null;
  if (!NOTIFIABLE_EVENT_TYPES.has(event.type)) return null;
  if (event.agent === 'demo') return null;

  let workspacePath: string | undefined;
  let agent: AgentKind = event.agent;

  if (event.type === 'workspace:activity-prompt') {
    workspacePath = event.targetWorkspacePath;
    agent = event.targetAgent;
  } else if (event.type === 'workspace:external-read') {
    workspacePath = event.externalWorkspacePath;
  } else if ('workspacePath' in event && typeof event.workspacePath === 'string') {
    workspacePath = event.workspacePath;
  }

  if (!workspacePath || !workspacePath.trim()) return null;
  return { workspacePath: resolve(workspacePath), agent };
}

export function shouldHideToTray(
  settings: Pick<AppSettings, 'backgroundMonitoring'>,
  isQuitting: boolean
): boolean {
  return !isQuitting && Boolean(settings.backgroundMonitoring?.enabled);
}

export function getTrayLabels(language: Language, paused: boolean): {
  open: string;
  togglePause: string;
  quit: string;
  tooltip: string;
} {
  if (language === 'ar') {
    return {
      open: 'فتح ShowCode',
      togglePause: paused ? 'استئناف المراقبة' : 'إيقاف مؤقت للمراقبة',
      quit: 'خروج نهائي',
      tooltip: paused ? 'ShowCode (المراقبة متوقفة مؤقتاً)' : 'ShowCode (يراقب في الخلفية)',
    };
  }
  return {
    open: 'Open ShowCode',
    togglePause: paused ? 'Resume Monitoring' : 'Pause Monitoring',
    quit: 'Quit ShowCode',
    tooltip: paused ? 'ShowCode (Monitoring Paused)' : 'ShowCode (Monitoring in Background)',
  };
}

/**
 * Pure per-project notification gate matching user specification:
 *  - Fires on ANY live event (including reads) while window is hidden, minimized, or unfocused.
 *  - Once notified for a project + turn/session, suppresses repeats for that SAME project
 *    until a NEW turn (turn:start) or a DIFFERENT agent/session touches it (no 5-min nag timer!).
 */
export class BackgroundNotificationGate {
  private paused = false;
  private readonly turnSeqByWs = new Map<string, number>();
  private readonly notifiedKeyByWs = new Map<string, string>();
  private readonly lastWorkspaceByAgent = new Map<AgentKind, string>();

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  reset(): void {
    this.turnSeqByWs.clear();
    this.notifiedKeyByWs.clear();
    this.lastWorkspaceByAgent.clear();
  }

  evaluate(
    event: ShowCodeEvent,
    opts: {
      enabled: boolean;
      isWindowFocused: boolean;
      language: Language;
    }
  ): BackgroundNotifDecision | null {
    if (event.hydrated || event.agent === 'demo') return null;

    let target = resolveNotificationTarget(event);
    if (!target && event.type === 'turn:start') {
      const remembered = this.lastWorkspaceByAgent.get(event.agent);
      if (remembered) {
        target = { workspacePath: remembered, agent: event.agent };
      }
    }
    if (!target) return null;

    this.lastWorkspaceByAgent.set(target.agent, target.workspacePath);

    const wsKey = normalizeKey(target.workspacePath);
    const prevSeq = this.turnSeqByWs.get(wsKey) ?? 0;
    const seq = event.type === 'turn:start' ? prevSeq + 1 : prevSeq;
    if (event.type === 'turn:start') {
      this.turnSeqByWs.set(wsKey, seq);
    }

    if (this.paused || !opts.enabled || opts.isWindowFocused) {
      return null;
    }

    const turnKey = `${wsKey}|${target.agent}|t${seq}`;
    if (this.notifiedKeyByWs.get(wsKey) === turnKey) {
      return null;
    }
    this.notifiedKeyByWs.set(wsKey, turnKey);

    const workspaceName = basename(target.workspacePath) || target.workspacePath;
    const isAr = opts.language === 'ar';
    return {
      notify: true,
      workspacePath: target.workspacePath,
      workspaceName,
      agent: target.agent,
      title: `${target.agent} · ${workspaceName}`,
      body: isAr ? 'انتقل إلى المشروع الآن' : 'Jump to Project Now',
    };
  }
}
