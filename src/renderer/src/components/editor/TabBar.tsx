import { Eye, FileCode2, Network, ShieldAlert, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { buildDisambiguatedLabels, normalizePathForMatch } from '../../lib/fileLabels';

export function TabBar() {
  const { t } = useTranslation();
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const projectGraphOpen = useAppStore((s) => s.projectGraphOpen);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const openProjectGraph = useAppStore((s) => s.openProjectGraph);
  const closeProjectGraph = useAppStore((s) => s.closeProjectGraph);
  const openCodeGuard = useAppStore((s) => s.openCodeGuard);
  const closeCodeGuard = useAppStore((s) => s.closeCodeGuard);
  const codeGuardFileIssues = useAppStore((s) => s.codeGuardFileIssues);

  if (tabs.length === 0 && !projectGraphOpen) {
    return null;
  }

  const labelsByPath = buildDisambiguatedLabels(tabs.map((tab) => tab.filePath));

  return (
    <div
      dir="ltr"
      className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-2"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="tab-strip-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5">
        <AnimatePresence initial={false}>
          {tabs.map((tab) => {
            const isActive = !projectGraphOpen && tab.id === activeTabId;
            const isEdit = tab.mode === 'edit';
            const displayLabel = labelsByPath[tab.filePath] ?? tab.fileName;

            return (
              <motion.div
                key={tab.id}
                layout
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.16 }}
                onClick={() => {
                  closeCodeGuard();
                  setActiveTab(tab.id, true);
                }}
                className="group flex h-7 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--bg-editor)' : 'var(--bg-elevated)',
                  borderColor: isActive ? 'var(--accent)' : 'var(--border)',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: isActive ? '0 0 10px var(--accent-glow)' : 'none',
                }}
                title={tab.filePath}
              >
                {isEdit ? (
                  <FileCode2
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--edit-add)' }}
                  />
                ) : (
                  <Eye
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--read-glow)' }}
                  />
                )}

                <span className="max-w-[165px] truncate font-mono text-[11px]">{displayLabel}</span>

                {isEdit && (tab.linesAdded > 0 || tab.linesRemoved > 0) ? (
                  <span className="flex items-center gap-1 font-mono text-[10px]">
                    <span style={{ color: 'var(--edit-add)' }}>+{tab.linesAdded}</span>
                    <span style={{ color: 'var(--edit-remove)' }}>-{tab.linesRemoved}</span>
                  </span>
                ) : (
                  <span
                    className="rounded px-1 py-0.5 text-[9px] uppercase"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      color: isEdit ? 'var(--edit-add)' : 'var(--read-glow)',
                    }}
                  >
                    {isEdit ? t('editedTab') : t('readOnlyTab')}
                  </span>
                )}

                {(() => {
                  const fileIssues =
                    codeGuardFileIssues[normalizePathForMatch(tab.filePath)] ?? [];
                  if (fileIssues.length === 0) return null;
                  const hasErr = fileIssues.some((i) => i.severity === 'error');
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCodeGuard(tab.filePath);
                      }}
                      className="flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[9px] font-bold"
                      style={{
                        backgroundColor: hasErr
                          ? 'rgba(239, 68, 68, 0.16)'
                          : 'rgba(245, 158, 11, 0.16)',
                        color: hasErr ? 'var(--edit-remove)' : '#f59e0b',
                      }}
                      title={`${fileIssues.length} Code Guard`}
                    >
                      <ShieldAlert className="h-2.5 w-2.5" />
                      <span>{fileIssues.length}</span>
                    </button>
                  );
                })()}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="rounded p-0.5 opacity-50 transition-opacity hover:opacity-100"
                  aria-label={`Close ${tab.fileName}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      <button
        type="button"
        onClick={() =>
          projectGraphOpen
            ? closeProjectGraph()
            : openProjectGraph(activeTabId ?? undefined)
        }
        className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[11px] font-semibold transition-colors hover:opacity-90"
        style={{
          backgroundColor: projectGraphOpen ? 'var(--accent)' : 'var(--bg-elevated)',
          borderColor: projectGraphOpen ? 'var(--accent)' : 'var(--border)',
          color: projectGraphOpen ? '#ffffff' : 'var(--text-primary)',
        }}
        title={t('projectMapTitle')}
      >
        <Network className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden md:inline">{t('projectMapBtn')}</span>
      </button>
    </div>
  );
}
