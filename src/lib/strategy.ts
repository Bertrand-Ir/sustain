import type { StrategyId } from '../../shared/types';

export const STRATEGY_STYLE: Record<StrategyId, { short: string; color: string; name: string }> = {
  'trend-pullback': { short: 'TP', color: 'var(--s-tp)', name: 'Trend Pullback' },
  'breakout-retest': { short: 'BR', color: 'var(--s-br)', name: 'Breakout Retest' },
  'liquidity-sweep': { short: 'LS', color: 'var(--s-ls)', name: 'Liquidity Sweep Reversal' },
};

/** Resolve a CSS custom property to a concrete colour (canvas charts need real values). */
export const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const strategyColor = (id: StrategyId) => cssVar(STRATEGY_STYLE[id].color.slice(4, -1));
