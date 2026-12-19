import type * as monaco from 'monaco-editor';
import type { ThemeId } from '../../../shared/types/settings';

export interface ThemeCssVars {
  '--bg-app': string;
  '--bg-surface': string;
  '--bg-elevated': string;
  '--bg-editor': string;
  '--border': string;
  '--text-primary': string;
  '--text-secondary': string;
  '--text-muted': string;
  '--accent': string;
  '--accent-glow': string;
  '--read-glow': string;
  '--edit-add': string;
  '--edit-remove': string;
  '--gradient-from': string;
  '--gradient-to': string;
}

export interface ShowCodeTheme {
  id: ThemeId;
  nameEn: string;
  nameAr: string;
  isLight: boolean;
  isHacker: boolean;
  cssVars: ThemeCssVars;
  monacoTheme: monaco.editor.IStandaloneThemeData;
}

export const THEMES: Record<ThemeId, ShowCodeTheme> = {
  'obsidian-dark': {
    id: 'obsidian-dark',
    nameEn: 'Obsidian Dark',
    nameAr: 'أوبسيديان داكن',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#090b10',
      '--bg-surface': '#0f131c',
      '--bg-elevated': '#161b26',
      '--bg-editor': '#0b0e14',
      '--border': '#1e2534',
      '--text-primary': '#f1f5f9',
      '--text-secondary': '#94a3b8',
      '--text-muted': '#64748b',
      '--accent': '#6366f1',
      '--accent-glow': 'rgba(99, 102, 241, 0.35)',
      '--read-glow': '#06b6d4',
      '--edit-add': '#10b981',
      '--edit-remove': '#ef4444',
      '--gradient-from': '#312e81',
      '--gradient-to': '#0f172a',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
        { token: 'keyword', foreground: '818cf8' },
        { token: 'string', foreground: '34d399' },
        { token: 'number', foreground: 'f472b6' },
        { token: 'type', foreground: '38bdf8' },
        { token: 'function', foreground: 'a5b4fc' },
      ],
      colors: {
        'editor.background': '#0b0e14',
        'editor.foreground': '#e2e8f0',
        'editor.lineHighlightBackground': '#141923',
        'editorLineNumber.foreground': '#475569',
        'editorLineNumber.activeForeground': '#818cf8',
        'editor.selectionBackground': '#312e8166',
        'editorCursor.foreground': '#6366f1',
      },
    },
  },

  'hacker-green': {
    id: 'hacker-green',
    nameEn: 'Hacker Terminal (Green)',
    nameAr: 'شاشة هاكر (أخضر فسفوري)',
    isLight: false,
    isHacker: true,
    cssVars: {
      '--bg-app': '#060c09',
      '--bg-surface': '#0a140f',
      '--bg-elevated': '#101f17',
      '--bg-editor': '#070f0b',
      '--border': '#1c4230',
      '--text-primary': '#d4f5df',
      '--text-secondary': '#69c993',
      '--text-muted': '#3b7a58',
      '--accent': '#34d37a',
      '--accent-glow': 'rgba(52, 211, 122, 0.28)',
      '--read-glow': '#38bdf8',
      '--edit-add': '#34d37a',
      '--edit-remove': '#f06262',
      '--gradient-from': '#0c2b1c',
      '--gradient-to': '#040907',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '3b7a58', fontStyle: 'italic' },
        { token: 'keyword', foreground: '34d37a', fontStyle: 'bold' },
        { token: 'string', foreground: '86efac' },
        { token: 'number', foreground: '38bdf8' },
        { token: 'type', foreground: '69c993' },
        { token: 'function', foreground: 'bbf7d0' },
      ],
      colors: {
        'editor.background': '#070f0b',
        'editor.foreground': '#c8eed5',
        'editor.lineHighlightBackground': '#0e1f16',
        'editorLineNumber.foreground': '#2d5c43',
        'editorLineNumber.activeForeground': '#34d37a',
        'editor.selectionBackground': '#34d37a2e',
        'editorCursor.foreground': '#34d37a',
      },
    },
  },

  'hacker-amber': {
    id: 'hacker-amber',
    nameEn: 'Hacker Terminal (Amber)',
    nameAr: 'شاشة هاكر (كهرماني)',
    isLight: false,
    isHacker: true,
    cssVars: {
      '--bg-app': '#060400',
      '--bg-surface': '#0e0901',
      '--bg-elevated': '#181002',
      '--bg-editor': '#080500',
      '--border': '#4a2f04',
      '--text-primary': '#ffebb8',
      '--text-secondary': '#fbbf24',
      '--text-muted': '#92600a',
      '--accent': '#ffb000',
      '--accent-glow': 'rgba(255, 176, 0, 0.45)',
      '--read-glow': '#f59e0b',
      '--edit-add': '#84cc16',
      '--edit-remove': '#ff4444',
      '--gradient-from': '#451a03',
      '--gradient-to': '#050300',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '92600a', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ffb000', fontStyle: 'bold' },
        { token: 'string', foreground: 'fde68a' },
        { token: 'number', foreground: 'fb923c' },
        { token: 'type', foreground: 'fcd34d' },
        { token: 'function', foreground: 'fef3c7' },
      ],
      colors: {
        'editor.background': '#080500',
        'editor.foreground': '#fde68a',
        'editor.lineHighlightBackground': '#1c1202',
        'editorLineNumber.foreground': '#78350f',
        'editorLineNumber.activeForeground': '#ffb000',
        'editor.selectionBackground': '#ffb00033',
        'editorCursor.foreground': '#ffb000',
      },
    },
  },

  'tokyo-night': {
    id: 'tokyo-night',
    nameEn: 'Tokyo Night',
    nameAr: 'طوكيو نايت',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#16161e',
      '--bg-surface': '#1a1b26',
      '--bg-elevated': '#24283b',
      '--bg-editor': '#1a1b26',
      '--border': '#292e42',
      '--text-primary': '#c0caf5',
      '--text-secondary': '#9aa5ce',
      '--text-muted': '#565f89',
      '--accent': '#7aa2f7',
      '--accent-glow': 'rgba(122, 162, 247, 0.35)',
      '--read-glow': '#7dcfff',
      '--edit-add': '#9ece6a',
      '--edit-remove': '#f7768e',
      '--gradient-from': '#1f2335',
      '--gradient-to': '#3b4261',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '565f89', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'bb9af7' },
        { token: 'string', foreground: '9ece6a' },
        { token: 'number', foreground: 'ff9e64' },
        { token: 'type', foreground: '2ac3de' },
        { token: 'function', foreground: '7aa2f7' },
      ],
      colors: {
        'editor.background': '#1a1b26',
        'editor.foreground': '#c0caf5',
        'editor.lineHighlightBackground': '#24283b',
        'editorLineNumber.foreground': '#3b4261',
        'editorLineNumber.activeForeground': '#7aa2f7',
        'editor.selectionBackground': '#33467c77',
        'editorCursor.foreground': '#c0caf5',
      },
    },
  },

  'catppuccin-mocha': {
    id: 'catppuccin-mocha',
    nameEn: 'Catppuccin Mocha',
    nameAr: 'كاتبوتشين موكا',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#11111b',
      '--bg-surface': '#181825',
      '--bg-elevated': '#1e1e2e',
      '--bg-editor': '#1e1e2e',
      '--border': '#313244',
      '--text-primary': '#cdd6f4',
      '--text-secondary': '#a6adc8',
      '--text-muted': '#6c7086',
      '--accent': '#cba6f7',
      '--accent-glow': 'rgba(203, 166, 247, 0.35)',
      '--read-glow': '#89dceb',
      '--edit-add': '#a6e3a1',
      '--edit-remove': '#f38ba8',
      '--gradient-from': '#313244',
      '--gradient-to': '#11111b',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6c7086', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'cba6f7' },
        { token: 'string', foreground: 'a6e3a1' },
        { token: 'number', foreground: 'fab387' },
        { token: 'type', foreground: 'f9e2af' },
        { token: 'function', foreground: '89b4fa' },
      ],
      colors: {
        'editor.background': '#1e1e2e',
        'editor.foreground': '#cdd6f4',
        'editor.lineHighlightBackground': '#2a2b3d',
        'editorLineNumber.foreground': '#585b70',
        'editorLineNumber.activeForeground': '#cba6f7',
        'editor.selectionBackground': '#45475a88',
        'editorCursor.foreground': '#f5e0dc',
      },
    },
  },

  dracula: {
    id: 'dracula',
    nameEn: 'Dracula',
    nameAr: 'دراكولا',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#1e1f29',
      '--bg-surface': '#21222c',
      '--bg-elevated': '#282a36',
      '--bg-editor': '#282a36',
      '--border': '#44475a',
      '--text-primary': '#f8f8f2',
      '--text-secondary': '#bd93f9',
      '--text-muted': '#6272a4',
      '--accent': '#ff79c6',
      '--accent-glow': 'rgba(255, 121, 198, 0.35)',
      '--read-glow': '#8be9fd',
      '--edit-add': '#50fa7b',
      '--edit-remove': '#ff5555',
      '--gradient-from': '#44475a',
      '--gradient-to': '#1e1f29',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff79c6' },
        { token: 'string', foreground: 'f1fa8c' },
        { token: 'number', foreground: 'bd93f9' },
        { token: 'type', foreground: '8be9fd' },
        { token: 'function', foreground: '50fa7b' },
      ],
      colors: {
        'editor.background': '#282a36',
        'editor.foreground': '#f8f8f2',
        'editor.lineHighlightBackground': '#343746',
        'editorLineNumber.foreground': '#6272a4',
        'editorLineNumber.activeForeground': '#f8f8f2',
        'editor.selectionBackground': '#44475a88',
        'editorCursor.foreground': '#ff79c6',
      },
    },
  },

  'github-dark': {
    id: 'github-dark',
    nameEn: 'GitHub Dark',
    nameAr: 'جيت هاب داكن',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#010409',
      '--bg-surface': '#0d1117',
      '--bg-elevated': '#161b22',
      '--bg-editor': '#0d1117',
      '--border': '#30363d',
      '--text-primary': '#f0f6fc',
      '--text-secondary': '#8b949e',
      '--text-muted': '#6e7681',
      '--accent': '#58a6ff',
      '--accent-glow': 'rgba(88, 166, 255, 0.35)',
      '--read-glow': '#79c0ff',
      '--edit-add': '#3fb950',
      '--edit-remove': '#f85149',
      '--gradient-from': '#161b22',
      '--gradient-to': '#010409',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff7b72' },
        { token: 'string', foreground: 'a5d6ff' },
        { token: 'number', foreground: '79c0ff' },
        { token: 'type', foreground: 'ffa657' },
        { token: 'function', foreground: 'd2a8ff' },
      ],
      colors: {
        'editor.background': '#0d1117',
        'editor.foreground': '#e6edf3',
        'editor.lineHighlightBackground': '#161b22',
        'editorLineNumber.foreground': '#6e7681',
        'editorLineNumber.activeForeground': '#e6edf3',
        'editor.selectionBackground': '#264f7877',
        'editorCursor.foreground': '#58a6ff',
      },
    },
  },

  'monokai-pro': {
    id: 'monokai-pro',
    nameEn: 'Monokai Pro',
    nameAr: 'مونوكاي برو',
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#19181a',
      '--bg-surface': '#221f22',
      '--bg-elevated': '#2d2a2e',
      '--bg-editor': '#2d2a2e',
      '--border': '#403e41',
      '--text-primary': '#fcfcfa',
      '--text-secondary': '#c1c0c0',
      '--text-muted': '#727072',
      '--accent': '#ffd866',
      '--accent-glow': 'rgba(255, 216, 102, 0.35)',
      '--read-glow': '#78dce8',
      '--edit-add': '#a9dc76',
      '--edit-remove': '#ff6188',
      '--gradient-from': '#403e41',
      '--gradient-to': '#19181a',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '727072', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff6188' },
        { token: 'string', foreground: 'ffd866' },
        { token: 'number', foreground: 'ab9df2' },
        { token: 'type', foreground: '78dce8' },
        { token: 'function', foreground: 'a9dc76' },
      ],
      colors: {
        'editor.background': '#2d2a2e',
        'editor.foreground': '#fcfcfa',
        'editor.lineHighlightBackground': '#383539',
        'editorLineNumber.foreground': '#727072',
        'editorLineNumber.activeForeground': '#ffd866',
        'editor.selectionBackground': '#5b595c66',
        'editorCursor.foreground': '#ffd866',
      },
    },
  },

  'synthwave-84': {
    id: 'synthwave-84',
    nameEn: "Synthwave '84",
    nameAr: "سينثويف '84",
    isLight: false,
    isHacker: false,
    cssVars: {
      '--bg-app': '#1b1429',
      '--bg-surface': '#241b35',
      '--bg-elevated': '#2b213a',
      '--bg-editor': '#262335',
      '--border': '#463465',
      '--text-primary': '#fdfdfd',
      '--text-secondary': '#f97e72',
      '--text-muted': '#848bbd',
      '--accent': '#ff7edb',
      '--accent-glow': 'rgba(255, 126, 219, 0.4)',
      '--read-glow': '#36f9f6',
      '--edit-add': '#72f1b8',
      '--edit-remove': '#fe4450',
      '--gradient-from': '#492b7c',
      '--gradient-to': '#1b1429',
    },
    monacoTheme: {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '848bbd', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'fede5d' },
        { token: 'string', foreground: 'ff8b39' },
        { token: 'number', foreground: 'f97e72' },
        { token: 'type', foreground: '36f9f6' },
        { token: 'function', foreground: 'ff7edb' },
      ],
      colors: {
        'editor.background': '#262335',
        'editor.foreground': '#ffffff',
        'editor.lineHighlightBackground': '#34294f',
        'editorLineNumber.foreground': '#6d5d93',
        'editorLineNumber.activeForeground': '#36f9f6',
        'editor.selectionBackground': '#46346599',
        'editorCursor.foreground': '#ff7edb',
      },
    },
  },

  'clean-light': {
    id: 'clean-light',
    nameEn: 'Clean Light',
    nameAr: 'فاتح نظيف',
    isLight: true,
    isHacker: false,
    cssVars: {
      '--bg-app': '#f1f5f9',
      '--bg-surface': '#ffffff',
      '--bg-elevated': '#f8fafc',
      '--bg-editor': '#ffffff',
      '--border': '#e2e8f0',
      '--text-primary': '#0f172a',
      '--text-secondary': '#475569',
      '--text-muted': '#94a3b8',
      '--accent': '#4f46e5',
      '--accent-glow': 'rgba(79, 70, 229, 0.25)',
      '--read-glow': '#0284c7',
      '--edit-add': '#059669',
      '--edit-remove': '#dc2626',
      '--gradient-from': '#e0e7ff',
      '--gradient-to': '#f8fafc',
    },
    monacoTheme: {
      base: 'vs',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '94a3b8', fontStyle: 'italic' },
        { token: 'keyword', foreground: '4f46e5' },
        { token: 'string', foreground: '059669' },
        { token: 'number', foreground: 'db2777' },
        { token: 'type', foreground: '0284c7' },
        { token: 'function', foreground: '7c3aed' },
      ],
      colors: {
        'editor.background': '#ffffff',
        'editor.foreground': '#0f172a',
        'editor.lineHighlightBackground': '#f1f5f9',
        'editorLineNumber.foreground': '#cbd5e1',
        'editorLineNumber.activeForeground': '#4f46e5',
        'editor.selectionBackground': '#c7d2fe88',
        'editorCursor.foreground': '#4f46e5',
      },
    },
  },
};

