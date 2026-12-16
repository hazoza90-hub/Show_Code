import type { AnimationSpeed, SpeedStrategy } from '../../../shared/types/settings';

export const SCRAMBLE_GLYPHS = '#@$%&*01/?<>[]{}~^+=!';

export interface TypingRateParams {
  totalChars: number;
  queuedJobs: number;
  animationSpeed: AnimationSpeed;
  speedStrategy: SpeedStrategy;
  hackerEnabled: boolean;
}

export interface TypingRateResult {
  instant: boolean;
  charsPerSecond: number;
}

/**
 * Computes effective characters-per-second for live typing.
 * Supports Fixed user speed or Adaptive speed with a smart time budget for 1,000-4,000+ line files.
 */
export function calculateTypingRate(params: TypingRateParams): TypingRateResult {
  if (params.animationSpeed === 0) {
    return { instant: true, charsPerSecond: Infinity };
  }

  let baseCps = 75 * params.animationSpeed;
  if (params.hackerEnabled) {
    baseCps *= 3.2;
  }

  if (params.speedStrategy === 'fixed') {
    return { instant: false, charsPerSecond: baseCps };
  }

  // Adaptive strategy: enforce a smooth time budget so massive files (4,000+ lines)
  // stream rapidly without falling behind the live AI agent.
  const baseBudgetSec = params.hackerEnabled ? 3.2 : 6.5;
  const effectiveBudgetSec = Math.max(
    1.0,
    baseBudgetSec / Math.max(0.5, params.animationSpeed)
  );
  const minCpsForBudget =
    params.totalChars > 0 ? params.totalChars / effectiveBudgetSec : 0;
  const catchUpMultiplier = 1 + Math.min(Math.max(0, params.queuedJobs), 5) * 0.65;

  return {
    instant: false,
    charsPerSecond: Math.max(baseCps, minCpsForBudget) * catchUpMultiplier,
  };
}
