import type { BacktestCell } from './types';

/**
 * When does a backtest earn a market the right to trade live?
 * Shared by the engine (which decides) and the app (which explains).
 *
 * Each market's settings are chosen on the older 70% of its history. Results on that part are
 * flattered by the choosing, so the verdict rests on the newest 30%, which the search never saw,
 * and asks for enough trades there that luck can't carry it. The older part must agree too.
 */
export const EDGE_RULES = {
  /** Display only: under this many trades a grid square is shown as "too few to judge". */
  minTrades: 30,
  minTestTrades: 20,
  minTestExpectancyR: 0.1,
  minTestProfitFactor: 1.2,
  minTrainExpectancyR: 0.1,
};

export interface EdgeCheck {
  key: 'unseenTrades' | 'unseenExp' | 'unseenPf' | 'older';
  label: string;
  value: string;
  target: string;
  pass: boolean;
}

type Cell = Pick<BacktestCell, 'trades' | 'expectancyR' | 'profitFactor'> & Partial<Pick<BacktestCell, 'test' | 'train'>>;

const r = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}R`;

export function edgeChecks(c: Cell | null | undefined): EdgeCheck[] {
  const test = c?.test;
  const train = c?.train;
  const n = test?.trades ?? 0;
  return [
    { key: 'unseenTrades', label: 'Enough trades on unseen data', value: test ? String(n) : '—', target: `≥ ${EDGE_RULES.minTestTrades}`, pass: n >= EDGE_RULES.minTestTrades },
    { key: 'unseenExp', label: 'Makes money on unseen data', value: test && n ? r(test.expectancyR) : '—', target: `> +${EDGE_RULES.minTestExpectancyR.toFixed(2)}R`, pass: !!test && n > 0 && test.expectancyR > EDGE_RULES.minTestExpectancyR },
    {
      key: 'unseenPf',
      label: 'Wins outweigh losses there',
      value: test && n ? (test.profitFactor >= 99 ? '∞' : test.profitFactor.toFixed(2)) : '—',
      target: `≥ ${EDGE_RULES.minTestProfitFactor}`,
      pass: !!test && n > 0 && test.profitFactor >= EDGE_RULES.minTestProfitFactor,
    },
    {
      key: 'older',
      label: 'Older data agrees',
      value: train && train.trades ? r(train.expectancyR) : '—',
      target: `> +${EDGE_RULES.minTrainExpectancyR.toFixed(2)}R`,
      pass: !!train && train.trades > 0 && train.expectancyR > EDGE_RULES.minTrainExpectancyR,
    },
  ];
}

/** True when every check passes: the market is traded live. */
export const qualifies = (c: Cell | null | undefined) => !!c && !!c.test && edgeChecks(c).every((x) => x.pass);
