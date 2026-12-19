import { relative } from 'node:path';
import type {
  CodeGuardCategory,
  CodeGuardIssue,
  CodeGuardSeverity,
  ProjectFileNode,
} from '../../shared/types/ipc.ts';
import type { CodeGuardRuleId } from '../../shared/types/settings.ts';
import { safeReadTextFile } from './fileSnapshotCache.ts';

function buildBatch2Issue(
  ruleId: CodeGuardRuleId,
  category: CodeGuardCategory,
  severity: CodeGuardSeverity,
  filePath: string,
  relativePath: string,
  line: number,
  titleEn: string,
  titleAr: string,
  detailEn: string,
  detailAr: string,
  extra?: { snippet?: string; metricValue?: number; metricLimit?: number }
): CodeGuardIssue {
  return {
    id: `${ruleId}:${relativePath}:${line}`,
    ruleId,
    category,
    severity,
    filePath,
    relativePath,
    line: Math.max(1, line),
    titleEn,
    titleAr,
    detailEn,
    detailAr,
    ...(extra?.snippet ? { snippet: extra.snippet.slice(0, 140) } : {}),
    ...(extra?.metricValue !== undefined ? { metricValue: extra.metricValue } : {}),
    ...(extra?.metricLimit !== undefined ? { metricLimit: extra.metricLimit } : {}),
  };
}

function findMatchingBraceLine(lines: string[], startLine: number, openCol: number): number {
  let depth = 0;
  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i]!;
    const from = i === startLine ? openCol : 0;
    for (let c = from; c < line.length; c += 1) {
      const ch = line[c]!;
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
  }
  return lines.length - 1;
}

