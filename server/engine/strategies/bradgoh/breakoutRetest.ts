import type { ChecklistItem, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../../shared/types.js';
import type { Signal } from '../base.js';
import { fmt } from '../common.js';
import { AUTHOR, BradGohStrategy, BRAD_LIVE, btcSpec, pivotSpec, riskSpecs, SOURCE, withNeutral } from './shared.js';

const risk = riskSpecs({ min: 2, max: 3, def: 2 });

export const bgBreakoutRetestMeta: StrategyMeta = {
  id: 'bg-breakout-retest',
  name: 'Brad Goh · Breakout & Retest',
  short: 'BR',
  author: AUTHOR,
  source: SOURCE,
  tagline: 'Sideways market: box the range, wait for a momentum candle breaking out with the higher-timeframe trend, then enter on the retest of the imbalance it leaves.',
  market: 'Consolidating — a sideways pause inside a higher-timeframe trend.',
  rules: [
    'Box the consolidation from its lowest wick to its highest wick. Do nothing inside the box: never buy support or sell resistance in a range.',
    'Wait for a big, decisive momentum candle to break out of the box in the direction of the higher-timeframe trend. Small candles drifting outside do not count.',
    'Never enter on the breakout candle close (that forces a huge stop).',
    'After the next candle closes, mark the imbalance (fair value gap): between the candle before and the candle after the momentum candle.',
    'Entry when price pulls back into the imbalance (its edge, or the 50% midpoint). Stop beyond the imbalance, or beyond the momentum candle for extra safety. Target 2R to 3R.',
  ],
  params: [
    ...risk.specs,
    {
      key: 'entryLevel',
      label: 'Entry',
      type: 'select',
      options: [
        { value: 'edge', label: 'Edge of the imbalance' },
        { value: 'mid', label: '50% midpoint of the imbalance' },
      ],
      hint: 'Brad: price often taps the 50% equilibrium before continuing.',
      group: 'logic',
    },
    {
      key: 'stopAt',
      label: 'Stop',
      type: 'select',
      options: [
        { value: 'gap', label: 'Just beyond the imbalance' },
        { value: 'candle', label: 'Beyond the momentum candle' },
      ],
      hint: 'Brad: beyond the imbalance, or beyond the momentum candle for extra safety.',
      group: 'logic',
    },
    btcSpec,
    pivotSpec,
    { key: 'boxBars', label: 'Range length (candles)', type: 'number', min: 8, max: 40, step: 1, hint: 'How many candles a sideways range must last to be boxed.', group: 'logic' },
    { key: 'boxMaxAtr', label: 'Max range height (ATR)', type: 'number', min: 1, max: 6, step: 0.5, hint: 'Taller than this is not sideways.', group: 'logic' },
    { key: 'momentumAtr', label: 'Momentum candle body (ATR)', type: 'number', min: 0.8, max: 3, step: 0.1, hint: '"Big, fat" candle: body at least this many ATR, and at least 60% of its range.', group: 'logic' },
    { key: 'retestBars', label: 'Retest window (candles)', type: 'number', min: 5, max: 100, step: 5, hint: 'How long the order waits for the pullback.', group: 'logic' },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 0.5, step: 0.05, group: 'logic' },
  ],
  defaults: withNeutral({ ...risk.defaults, entryLevel: 'mid', stopAt: 'gap', btcAlign: true, pivotLen: 3, boxBars: 12, boxMaxAtr: 2.5, momentumAtr: 1.2, retestBars: 30, slBufferAtr: 0.1 }),
  liveOn: { ...BRAD_LIVE, timeframes: [...BRAD_LIVE.timeframes], afterBacktest: true },
};

interface Breakout {
  dir: 'up' | 'down';
  index: number; // the momentum candle
  box: { top: number; bottom: number; t1: number };
}

export class BgBreakoutRetest extends BradGohStrategy {
  private range: { top: number; bottom: number; t1: number; zone: ZoneBox } | null = null;
  private breakout: Breakout | null = null;
  private armed: { setup: Setup; gap: ZoneBox; until: number } | null = null;
  private lastNote = 'Scanning for a sideways range';

