import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FileCode,
  Folder,
  FolderOpen,
  GitCompare,
  Layers,
  ListTree,
  Network,
  Package,
  PanelLeftClose,
  Search,
} from 'lucide-react';
import type { FileTreeNode } from '../../../../shared/types/events';
import { useAppStore, type DiffCounterScope } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { buildDisambiguatedLabels } from '../../lib/fileLabels';
import { maskPath } from '../../lib/privacyMask';

const STATUS_COLORS: Record<NonNullable<FileTreeNode['status']>, string> = {
  idle: 'var(--text-secondary)',
  active: 'var(--read-glow)',
  created: 'var(--edit-add)',
  modified: 'var(--accent)',
  deleted: 'var(--edit-remove)',
};

function filterTreeNodes(nodes: FileTreeNode[], query: string): FileTreeNode[] {
  if (!query) return nodes;
  const q = query.toLowerCase();
  const out: FileTreeNode[] = [];
  for (const node of nodes) {
    if (node.type === 'file') {
      if (node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) {
        out.push(node);
      }
    } else if (node.children) {
      const filteredChildren = filterTreeNodes(node.children, query);
      if (filteredChildren.length > 0 || node.name.toLowerCase().includes(q)) {
        out.push({
          ...node,
          children: filteredChildren.length > 0 ? filteredChildren : node.children,
        });
      }
    }
  }
  return out;
}

interface ExpandCommand {
  expanded: boolean;
  seq: number;
}

const TreeItem = memo(function TreeItem({
  node,
  depth = 0,
  expandCommand,
  forceExpand = false,
}: {
  node: FileTreeNode;
  depth?: number;
  expandCommand: ExpandCommand | null;
  forceExpand?: boolean;
}) {
  const [expanded, setExpanded] = useState<boolean>(
    () => expandCommand?.expanded ?? false
  );
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const isDir = node.type === 'directory';
  const color = STATUS_COLORS[node.status ?? 'idle'];
  const isOpen = isDir && (forceExpand || expanded);

  useEffect(() => {
    if (expandCommand) {
      setExpanded(expandCommand.expanded);
    }
  }, [expandCommand?.seq, expandCommand?.expanded]);

  const handleClick = () => {
    if (isDir) {
      setExpanded((prev) => !prev);
    } else {
      void openFileFromDisk(node.path);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handleClick}
        dir="ltr"
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-white/5"
        style={{
          paddingLeft: `${8 + depth * 12}px`,
          color,
        }}
        title={node.path}
      >
        {isDir ? (
          <>
            {isOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
            )}
            {isOpen ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            <FileCode className="h-3.5 w-3.5 shrink-0" />
          </>
        )}
        <span className="truncate font-mono text-[11px]">{node.name}</span>
        {node.status && node.status !== 'idle' && (
          <span
            className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
        )}
      </button>

      {isOpen && node.children && (
        <div>
          {node.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              expandCommand={expandCommand}
              forceExpand={forceExpand}
            />
          ))}
        </div>
      )}
    </div>
  );
});

type ChangeStatusFilter = 'all' | 'created' | 'modified' | 'deleted';