function detectReactMissingCleanup(
  filePath: string,
  relativePath: string,
  codeOnlyLines: string[],
  rawLines: string[]
): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const effectRe = /\buse(?:Layout)?Effect\s*\(/;
  const regRe =
    /\b(addEventListener|setInterval|new\s+ResizeObserver|new\s+IntersectionObserver|new\s+MutationObserver)\s*\(/;
  const cleanupCallRe = /\b(?:removeEventListener|clearInterval)\s*\(|\.disconnect\s*\(/;
  const returnCleanupRe =
    /\breturn\s*(?:\(\s*\)\s*=>|function\b|[A-Za-z_$][\w$]*\s*=>|[A-Za-z_$][\w$]*\s*;)/;

  for (let i = 0; i < codeOnlyLines.length && issues.length < 6; i += 1) {
    if (!effectRe.test(codeOnlyLines[i]!)) continue;
    // Locate opening `{` of the effect callback within the next 2 lines
    let braceLine = -1;
    let braceCol = -1;
    for (let j = i; j < Math.min(codeOnlyLines.length, i + 3); j += 1) {
      const col = codeOnlyLines[j]!.indexOf('{');
      if (col >= 0) {
        braceLine = j;
        braceCol = col;
        break;
      }
    }
    if (braceLine < 0) continue;
    const endLine = findMatchingBraceLine(codeOnlyLines, braceLine, braceCol);
    const bodyCode = codeOnlyLines.slice(braceLine, endLine + 1).join('\n');
    const bodyRaw = rawLines.slice(braceLine, endLine + 1).join('\n');

    if (returnCleanupRe.test(bodyCode) || cleanupCallRe.test(bodyCode)) {
      i = endLine;
      continue;
    }

    for (let k = braceLine; k <= endLine && issues.length < 6; k += 1) {
      const m = codeOnlyLines[k]!.match(regRe);
      if (!m) continue;
      if (m[1] === 'addEventListener' && /\bonce\s*:\s*true\b/.test(bodyRaw)) continue;
      const resource = m[1]!.replace(/\s+/g, ' ');
      issues.push(
        buildBatch2Issue(
          'missing-cleanup',
          'reliability',
          'warning',
          filePath,
          relativePath,
          k + 1,
          `Missing cleanup for "${resource}" inside useEffect`,
          `غياب تنظيف الموارد (cleanup) لـ "${resource}" داخل useEffect`,
          `Registering "${resource}" without returning a cleanup function can leak listeners, timers, or observers.`,
          `تسجيل "${resource}" بدون دالة تنظيف (return () => ...) يسبب تسريب ذاكرة ومستمعين عند إغلاق المكوّن.`,
          { snippet: rawLines[k]?.trim() }
        )
      );
      break;
    }
    i = endLine;
  }
  return issues;
}

function detectDartMissingCleanup(
  filePath: string,
  relativePath: string,
  codeOnlyLines: string[],
  rawLines: string[]
): CodeGuardIssue[] {
  const issues: CodeGuardIssue[] = [];
  const stateRe = /\bclass\s+\w+\s+extends\s+State\s*</;
  const fieldRe =
    /\b(?:TextEditingController|AnimationController|ScrollController|PageController|TabController|FocusNode|StreamSubscription)(?:<[^>]*>)?\??\s+(_?[a-zA-Z]\w*)\s*[=;]/;

  for (let i = 0; i < codeOnlyLines.length && issues.length < 6; i += 1) {
    if (!stateRe.test(codeOnlyLines[i]!)) continue;
    const braceCol = codeOnlyLines[i]!.indexOf('{');
    if (braceCol < 0) continue;
    const endLine = findMatchingBraceLine(codeOnlyLines, i, braceCol);
    const body = codeOnlyLines.slice(i, endLine + 1).join('\n');

    for (let k = i + 1; k < endLine && issues.length < 6; k += 1) {
      const m = codeOnlyLines[k]!.match(fieldRe);
      if (!m) continue;
      const varName = m[1]!;
      const cleaned = new RegExp(`\\b${varName}\\??\\.(?:dispose|cancel)\\s*\\(`).test(body);
      if (cleaned) continue;
      issues.push(
        buildBatch2Issue(
          'missing-cleanup',
          'reliability',
          'warning',
          filePath,
          relativePath,
          k + 1,
          `Disposable field "${varName}" is never disposed/cancelled`,
          `العنصر "${varName}" يحتاج إلى dispose()/cancel() لمنع تسريب الذاكرة`,
          `Controller or subscription "${varName}" in this State class has no matching .dispose() or .cancel() call.`,
          `المتحكم أو الاشتراك "${varName}" داخل كلاس State لا يتم تحريره عبر dispose() أو cancel().`,
          { snippet: rawLines[k]?.trim() }
        )
      );
    }
    i = endLine;
  }
  return issues;
}

export function detectMissingCleanup(
  filePath: string,
  relativePath: string,
  codeOnlyLines: string[],
  rawLines: string[],
  lang: string
): CodeGuardIssue[] {
  if (lang === 'typescript' || lang === 'javascript') {
    return detectReactMissingCleanup(filePath, relativePath, codeOnlyLines, rawLines);
  }
  if (lang === 'dart') {
    return detectDartMissingCleanup(filePath, relativePath, codeOnlyLines, rawLines);
  }
  return [];
}

const SQL_CLAUSE_RE =
  /\b(?:SELECT\b.{1,100}\bFROM|INSERT\s+INTO|UPDATE\b.{1,60}\bSET|DELETE\s+FROM)\b/i;
const SQL_LANGS = new Set(['typescript', 'javascript', 'python', 'dart', 'java', 'kotlin', 'php', 'go']);

export function detectSqlInjectionConcat(
  filePath: string,
  relativePath: string,
  rawLines: string[],
  codeOnlyLines: string[],
  lang: string
): CodeGuardIssue[] {
  if (!SQL_LANGS.has(lang)) return [];
  const issues: CodeGuardIssue[] = [];

  for (let i = 0; i < rawLines.length && issues.length < 6; i += 1) {
    const raw = rawLines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
      continue;
    }
    if (!SQL_CLAUSE_RE.test(raw)) continue;

    // Ignore safe code-only lines that have no string literal SQL pattern
    const hasQuote = raw.includes('"') || raw.includes("'") || raw.includes('`');
    if (!hasQuote) continue;
    const codeLine = codeOnlyLines[i] ?? '';
    if (codeLine.trim().length === 0) continue;

    let risky = false;
    if (lang === 'typescript' || lang === 'javascript') {
      // Untaggged template literal with ${...} (skip tagged templates like sql`...` or Prisma.sql`...`)
      const tplMatch = raw.match(/([A-Za-z0-9_$.]*)`[^`]*\$\{/);
      if (tplMatch && !tplMatch[1]) {
        risky = true;
      } else if (
        /['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^'"]*['"]\s*\+/i.test(raw) ||
        /\+\s*['"][^'"]*\b(?:WHERE|VALUES|SET|FROM)\b/i.test(raw)
      ) {
        risky = true;
      }
    } else if (lang === 'python') {
      if (/\bf['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^'"]*\{[^}]+\}/i.test(raw)) {
        risky = true;
      } else if (/['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^'"]*['"]\s*(?:\+|%)/i.test(raw)) {
        risky = true;
      }
    } else if (lang === 'dart') {
      if (
        /\b(?:rawQuery|rawInsert|rawUpdate|rawDelete|execute)\s*\(/.test(raw) &&
        /['"][^'"]*\$(?:\{[^}]+\}|[A-Za-z_]\w*)/.test(raw)
      ) {
        risky = true;
      }
    } else if (/['"][^'"]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^'"]*['"]\s*\+/i.test(raw)) {
      risky = true;
    }

    if (risky) {
      issues.push(
        buildBatch2Issue(
          'sql-injection-concat',
          'security',
          'error',
          filePath,
          relativePath,
          i + 1,
          'Potential SQL injection via string concatenation/interpolation',
          'خطر حقن SQL عبر دمج النصوص مباشرة في الاستعلام',
          'Use parameterized queries (placeholders like ? or $1) instead of interpolating variables directly into SQL.',
          'استخدم الاستعلامات المُعَلَّمة (parameterized queries مثل ? أو $1) بدلاً من دمج المتغيرات داخل نص SQL.',
          { snippet: trimmed }
        )
      );
    }
  }
  return issues;
}

const SANITIZER_RE = /\b(?:DOMPurify|sanitize|escapeHtml|purify|xss|cleanHtml)\b/i;

export function detectUnsafeHtmlInjection(
  filePath: string,
  relativePath: string,
  rawLines: string[],
  codeOnlyLines: string[],
  lang: string
): CodeGuardIssue[] {
  if (lang !== 'typescript' && lang !== 'javascript') return [];
  const issues: CodeGuardIssue[] = [];

  for (let i = 0; i < rawLines.length && issues.length < 6; i += 1) {
    const raw = rawLines[i] ?? '';
    const codeLine = codeOnlyLines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed || codeLine.trim().length === 0) continue;

    let label = '';
    const reactMatch = raw.match(/dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*([^}]+)\}\}/);
    if (reactMatch) {
      const expr = reactMatch[1]!.trim();
      const isStatic = /^['"][^'"]*['"]$/.test(expr) || (/^`[^`]*`$/.test(expr) && !expr.includes('${'));
      if (!isStatic && !SANITIZER_RE.test(expr)) {
        label = 'dangerouslySetInnerHTML';
      }
    }

    if (!label) {
      const domMatch = raw.match(/\.(innerHTML|outerHTML)\s*=\s*(.+)$/);
      if (domMatch) {
        const rhs = domMatch[2]!.trim().replace(/;$/, '').trim();
        const isStatic = /^['"][^'"]*['"]$/.test(rhs) || (/^`[^`]*`$/.test(rhs) && !rhs.includes('${'));
        if (!isStatic && !SANITIZER_RE.test(rhs)) {
          label = `.${domMatch[1]}`;
        }
      }
    }

    if (!label && /\bdocument\.write\s*\(/.test(codeLine) && !SANITIZER_RE.test(raw)) {
      label = 'document.write()';
    }

    if (label) {
      issues.push(
        buildBatch2Issue(
          'unsafe-html-injection',
          'security',
          'error',
          filePath,
          relativePath,
          i + 1,
          `Unsanitized HTML injection via ${label}`,
          `حقن HTML غير معقّم عبر ${label} (خطر XSS)`,
          `Dynamic content passed to ${label} should be sanitized (e.g., DOMPurify.sanitize) or rendered as plain text.`,
          `تمرير نص ديناميكي إلى ${label} قد يسبب ثغرة XSS؛ عقّمه عبر DOMPurify.sanitize أو اعرضه كنص عادي.`,
          { snippet: trimmed }
        )
      );
    }
  }
  return issues;
}

interface NormalizedLineEntry {
  lineNum: number;
  text: string;
}

const SKIP_DUP_LINE_RE =
  /^(?:\/\/|\/\*|\*|#|\s*$|[\s{}()[\],;]+$|(?:import|export|package|using)\b)/;

function normalizeFileForDuplicates(rawText: string): NormalizedLineEntry[] {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const out: NormalizedLineEntry[] = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i]!.trim();
    if (!trimmed || SKIP_DUP_LINE_RE.test(trimmed)) continue;
    const collapsed = trimmed.replace(/\s+/g, ' ');
    if (collapsed.length < 3) continue;
    out.push({ lineNum: i + 1, text: collapsed });
  }
  return out;
}

export function detectDuplicateCodeBlocks(
  root: string,
  nodes: ProjectFileNode[],
  contentMap: Map<string, string> | undefined,
  minLines = 25
): CodeGuardIssue[] {
  const windowSize = Math.max(10, Math.min(200, Math.round(minLines)));
  const seenWindows = new Map<string, { filePath: string; rel: string; line: number; normIdx: number }>();
  const issues: CodeGuardIssue[] = [];
  const emittedPairs = new Set<string>();
  const coveredStarts = new Set<string>();

  for (const node of nodes) {
    if (issues.length >= 15) break;
    const raw = contentMap?.get(node.filePath) ?? safeReadTextFile(node.filePath);
    if (!raw) continue;
    const rel = relative(root, node.filePath).replace(/\\/g, '/');
    const normLines = normalizeFileForDuplicates(raw);
    if (normLines.length < windowSize) continue;

    for (let i = 0; i <= normLines.length - windowSize && issues.length < 15; i += 1) {
      const slice = normLines.slice(i, i + windowSize);
      const distinct = new Set<string>();
      for (const s of slice) distinct.add(s.text);
      if (distinct.size < Math.min(8, Math.ceil(windowSize * 0.4))) continue;

      const key = slice.map((s) => s.text).join('\n');
      const prev = seenWindows.get(key);
      if (!prev) {
        seenWindows.set(key, {
          filePath: node.filePath,
          rel,
          line: slice[0]!.lineNum,
          normIdx: i,
        });
        continue;
      }

      // Skip overlapping matches inside the same file
      if (prev.filePath === node.filePath && Math.abs(i - prev.normIdx) < windowSize) {
        continue;
      }
      // Collapse contiguous sliding-window hits into one issue per duplicated block
      const prevKey = `${rel}|${i - 1}`;
      if (coveredStarts.has(prevKey)) {
        coveredStarts.add(`${rel}|${i}`);
        continue;
      }
      coveredStarts.add(`${rel}|${i}`);

      const pairKey = `${prev.rel}|${rel}|${Math.floor(prev.line / 10)}`;
      if (emittedPairs.has(pairKey)) continue;
      emittedPairs.add(pairKey);

      const locationLabel =
        prev.rel === rel ? `line ${prev.line}` : `${prev.rel}:${prev.line}`;
      issues.push(
        buildBatch2Issue(
          'duplicate-code-block',
          'architecture',
          'warning',
          node.filePath,
          rel,
          slice[0]!.lineNum,
          `Duplicate code block (${windowSize}+ lines matching ${locationLabel})`,
          `تكرار كتلة كود (${windowSize}+ سطر مطابقة لـ ${locationLabel})`,
          `Large copied blocks hurt maintainability and bundle/perf bloat; extract the shared logic into a helper.`,
          `تكرار كتل الكود الطويلة يضعف الصيانة والأداء؛ استخرج المنطق المشترك في دالة واحدة وأعد استخدامها.`,
          {
            metricValue: windowSize,
            metricLimit: windowSize,
            snippet: slice[0]!.text,
          }
        )
      );
    }
  }

  return issues;
}
