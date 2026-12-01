import type { Candle } from '../../shared/types.js';
import { MarketStructure } from './structure.js';

/**
 * Bitcoin's market-structure trend over time, for Brad Goh's "never fight Bitcoin" rule.
 * Returns a lookup: the trend as of the BTC candle that opened at or before `t` (that candle closes
 * no later than the altcoin candle opening at `t`, so there is no lookahead).
 */
export function trendSeries(candles: Candle[], pivotLen: number): (t: number) => 'up' | 'down' | 'none' {
  const ms = new MarketStructure(pivotLen, 'btc');
  const ts: number[] = [];
  const trend: ('up' | 'down' | 'none')[] = [];
  for (let i = 0; i < candles.length; i++) {
    ms.push(candles, i);
    ts.push(candles[i].t);
    trend.push(ms.trend);
  }
  return (t) => {
    let lo = 0;
    let hi = ts.length - 1;
    let at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) {
        at = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return at >= 0 ? trend[at] : 'none';
  };
}
