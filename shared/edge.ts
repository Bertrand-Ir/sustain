import type { BacktestCell } from './types';

/**
 * When does a backtest earn a market the right to trade live?
 * Shared by the engine (which decides) and the app (which explains).
 */
export const EDGE_RULES = { minTrades: 15, minExpectancyR: 0.1, minProfitFactor: 1.3 };

export interface EdgeCheck {
  key: 'trades' | 'exp' | 'pf' | 'consistent';
  label: string;
  value: string;
  target: string;
  pass: boolean;
}

const r = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}R`;

export function edgeChecks(c: Pick<BacktestCell, 'trades' | 'expectancyR' | 'profitFactor' | 'firstHalfR' | 'secondHalfR'> | null | undefined): EdgeCheck[] {
  const t = c?.trades ?? 0;
  return [
    { key: 'trades', label: 'Enough trades', value: String(t), target: `≥ ${EDGE_RULES.minTrades}`, pass: t >= EDGE_RULES.minTrades },
    { key: 'exp', label: 'Makes money per trade', value: c && t ? r(c.expectancyR) : '—', target: `> +${EDGE_RULES.minExpectancyR.toFixed(2)}R`, pass: !!c && t > 0 && c.expectancyR > EDGE_RULES.minExpectancyR },
    { key: 'pf', label: 'Wins outweigh losses', value: c && t ? (c.profitFactor >= 99 ? '∞' : c.profitFactor.toFixed(2)) : '—', target: `≥ ${EDGE_RULES.minProfitFactor}`, pass: !!c && t > 0 && c.profitFactor >= EDGE_RULES.minProfitFactor },
    {
      key: 'consistent',
      label: 'Works in old and recent data',
      value: c && t >= 2 && c.firstHalfR !== undefined ? `${r(c.firstHalfR)} · ${r(c.secondHalfR)}` : '—',
      target: 'both > 0',
      pass: !!c && t >= 2 && (c.firstHalfR ?? -1) > 0 && (c.secondHalfR ?? -1) > 0,
    },
  ];
}

/** True when every check passes: the market is traded live. */
export const qualifies = (c: Parameters<typeof edgeChecks>[0]) => !!c && edgeChecks(c).every((x) => x.pass);
