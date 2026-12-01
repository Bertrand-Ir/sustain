import type { Candle, ParamSpec, ParamValues, StrategyMeta } from '../../../../shared/types.js';
import { MarketStructure } from '../../structure.js';
import { Strategy } from '../base.js';

/**
 * Brad Goh's three price-action setups (The Trading Geek, "crypto trading course": strategies 1–3),
 * implemented from his rules only. The generic engine's extra management (trend/volatility gates,
 * trailing exits, break-even, confirmation entries) is switched off: it is not part of his method.
 */
export const AUTHOR = 'Brad Goh';
export const SOURCE = 'Brad Goh — The Trading Geek crypto course, strategies 1–3';

/** Brad's coin rule: start with Bitcoin and Ethereum only; graduate to strong L1/L2 leaders later. */
export const BRAD_LIVE = {
  symbols: ['BTCUSDT', 'ETHUSDT'],
  timeframes: ['15m', '1h', '4h', '1d'] as const,
  requireEdge: true,
  why: 'Brad Goh: start with Bitcoin and Ethereum only (they respect structure cleanly), on the 15m, 1H, 4H and daily charts. The setup trades live only if its backtest on those markets, all together, makes money. Other coins are backtested but not traded.',
};

/** The generic engine's management features, all off. */
export const NEUTRAL: ParamValues = { trendGate: 'off', volGate: 'off', entryStyle: 'limit', minStopAtr: 0, breakEvenR: 0, exitStyle: 'target', trailAtr: 3 };

export const riskSpecs = (rr: { min: number; max: number; def: number }): { specs: ParamSpec[]; defaults: ParamValues } => ({
  specs: [
    { key: 'riskPct', label: 'Risk per trade', type: 'number', min: 0.5, max: 2, step: 0.1, hint: '% of the market’s balance lost if the stop is hit.', group: 'risk' },
    {
      key: 'rr',
      label: 'Target',
      type: 'number',
      min: rr.min,
      max: rr.max,
      step: 0.5,
      hint: rr.min === rr.max ? `Brad's rule: ${rr.min}R.` : `Brad's rule: ${rr.min}R to ${rr.max}R.`,
      group: 'risk',
    },
    { key: 'leverage', label: 'Leverage', type: 'number', min: 1, max: 3, step: 1, hint: 'Isolated margin, as Brad recommends.', group: 'risk' },
  ],
  defaults: { riskPct: 1, rr: rr.def, leverage: 2 },
});

export const btcSpec: ParamSpec = {
  key: 'btcAlign',
  label: 'Never fight Bitcoin',
  type: 'boolean',
  hint: 'Altcoins: longs only while Bitcoin’s structure is bullish, shorts only while it is bearish ("Bitcoin is the sun"). Ignored on BTC itself.',
  group: 'logic',
};

export const pivotSpec: ParamSpec = {
  key: 'pivotLen',
  label: 'Swing size',
  type: 'number',
  min: 2,
  max: 6,
  step: 1,
  hint: 'Candles on each side that make a swing high/low. Not part of Brad’s rules, so it is fixed rather than searched.',
  group: 'logic',
};

export const withNeutral = (defaults: ParamValues): ParamValues => ({ ...NEUTRAL, ...defaults });

/** The next timeframe up, used for "higher-timeframe trend". */
const HIGHER: Record<number, number> = {
  60_000: 900_000, // 1m → 15m
  300_000: 3_600_000, // 5m → 1h
  900_000: 14_400_000, // 15m → 4h
  3_600_000: 14_400_000, // 1h → 4h
  14_400_000: 86_400_000, // 4h → 1d
  86_400_000: 7 * 86_400_000, // 1d → 1w
};

/**
 * Higher-timeframe market structure built from the strategy's own candles: candles are grouped
 * into the next timeframe up, and a higher-timeframe candle only counts once its last part has
 * closed, so there is no lookahead.
 */
export class HigherTimeframe {
  ms: MarketStructure;
  candles: Candle[] = [];
  private cur: Candle | null = null;
  private bucket = -1;

  constructor(pivotLen: number) {
    this.ms = new MarketStructure(pivotLen, 'htf');
  }

  push(c: Candle, tfMs: number) {
    const htf = HIGHER[tfMs] ?? tfMs * 4;
    const b = Math.floor(c.t / htf);
    if (this.cur && b !== this.bucket) this.close(); // a gap in the data: close what we have
    if (!this.cur) {
      this.bucket = b;
      this.cur = { t: b * htf, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
    } else {
      this.cur.h = Math.max(this.cur.h, c.h);
      this.cur.l = Math.min(this.cur.l, c.l);
      this.cur.c = c.c;
      this.cur.v += c.v;
    }
    if (c.t + tfMs >= (b + 1) * htf) this.close();
  }

  private close() {
    if (!this.cur) return;
    this.candles.push(this.cur);
    this.ms.push(this.candles, this.candles.length - 1);
    this.cur = null;
  }

  get trend() {
    return this.ms.trend;
  }
}

/** Common base: main structure, higher timeframe, and the Bitcoin rule. */
export abstract class BradGohStrategy extends Strategy {
  ms: MarketStructure;
  htf: HigherTimeframe;

  constructor(meta: StrategyMeta, params: ParamValues) {
    super(meta, params);
    this.ms = new MarketStructure(this.num('pivotLen'), 'ms');
    this.htf = new HigherTimeframe(this.num('pivotLen'));
  }

  trendState() {
    return this.ms.trend;
  }

  protected tfMs(i: number) {
    return this.candles[i].t - this.candles[i - 1].t;
  }

  /** Why Bitcoin forbids this trade, or null when it agrees (or the rule is off / this is BTC). */
  protected btcBlocks(side: 'long' | 'short', t: number): string | null {
    if (!this.bool('btcAlign') || !this.context.btcTrend) return null;
    const bt = this.context.btcTrend(t);
    if (bt === (side === 'long' ? 'up' : 'down')) return null;
    return bt === 'none' ? 'Bitcoin has no clear structure yet' : `Bitcoin's structure is ${bt === 'up' ? 'bullish' : 'bearish'}`;
  }
}

export const sideWord = (dir: 'up' | 'down') => (dir === 'up' ? 'long' : 'short');
