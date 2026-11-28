import type { ChecklistItem, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../shared/types.js';
import { MarketStructure } from '../structure.js';
import { Strategy, type Signal } from './base.js';
import { fmt, riskParams } from './common.js';

const risk = riskParams(2);

export const breakoutRetestMeta: StrategyMeta = {
  id: 'breakout-retest',
  name: 'Breakout Retest',
  short: 'BR',
  tagline: 'Box the consolidation, wait for a momentum breakout, enter on the imbalance retest.',
  market: 'Consolidation pauses inside a trend',
  rules: [
    'Box the consolidation from its lowest to highest point. Never trade inside the box.',
    'Breakout must be a strong momentum candle that closes outside the box, aligned with the higher-timeframe trend.',
    'No FOMO on the breakout candle — mark the fair value gap it leaves behind.',
    'Enter on the retest of the imbalance (around its 50% equilibrium). Stop beyond the momentum candle, target 2R–3R.',
  ],
  params: [
    ...risk.specs,
    { key: 'boxBars', label: 'Min consolidation (bars)', type: 'number', min: 8, max: 60, step: 1, group: 'logic' },
    { key: 'boxMaxAtr', label: 'Max box height (ATR)', type: 'number', min: 1, max: 8, step: 0.25, hint: 'How tight the range must be versus the 50-bar ATR.', group: 'logic' },
    { key: 'momentumAtr', label: 'Momentum body (ATR)', type: 'number', min: 0.5, max: 4, step: 0.1, hint: 'Breakout candle body must exceed this × ATR.', group: 'logic' },
    { key: 'momentumBody', label: 'Body / range', type: 'number', min: 0.3, max: 0.95, step: 0.05, hint: 'Share of the candle that must be body (no long wicks).', group: 'logic' },
    {
      key: 'trendFilter',
      label: 'Trend filter',
      type: 'select',
      options: [
        { value: 'ema200', label: 'With EMA 200' },
        { value: 'none', label: 'Off' },
      ],
      group: 'logic',
    },
    { key: 'entryLevel', label: 'Entry depth in gap', type: 'number', min: 0, max: 1, step: 0.05, hint: '0 = gap edge, 0.5 = equilibrium, 1 = far edge.', group: 'logic' },
    {
      key: 'slMode',
      label: 'Stop placement',
      type: 'select',
      options: [
        { value: 'candle', label: 'Beyond momentum candle' },
        { value: 'imbalance', label: 'Beyond imbalance' },
      ],
      group: 'logic',
    },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 1, step: 0.05, group: 'logic' },
    { key: 'expiryBars', label: 'Retest window (bars)', type: 'number', min: 5, max: 200, step: 5, group: 'logic' },
  ],
  defaults: { ...risk.defaults, boxBars: 16, boxMaxAtr: 3.5, momentumAtr: 1.2, momentumBody: 0.6, trendFilter: 'ema200', entryLevel: 0.5, slMode: 'candle', slBufferAtr: 0.1, expiryBars: 30 },
};

interface Range {
  zone: ZoneBox;
  startIndex: number;
  top: number;
  bottom: number;
}

interface Breakout {
  dir: 'up' | 'down';
  index: number; // momentum candle
  range: Range;
}

interface Pending {
  dir: 'up' | 'down';
  gap: ZoneBox;
  range: Range;
  setup: Setup;
  createdIndex: number;
}

export class BreakoutRetest extends Strategy {
  private ms = new MarketStructure(5, 'ms');
  private range: Range | null = null;
  private breakout: Breakout | null = null;
  private pending: Pending | null = null;
  private lastNote = 'Scanning for consolidation';

