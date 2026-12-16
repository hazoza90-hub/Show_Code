import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  GitCompare,
  GitFork,
  ListTree,
  Maximize,
  Maximize2,
  Minimize,
  Network,
  Package,
  RefreshCw,
  Scan,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ProjectFileNode } from '../../../../shared/types/ipc';
import { useAppStore } from '../../store/useAppStore';
import { useTranslation } from '../../i18n/useTranslation';
import { buildDisambiguatedLabels } from '../../lib/fileLabels';
import { maskPath } from '../../lib/privacyMask';

type GraphScope = 'changes' | 'focus' | 'all';
type GraphDensityMode = 'folders' | 'connected' | 'all';
type LayoutDirection = 'LR' | 'TB';

export interface GraphDisplayNode extends ProjectFileNode {
  isFolderCluster?: boolean;
  folderBucket?: string;
  fileCount?: number;
  changedCount?: number;
}

interface PositionedNode {
  node: GraphDisplayNode;
  x: number;
  y: number;
}

const NODE_W = 208;
const NODE_H = 68;
const COL_STEP_LR = 285;
const ROW_STEP_LR = 88;
const COL_STEP_TB = 236;
const ROW_STEP_TB = 128;
const PAD = 36;

function getTopFolder(dir: string): string {
  if (!dir) return '(root)';
  const first = dir.split('/')[0];
  return first || '(root)';
}

function getFolderBucket(dir: string): string {
  if (!dir) return '(root)';
  const parts = dir.split('/').filter(Boolean);
  return parts.slice(0, 2).join('/') || '(root)';
}

export function computeLayeredLayout(
  nodes: ProjectFileNode[],
  edges: Array<{ from: string; to: string }>,
  direction: LayoutDirection = 'LR'
): { positions: Map<string, { x: number; y: number }>; width: number; height: number } {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) {
    return { positions, width: 640, height: 360 };
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const outMap = new Map<string, string[]>();
  const inCount = new Map<string, number>();

  for (const n of nodes) {
    outMap.set(n.id, []);
    inCount.set(n.id, 0);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
    outMap.get(e.from)?.push(e.to);
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1);
  }

  const layer = new Map<string, number>();
  const queue: string[] = [];

  for (const n of nodes) {
    if ((inCount.get(n.id) ?? 0) === 0) {
      layer.set(n.id, 0);
      queue.push(n.id);
    }
  }

  let head = 0;
  const maxLayerCap = Math.max(4, Math.min(8, Math.ceil(Math.sqrt(nodes.length)) + 1));
  while (head < queue.length) {
    const cur = queue[head++];
    const curLayer = layer.get(cur) ?? 0;
    for (const next of outMap.get(cur) ?? []) {
      const nextDepth = Math.min(maxLayerCap, curLayer + 1);
      if ((layer.get(next) ?? -1) < nextDepth) {
        layer.set(next, nextDepth);
        queue.push(next);
      }
    }
  }

  for (const n of nodes) {
    if (!layer.has(n.id)) {
      const outN = outMap.get(n.id)?.length ?? 0;
      const inN = inCount.get(n.id) ?? 0;
      if (outN === 0 && inN === 0) {
        layer.set(n.id, 0);
      } else if (outN >= inN) {
        layer.set(n.id, 1);
      } else {
        layer.set(n.id, 2);
      }
    }
  }

  const columns = new Map<number, ProjectFileNode[]>();
  for (const n of nodes) {
    const col = layer.get(n.id) ?? 0;
    const arr = columns.get(col);
    if (arr) arr.push(n);
    else columns.set(col, [n]);
  }

  const sortedLayerIndices = Array.from(columns.keys()).sort((a, b) => a - b);
  let maxPerGroup = 1;

  for (const k of sortedLayerIndices) {
    const group = columns.get(k) ?? [];
    group.sort((a, b) => {
      const degB = b.imports.length + b.importedBy.length;
      const degA = a.imports.length + a.importedBy.length;
      return degB - degA || a.name.localeCompare(b.name);
    });
    if (group.length > maxPerGroup) maxPerGroup = group.length;
  }

  if (direction === 'LR') {
    sortedLayerIndices.forEach((colKey, visualColIdx) => {
      const group = columns.get(colKey) ?? [];
      group.forEach((n, rowIdx) => {
        positions.set(n.id, {
          x: PAD + visualColIdx * COL_STEP_LR,
          y: PAD + rowIdx * ROW_STEP_LR,
        });
      });
    });
    const width = Math.max(700, PAD * 2 + sortedLayerIndices.length * COL_STEP_LR - 50);
    const height = Math.max(420, PAD * 2 + maxPerGroup * ROW_STEP_LR + 20);
    return { positions, width, height };
  }

  const totalWidth = Math.max(720, PAD * 2 + maxPerGroup * COL_STEP_TB);
  sortedLayerIndices.forEach((rowKey, visualRowIdx) => {
    const group = columns.get(rowKey) ?? [];
    const rowContentW = group.length * COL_STEP_TB - (COL_STEP_TB - NODE_W);
    const startX = Math.max(PAD, (totalWidth - rowContentW) / 2);
    group.forEach((n, colIdx) => {
      positions.set(n.id, {
        x: startX + colIdx * COL_STEP_TB,
        y: PAD + visualRowIdx * ROW_STEP_TB,
      });
    });
  });

  const height = Math.max(440, PAD * 2 + sortedLayerIndices.length * ROW_STEP_TB + 20);
  return { positions, width: totalWidth, height };
}

