import type { ProjectAnalysis } from '../../../shared/types/ipc';

export interface OrbitalSlot {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export interface FileRelationLink {
  path: string;
  name: string;
  direction: 'active' | 'imports' | 'imported-by' | 'touched';
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function normPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

/**
 * Returns max INNER-ring orbital tiles based on actual stage width so tiles never stack/overlap:
 *   >= 1060px -> 18 tiles (17 live code + Terminal)
 *   >=  880px -> 12 tiles (11 live code + Terminal)
 *   >=  680px ->  8 tiles (7 live code + Terminal)
 *   <   680px ->  6 tiles (5 live code + Terminal)
 */
export function getMaxOrbitalTiles(containerWidth: number): number {
  const w = Number.isFinite(containerWidth) ? containerWidth : 1120;
  if (w >= 1060) return 18;
  if (w >= 880) return 12;
  if (w >= 680) return 8;
  return 6;
}

/**
 * Resolves the INNER-ring tile capacity from the user's top Grid Layout column setting:
 *   - 'auto' or 3 -> 8 tiles  ([3, 2, 3]: 3 top, 1 left + core + 1 right, 3 bottom)
 *   - 2           -> 6 tiles  ([2, 2, 2]: 2 top, 1 left + core + 1 right, 2 bottom)
 *   - 4           -> 10 tiles ([4, 2, 4]: 4 top, 1 left + core + 1 right, 4 bottom)
 * Clamps safely only on very narrow panes so tiles never collapse below readable widths.
 */
export function getOrbitalInnerCap(
  containerWidth: number,
  columns?: 'auto' | 2 | 3 | 4
): number {
  const w = Number.isFinite(containerWidth) ? containerWidth : 1120;
  if (columns === 2) return 6;
  if (columns === 4) {
    return w >= 560 ? 10 : 8;
  }
  // 'auto' or 3 -> default spacious [3, 2, 3] inner ring
  return w >= 420 ? 8 : 6;
}

/**
 * Computes elliptical perimeter radii used by the SVG orbital track behind floating code.
 */
export function computeOrbitalEllipseRadii(
  containerWidth: number,
  containerHeight: number
): { rx: number; ry: number } {
  const W = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1120;
  const H = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 640;
  return {
    rx: Math.max(120, Math.round(W * 0.43)),
    ry: Math.max(90, Math.round(H * 0.40)),
  };
}

/**
 * Places the Terminal tile dynamically around the orbital ring (hugging the active file when
 * running commands, otherwise balancing across the perimeter) alongside live code files.
 */
export function arrangeOrbitalItems<
  T extends { id: string; kind: 'code' | 'terminal' | 'graph' }
>(
  codeItems: T[],
  activeTabId: string | null,
  isTerminalActive: boolean,
  terminalItem: T,
  maxTiles: number,
  innerRingLimit?: number
): T[] {
  const cap = Math.max(1, Math.min(49, Math.floor(maxTiles)));
  const ordered: T[] = codeItems.slice(0, Math.max(0, cap - 1));
  const innerMax =
    typeof innerRingLimit === 'number' && innerRingLimit > 0
      ? Math.min(ordered.length, Math.max(1, innerRingLimit - 1))
      : ordered.length;
  const activeIdx = activeTabId ? ordered.findIndex((item) => item.id === activeTabId) : -1;

  if (isTerminalActive && activeIdx >= 0 && activeIdx < innerMax) {
    ordered.splice(Math.min(innerMax, activeIdx + 1), 0, terminalItem);
  } else if (innerMax > 0) {
    const insertIdx = Math.min(innerMax, Math.max(0, Math.floor(innerMax * 0.5)));
    ordered.splice(insertIdx, 0, terminalItem);
  } else {
    ordered.push(terminalItem);
  }

  return ordered.slice(0, cap);
}

/**
 * Computes tight, non-overlapping orbital positions around an open central sanctuary hosting
 * the Mother Robot Core + radiating Project Relations tree wings. Supports 1..18 live panes:
 *   18 -> 4 top + 5 left [2 stacked | 1 tall middle | 2 stacked] + 5 right + 4 bottom
 *   17 -> 4 top + 5 left + 5 right + 3 bottom
 *   16 -> [4, 4, 4, 4] (4 top + 2+2 upper flanks + 2+2 lower flanks + 4 bottom)
 *   14 -> 4 top + 3 tall left + 3 tall right + 4 bottom
 *   12 -> [4, 4, 4] (4 top + 2 left + 2 right + 4 bottom — prevents wide flank slabs!)
 */
/**
 * Shared width for the central Orbital sanctuary (Mother Robot + Current-Step Pill +
 * Relations Wings) so layout slots and floating center overlays never collide at any width.
 */
export function computeOrbitalCoreGap(containerWidth: number): number {
  const W = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1280;
  if (W >= 1060) {
    // Reserve 3 slender flank columns (min 116px + 2*10px gaps) on each side plus 14px outer pads
    return Math.min(410, Math.max(296, Math.min(Math.round(W * 0.295), W - 764)));
  }
  return Math.min(360, Math.max(264, Math.round(W * 0.29)));
}

export function computeOrbitalPositions(
  count: number,
  containerWidth: number,
  containerHeight: number
): OrbitalSlot[] {
  const safeCount = Math.min(18, Math.max(0, Math.floor(count)));
  if (safeCount === 0) return [];

  const W = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1120;
  const H = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 640;
  const isRoomy = safeCount <= 10;
  const padX = isRoomy ? 14 : 8;
  const padY = isRoomy ? 12 : 8;
  const gapX = isRoomy ? 14 : 6;
  const gapY = isRoomy ? 12 : 4;
  const midX = W / 2;
  const midY = H / 2;
  // Wide circular/elliptical sanctuary in the center for Mother Robot + Relations Tree wings
  const coreGap = computeOrbitalCoreGap(W);

  const makeSlot = (index: number, x: number, y: number, w: number, h: number): OrbitalSlot => {
    const rw = Math.max(116, Math.round(w));
    const rh = Math.max(96, Math.round(h));
    const rx = Math.round(Math.max(padX, Math.min(W - rw - padX, x)));
    const ry = Math.round(Math.max(padY, Math.min(H - rh - padY, y)));
    return {
      index,
      x: rx,
      y: ry,
      w: rw,
      h: rh,
      cx: Math.round(rx + rw / 2),
      cy: Math.round(ry + rh / 2),
    };
  };

  if (safeCount === 1) {
    const w = Math.min(440, (W - coreGap) / 2 - padX);
    const h = Math.min(380, H - padY * 2 - 24);
    return [makeSlot(0, W - w - padX, midY - h / 2, w, h)];
  }

  if (safeCount === 2) {
    const w = Math.min(440, (W - coreGap - padX * 2) / 2);
    const h = Math.min(380, H - padY * 2 - 36);
    return [
      makeSlot(0, padX, midY - h / 2, w, h),
      makeSlot(1, W - w - padX, midY - h / 2, w, h),
    ];
  }

  // Dedicated 3-column slender flanks: places a tall vertical file RIGHT BETWEEN the two flank columns!
  if (safeCount === 14 || safeCount === 17 || safeCount === 18) {
    const topCount = 4;
    const botCount = safeCount === 17 ? 3 : 4;
    const usableH = H - padY * 2 - gapY * 3;
    const rowH = usableH / 4;
    const midTop = padY + rowH + gapY;
    const midBot = midTop + rowH + gapY;
    const midFullH = rowH * 2 + gapY;
    const botY = H - padY - rowH;
    const archMax = rowH >= 150 ? Math.round(Math.min(18, (rowH - 120) * 0.4)) : 0;
    const archOffset = (i: number, n: number) => {
      if (n < 3 || archMax <= 0) return 0;
      const u = (i - (n - 1) / 2) / ((n - 1) / 2);
      return Math.round(archMax * u * u);
    };

    const bandW = (W - padX * 2 - coreGap) / 2;
    const colW = (bandW - gapX * 2) / 3;
    const out: OrbitalSlot[] = [];

    // 1) Top curved arc (left -> right)
    const topW = (W - padX * 2 - gapX * (topCount - 1)) / topCount;
    for (let i = 0; i < topCount; i += 1) {
      const off = archOffset(i, topCount);
      out.push(makeSlot(out.length, padX + i * (topW + gapX), padY + off, topW, rowH - off));
    }

    // 2) Right 3-column flank (14: 3 tall slender cols | 17-18: 2 stacked + 1 tall middle + 2 stacked)
    const r0 = midX + coreGap / 2;
    const r1 = r0 + colW + gapX;
    const r2 = r1 + colW + gapX;
    if (safeCount === 14) {
      out.push(makeSlot(out.length, r2, midTop, colW, midFullH));
      out.push(makeSlot(out.length, r1, midTop, colW, midFullH));
      out.push(makeSlot(out.length, r0, midTop, colW, midFullH));
    } else {
      out.push(makeSlot(out.length, r2, midTop, colW, rowH));
      out.push(makeSlot(out.length, r2, midBot, colW, rowH));
      out.push(makeSlot(out.length, r1, midTop, colW, midFullH));
      out.push(makeSlot(out.length, r0, midBot, colW, rowH));
      out.push(makeSlot(out.length, r0, midTop, colW, rowH));
    }

    // 3) Bottom curved arc (clockwise: right -> left)
    const botW = (W - padX * 2 - gapX * (botCount - 1)) / botCount;
    for (let i = botCount - 1; i >= 0; i -= 1) {
      const off = archOffset(i, botCount);
      out.push(makeSlot(out.length, padX + i * (botW + gapX), botY, botW, rowH - off));
    }

    // 4) Left 3-column flank (mirror image of right!)
    const l0 = padX;
    const l1 = l0 + colW + gapX;
    const l2 = l1 + colW + gapX;
    if (safeCount === 14) {
      out.push(makeSlot(out.length, l0, midTop, colW, midFullH));
      out.push(makeSlot(out.length, l1, midTop, colW, midFullH));
      out.push(makeSlot(out.length, l2, midTop, colW, midFullH));
    } else {
      out.push(makeSlot(out.length, l2, midBot, colW, rowH));
      out.push(makeSlot(out.length, l2, midTop, colW, rowH));
      out.push(makeSlot(out.length, l1, midTop, colW, midFullH));
      out.push(makeSlot(out.length, l0, midTop, colW, rowH));
      out.push(makeSlot(out.length, l0, midBot, colW, rowH));
    }

    return out;
  }

  // Row distribution for remaining counts (3..16), keeping flanks narrow at 12 ([4,4,4])!
  const rows: number[] =
    safeCount === 3
      ? [2, 0, 1]
      : safeCount === 4
        ? [2, 0, 2]
        : safeCount === 5
          ? [2, 2, 1]
          : safeCount === 6
            ? [2, 2, 2]
            : safeCount === 7
              ? [3, 2, 2]
              : safeCount === 8
                ? [3, 2, 3]
                : safeCount === 9
                  ? [4, 2, 3]
                  : safeCount === 10
                    ? [4, 2, 4]
                    : safeCount === 11
                      ? [4, 4, 3]
                      : safeCount === 12
                        ? [4, 4, 4]
                        : safeCount === 13
                          ? [4, 2, 4, 3]
                          : safeCount === 15
                            ? [4, 4, 4, 3]
                            : [4, 4, 4, 4];

  const isFourRows = rows.length === 4;
  const midRows = isFourRows ? [rows[1]!, rows[2]!] : [rows[1]!];
  const topCount = rows[0]!;
  const botCount = rows[rows.length - 1]!;
  const hasMid = midRows.some((c) => c > 0);
  const rowCount = hasMid ? rows.length : 2;
  const usableH = H - padY * 2 - (hasMid ? gapY * (rowCount - 1) : Math.max(110, Math.round(H * 0.24)));
  const rowH = usableH / rowCount;
  const archMax = rowH >= 150 ? Math.round(Math.min(18, (rowH - 120) * 0.4)) : 0;

  const archOffset = (i: number, n: number) => {
    if (n < 3 || archMax <= 0) return 0;
    const u = (i - (n - 1) / 2) / ((n - 1) / 2);
    return Math.round(archMax * u * u);
  };

  const out: OrbitalSlot[] = [];

  // Helper to place left or right flank slots cleanly outside the center sanctuary
  const placeFlank = (side: 'left' | 'right', sideCount: number, yTop: number) => {
    if (sideCount <= 0) return;
    const bandW = (W - padX * 2 - coreGap) / 2;
    const w = (bandW - gapX * (sideCount - 1)) / sideCount;
    if (side === 'right') {
      // Clockwise outer -> inner on right side
      for (let i = sideCount - 1; i >= 0; i -= 1) {
        out.push(makeSlot(out.length, midX + coreGap / 2 + i * (w + gapX), yTop, w, rowH));
      }
    } else {
      // Clockwise inner -> outer on left side
      for (let i = sideCount - 1; i >= 0; i -= 1) {
        out.push(makeSlot(out.length, padX + i * (w + gapX), yTop, w, rowH));
      }
    }
  };

  // 1) Top curved arc (left -> right)
  if (topCount > 0) {
    const topW = (W - padX * 2 - gapX * (topCount - 1)) / topCount;
    for (let i = 0; i < topCount; i += 1) {
      const off = archOffset(i, topCount);
      out.push(makeSlot(out.length, padX + i * (topW + gapX), padY + off, topW, rowH - off));
    }
  }

  // 2) Right flanks (clockwise top -> bottom)
  if (hasMid) {
    for (let r = 0; r < midRows.length; r += 1) {
      const sidePerEdge = Math.floor(midRows[r]! / 2);
      const yTop = padY + (r + 1) * (rowH + gapY);
      placeFlank('right', sidePerEdge, yTop);
    }
  }

  // 3) Bottom curved arc (clockwise: right -> left)
  const botY = H - padY - rowH;
  if (botCount > 0) {
    const botW = (W - padX * 2 - gapX * (botCount - 1)) / botCount;
    for (let i = botCount - 1; i >= 0; i -= 1) {
      const off = archOffset(i, botCount);
      out.push(makeSlot(out.length, padX + i * (botW + gapX), botY, botW, rowH - off));
    }
  }

  // 4) Left flanks (clockwise bottom -> top)
  if (hasMid) {
    for (let r = midRows.length - 1; r >= 0; r -= 1) {
      const sidePerEdge = Math.floor(midRows[r]! / 2);
      const yTop = padY + (r + 1) * (rowH + gapY);
      placeFlank('left', sidePerEdge, yTop);
    }
  }

  return out;
}

export interface ExpandedOrbitalWorld {
  slots: OrbitalSlot[];
  innerCount: number;
  worldW: number;
  worldH: number;
  cx: number;
  cy: number;
  fitScale: number;
}

/**
 * Multi-ring non-overlapping orbital layout for optional Zoom & Pan mode (supports up to 49 tiles).
 * Inner ring strictly respects actual stage width via getMaxOrbitalTiles(W) so files NEVER stack
 * on top of each other even in narrow split panes; older files drift into outer rings around it!
 */
export function computeExpandedOrbitalPositions(
  count: number,
  containerWidth: number,
  containerHeight: number,
  preferredInnerCap?: number
): ExpandedOrbitalWorld {
  const safeCount = Math.min(49, Math.max(0, Math.floor(count)));
  const W = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1280;
  const H = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 720;
  const innerCap =
    typeof preferredInnerCap === 'number' && Number.isFinite(preferredInnerCap)
      ? Math.max(2, Math.min(18, Math.floor(preferredInnerCap)))
      : getMaxOrbitalTiles(W);

  if (safeCount <= innerCap) {
    return {
      slots: computeOrbitalPositions(safeCount, W, H),
      innerCount: safeCount,
      worldW: W,
      worldH: H,
      cx: Math.round(W / 2),
      cy: Math.round(H / 2),
      fitScale: 1,
    };
  }

  const inner = computeOrbitalPositions(innerCap, W, H);
  const all: OrbitalSlot[] = inner.map((s) => ({ ...s }));
  let remaining = safeCount - inner.length;

  let minX = 0;
  let maxX = W;
  let minY = 0;
  let maxY = H;
  const tileW = Math.min(248, Math.max(176, Math.round(W * 0.24)));
  const tileH = Math.min(168, Math.max(132, Math.round(H * 0.23)));
  const gap = innerCap <= 10 ? 18 : 14;

  while (remaining > 0) {
    const outerLeft = minX - gap - tileW;
    const outerRight = maxX + gap;
    const outerTop = minY - gap - tileH;
    const outerBottom = maxY + gap;
    const spanW = outerRight + tileW - outerLeft;
    const innerH = maxY - minY;

    const topCols = Math.max(2, Math.floor((spanW + gap) / (tileW + gap)));
    const sideRows = Math.max(1, Math.floor((innerH + gap) / (tileH + gap)));

    const stepX = topCols > 1 ? (spanW - tileW) / (topCols - 1) : 0;
    const stepY = sideRows > 1 ? (innerH - tileH) / (sideRows - 1) : 0;

    const ringCandidates: Array<{ x: number; y: number }> = [];
    // Top row left -> right
    for (let i = 0; i < topCols; i += 1) {
      ringCandidates.push({ x: Math.round(outerLeft + i * stepX), y: Math.round(outerTop) });
    }
    // Right column top -> bottom
    for (let i = 0; i < sideRows; i += 1) {
      const y = sideRows === 1 ? Math.round(minY + (innerH - tileH) / 2) : Math.round(minY + i * stepY);
      ringCandidates.push({ x: Math.round(outerRight), y });
    }
    // Bottom row right -> left
    for (let i = topCols - 1; i >= 0; i -= 1) {
      ringCandidates.push({ x: Math.round(outerLeft + i * stepX), y: Math.round(outerBottom) });
    }
    // Left column bottom -> top
    for (let i = sideRows - 1; i >= 0; i -= 1) {
      const y = sideRows === 1 ? Math.round(minY + (innerH - tileH) / 2) : Math.round(minY + i * stepY);
      ringCandidates.push({ x: Math.round(outerLeft), y });
    }

    const take = Math.min(remaining, ringCandidates.length);
    for (let i = 0; i < take; i += 1) {
      const c = ringCandidates[i]!;
      all.push({
        index: all.length,
        x: c.x,
        y: c.y,
        w: tileW,
        h: tileH,
        cx: Math.round(c.x + tileW / 2),
        cy: Math.round(c.y + tileH / 2),
      });
    }
    remaining -= take;

    minX = outerLeft;
    maxX = outerRight + tileW;
    minY = outerTop;
    maxY = outerBottom + tileH;
  }

  // Normalize world origin to (0, 0) with clean outer margin
  const pad = 16;
  const shiftX = pad - minX;
  const shiftY = pad - minY;
  const worldW = Math.round(maxX - minX + pad * 2);
  const worldH = Math.round(maxY - minY + pad * 2);
  const normalized = all.map((s, idx) => ({
    index: idx,
    x: Math.round(s.x + shiftX),
    y: Math.round(s.y + shiftY),
    w: s.w,
    h: s.h,
    cx: Math.round(s.cx + shiftX),
    cy: Math.round(s.cy + shiftY),
  }));

  const fitScale = Math.max(0.24, Math.min(1, (W - 20) / worldW, (H - 20) / worldH));
  return {
    slots: normalized,
    innerCount: inner.length,
    worldW,
    worldH,
    cx: Math.round(W / 2 + shiftX),
    cy: Math.round(H / 2 + shiftY),
    fitScale,
  };
}

export function buildActiveFileRelations(
  analysis: ProjectAnalysis | null,
  activeFilePath: string | null,
  touchedFiles: string[],
  maxItems = 8
): FileRelationLink[] {
  const results: FileRelationLink[] = [];
  const seen = new Set<string>();

  const push = (fp: string, direction: FileRelationLink['direction']) => {
    const key = normPath(fp);
    if (!fp || seen.has(key)) return;
    seen.add(key);
    results.push({ path: fp, name: baseName(fp), direction });
  };

  if (activeFilePath) {
    push(activeFilePath, 'active');
  }

  if (analysis && activeFilePath) {
    const activeNorm = normPath(activeFilePath);
    const nodeById = new Map(analysis.nodes.map((n) => [n.id, n]));
    const activeNode = analysis.nodes.find((n) => normPath(n.filePath) === activeNorm);

    if (activeNode) {
      for (const edge of analysis.edges) {
        if (results.length >= maxItems) break;
        if (edge.from === activeNode.id) {
          const target = nodeById.get(edge.to);
          if (target) push(target.filePath, 'imports');
        } else if (edge.to === activeNode.id) {
          const source = nodeById.get(edge.from);
          if (source) push(source.filePath, 'imported-by');
        }
      }
    }
  }

  for (let i = touchedFiles.length - 1; i >= 0 && results.length < maxItems; i -= 1) {
    push(touchedFiles[i]!, 'touched');
  }

  return results;
}
