import type { BacktestCell } from './types';

/**
 * When does a backtest earn a market the right to trade live?
 * Shared by the engine (which decides) and the app (which explains).
 *
 * Each market's settings are tuned on the older 70% of its history; the checks below use the
 * whole history, plus the newest 30% on its own: data the tuning never saw. A setting that only
 * fits the past fails that last check, which is what keeps tuning honest.
 */
export const EDGE_RULES = { minTrades: 15, minExpectancyR: 0.1, minProfitFactor: 1.3, minTestTrades: 5 };

export interface EdgeCheck {
  key: 'trades' | 'exp' | 'pf' | 'unseen';
  label: string;
  value: string;
  target: string;
  pass: boolean;
}

type Cell = Pick<BacktestCell, 'trades' | 'expectancyR' | 'profitFactor'> & Partial<Pick<BacktestCell, 'test'>>;

const r = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}R`;

export function edgeChecks(c: Cell | null | undefined): EdgeCheck[] {
  const t = c?.trades ?? 0;
  const test = c?.test;
  return [
    { key: 'trades', label: 'Enough trades', value: String(t), target: `≥ ${EDGE_RULES.minTrades}`, pass: t >= EDGE_RULES.minTrades },
    { key: 'exp', label: 'Makes money per trade', value: c && t ? r(c.expectancyR) : '—', target: `> +${EDGE_RULES.minExpectancyR.toFixed(2)}R`, pass: !!c && t > 0 && c.expectancyR > EDGE_RULES.minExpectancyR },
    { key: 'pf', label: 'Wins outweigh losses', value: c && t ? (c.profitFactor >= 99 ? '∞' : c.profitFactor.toFixed(2)) : '—', target: `≥ ${EDGE_RULES.minProfitFactor}`, pass: !!c && t > 0 && c.profitFactor >= EDGE_RULES.minProfitFactor },
    {
      key: 'unseen',
      label: 'Holds up on unseen data',
      value: test ? `${test.trades ? r(test.expectancyR) : '—'} · ${test.trades}t` : '—',
      target: `> 0R, ≥ ${EDGE_RULES.minTestTrades}t`,
      pass: !!test && test.trades >= EDGE_RULES.minTestTrades && test.expectancyR > 0,
    },
  ];
}

/** True when every check passes: the market is traded live. */
export const qualifies = (c: Cell | null | undefined) => !!c && edgeChecks(c).every((x) => x.pass);