  constructor(params: Record<string, number | boolean | string>) {
    super(bgBreakoutRetestMeta, params);
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const cs = this.candles;
    const c = cs[i];
    this.ms.push(cs, i);
    this.htf.push(c, this.tfMs(i));

    // 1) a waiting order: retested, invalidated, or too late
    const a = this.armed;
    if (a) {
      const up = a.setup.side === 'long';
      if (up ? c.l <= a.setup.entry : c.h >= a.setup.entry) {
        a.gap.state = 'mitigated';
        a.gap.t2 = c.t;
        this.armed = null;
        this.lastNote = 'Imbalance retested';
      } else if (up ? c.c < a.gap.bottom : c.c > a.gap.top) {
        a.gap.state = 'invalid';
        a.gap.t2 = c.t;
        this.armed = null;
        out.push({ type: 'cancel', reason: 'Imbalance closed through' });
      } else if (i >= a.until) {
        a.gap.state = 'invalid';
        a.gap.t2 = c.t;
        this.armed = null;
        out.push({ type: 'cancel', reason: 'No retest in time' });
      }
    }

    // 2) the candle after a momentum breakout has closed: mark the imbalance
    const b = this.breakout;
    if (b && i === b.index + 1) {
      this.breakout = null;
      const pre = cs[b.index - 1];
      const mom = cs[b.index];
      const post = c;
      const up = b.dir === 'up';
      const gap = up ? (post.l > pre.h ? { bottom: pre.h, top: post.l } : null) : post.h < pre.l ? { top: pre.l, bottom: post.h } : null;
      if (!gap) {
        this.lastNote = 'Breakout left no imbalance (the next candle overlapped)';
        out.push({ type: 'log', level: 'info', message: 'Momentum breakout, but the candles before and after overlap: no imbalance, no trade.' });
      } else {
        const side = up ? 'long' : 'short';
        const blocked = this.btcBlocks(side, c.t);
        const zone = this.addZone({ t1: mom.t, t2: null, top: gap.top, bottom: gap.bottom, kind: 'fvg', state: 'fresh', label: 'Imbalance' });
        if (blocked) {
          zone.state = 'invalid';
          zone.t2 = c.t;
          this.lastNote = `${blocked}: no ${side}s`;
          out.push({ type: 'log', level: 'info', message: `Imbalance marked, but ${blocked.toLowerCase()}: no ${side}.` });
        } else {
          const atr = this.atr[i];
          const buf = this.num('slBufferAtr') * atr;
          const mid = (gap.top + gap.bottom) / 2;
          const entry = this.str('entryLevel') === 'edge' ? (up ? gap.top : gap.bottom) : mid;
          const stop = this.str('stopAt') === 'candle' ? (up ? mom.l - buf : mom.h + buf) : up ? gap.bottom - buf : gap.top + buf;
          const s = this.buildSetup(side, entry, stop, this.num('rr'), i, this.num('retestBars'), `Retest of the imbalance left by a ${up ? 'bullish' : 'bearish'} momentum breakout`, { top: gap.top, bottom: gap.bottom, t1: mom.t });
          if (s && (up ? s.sl < s.entry : s.sl > s.entry)) {
            zone.state = 'armed';
            this.armed = { setup: s, gap: zone, until: i + this.num('retestBars') };
            this.lastNote = `Limit ${side} at ${fmt(entry)}`;
            out.push({ type: 'setup', setup: s });
          }
        }
      }
    }

    // 3) the range, and a breakout from it
    const n = this.num('boxBars');
    if (!this.armed && !this.breakout && i > n + 1) {
      let hi = -Infinity;
      let lo = Infinity;
      for (let k = i - n; k < i; k++) {
        hi = Math.max(hi, cs[k].h);
        lo = Math.min(lo, cs[k].l);
      }
      const atr = this.atr[i - 1];
      const sideways = hi - lo <= this.num('boxMaxAtr') * atr;
      if (sideways) {
        if (!this.range || Math.abs(this.range.top - hi) > 1e-12 || Math.abs(this.range.bottom - lo) > 1e-12) {
          if (this.range) ((this.range.zone.state = 'invalid'), (this.range.zone.t2 = c.t));
          const zone = this.addZone({ t1: cs[i - n].t, t2: null, top: hi, bottom: lo, kind: 'range', state: 'fresh', label: 'Range: no trades inside' });
          this.range = { top: hi, bottom: lo, t1: cs[i - n].t, zone };
        }
        const up = c.c > hi;
        const down = c.c < lo;
        if (up || down) {
          const body = Math.abs(c.c - c.o);
          const momentum = body >= this.num('momentumAtr') * atr && body >= 0.6 * (c.h - c.l) && (up ? c.c > c.o : c.c < c.o);
          const dir = up ? 'up' : 'down';
          this.range.zone.t2 = c.t;
          this.range = null;
          if (!momentum) {
            this.lastNote = 'Price drifted out of the range without a momentum candle: ignored';
          } else if (this.htf.trend !== dir) {
            this.lastNote = `Momentum breakout ${dir === 'up' ? 'up' : 'down'}, but the higher-timeframe trend is ${this.htf.trend === 'none' ? 'unclear' : this.htf.trend}: ignored`;
            out.push({ type: 'log', level: 'info', message: this.lastNote + '.' });
          } else {
            this.breakout = { dir, index: i, box: { top: hi, bottom: lo, t1: cs[i - n].t } };
            this.addMarker({ t: c.t, price: up ? c.h : c.l, kind: 'momentum', dir, label: 'Momentum' });
            this.lastNote = 'Momentum breakout: waiting for the next candle to mark the imbalance';
            out.push({ type: 'log', level: 'signal', message: `${up ? 'Bullish' : 'Bearish'} momentum breakout from ${fmt(lo)}–${fmt(hi)}, with the higher-timeframe trend. Not chasing: waiting for the imbalance.` });
          }
        } else this.lastNote = 'Inside the range: no trades';
      } else if (this.range && !(c.c > this.range.top || c.c < this.range.bottom)) {
        // still inside the last box even though the window grew taller: keep it
      } else if (this.range) {
        this.range.zone.t2 = c.t;
        this.range = null;
        this.lastNote = 'Scanning for a sideways range';
      }
    }
    return out;
  }

  activeSetup(): Setup | null {
    return this.armed?.setup ?? null;
  }

  checklist(): ChecklistItem[] {
    const htf = this.htf.trend;
    return [
      { key: 'htf', label: 'Higher-timeframe trend', done: htf !== 'none', detail: htf === 'none' ? 'Unclear' : htf === 'up' ? 'Bullish' : 'Bearish' },
      { key: 'range', label: 'Range boxed (no trades inside)', done: !!this.range || !!this.breakout || !!this.armed, detail: this.range ? `${fmt(this.range.bottom)} – ${fmt(this.range.top)}` : this.lastNote },
      { key: 'momentum', label: 'Momentum breakout with the trend', done: !!this.breakout || !!this.armed, detail: this.breakout ? 'Waiting for the next candle' : this.armed ? 'Done' : '—' },
      { key: 'fvg', label: 'Imbalance retest · 2–3R', done: false, detail: this.armed ? `Limit at ${fmt(this.armed.setup.entry)}` : '—' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: this.ms.levels.slice(-30),
    };
  }
}
