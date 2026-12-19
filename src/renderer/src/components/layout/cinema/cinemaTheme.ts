import type { CinemaViewStyle, ThemeId } from '../../../../../shared/types/settings';
import { THEMES } from '../../../styles/themes';

export interface CinemaResolvedColors {
  bg: string;
  surface: string;
  border: string;
  primary: string;
  secondary: string;
  muted: string;
  glow: string;
  danger: string;
  dangerBg: string;
  warning: string;
  isLight: boolean;
  isRed: boolean;
}

/**
 * Resolves unified colors for all 4 Cinema Stream styles:
 *   - `syncTheme === true`:
 *       - `world-grid` -> crimson red
 *       - `path-flood` / `multi-wall` / `vuln-matrix` -> calm, soft phosphor green
 *   - `syncTheme === false`:
 *       - derives colors cleanly from the user's selected app theme
 */
export function resolveCinemaColors(
  style: CinemaViewStyle,
  syncTheme: boolean,
  themeId: ThemeId
): CinemaResolvedColors {
  if (syncTheme) {
    if (style === 'world-grid') {
      return {
        bg: '#060102',
        surface: 'rgba(18, 4, 6, 0.88)',
        border: 'rgba(255, 51, 51, 0.5)',
        primary: '#ff4444',
        secondary: '#ff9a9a',
        muted: '#6e1d23',
        glow: 'rgba(255, 51, 51, 0.35)',
        danger: '#ff3b3b',
        dangerBg: 'rgba(255, 38, 38, 0.16)',
        warning: '#fb923c',
        isLight: false,
        isRed: true,
      };
    }
    // Calm, soft phosphor green (easy on the eyes, never harsh neon)
    return {
      bg: '#030805',
      surface: 'rgba(8, 19, 13, 0.90)',
      border: 'rgba(45, 184, 108, 0.42)',
      primary: '#45c47f',
      secondary: '#9ce0b9',
      muted: '#205939',
      glow: 'rgba(45, 184, 108, 0.28)',
      danger: '#ef5b5b',
      dangerBg: 'rgba(239, 91, 91, 0.18)',
      warning: '#eab308',
      isLight: false,
      isRed: false,
    };
  }

  const theme = THEMES[themeId] ?? THEMES['obsidian-dark'];
  const v = theme.cssVars;
  return {
    bg: v['--bg-editor'],
    surface: v['--bg-surface'],
    border: v['--border'],
    primary: v['--accent'],
    secondary: v['--text-primary'],
    muted: v['--text-muted'],
    glow: v['--accent-glow'],
    danger: v['--edit-remove'],
    dangerBg: 'rgba(239, 68, 68, 0.16)',
    warning: '#f59e0b',
    isLight: theme.isLight,
    isRed: false,
  };
}