export const THEME_LIST: ShowCodeTheme[] = Object.values(THEMES);

const WORLD_GRID_RED_VARS: Record<string, string> = {
  '--bg-app': '#070203',
  '--bg-surface': '#110406',
  '--bg-elevated': '#1d070a',
  '--bg-editor': '#050102',
  '--border': '#4e1319',
  '--text-primary': '#ffe6e6',
  '--text-secondary': '#f0a3a8',
  '--text-muted': '#a3585e',
  '--accent': '#ff3333',
  '--accent-hover': '#ff5555',
  '--accent-glow': 'rgba(255, 51, 51, 0.36)',
  '--edit-add': '#ff9e9e',
  '--edit-remove': '#ff2626',
  '--read-glow': '#ff7575',
  '--scrollbar-thumb': '#5e171f',
};

const CINEMA_SOFT_GREEN_VARS: Record<string, string> = {
  '--bg-app': '#040a07',
  '--bg-surface': '#08130d',
  '--bg-elevated': '#0d1e15',
  '--bg-editor': '#030805',
  '--border': '#1a422d',
  '--text-primary': '#ccefd9',
  '--text-secondary': '#6bbf8e',
  '--text-muted': '#3a7554',
  '--accent': '#2db86c',
  '--accent-hover': '#45cc82',
  '--accent-glow': 'rgba(45, 184, 108, 0.28)',
  '--edit-add': '#7de2a7',
  '--edit-remove': '#ef5b5b',
  '--read-glow': '#5bc7a5',
  '--scrollbar-thumb': '#1f5036',
};

