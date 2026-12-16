export type SyntaxTokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'keyword'
  | 'number'
  | 'type'
  | 'punctuation';

export interface SyntaxToken {
  text: string;
  kind: SyntaxTokenKind;
}

const KEYWORDS = new Set([
  'import',
  'from',
  'export',
  'default',
  'const',
  'let',
  'var',
  'function',
  'async',
  'await',
  'return',
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'break',
  'continue',
  'class',
  'interface',
  'type',
  'enum',
  'extends',
  'implements',
  'private',
  'public',
  'protected',
  'readonly',
  'new',
  'try',
  'catch',
  'finally',
  'throw',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'elif',
  'None',
  'True',
  'False',
  'fn',
  'pub',
  'struct',
  'impl',
]);

const TOKEN_REGEX =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Z][A-Za-z0-9_]*\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[{}()[\].,:;+-/*=<>!&|?]+|\s+)/g;

const MAX_TOKEN_CACHE = 4000;
const tokenCache = new Map<string, SyntaxToken[]>();

/**
 * Lightweight zero-dependency line tokenizer for 60fps multi-pane terminal rendering.
 * Uses a bounded LRU cache so unchanged lines resolve in O(1).
 * Guaranteed lossless: `tokenizeLine(line).map(t => t.text).join('') === line`.
 */
export function tokenizeLine(line: string): SyntaxToken[] {
  if (!line) return [];
  const cached = tokenCache.get(line);
  if (cached) {
    // Refresh LRU order
    tokenCache.delete(line);
    tokenCache.set(line, cached);
    return cached;
  }

  const tokens: SyntaxToken[] = [];
  let lastIndex = 0;

  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), kind: 'plain' });
    }
    const text = match[0];
    let kind: SyntaxTokenKind = 'plain';

    if (text.startsWith('//') || text.startsWith('#')) {
      kind = 'comment';
    } else if (
      text.startsWith('"') ||
      text.startsWith("'") ||
      text.startsWith('`')
    ) {
      kind = 'string';
    } else if (/^\d/.test(text)) {
      kind = 'number';
    } else if (KEYWORDS.has(text)) {
      kind = 'keyword';
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(text)) {
      kind = 'type';
    } else if (/^[{}()[\].,:;+-/*=<>!&|?]+$/.test(text)) {
      kind = 'punctuation';
    }

    tokens.push({ text, kind });
    lastIndex = TOKEN_REGEX.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: 'plain' });
  }

  if (tokenCache.size >= MAX_TOKEN_CACHE) {
    const oldest = tokenCache.keys().next().value;
    if (oldest !== undefined) tokenCache.delete(oldest);
  }
  tokenCache.set(line, tokens);
  return tokens;
}

export function getTokenColor(kind: SyntaxTokenKind): string {
  switch (kind) {
    case 'comment':
      return 'var(--text-muted)';
    case 'string':
      return 'var(--edit-add)';
    case 'keyword':
      return 'var(--accent)';
    case 'number':
      return 'var(--read-glow)';
    case 'type':
      return 'var(--text-secondary)';
    case 'punctuation':
      return 'var(--text-secondary)';
    default:
      return 'var(--text-primary)';
  }
}