  constructor(params: Record<string, number | boolean | string>) {
    super(breakoutRetestMeta, params);
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const c = this.candles[i];
    this.ms.push(this.candles, i);

    // A) manage a resting retest order
    if (this.pending) {
      const p = this.pending;
      const backInside = p.dir === 'up' ? c.c < p.range.top : c.c > p.range.bottom;
      const expired = i - p.createdIndex > this.num('expiryBars');
      const touched = p.dir === 'up' ? c.l <= p.setup.entry : c.h >= p.setup.entry;
      if (touched && p.gap.state === 'armed') {
        p.gap.state = 'mitigated';
        p.gap.t2 = c.t;
      }
      if (p.gap.state !== 'mitigated' && (backInside || expired)) {
        out.push({ type: 'cancel', reason: backInside ? 'Price closed back inside the box' : 'Retest window expired' });
        p.gap.state = 'invalid';
        p.gap.t2 = c.t;
        this.lastNote = backInside ? 'Breakout failed — back in range' : 'No retest in time';
        this.pending = null;
      } else if (p.gap.state === 'mitigated' || expired) {
        this.pending = null;
      }
    }

    // B) the candle after a momentum breakout decides whether an imbalance exists
    if (this.breakout && i === this.breakout.index + 1) {
      const b = this.breakout;
      const prev = this.candles[b.index - 1];
      const mom = this.candles[b.index];
      const next = c;
      const gapBottom = b.dir === 'up' ? prev.h : next.h;
      const gapTop = b.dir === 'up' ? next.l : prev.l;
      this.breakout = null;
      if (gapTop > gapBottom) {
        const gap = this.addZone({ t1: prev.t, t2: null, top: gapTop, bottom: gapBottom, kind: 'fvg', state: 'armed', label: 'FVG' });
        const lvl = this.num('entryLevel');
        const atr = this.atr[i];
        const buf = this.num('slBufferAtr') * atr;
        const entry = b.dir === 'up' ? gapTop - lvl * (gapTop - gapBottom) : gapBottom + lvl * (gapTop - gapBottom);
        const stop =
          this.str('slMode') === 'imbalance'
            ? b.dir === 'up'
              ? gapBottom - buf
              : gapTop + buf
            : b.dir === 'up'
              ? Math.min(mom.l, prev.l) - buf
              : Math.max(mom.h, prev.h) + buf;
        const setup = this.buildSetup(b.dir === 'up' ? 'long' : 'short', entry, stop, this.num('rr'), i, this.num('expiryBars'), `Breakout ${b.dir === 'up' ? 'up' : 'down'} — retest of imbalance`, {
          top: gapTop,
          bottom: gapBottom,
          t1: prev.t,
        });
        if (setup) {
          this.pending = { dir: b.dir, gap, range: b.range, setup, createdIndex: i };
          this.lastNote = 'Waiting for retest of imbalance';
          out.push({ type: 'log', level: 'signal', message: `Imbalance ${fmt(gapBottom)}–${fmt(gapTop)} left by breakout. Limit armed at ${fmt(entry)}.` });
          out.push({ type: 'setup', setup });
        }
      } else {
        this.lastNote = 'Breakout left no imbalance — skipped';
        out.push({ type: 'log', level: 'info', message: 'Momentum breakout left no fair value gap. Skipped.' });
      }
      return out;
    }

    // C) range detection / extension / breakout
    const atrSlow = this.atrSlow[i - 1];
    const maxH = this.num('boxMaxAtr') * atrSlow;
    if (this.range) {
      const r = this.range;
      if (c.c <= r.top && c.c >= r.bottom) {
        // close inside → extend; wicks widen the box
        const top = Math.max(r.top, c.h);
        const bottom = Math.min(r.bottom, c.l);
        if (top - bottom > maxH * 1.25) {
          this.closeRange(c.t, 'invalid');
          this.lastNote = 'Range expanded — scanning';
        } else {
          r.top = top;
          r.bottom = bottom;
          r.zone.top = top;
          r.zone.bottom = bottom;
          r.zone.t2 = c.t;
        }
      } else {
        const dir: 'up' | 'down' = c.c > r.top ? 'up' : 'down';
        const body = Math.abs(c.c - c.o);
        const strong = body >= this.num('momentumAtr') * this.atr[i - 1] && body >= this.num('momentumBody') * (c.h - c.l) && (dir === 'up' ? c.c > c.o : c.c < c.o);
        const filter = this.str('trendFilter');
        const aligned = filter === 'none' || !this.emaReady || (dir === 'up' ? c.c > this.ema[i] : c.c < this.ema[i]);
        const range = r;
        this.closeRange(c.t, strong && aligned && !this.pending ? 'mitigated' : 'invalid');
        if (strong && aligned && !this.pending) {
          this.breakout = { dir, index: i, range };
          this.addMarker({ t: c.t, price: dir === 'up' ? c.h : c.l, kind: 'momentum', dir, label: 'Breakout' });
          this.lastNote = 'Momentum breakout — waiting for next candle';
          out.push({ type: 'log', level: 'signal', message: `Momentum breakout ${dir} of range ${fmt(range.bottom)}–${fmt(range.top)}.` });
        } else {
          this.lastNote = strong ? 'Breakout against trend — ignored' : 'Weak breakout — ignored';
        }
      }
    } else if (i > this.num('boxBars')) {
      const n = this.num('boxBars');
      let hi = -Infinity;
      let lo = Infinity;
      for (let k = i - n + 1; k <= i; k++) {
        hi = Math.max(hi, this.candles[k].h);
        lo = Math.min(lo, this.candles[k].l);
      }
      if (hi - lo <= maxH) {
        const zone = this.addZone({ t1: this.candles[i - n + 1].t, t2: c.t, top: hi, bottom: lo, kind: 'range', state: 'fresh', label: 'Range' });
        this.range = { zone, startIndex: i - n + 1, top: hi, bottom: lo };
        this.lastNote = 'Consolidation boxed — no trades inside';
      }
    }
    return out;
  }

  private closeRange(t: number, state: ZoneBox['state']) {
    if (!this.range) return;
    this.range.zone.state = state;
    if (state === 'invalid') {
      // drop failed ranges from the chart to keep it readable
      this.zones = this.zones.filter((z) => z !== this.range!.zone);
    }
    this.range = null;
  }

  activeSetup(): Setup | null {
    return this.pending && this.pending.gap.state === 'armed' ? this.pending.setup : null;
  }

  checklist(): ChecklistItem[] {
    const inRange = !!this.range;
    const hadBreak = !!this.breakout || !!this.pending;
    const p = this.pending;
    return [
      { key: 'range', label: 'Consolidation boxed', done: inRange || hadBreak, detail: this.range ? `${fmt(this.range.bottom)} – ${fmt(this.range.top)}` : hadBreak ? 'Broken' : 'Scanning' },
      { key: 'breakout', label: 'Momentum breakout', done: hadBreak, detail: hadBreak ? 'Confirmed' : this.lastNote },
      { key: 'fvg', label: 'Imbalance marked', done: !!p, detail: p ? `${fmt(p.gap.bottom)} – ${fmt(p.gap.top)}` : '—' },
      { key: 'retest', label: 'Retest / mitigation', done: p?.gap.state === 'mitigated', detail: p ? `Limit at ${fmt(p.setup.entry)}` : '—' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    return { swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })), levels: [] };
  }
}