export function Sidebar({ widthPx }: { widthPx?: number } = {}) {
  const { t } = useTranslation();
  const [sidebarTab, setSidebarTab] = useState<'explorer' | 'changes' | 'links'>('explorer');
  const [searchQuery, setSearchQuery] = useState('');
  const [changeFilter, setChangeFilter] = useState<ChangeStatusFilter>('all');
  const [overviewCollapsed, setOverviewCollapsed] = useState(false);
  const [expandCommand, setExpandCommand] = useState<ExpandCommand | null>(null);

  const fileTree = useAppStore((s) => s.fileTree);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const diffViewOpen = useAppStore((s) => s.diffViewOpen);
  const projectAnalysis = useAppStore((s) => s.projectAnalysis);
  const stats = useAppStore((s) => s.stats);
  const currentTurnId = useAppStore((s) => s.currentTurnId);
  const diffCounterScope = useAppStore((s) => s.diffCounterScope);
  const recentProjects = useAppStore((s) => s.settings.recentProjects);
  const privacyMasking = useAppStore((s) => s.settings.studio.privacyMasking);

  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const openProjectGraph = useAppStore((s) => s.openProjectGraph);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const setDiffCounterScope = useAppStore((s) => s.setDiffCounterScope);
  const setExplorerCollapsed = useAppStore((s) => s.setExplorerCollapsed);

  const changesList = useMemo(() => {
    const all = Object.values(fileChanges).sort((a, b) => b.updatedAt - a.updatedAt);
    if (diffCounterScope === 'last-turn' && currentTurnId > 0) {
      return all.filter((item) => item.turnId === currentTurnId);
    }
    return all;
  }, [fileChanges, diffCounterScope, currentTurnId]);

  const disambiguatedChangeLabels = useMemo(
    () => buildDisambiguatedLabels(changesList.map((c) => c.filePath)),
    [changesList]
  );

  const filteredTree = useMemo(
    () => filterTreeNodes(fileTree, searchQuery.trim()),
    [fileTree, searchQuery]
  );

  const filteredChanges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return changesList.filter((item) => {
      if (changeFilter !== 'all' && item.changeType !== changeFilter) return false;
      if (!q) return true;
      const lbl = (disambiguatedChangeLabels[item.filePath] ?? item.fileName).toLowerCase();
      return lbl.includes(q) || item.filePath.toLowerCase().includes(q);
    });
  }, [changesList, changeFilter, searchQuery, disambiguatedChangeLabels]);

  const analysisNodeMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof projectAnalysis>['nodes'][number]>();
    for (const n of projectAnalysis?.nodes ?? []) {
      map.set(n.id, n);
    }
    return map;
  }, [projectAnalysis]);

  const activeLinkNode = useMemo(() => {
    if (!projectAnalysis) return null;
    if (activeTabId && analysisNodeMap.has(activeTabId)) {
      return analysisNodeMap.get(activeTabId) ?? null;
    }
    const firstChanged = projectAnalysis.nodes.find((n) => fileChanges[n.id]);
    return firstChanged ?? projectAnalysis.nodes[0] ?? null;
  }, [projectAnalysis, activeTabId, analysisNodeMap, fileChanges]);

  const linkLabels = useMemo(() => {
    if (!projectAnalysis) return {};
    return buildDisambiguatedLabels(projectAnalysis.nodes.map((n) => n.filePath));
  }, [projectAnalysis]);

  return (
    <aside
      className="flex h-full shrink-0 flex-col border-e"
      style={{
        width: widthPx ? `${widthPx}px` : '256px',
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Explorer | Changes | Links Tabs */}
      <div
        className="flex h-9 shrink-0 items-center border-b px-1.5 gap-1"
        style={{ borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setSidebarTab('explorer')}
          className="flex-1 rounded-md py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors"
          style={{
            backgroundColor:
              sidebarTab === 'explorer' ? 'var(--bg-elevated)' : 'transparent',
            color:
              sidebarTab === 'explorer' ? 'var(--accent)' : 'var(--text-secondary)',
          }}
        >
          {t('tabExplorer')}
        </button>

        <button
          type="button"
          onClick={() => setSidebarTab('changes')}
          className="flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors"
          style={{
            backgroundColor:
              sidebarTab === 'changes' ? 'var(--bg-elevated)' : 'transparent',
            color:
              sidebarTab === 'changes' ? 'var(--accent)' : 'var(--text-secondary)',
          }}
        >
          <span>{t('tabChanges')}</span>
          {changesList.length > 0 && (
            <span
              className="rounded-full px-1.5 py-0.2 text-[9px] font-bold"
              style={{
                backgroundColor: 'var(--accent)',
                color: '#ffffff',
              }}
            >
              {changesList.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSidebarTab('links')}
          className="flex flex-1 items-center justify-center gap-1 rounded-md py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors"
          style={{
            backgroundColor:
              sidebarTab === 'links' ? 'var(--bg-elevated)' : 'transparent',
            color:
              sidebarTab === 'links' ? 'var(--accent)' : 'var(--text-secondary)',
          }}
        >
          <span>{t('tabLinks')}</span>
        </button>

        <button
          type="button"
          onClick={() => setExplorerCollapsed(true)}
          className="rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
          style={{ color: 'var(--text-secondary)' }}
          title={t('panelCollapseLeft')}
          aria-label={t('panelCollapseLeft')}
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Compact Search & Filter Bar for Explorer / Changes */}
      {sidebarTab !== 'links' && (
        <div
          className="shrink-0 space-y-1.5 border-b p-2"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-1">
            <div
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2 py-1"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
              }}
            >
              <Search className="h-3 w-3 shrink-0 opacity-60" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchFilesPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[11px] outline-none placeholder:opacity-50"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            {sidebarTab === 'explorer' && fileTree.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setExpandCommand((prev) => ({
                      expanded: true,
                      seq: (prev?.seq ?? 0) + 1,
                    }))
                  }
                  className="rounded-lg border p-1 transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                  title={t('explorerExpandAll')}
                  aria-label={t('explorerExpandAll')}
                >
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExpandCommand((prev) => ({
                      expanded: false,
                      seq: (prev?.seq ?? 0) + 1,
                    }))
                  }
                  className="rounded-lg border p-1 transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                  title={t('explorerCollapseAll')}
                  aria-label={t('explorerCollapseAll')}
                >
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {sidebarTab === 'changes' && (
            <div className="space-y-1.5">
              {/* Diff Counter Scope Switcher: Last Turn | Session | Git */}
              <div
                className="grid grid-cols-3 gap-1 rounded-lg border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                {(
                  [
                    { id: 'last-turn', label: t('diffCountLastTurn') },
                    { id: 'session', label: t('diffCountSession') },
                    { id: 'git', label: t('diffCountGit') },
                  ] as { id: DiffCounterScope; label: string }[]
                ).map((item) => {
                  const active = diffCounterScope === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDiffCounterScope(item.id)}
                      className="rounded py-0.5 font-semibold transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--accent)'
                          : 'transparent',
                        color: active ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {changesList.length > 0 && (
                <div className="grid grid-cols-4 gap-1 text-[10px]">
                  {(
                    [
                      { id: 'all', label: t('filterAll') },
                      { id: 'created', label: t('changeBadgeNew') },
                      { id: 'modified', label: t('changeBadgeMod') },
                      { id: 'deleted', label: t('changeBadgeDel') },
                    ] as { id: ChangeStatusFilter; label: string }[]
                  ).map((pill) => {
                    const active = changeFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setChangeFilter(pill.id)}
                        className="rounded py-0.5 font-semibold transition-colors"
                        style={{
                          backgroundColor: active
                            ? 'var(--accent)'
                            : 'var(--bg-elevated)',
                          color: active ? '#ffffff' : 'var(--text-secondary)',
                        }}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-1.5">
        {sidebarTab === 'explorer' ? (
          filteredTree.length === 0 ? (
            <div className="p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              <p className="mb-4">{t('emptyFileTree')}</p>
              {recentProjects.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider">
                    {t('recentProjects')}
                  </div>
                  <div className="space-y-1">
                    {recentProjects.map((proj) => (
                      <button
                        key={proj}
                        type="button"
                        onClick={() => void window.showcode?.selectWorkspace(proj)}
                        dir="ltr"
                        className="block w-full truncate rounded border px-2 py-1 text-left font-mono text-[10px] transition-colors hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }}
                        title={maskPath(proj, privacyMasking)}
                      >
                        {maskPath(proj, privacyMasking).split(/[/\\]/).pop()}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            filteredTree.map((node) => (
              <TreeItem
                key={node.path}
                node={node}
                expandCommand={expandCommand}
                forceExpand={searchQuery.trim().length > 0}
              />
            ))
          )
        ) : sidebarTab === 'changes' ? (
          filteredChanges.length === 0 ? (
            <div className="p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              {t('emptyChanges')}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredChanges.map((change) => {
                const isSelected = diffViewOpen && activeTabId === change.filePath;
                const badgeColor =
                  change.changeType === 'created'
                    ? 'var(--edit-add)'
                    : change.changeType === 'deleted'
                      ? 'var(--edit-remove)'
                      : 'var(--accent)';
                const badgeLabel =
                  change.changeType === 'created'
                    ? t('changeBadgeNew')
                    : change.changeType === 'deleted'
                      ? t('changeBadgeDel')
                      : t('changeBadgeMod');
                const displayName =
                  disambiguatedChangeLabels[change.filePath] ?? change.fileName;

                return (
                  <div
                    key={change.filePath}
                    className="group flex w-full flex-col gap-1 rounded-lg border p-2 transition-colors hover:opacity-95"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--bg-elevated)'
                        : 'var(--bg-app)',
                      borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openChangeInDiff(change.filePath)}
                      className="flex w-full flex-col gap-1 text-start"
                    >
                      <div dir="ltr" className="flex w-full items-center justify-between gap-1.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <GitCompare
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: badgeColor }}
                          />
                          <span
                            className="truncate font-mono text-[11px] font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {displayName}
                          </span>
                        </div>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: badgeColor,
                          }}
                        >
                          {badgeLabel}
                        </span>
                      </div>

                      <div
                        dir="ltr"
                        className="flex w-full items-center justify-between font-mono text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <span className="truncate">
                          {maskPath(change.filePath, privacyMasking)}
                        </span>
                        <span className="shrink-0 flex items-center gap-1.5 ms-2">
                          {change.linesAdded > 0 && (
                            <span style={{ color: 'var(--edit-add)' }}>
                              +{change.linesAdded}
                            </span>
                          )}
                          {change.linesRemoved > 0 && (
                            <span style={{ color: 'var(--edit-remove)' }}>
                              -{change.linesRemoved}
                            </span>
                          )}
                        </span>
                      </div>
                    </button>

                    {/* Quick Per-File Actions */}
                    <div
                      dir="ltr"
                      className="flex items-center justify-end gap-1 border-t pt-1 opacity-75 group-hover:opacity-100"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <button
                        type="button"
                        onClick={() => openProjectGraph(change.filePath)}
                        className="rounded p-0.5 hover:bg-white/10"
                        title={t('actionFileConnections')}
                      >
                        <Network className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void window.showcode?.revealInExplorer(change.filePath)
                        }
                        className="rounded p-0.5 hover:bg-white/10"
                        title={t('actionRevealFolder')}
                      >
                        <FolderOpen className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void navigator.clipboard?.writeText(change.filePath)
                        }
                        className="rounded p-0.5 hover:bg-white/10"
                        title={t('actionCopyPath')}
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* Links / Dependencies Inspector Tab */
          <div className="space-y-3 p-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => openProjectGraph(activeLinkNode?.filePath ?? null, 'visual')}
                className="flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }}
              >
                <Network className="h-3 w-3" />
                <span>{t('graphModeVisual')}</span>
              </button>
              <button
                type="button"
                onClick={() => openProjectGraph(activeLinkNode?.filePath ?? null, 'tree')}
                className="flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <ListTree className="h-3 w-3" />
                <span>{t('graphModeTree')}</span>
              </button>
            </div>

            {!activeLinkNode ? (
              <p className="p-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t('graphEmpty')}
              </p>
            ) : (
              <>
                <div
                  className="rounded-lg border p-2"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] font-bold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {linkLabels[activeLinkNode.filePath] ?? activeLinkNode.name}
                  </div>
                  <div
                    dir="ltr"
                    className="mt-0.5 font-mono text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {activeLinkNode.lines} {t('graphLinesUnit')} · {activeLinkNode.language}
                  </div>
                </div>

                {/* Imports */}
                <div className="space-y-1">
                  <div
                    className="flex items-center gap-1 text-[10px] font-bold uppercase"
                    style={{ color: '#38BDF8' }}
                  >
                    <ArrowUpRight className="h-3 w-3" />
                    <span>
                      {t('graphImportsLabel')} ({activeLinkNode.imports.length})
                    </span>
                  </div>
                  {activeLinkNode.imports.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('graphNoImports')}
                    </p>
                  ) : (
                    activeLinkNode.imports.map((id) => {
                      const target = analysisNodeMap.get(id);
                      if (!target) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => void openFileFromDisk(target.filePath)}
                          dir="ltr"
                          className="block w-full truncate rounded border px-2 py-1 text-left font-mono text-[10px] hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {linkLabels[target.filePath] ?? target.name}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Used By */}
                <div className="space-y-1">
                  <div
                    className="flex items-center gap-1 text-[10px] font-bold uppercase"
                    style={{ color: '#10B981' }}
                  >
                    <ArrowDownLeft className="h-3 w-3" />
                    <span>
                      {t('graphUsedByLabel')} ({activeLinkNode.importedBy.length})
                    </span>
                  </div>
                  {activeLinkNode.importedBy.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {t('graphNoUsedBy')}
                    </p>
                  ) : (
                    activeLinkNode.importedBy.map((id) => {
                      const caller = analysisNodeMap.get(id);
                      if (!caller) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => void openFileFromDisk(caller.filePath)}
                          dir="ltr"
                          className="block w-full truncate rounded border px-2 py-1 text-left font-mono text-[10px] hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {linkLabels[caller.filePath] ?? caller.name}
                        </button>
                      );
                    })
                  )}
                </div>

                {/* External Packages */}
                {activeLinkNode.externalImports.length > 0 && (
                  <div className="space-y-1">
                    <div
                      className="flex items-center gap-1 text-[10px] font-bold uppercase"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Package className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                      <span>{t('graphPackagesLabel')}</span>
                    </div>
                    <div dir="ltr" className="flex flex-wrap gap-1">
                      {activeLinkNode.externalImports.map((pkg) => (
                        <span
                          key={pkg}
                          className="rounded border px-1.5 py-0.5 font-mono text-[9px]"
                          style={{
                            backgroundColor: 'var(--bg-app)',
                            borderColor: 'var(--border)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {pkg}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Project Overview Card */}
      {projectAnalysis && (
        <div
          className="shrink-0 border-t p-2.5 text-[11px]"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border)',
          }}
        >
          <button
            type="button"
            onClick={() => setOverviewCollapsed((prev) => !prev)}
            className="flex w-full items-center justify-between text-[10px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>{t('projectOverviewTitle')}</span>
            </span>
            {overviewCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {!overviewCollapsed && (
            <div className="mt-2 space-y-2">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span style={{ color: 'var(--text-muted)' }}>
                  {projectAnalysis.totalFiles} {t('statsFiles')} ·{' '}
                  {projectAnalysis.totalLines.toLocaleString()} {t('graphLinesUnit')}
                </span>
                {stats.filesTouched > 0 && (
                  <span>
                    <span style={{ color: 'var(--edit-add)' }}>+{stats.linesAdded}</span>{' '}
                    <span style={{ color: 'var(--edit-remove)' }}>-{stats.linesRemoved}</span>
                  </span>
                )}
              </div>

              {projectAnalysis.languages.length > 0 && (
                <div dir="ltr" className="flex flex-wrap gap-1">
                  {projectAnalysis.languages.slice(0, 3).map((lang) => (
                    <span
                      key={lang.language}
                      className="rounded border px-1.5 py-0.5 font-mono text-[9px]"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {lang.language}: {lang.files}
                    </span>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => openProjectGraph(activeTabId ?? undefined)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-semibold transition-colors hover:opacity-90"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }}
              >
                <Network className="h-3.5 w-3.5" />
                <span>{t('projectMapBtn')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
