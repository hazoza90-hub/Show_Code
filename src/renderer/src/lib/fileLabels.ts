/**
 * Normalizes a Windows/POSIX file path into lowercase forward-slash form for matching
 * against Git `--numstat` entries and dependency graph nodes.
 */
export function normalizePathForMatch(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
}

/**
 * Given a list of file paths, returns a map of original path -> compact label.
 * Unique basenames keep just `page.tsx`; colliding basenames automatically prepend
 * parent directory segments (`daily/page.tsx`, `stats/page.tsx`, `task/[id]/page.tsx`)
 * until every label is distinct.
 */
export function buildDisambiguatedLabels(
  filePaths: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  if (filePaths.length === 0) return result;

  const segmentsByPath = new Map<string, string[]>();
  const groups = new Map<string, string[]>();

  for (const fp of filePaths) {
    const segs = fp.split(/[/\\]/).filter(Boolean);
    segmentsByPath.set(fp, segs);
    const base = (segs[segs.length - 1] ?? fp).toLowerCase();
    const list = groups.get(base);
    if (list) {
      if (!list.includes(fp)) list.push(fp);
    } else {
      groups.set(base, [fp]);
    }
  }

  for (const paths of groups.values()) {
    if (paths.length === 1) {
      const only = paths[0];
      const segs = segmentsByPath.get(only) ?? [];
      result[only] = segs[segs.length - 1] ?? only;
      continue;
    }

    let depth = 2;
    const maxDepth = Math.max(
      ...paths.map((p) => (segmentsByPath.get(p) ?? []).length)
    );

    while (depth <= maxDepth) {
      const candidateByPath = new Map<string, string>();
      const seen = new Set<string>();
      let hasCollision = false;

      for (const p of paths) {
        const segs = segmentsByPath.get(p) ?? [];
        const label = segs.slice(-depth).join('/');
        const key = label.toLowerCase();
        if (seen.has(key)) {
          hasCollision = true;
        }
        seen.add(key);
        candidateByPath.set(p, label);
      }

      if (!hasCollision || depth === maxDepth) {
        for (const [p, label] of candidateByPath.entries()) {
          result[p] = label;
        }
        break;
      }

      depth += 1;
    }
  }

  return result;
}
