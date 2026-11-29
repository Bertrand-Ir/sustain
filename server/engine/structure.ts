import type { Candle, LevelLine, SwingPoint } from '../../shared/types.js';

/** Incremental Wilder ATR. */
export class ATR {
  private prevClose: number | null = null;
  private value: number | null = null;
  private seed: number[] = [];
  constructor(private period: number) {}
  push(c: Candle): number {
    const tr = this.prevClose === null ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - this.prevClose), Math.abs(c.l - this.prevClose));
    this.prevClose = c.c;
    if (this.value === null) {
      this.seed.push(tr);
      const avg = this.seed.reduce((a, b) => a + b, 0) / this.seed.length;
      if (this.seed.length >= this.period) this.value = avg;
      return avg;
    }
    this.value = (this.value * (this.period - 1) + tr) / this.period;
    return this.value;
  }
}

/** Incremental EMA. */
export class EMA {
  private value: number | null = null;
  private k: number;
  private n = 0;
  constructor(private period: number) {
    this.k = 2 / (period + 1);
  }
  push(x: number): number {
    this.n++;
    this.value = this.value === null ? x : x * this.k + this.value * (1 - this.k);
    return this.value;
  }
  get ready() {
    return this.n >= this.period;
  }
  get current() {
    return this.value;
  }
}

export interface Swing extends SwingPoint {
  index: number;
  broken: boolean;
}

export interface BosEvent {
  dir: 'up' | 'down';
  choch: boolean; // change of character (first break against the prior trend)
  swing: Swing; // the swing level that was broken
  index: number; // candle that closed through
}

/**
 * Market structure tracker.
 * - Fractal swing points (confirmed `len` candles after the pivot).
 * - Break of structure only on a full candle CLOSE beyond the swing (wicks don't count).
 * - Trend = direction of the last break; `streak` counts consecutive breaks in that direction.
 */
export class MarketStructure {
  swings: Swing[] = [];
  levels: LevelLine[] = [];
  trend: 'up' | 'down' | 'none' = 'none';
  streak = 0;
  lastHigh: Swing | null = null;
  lastLow: Swing | null = null;
  private seq = 0;

  constructor(
    private len: number,
    private prefix = 'ms',
  ) {}

  /** Push the candle at `i` (candles[i] must exist). Returns new swings and break events. */
  push(candles: Candle[], i: number): { newSwings: Swing[]; bos: BosEvent | null } {
    const newSwings: Swing[] = [];
    const k = i - this.len;
    if (k - this.len >= 0) {
      const ck = candles[k];
      let isHigh = true;
      let isLow = true;
      for (let j = k - this.len; j <= k + this.len; j++) {
        if (j === k) continue;
        const cj = candles[j];
        // left side: strictly greater, right side: greater-or-equal blocks (handles equal highs)
        if (j < k ? cj.h >= ck.h : cj.h > ck.h) isHigh = false;
        if (j < k ? cj.l <= ck.l : cj.l < ck.l) isLow = false;
        if (!isHigh && !isLow) break;
      }
      if (isHigh) {
        const prev = this.lastSwing('high');
        const s: Swing = { t: ck.t, price: ck.h, kind: 'high', index: k, broken: false, label: prev ? (ck.h > prev.price ? 'HH' : 'LH') : undefined };
        // only if not already closed through by later candles
        if (!this.closedThrough(candles, k + 1, i, s)) {
          this.swings.push(s);
          this.lastHigh = s;
          newSwings.push(s);
        }
      }
      if (isLow) {
        const prev = this.lastSwing('low');
        const s: Swing = { t: ck.t, price: ck.l, kind: 'low', index: k, broken: false, label: prev ? (ck.l > prev.price ? 'HL' : 'LL') : undefined };
        if (!this.closedThrough(candles, k + 1, i, s)) {
          this.swings.push(s);
          this.lastLow = s;
          newSwings.push(s);
        }
      }
      if (this.swings.length > 400) this.swings.splice(0, this.swings.length - 400);
    }

    const c = candles[i];
    let bos: BosEvent | null = null;
    if (this.lastHigh && !this.lastHigh.broken && c.c > this.lastHigh.price) {
      bos = this.registerBreak('up', this.lastHigh, i, c.t);
    } else if (this.lastLow && !this.lastLow.broken && c.c < this.lastLow.price) {
      bos = this.registerBreak('down', this.lastLow, i, c.t);
    }
    return { newSwings, bos };
  }

  private registerBreak(dir: 'up' | 'down', swing: Swing, i: number, t: number): BosEvent {
    swing.broken = true;
    const choch = this.trend !== 'none' && this.trend !== dir;
    if (this.trend === dir) this.streak++;
    else {
      this.trend = dir;
      this.streak = 1;
    }
    this.levels.push({
      id: `${this.prefix}-${this.seq++}`,
      t1: swing.t,
      t2: t,
      price: swing.price,
      kind: choch ? 'choch' : 'bos',
      dir,
      label: choch ? 'CHoCH' : 'BOS',
    });
    if (this.levels.length > 200) this.levels.splice(0, this.levels.length - 200);
    return { dir, choch, swing, index: i };
  }

  private closedThrough(candles: Candle[], from: number, to: number, s: Swing) {
    for (let j = from; j <= to; j++) {
      if (s.kind === 'high' ? candles[j].c > s.price : candles[j].c < s.price) return true;
    }
    return false;
  }

  lastSwing(kind: 'high' | 'low'): Swing | null {
    for (let j = this.swings.length - 1; j >= 0; j--) if (this.swings[j].kind === kind) return this.swings[j];
    return null;
  }

  swingsSince(index: number, kind: 'high' | 'low'): Swing[] {
    return this.swings.filter((s) => s.kind === kind && s.index > index);
  }
}
