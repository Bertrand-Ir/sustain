import type { ChecklistItem, LevelLine, Overlays, Setup, StrategyMeta } from '../../../shared/types.js';
import { Strategy, type Signal } from './base.js';
import { fmt, management, riskParams } from './common.js';

const risk = riskParams(3);
const mgmt = management({ exitStyle: 'trail', trailAtr: 6 });

export const trendBreakoutMeta: StrategyMeta = {
  id: 'trend-breakout',
  name: 'Trend Breakout',
  short: 'TB',
  tagline: 'Buy a close above the recent high, sell a close below the recent low, and let the trend run.',
  market: 'Trending markets: strong, lasting directional moves',
  rules: [
    'Track the highest high and lowest low of the last N candles (a Donchian channel).',
    'Go long when a candle CLOSES above the channel high, short when it closes below the low. Only the first close through counts.',
    'Enter at the next candle’s open. The stop starts a fixed number of ATR away.',
    'No fixed target: the stop trails behind the best price so a winner runs until the trend turns.',
  ],
  params: [
    ...risk.specs,
    { key: 'lookback', label: 'Channel length (bars)', type: 'number', min: 10, max: 200, step: 5, hint: 'How many candles define the high and low to break.', group: 'logic' },
    { key: 'stopAtr', label: 'Initial stop (ATR)', type: 'number', min: 1, max: 5, step: 0.5, hint: 'Distance from entry to the first stop.', group: 'logic' },
    ...mgmt.specs,
  ],
  defaults: { ...risk.defaults, ...mgmt.defaults, lookback: 100, stopAtr: 2 },
  // research (scripts/research.ts, Nov 2026): 100-bar channel, 6-ATR trail, pooled over 8 coins.
  // Older 75%: +0.22R/trade over 1,825 trades (1h+4h+1d). Newest 25%: 4h +0.32R over 144 trades,
  // while 1h (−0.25R) and 1d failed. Traded on 4h only, as a candidate for live confirmation.
  liveOn: {
    timeframes: ['4h'],
    why: 'Research across all 8 coins: 4h was positive both on the older 75% of history and on the newest 25% held back for a final check (+0.32R over 144 trades). Not yet proven: live paper trading is the confirmation.',
  },
};

export class TrendBreakout extends Strategy {
  private hi = NaN;
  private lo = NaN;
  private lastSide: 'long' | 'short' | null = null;

  constructor(params: Record<string, number | boolean | string>) {
    super(trendBreakoutMeta, params);
  }

  protected onCandle(i: number): Signal[] {
    const n = this.num('lookback');
    if (i <= n) return [];
    // channel of the n candles BEFORE this one
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - n; k < i; k++) {
      hi = Math.max(hi, this.candles[k].h);
      lo = Math.min(lo, this.candles[k].l);
    }
    this.hi = hi;
    this.lo = lo;
    const c = this.candles[i];
    const prev = this.candles[i - 1];
    const atr = this.atr[i];
    const out: Signal[] = [];
    const stop = this.num('stopAtr') * atr;
    let setup: Setup | null = null;
    // first close through the channel only (not every candle of a running trend)
    if (c.c > hi && prev.c <= hi && this.lastSide !== 'long') {
      setup = this.buildSetup('long', c.c, c.c - stop, this.num('rr'), i, 1, `Close above the ${n}-bar high ${fmt(hi)}`);
      if (setup) this.lastSide = 'long';
    } else if (c.c < lo && prev.c >= lo && this.lastSide !== 'short') {
      setup = this.buildSetup('short', c.c, c.c + stop, this.num('rr'), i, 1, `Close below the ${n}-bar low ${fmt(lo)}`);
      if (setup) this.lastSide = 'short';
    }
    // once price is back inside the channel, a fresh break the same way counts again
    if (c.c <= hi && c.c >= lo && this.lastSide) {
      const mid = (hi + lo) / 2;
      if ((this.lastSide === 'long' && c.c < mid) || (this.lastSide === 'short' && c.c > mid)) this.lastSide = null;
    }
    if (setup) {
      setup.market = true;
      this.addMarker({ t: c.t, price: setup.side === 'long' ? c.h : c.l, kind: 'momentum', dir: setup.side === 'long' ? 'up' : 'down', label: 'Breakout' });
      out.push({ type: 'log', level: 'signal', message: `${setup.reason}. Entering ${setup.side} at the next open.` });
      out.push({ type: 'setup', setup });
    }
    return out;
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    const last = this.candles[this.candles.length - 1];
    const from = this.candles[Math.max(0, this.candles.length - this.num('lookback'))];
    if (!last || !from || !Number.isFinite(this.hi)) return { swings: [], levels: [] };
    const line = (price: number, dir: 'up' | 'down', label: string): LevelLine => ({ id: `ch-${dir}`, t1: from.t, t2: last.t, price, kind: 'liquidity', dir, label });
    return { swings: [], levels: [line(this.hi, 'up', 'Channel high'), line(this.lo, 'down', 'Channel low')] };
  }

  activeSetup(): Setup | null {
    return null;
  }

  checklist(): ChecklistItem[] {
    const c = this.candles[this.candles.length - 1];
    const ready = !!c && Number.isFinite(this.hi);
    return [
      { key: 'channel', label: 'Channel mapped', done: ready, detail: ready ? `${fmt(this.lo)} – ${fmt(this.hi)}` : 'Loading' },
      { key: 'break', label: 'Close through the channel', done: false, detail: ready ? `Long above ${fmt(this.hi)} · short below ${fmt(this.lo)}` : '—' },
      { key: 'trail', label: 'Trailing stop manages the exit', done: false, detail: `${this.num('trailAtr')} ATR behind the best price` },
    ];
  }
}
