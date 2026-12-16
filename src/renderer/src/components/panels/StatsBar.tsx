import { FileDiff, Minus, Plus } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { AgentLogo, getAgentDisplayName } from '../common/AgentLogo';

export function StatsBar() {
  const { t } = useTranslation();
  const stats = useAppStore((s) => s.stats);
  const agentStatus = useAppStore((s) => s.agentStatus);
  const displayMode = useAppStore((s) => s.settings.displayMode);
  const connectionMode = useAppStore((s) => s.settings.connectionMode);

  return (
    <footer
      className="flex h-7 shrink-0 items-center justify-between gap-2 overflow-hidden whitespace-nowrap border-t px-3 text-[11px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
        color: 'var(--text-secondary)',
      }}
    >
      <div className="flex min-w-0 items-center gap-3 overflow-hidden">
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentLogo agent={agentStatus.agent} className="h-3.5 w-3.5 shrink-0" />
          <span className="shrink-0 font-semibold uppercase">
            {getAgentDisplayName(agentStatus.agent)}
          </span>
          {agentStatus.model && (
            <span className="truncate" style={{ color: 'var(--text-muted)' }}>
              ({agentStatus.model})
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <FileDiff className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>
            {stats.filesTouched} {t('statsFiles')}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono">
          <span className="flex items-center gap-0.5" style={{ color: 'var(--edit-add)' }}>
            <Plus className="h-3 w-3" />
            {stats.linesAdded} {t('statsAdded')}
          </span>
          <span className="flex items-center gap-0.5" style={{ color: 'var(--edit-remove)' }}>
            <Minus className="h-3 w-3" />
            {stats.linesRemoved} {t('statsRemoved')}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 text-[10px] uppercase tracking-wider">
        <span style={{ color: 'var(--text-muted)' }}>
          {t('statsMode')}:{' '}
          {displayMode === 'review'
            ? t('modeReview')
            : displayMode === 'terminal-grid'
              ? t('modeTerminalGrid')
              : t('modeCinematic')}
        </span>
        <span
          className="rounded px-1.5 py-0.5 font-semibold"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--accent)',
          }}
        >
          {connectionMode}
        </span>
      </div>
    </footer>
  );
}