export type CinemaThemeOverride = 'none' | 'red' | 'green';

export function applyThemeToDocument(
  themeId: ThemeId,
  scanlinesEnabled = true,
  hackerModeEnabled = false,
  hackerRainMode: 'side-panel' | 'background' = 'side-panel',
  forceWorldGridRed: boolean | CinemaThemeOverride = false
): void {
  if (typeof document === 'undefined') return;
  const theme = THEMES[themeId] ?? THEMES['obsidian-dark'];
  const root = document.documentElement;
  const override: CinemaThemeOverride =
    forceWorldGridRed === true
      ? 'red'
      : forceWorldGridRed === false
        ? 'none'
        : forceWorldGridRed;

  for (const [key, value] of Object.entries(theme.cssVars)) {
    root.style.setProperty(key, value);
  }
  if (override === 'red') {
    for (const [key, value] of Object.entries(WORLD_GRID_RED_VARS)) {
      root.style.setProperty(key, value);
    }
  } else if (override === 'green') {
    for (const [key, value] of Object.entries(CINEMA_SOFT_GREEN_VARS)) {
      root.style.setProperty(key, value);
    }
  }

  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-hacker', theme.isHacker || override !== 'none' ? 'true' : 'false');
  root.setAttribute('data-hacker-mode', hackerModeEnabled ? 'true' : 'false');
  root.setAttribute('data-hacker-world-red', override === 'red' ? 'true' : 'false');
  root.setAttribute('data-hacker-cinema-theme', override);
  root.setAttribute('data-hacker-rain', hackerRainMode);
  root.setAttribute(
    'data-scanlines',
    (theme.isHacker || hackerModeEnabled) && scanlinesEnabled ? 'true' : 'false'
  );
  root.setAttribute('data-color-scheme', override !== 'none' ? 'dark' : theme.isLight ? 'light' : 'dark');
}