export function ProjectGraphView() {
  const { t } = useTranslation();
  const projectAnalysis = useAppStore((s) => s.projectAnalysis);
  const projectAnalysisLoading = useAppStore((s) => s.projectAnalysisLoading);
  const projectGraphMode = useAppStore((s) => s.projectGraphMode);
  const projectGraphFocusFile = useAppStore((s) => s.projectGraphFocusFile);
  const fileChanges = useAppStore((s) => s.fileChanges);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const privacyMasking = useAppStore((s) => s.settings.studio.privacyMasking);

  const setProjectGraphMode = useAppStore((s) => s.setProjectGraphMode);
  const setProjectGraphFocusFile = useAppStore((s) => s.setProjectGraphFocusFile);
  const closeProjectGraph = useAppStore((s) => s.closeProjectGraph);
  const refreshProjectAnalysis = useAppStore((s) => s.refreshProjectAnalysis);
  const openFileFromDisk = useAppStore((s) => s.openFileFromDisk);
  const openChangeInDiff = useAppStore((s) => s.openChangeInDiff);
  const setExplorerCollapsed = useAppStore((s) => s.setExplorerCollapsed);
  const setActivityCollapsed = useAppStore((s) => s.setActivityCollapsed);

  const hasChanges = Object.keys(fileChanges).length > 0;
  const [scope, setScope] = useState<GraphScope>(() =>
    projectGraphFocusFile ? 'focus' : hasChanges ? 'changes' : 'all'
  );
  const [densityMode, setDensityMode] = useState<GraphDensityMode>(() =>
    (projectAnalysis?.nodes.length ?? 0) > 80 ? 'folders' : 'connected'
  );
  const [userPickedDensity, setUserPickedDensity] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [langFilter, setLangFilter] = useState<string>('all');
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('LR');
  const [search, setSearch] = useState('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [copiedPath, setCopiedPath] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [isFullscreenGraph, setIsFullscreenGraph] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const savedPanelsRef = useRef<{ exp: boolean; act: boolean } | null>(null);
  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({ dragging: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0 });

  // Reset per-project defaults cleanly when switching workspace
  useEffect(() => {
    setFolderFilter('all');
    setLangFilter('all');
    setExpandedFolders(new Set());
    if (!userPickedDensity && projectAnalysis) {
      setDensityMode(projectAnalysis.nodes.length > 80 ? 'folders' : 'connected');
    }
  }, [projectAnalysis?.workspacePath, projectAnalysis?.nodes.length, userPickedDensity]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullscreenGraph) {
          if (savedPanelsRef.current) {
            setExplorerCollapsed(savedPanelsRef.current.exp);
            setActivityCollapsed(savedPanelsRef.current.act);
            savedPanelsRef.current = null;
          }
          setIsFullscreenGraph(false);
        } else {
          closeProjectGraph();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeProjectGraph, isFullscreenGraph, setActivityCollapsed, setExplorerCollapsed]);

  useEffect(() => {
    return () => {
      if (savedPanelsRef.current) {
        useAppStore.getState().setExplorerCollapsed(savedPanelsRef.current.exp);
        useAppStore.getState().setActivityCollapsed(savedPanelsRef.current.act);
        savedPanelsRef.current = null;
      }
    };
  }, []);

  const toggleFullscreenGraph = () => {
    if (!isFullscreenGraph) {
      const st = useAppStore.getState();
      savedPanelsRef.current = {
        exp: st.explorerCollapsed,
        act: st.activityCollapsed,
      };
      setExplorerCollapsed(true);
      setActivityCollapsed(true);
      setIsFullscreenGraph(true);
    } else {
      if (savedPanelsRef.current) {
        setExplorerCollapsed(savedPanelsRef.current.exp);
        setActivityCollapsed(savedPanelsRef.current.act);
        savedPanelsRef.current = null;
      }
      setIsFullscreenGraph(false);
    }
  };

  const effectiveFocusId = useMemo(() => {
    if (!projectAnalysis || projectAnalysis.nodes.length === 0) return null;
    if (
      projectGraphFocusFile &&
      projectAnalysis.nodes.some((n) => n.id === projectGraphFocusFile)
    ) {
      return projectGraphFocusFile;
    }
    if (activeTabId && projectAnalysis.nodes.some((n) => n.id === activeTabId)) {
      return activeTabId;
    }
    const firstChanged = projectAnalysis.nodes.find((n) => fileChanges[n.id]);
    if (firstChanged) return firstChanged.id;
    const mostConnected = [...projectAnalysis.nodes].sort(
      (a, b) =>
        b.imports.length +
        b.importedBy.length -
        (a.imports.length + a.importedBy.length)
    )[0];
    return mostConnected?.id ?? projectAnalysis.nodes[0].id;
  }, [projectAnalysis, projectGraphFocusFile, activeTabId, fileChanges]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, ProjectFileNode>();
    for (const n of projectAnalysis?.nodes ?? []) {
      map.set(n.id, n);
    }
    return map;
  }, [projectAnalysis]);

  const labelsByPath = useMemo(() => {
    if (!projectAnalysis) return {};
    return buildDisambiguatedLabels(projectAnalysis.nodes.map((n) => n.filePath));
  }, [projectAnalysis]);

  const availableTopFolders = useMemo(() => {
    if (!projectAnalysis) return [];
    const counts = new Map<string, number>();
    for (const n of projectAnalysis.nodes) {
      const top = getTopFolder(n.dir);
      counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [projectAnalysis]);

  const availableLanguages = useMemo(() => {
    return projectAnalysis?.languages ?? [];
  }, [projectAnalysis]);

  const visualFiltered = useMemo(() => {
    if (!projectAnalysis) {
      return {
        nodes: [] as GraphDisplayNode[],
        edges: [] as Array<{ from: string; to: string }>,
        representedFiles: 0,
        allBuckets: [] as string[],
      };
    }

    const q = search.trim().toLowerCase();
    let pool = projectAnalysis.nodes;

    if (folderFilter !== 'all') {
      pool = pool.filter((n) => getTopFolder(n.dir) === folderFilter);
    }
    if (langFilter !== 'all') {
      pool = pool.filter((n) => n.language === langFilter);
    }

    if (scope === 'focus' && effectiveFocusId) {
      const center = nodeMap.get(effectiveFocusId);
      const keep = new Set<string>();
      if (center) {
        keep.add(center.id);
        for (const id of center.imports) keep.add(id);
        for (const id of center.importedBy) keep.add(id);
      }
      pool = pool.filter((n) => keep.has(n.id));
    } else if (scope === 'changes' && hasChanges) {
      const keep = new Set<string>();
      for (const n of projectAnalysis.nodes) {
        if (fileChanges[n.id]) {
          keep.add(n.id);
          for (const imp of n.imports) keep.add(imp);
          for (const by of n.importedBy) keep.add(by);
        }
      }
      if (keep.size > 0) {
        pool = pool.filter((n) => keep.has(n.id));
      }
    }

    if (q) {
      pool = pool.filter((n) => {
        const lbl = (labelsByPath[n.filePath] ?? n.name).toLowerCase();
        return lbl.includes(q) || n.dir.toLowerCase().includes(q);
      });
    }

    if (densityMode === 'connected') {
      const connectedPool = pool.filter(
        (n) =>
          n.imports.length > 0 ||
          n.importedBy.length > 0 ||
          Boolean(fileChanges[n.id]) ||
          (scope === 'focus' && n.id === effectiveFocusId)
      );
      const allowedIds = new Set(connectedPool.map((n) => n.id));
      const edges = projectAnalysis.edges.filter(
        (e) => allowedIds.has(e.from) && allowedIds.has(e.to)
      );
      return {
        nodes: connectedPool as GraphDisplayNode[],
        edges,
        representedFiles: connectedPool.length,
        allBuckets: [],
      };
    }

    if (densityMode === 'all') {
      const allowedIds = new Set(pool.map((n) => n.id));
      const edges = projectAnalysis.edges.filter(
        (e) => allowedIds.has(e.from) && allowedIds.has(e.to)
      );
      return {
        nodes: pool as GraphDisplayNode[],
        edges,
        representedFiles: pool.length,
        allBuckets: [],
      };
    }

    // densityMode === 'folders' — expandable & collapsible folder clusters with zero hidden files
    const bucketMap = new Map<string, ProjectFileNode[]>();
    for (const n of pool) {
      const bucket = getFolderBucket(n.dir);
      const list = bucketMap.get(bucket);
      if (list) list.push(n);
      else bucketMap.set(bucket, [n]);
    }

    const allBuckets = Array.from(bucketMap.keys()).sort();
    const idToVisualId = new Map<string, string>();
    const displayNodes: GraphDisplayNode[] = [];
    const displayNodeMap = new Map<string, GraphDisplayNode>();

    for (const bucket of allBuckets) {
      const members = bucketMap.get(bucket) ?? [];
      const isExpanded =
        scope === 'focus' || q.length > 0 || members.length <= 1 || expandedFolders.has(bucket);

      if (isExpanded) {
        for (const m of members) {
          idToVisualId.set(m.id, m.id);
          const wrapped: GraphDisplayNode = {
            ...m,
            imports: [],
            importedBy: [],
            folderBucket: bucket,
          };
          displayNodes.push(wrapped);
          displayNodeMap.set(wrapped.id, wrapped);
        }
      } else {
        const clusterId = `__folder__:${bucket}`;
        let totalLines = 0;
        let changedCount = 0;
        for (const m of members) {
          idToVisualId.set(m.id, clusterId);
          totalLines += m.lines;
          if (fileChanges[m.id]) changedCount += 1;
        }
        const clusterNode: GraphDisplayNode = {
          id: clusterId,
          filePath: clusterId,
          name: bucket,
          dir: '',
          language: members[0]?.language ?? 'folder',
          lines: totalLines,
          imports: [],
          importedBy: [],
          externalImports: [],
          isFolderCluster: true,
          folderBucket: bucket,
          fileCount: members.length,
          changedCount,
        };
        displayNodes.push(clusterNode);
        displayNodeMap.set(clusterId, clusterNode);
      }
    }

    const poolIdSet = new Set(pool.map((n) => n.id));
    const edgeSeen = new Set<string>();
    const displayEdges: Array<{ from: string; to: string }> = [];

    for (const e of projectAnalysis.edges) {
      if (!poolIdSet.has(e.from) || !poolIdSet.has(e.to)) continue;
      const vf = idToVisualId.get(e.from);
      const vt = idToVisualId.get(e.to);
      if (!vf || !vt || vf === vt) continue;

      const key = `${vf}=>${vt}`;
      if (!edgeSeen.has(key)) {
        edgeSeen.add(key);
        displayEdges.push({ from: vf, to: vt });
        const fromNode = displayNodeMap.get(vf);
        const toNode = displayNodeMap.get(vt);
        if (fromNode && !fromNode.imports.includes(vt)) fromNode.imports.push(vt);
        if (toNode && !toNode.importedBy.includes(vf)) toNode.importedBy.push(vf);
      }
    }

    return {
      nodes: displayNodes,
      edges: displayEdges,
      representedFiles: pool.length,
      allBuckets,
    };
  }, [
    projectAnalysis,
    folderFilter,
    langFilter,
    scope,
    effectiveFocusId,
    hasChanges,
    fileChanges,
    search,
    densityMode,
    expandedFolders,
    labelsByPath,
    nodeMap,
  ]);

  const layout = useMemo(
    () => computeLayeredLayout(visualFiltered.nodes, visualFiltered.edges, layoutDirection),
    [visualFiltered.nodes, visualFiltered.edges, layoutDirection]
  );

  const fitToView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(0.92);
      setPan({ x: 0, y: 0 });
      return;
    }
    const vw = Math.max(240, vp.clientWidth - 28);
    const vh = Math.max(200, vp.clientHeight - (inspectorOpen ? 92 : 28));
    const scaleX = vw / Math.max(1, layout.width);
    const scaleY = vh / Math.max(1, layout.height);
    const nextZoom = Math.min(1.15, Math.max(0.2, Math.min(scaleX, scaleY)));
    const nextPanX = Math.round((vp.clientWidth - layout.width * nextZoom) / 2);
    const nextPanY = Math.round(
      Math.max(8, (vp.clientHeight - (inspectorOpen ? 76 : 0) - layout.height * nextZoom) / 2)
    );
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: nextPanX, y: nextPanY });
  }, [layout.width, layout.height, inspectorOpen]);

  useEffect(() => {
    if (projectGraphMode !== 'visual') return;
    const raf = requestAnimationFrame(() => fitToView());
    return () => cancelAnimationFrame(raf);
  }, [projectGraphMode, scope, densityMode, folderFilter, langFilter, layoutDirection, isFullscreenGraph, fitToView]);

  const positionedNodes: PositionedNode[] = useMemo(() => {
    const out: PositionedNode[] = [];
    for (const n of visualFiltered.nodes) {
      const pos = layout.positions.get(n.id);
      if (pos) out.push({ node: n, x: pos.x, y: pos.y });
    }
    return out;
  }, [visualFiltered.nodes, layout]);

  const activeHighlightId = hoveredId ?? effectiveFocusId;
  const focusedNode = effectiveFocusId ? nodeMap.get(effectiveFocusId) ?? null : null;

  const treeNodes = useMemo(() => {
    if (!projectAnalysis) return [];
    const q = search.trim().toLowerCase();
    return projectAnalysis.nodes
      .filter((n) => {
        if (folderFilter !== 'all' && getTopFolder(n.dir) !== folderFilter) return false;
        if (langFilter !== 'all' && n.language !== langFilter) return false;
        if (!q) return true;
        const lbl = (labelsByPath[n.filePath] ?? n.name).toLowerCase();
        return lbl.includes(q) || n.dir.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const aMod = fileChanges[a.id] ? 1 : 0;
        const bMod = fileChanges[b.id] ? 1 : 0;
        if (aMod !== bMod) return bMod - aMod;
        const degDiff =
          b.imports.length +
          b.importedBy.length -
          (a.imports.length + a.importedBy.length);
        return degDiff !== 0 ? degDiff : a.filePath.localeCompare(b.filePath);
      });
  }, [projectAnalysis, folderFilter, langFilter, search, labelsByPath, fileChanges]);

  const handleCopyPath = async (fp: string) => {
    try {
      await navigator.clipboard.writeText(fp);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1400);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-editor)' }}
    >
      {/* Top Toolbar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1.5 me-1">
            <Network className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <span className="text-xs font-bold">{t('projectMapTitle')}</span>
          </div>

          {/* Honest Live Counter Badge */}
          {projectAnalysis && (
            <span
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
                color: 'var(--accent)',
              }}
            >
              {projectGraphMode === 'visual'
                ? `${visualFiltered.representedFiles} / ${projectAnalysis.totalFiles}${
                    projectAnalysis.truncated ? '+' : ''
                  }`
                : `${treeNodes.length} / ${projectAnalysis.totalFiles}${
                    projectAnalysis.truncated ? '+' : ''
                  }`}{' '}
              {t('statsFiles')} ·{' '}
              {projectGraphMode === 'visual'
                ? visualFiltered.edges.length
                : projectAnalysis.edges.length}{' '}
              {t('graphLinksUnit')}
            </span>
          )}

          {/* Visual Graph <-> Connections Tree Switch */}
          <div
            className="flex items-center rounded-lg border p-0.5 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
            }}
          >
            <button
              type="button"
              onClick={() => setProjectGraphMode('visual')}
              className="flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors"
              style={{
                backgroundColor:
                  projectGraphMode === 'visual' ? 'var(--accent)' : 'transparent',
                color:
                  projectGraphMode === 'visual' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <Network className="h-3 w-3" />
              <span>{t('graphModeVisual')}</span>
            </button>
            <button
              type="button"
              onClick={() => setProjectGraphMode('tree')}
              className="flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors"
              style={{
                backgroundColor:
                  projectGraphMode === 'tree' ? 'var(--accent)' : 'transparent',
                color:
                  projectGraphMode === 'tree' ? '#ffffff' : 'var(--text-secondary)',
              }}
            >
              <ListTree className="h-3 w-3" />
              <span>{t('graphModeTree')}</span>
            </button>
          </div>

          {/* 3 Density Modes in Visual Graph: Folders | Connected | All Files */}
          {projectGraphMode === 'visual' && (
            <>
              <div
                className="flex items-center rounded-lg border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                {(
                  [
                    { id: 'folders', label: t('graphDensityFolders') },
                    { id: 'connected', label: t('graphDensityConnected') },
                    { id: 'all', label: t('graphDensityAll') },
                  ] as { id: GraphDensityMode; label: string }[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setUserPickedDensity(true);
                      setDensityMode(mode.id);
                    }}
                    className="rounded-md px-2 py-1 font-semibold transition-colors"
                    style={{
                      backgroundColor:
                        densityMode === mode.id ? 'var(--accent)' : 'transparent',
                      color:
                        densityMode === mode.id ? '#ffffff' : 'var(--text-secondary)',
                    }}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {densityMode === 'folders' && visualFiltered.allBuckets.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedFolders(new Set(visualFiltered.allBuckets))
                    }
                    className="rounded-md border p-1 transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                    title={t('graphExpandAllFolders')}
                  >
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedFolders(new Set())}
                    className="rounded-md border p-1 transition-colors hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                    title={t('graphCollapseAllFolders')}
                  >
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Scope */}
              <div
                className="flex items-center rounded-lg border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                {(
                  [
                    { id: 'changes', label: t('graphScopeChanges'), disabled: !hasChanges },
                    { id: 'focus', label: t('graphScopeFocus'), disabled: !effectiveFocusId },
                    { id: 'all', label: t('graphScopeAll'), disabled: false },
                  ] as { id: GraphScope; label: string; disabled: boolean }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={() => setScope(item.id)}
                    className="rounded-md px-2 py-1 font-semibold transition-colors disabled:opacity-35"
                    style={{
                      backgroundColor:
                        scope === item.id ? 'var(--bg-elevated)' : 'transparent',
                      color:
                        scope === item.id ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Direction LR vs TB */}
              <div
                className="flex items-center rounded-lg border p-0.5 text-[10px]"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  borderColor: 'var(--border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setLayoutDirection('LR')}
                  className="rounded-md px-2 py-1 font-semibold transition-colors"
                  style={{
                    backgroundColor:
                      layoutDirection === 'LR' ? 'var(--bg-elevated)' : 'transparent',
                    color:
                      layoutDirection === 'LR' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {t('graphLayoutLR')}
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutDirection('TB')}
                  className="flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors"
                  style={{
                    backgroundColor:
                      layoutDirection === 'TB' ? 'var(--bg-elevated)' : 'transparent',
                    color:
                      layoutDirection === 'TB' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <GitFork className="h-3 w-3" />
                  <span>{t('graphLayoutTB')}</span>
                </button>
              </div>
            </>
          )}

          {/* Folder & Language Quick Filters */}
          {availableTopFolders.length > 1 && (
            <select
              dir="ltr"
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              className="rounded-lg border px-2 py-1 font-mono text-[10px] outline-none"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: folderFilter !== 'all' ? 'var(--accent)' : 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">{t('graphFilterAllFolders')}</option>
              {availableTopFolders.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name} ({f.count})
                </option>
              ))}
            </select>
          )}

          {availableLanguages.length > 1 && (
            <select
              dir="ltr"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="rounded-lg border px-2 py-1 font-mono text-[10px] outline-none"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: langFilter !== 'all' ? 'var(--accent)' : 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">{t('graphFilterAllLangs')}</option>
              {availableLanguages.map((l) => (
                <option key={l.language} value={l.language}>
                  {l.language} ({l.files})
                </option>
              ))}
            </select>
          )}

          {/* Search box */}
          <div
            className="flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs"
            style={{
              backgroundColor: 'var(--bg-app)',
              borderColor: 'var(--border)',
            }}
          >
            <Search className="h-3.5 w-3.5 opacity-60" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchFilesPlaceholder')}
              className="w-28 bg-transparent text-xs outline-none placeholder:opacity-50"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {projectGraphMode === 'visual' && (
            <div
              className="flex items-center gap-0.5 rounded-lg border px-1 py-0.5 text-[10px]"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border)',
              }}
            >
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.18, Number((z - 0.14).toFixed(2))))}
                className="rounded p-1 hover:opacity-80"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[38px] text-center font-mono">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.14).toFixed(2))))}
                className="rounded p-1 hover:opacity-80"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={fitToView}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold hover:opacity-80"
                style={{ color: 'var(--accent)' }}
                title={t('graphFitTooltip')}
              >
                <Scan className="h-3 w-3" />
                <span>{t('graphFitBtn')}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={toggleFullscreenGraph}
            className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:opacity-90"
            style={{
              backgroundColor: isFullscreenGraph ? 'var(--accent)' : 'var(--bg-elevated)',
              borderColor: isFullscreenGraph ? 'var(--accent)' : 'var(--border)',
              color: isFullscreenGraph ? '#ffffff' : 'var(--text-primary)',
            }}
            title={isFullscreenGraph ? t('graphExitFullscreen') : t('graphFullscreen')}
          >
            {isFullscreenGraph ? (
              <Minimize className="h-3.5 w-3.5" />
            ) : (
              <Maximize className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void refreshProjectAnalysis()}
            className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
            title={t('graphRefresh')}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${projectAnalysisLoading ? 'animate-spin' : ''}`}
              style={{ color: 'var(--accent)' }}
            />
          </button>

          <button
            type="button"
            onClick={closeProjectGraph}
            className="flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <X className="h-3.5 w-3.5" />
            <span>{t('graphBackToCode')}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      {!projectAnalysis || projectAnalysis.nodes.length === 0 ? (
        <div
          className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          <Network className="mb-3 h-10 w-10 opacity-40" style={{ color: 'var(--accent)' }} />
          <p>{projectAnalysisLoading ? t('graphAnalyzing') : t('graphEmpty')}</p>
        </div>
      ) : projectGraphMode === 'visual' ? (
        <div
          ref={viewportRef}
          dir="ltr"
          className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('[data-graph-interactive="true"]')) {
              return;
            }
            dragRef.current = {
              dragging: true,
              startX: e.clientX,
              startY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y,
            };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.dragging) return;
            setPan({
              x: dragRef.current.origPanX + (e.clientX - dragRef.current.startX),
              y: dragRef.current.origPanY + (e.clientY - dragRef.current.startY),
            });
          }}
          onMouseUp={() => {
            dragRef.current.dragging = false;
          }}
          onMouseLeave={() => {
            dragRef.current.dragging = false;
          }}
          onWheel={(e) => {
            const vp = viewportRef.current;
            if (!vp) return;
            const rect = vp.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.12 : 0.89;
            const nextZoom = Math.min(2.0, Math.max(0.18, Number((zoom * factor).toFixed(3))));
            const ratio = nextZoom / zoom;
            setPan({
              x: Math.round(mouseX - (mouseX - pan.x) * ratio),
              y: Math.round(mouseY - (mouseY - pan.y) * ratio),
            });
            setZoom(Number(nextZoom.toFixed(2)));
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <svg
              width={layout.width}
              height={layout.height}
              className="pointer-events-none absolute inset-0"
            >
              <defs>
                <marker
                  id="sc-arrow-default"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0,0 L7,3.5 L0,7 z" fill="rgba(148,163,184,0.45)" />
                </marker>
                <marker
                  id="sc-arrow-out"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0,0 L7,3.5 L0,7 z" fill="#38BDF8" />
                </marker>
                <marker
                  id="sc-arrow-in"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0,0 L7,3.5 L0,7 z" fill="#10B981" />
                </marker>
              </defs>

              {visualFiltered.edges.map((edge) => {
                const fromPos = layout.positions.get(edge.from);
                const toPos = layout.positions.get(edge.to);
                if (!fromPos || !toPos) return null;

                const isOutgoing = activeHighlightId === edge.from;
                const isIncoming = activeHighlightId === edge.to;
                const active = isOutgoing || isIncoming;

                let d = '';
                if (layoutDirection === 'LR') {
                  const startX = fromPos.x + NODE_W;
                  const startY = fromPos.y + NODE_H / 2;
                  const endX = toPos.x;
                  const endY = toPos.y + NODE_H / 2;
                  const dx = Math.max(40, Math.abs(endX - startX) * 0.45);
                  d = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
                } else {
                  const startX = fromPos.x + NODE_W / 2;
                  const startY = fromPos.y + NODE_H;
                  const endX = toPos.x + NODE_W / 2;
                  const endY = toPos.y;
                  const dy = Math.max(32, Math.abs(endY - startY) * 0.45);
                  d = `M ${startX} ${startY} C ${startX} ${startY + dy}, ${endX} ${endY - dy}, ${endX} ${endY}`;
                }

                return (
                  <path
                    key={`${edge.from}=>${edge.to}`}
                    d={d}
                    fill="none"
                    stroke={
                      isOutgoing
                        ? '#38BDF8'
                        : isIncoming
                          ? '#10B981'
                          : 'rgba(148, 163, 184, 0.28)'
                    }
                    strokeWidth={active ? 2.2 : 1.25}
                    strokeOpacity={activeHighlightId && !active ? 0.22 : 0.9}
                    markerEnd={
                      isOutgoing
                        ? 'url(#sc-arrow-out)'
                        : isIncoming
                          ? 'url(#sc-arrow-in)'
                          : 'url(#sc-arrow-default)'
                    }
                  />
                );
              })}
            </svg>

            {positionedNodes.map(({ node, x, y }) => {
              if (node.isFolderCluster) {
                const isRelated =
                  activeHighlightId === node.id ||
                  (activeHighlightId !== null &&
                    (node.imports.includes(activeHighlightId) ||
                      node.importedBy.includes(activeHighlightId)));
                const dimmed = Boolean(activeHighlightId && !isRelated);

                return (
                  <button
                    key={node.id}
                    type="button"
                    data-graph-interactive="true"
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => {
                      if (node.folderBucket) {
                        setExpandedFolders((prev) => {
                          const next = new Set(prev);
                          next.add(node.folderBucket!);
                          return next;
                        });
                      }
                    }}
                    className="absolute flex flex-col justify-between rounded-xl border border-dashed p-2.5 text-left transition-opacity"
                    style={{
                      left: x,
                      top: y,
                      width: NODE_W,
                      height: NODE_H,
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor:
                        (node.changedCount ?? 0) > 0 ? 'var(--accent)' : 'var(--border)',
                      opacity: dimmed ? 0.45 : 1,
                    }}
                    title={`${node.name} (${node.fileCount} ${t('statsFiles')})`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Folder
                          className="h-3.5 w-3.5 shrink-0"
                          style={{ color: 'var(--accent)' }}
                        />
                        <span
                          className="truncate font-mono text-[11px] font-bold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {node.name}
                        </span>
                      </div>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.2 font-mono text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          color: 'var(--accent)',
                        }}
                      >
                        {node.fileCount}
                      </span>
                    </div>

                    <div
                      className="flex w-full items-center justify-between font-mono text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>
                        {(node.changedCount ?? 0) > 0
                          ? `${node.changedCount} ${t('changeBadgeMod')}`
                          : t('graphClickToExpand')}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span>→{node.imports.length}</span>
                        <span>←{node.importedBy.length}</span>
                      </span>
                    </div>
                  </button>
                );
              }

              const change = fileChanges[node.id];
              const isFocused = effectiveFocusId === node.id;
              const isRelated =
                activeHighlightId === node.id ||
                (activeHighlightId !== null &&
                  (node.imports.includes(activeHighlightId) ||
                    node.importedBy.includes(activeHighlightId)));
              const dimmed = Boolean(activeHighlightId && !isRelated);
              const label = labelsByPath[node.filePath] ?? node.name;

              const borderColor = isFocused
                ? 'var(--accent)'
                : change
                  ? change.changeType === 'created'
                    ? 'var(--edit-add)'
                    : change.changeType === 'deleted'
                      ? 'var(--edit-remove)'
                      : 'var(--accent)'
                  : 'var(--border)';

              return (
                <button
                  key={node.id}
                  type="button"
                  data-graph-interactive="true"
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    setProjectGraphFocusFile(node.id);
                    setInspectorOpen(true);
                  }}
                  onDoubleClick={() => void openFileFromDisk(node.filePath)}
                  className="absolute flex flex-col justify-between rounded-xl border p-2.5 text-left transition-opacity"
                  style={{
                    left: x,
                    top: y,
                    width: NODE_W,
                    height: NODE_H,
                    backgroundColor: isFocused
                      ? 'var(--bg-elevated)'
                      : 'var(--bg-surface)',
                    borderColor,
                    opacity: dimmed ? 0.42 : 1,
                    boxShadow:
                      isFocused || change ? '0 0 16px var(--accent-glow)' : 'none',
                  }}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <FileCode2
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: change ? borderColor : 'var(--accent)' }}
                      />
                      <span
                        className="truncate font-mono text-[11px] font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {label}
                      </span>
                    </div>
                    {change && (
                      <span
                        className="shrink-0 rounded px-1 py-0.2 text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-app)',
                          color: borderColor,
                        }}
                      >
                        {change.changeType === 'created'
                          ? t('changeBadgeNew')
                          : change.changeType === 'deleted'
                            ? t('changeBadgeDel')
                            : t('changeBadgeMod')}
                      </span>
                    )}
                  </div>

                  <div
                    className="flex w-full items-center justify-between font-mono text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="truncate max-w-[110px]">
                      {node.dir || '.'}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span title={t('graphImportsLabel')}>→{node.imports.length}</span>
                      <span title={t('graphUsedByLabel')}>←{node.importedBy.length}</span>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {focusedNode && inspectorOpen && (
            <div
              data-graph-interactive="true"
              className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent)',
              }}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                    {labelsByPath[focusedNode.filePath] ?? focusedNode.name}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {focusedNode.lines} {t('graphLinesUnit')} · {focusedNode.language}
                  </span>
                  {fileChanges[focusedNode.id] && (
                    <span className="font-mono text-[11px] font-semibold">
                      <span style={{ color: 'var(--edit-add)' }}>
                        +{fileChanges[focusedNode.id].linesAdded}
                      </span>{' '}
                      <span style={{ color: 'var(--edit-remove)' }}>
                        -{fileChanges[focusedNode.id].linesRemoved}
                      </span>
                    </span>
                  )}
                </div>
                <div
                  className="truncate font-mono text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {maskPath(focusedNode.filePath, privacyMasking)}
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                  <span style={{ color: '#38BDF8' }}>
                    → {t('graphImportsLabel')}: {focusedNode.imports.length}
                  </span>
                  <span style={{ color: '#10B981' }}>
                    ← {t('graphUsedByLabel')}: {focusedNode.importedBy.length}
                  </span>
                  {focusedNode.externalImports.length > 0 && (
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {t('graphPackagesLabel')}: {focusedNode.externalImports.slice(0, 4).join(', ')}
                      {focusedNode.externalImports.length > 4
                        ? ` +${focusedNode.externalImports.length - 4}`
                        : ''}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void openFileFromDisk(focusedNode.filePath)}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{t('actionOpenCode')}</span>
                </button>
                {fileChanges[focusedNode.id] && (
                  <button
                    type="button"
                    onClick={() => openChangeInDiff(focusedNode.id)}
                    className="flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <GitCompare className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t('diffToggle')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScope('focus')}
                  className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                  title={t('graphScopeFocus')}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.showcode?.revealInExplorer(focusedNode.filePath)}
                  className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                  title={t('actionRevealFolder')}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorOpen(false)}
                  className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs hover:opacity-80"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                  title={t('graphCloseInspector')}
                  aria-label={t('graphCloseInspector')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            className="flex w-80 shrink-0 flex-col border-e overflow-y-auto p-2 space-y-1"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
            }}
          >
            {treeNodes.map((n) => {
              const selected = effectiveFocusId === n.id;
              const change = fileChanges[n.id];
              const label = labelsByPath[n.filePath] ?? n.name;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setProjectGraphFocusFile(n.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-start transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'var(--bg-app)',
                    borderColor: selected ? 'var(--accent)' : 'var(--border)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div
                      dir="ltr"
                      className="truncate font-mono text-[11px] font-semibold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {label}
                    </div>
                    <div
                      dir="ltr"
                      className="truncate font-mono text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {n.dir || '.'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                    {change && (
                      <span
                        className="rounded px-1 py-0.2 text-[9px] font-bold"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color:
                            change.changeType === 'created'
                              ? 'var(--edit-add)'
                              : 'var(--accent)',
                        }}
                      >
                        +{change.linesAdded}/-{change.linesRemoved}
                      </span>
                    )}
                    <span style={{ color: '#38BDF8' }}>→{n.imports.length}</span>
                    <span style={{ color: '#10B981' }}>←{n.importedBy.length}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {focusedNode && (
              <>
                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        dir="ltr"
                        className="font-mono text-sm font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {labelsByPath[focusedNode.filePath] ?? focusedNode.name}
                      </h3>
                      <p
                        dir="ltr"
                        className="mt-0.5 truncate font-mono text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {maskPath(focusedNode.filePath, privacyMasking)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openFileFromDisk(focusedNode.filePath)}
                        className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{t('actionOpenCode')}</span>
                      </button>
                      {fileChanges[focusedNode.id] && (
                        <button
                          type="button"
                          onClick={() => openChangeInDiff(focusedNode.id)}
                          className="flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border)',
                          }}
                        >
                          <GitCompare className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                          <span>{t('diffToggle')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopyPath(focusedNode.filePath)}
                        className="rounded-lg border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border)',
                        }}
                        title={t('actionCopyPath')}
                      >
                        {copiedPath ? (
                          <Check className="h-3.5 w-3.5" style={{ color: 'var(--edit-add)' }} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.showcode?.revealInExplorer(focusedNode.filePath)}
                        className="rounded-lg border p-1.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border)',
                        }}
                        title={t('actionRevealFolder')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScope('focus');
                          setProjectGraphMode('visual');
                        }}
                        className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border)',
                        }}
                      >
                        <Network className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                        <span>{t('graphModeVisual')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div
                    className="rounded-xl border p-3.5 space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: '#38BDF8' }}>
                      <ArrowUpRight className="h-4 w-4" />
                      <span>
                        {t('graphImportsLabel')} ({focusedNode.imports.length})
                      </span>
                    </div>
                    {focusedNode.imports.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t('graphNoImports')}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {focusedNode.imports.map((impId) => {
                          const target = nodeMap.get(impId);
                          if (!target) return null;
                          return (
                            <div
                              key={impId}
                              dir="ltr"
                              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-app)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => setProjectGraphFocusFile(target.id)}
                                className="min-w-0 flex-1 truncate text-left font-mono hover:underline"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {labelsByPath[target.filePath] ?? target.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => void openFileFromDisk(target.filePath)}
                                className="rounded p-1 opacity-70 hover:opacity-100"
                                title={t('actionOpenCode')}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div
                    className="rounded-xl border p-3.5 space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: '#10B981' }}>
                      <ArrowDownLeft className="h-4 w-4" />
                      <span>
                        {t('graphUsedByLabel')} ({focusedNode.importedBy.length})
                      </span>
                    </div>
                    {focusedNode.importedBy.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t('graphNoUsedBy')}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {focusedNode.importedBy.map((byId) => {
                          const caller = nodeMap.get(byId);
                          if (!caller) return null;
                          return (
                            <div
                              key={byId}
                              dir="ltr"
                              className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-app)',
                                borderColor: 'var(--border)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => setProjectGraphFocusFile(caller.id)}
                                className="min-w-0 flex-1 truncate text-left font-mono hover:underline"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {labelsByPath[caller.filePath] ?? caller.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => void openFileFromDisk(caller.filePath)}
                                className="rounded p-1 opacity-70 hover:opacity-100"
                                title={t('actionOpenCode')}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {focusedNode.externalImports.length > 0 && (
                  <div
                    className="rounded-xl border p-3.5 space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div
                      className="flex items-center gap-1.5 text-xs font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Package className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                      <span>
                        {t('graphPackagesLabel')} ({focusedNode.externalImports.length})
                      </span>
                    </div>
                    <div dir="ltr" className="flex flex-wrap gap-1.5">
                      {focusedNode.externalImports.map((pkg) => (
                        <span
                          key={pkg}
                          className="rounded-md border px-2 py-0.5 font-mono text-[11px]"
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
        </div>
      )}
    </div>
  );
}
