import type { ChecklistItem, Overlays, ParamValues, Setup, StrategyMeta, ZoneBox } from '../../../../shared/types.js';
import { MarketStructure } from '../../structure.js';
import { Strategy, type Signal } from '../base.js';
import { HigherTimeframe } from '../bradgoh/shared.js';
import { fmt } from '../common.js';

/**
 * Craig Percoco's 15-minute + 1-minute scalping model (Inevitrade), from his rules only.
 * Runs on 1-minute candles and builds the 15-minute chart from them (a 15m candle counts once its
 * last minute has closed, so there is no lookahead).
 *
 * Not automated: his hand-drawn "liquidity inflection" trendlines and reading volume at session opens.
 */
const DAY = 86_400_000;

const NEUTRAL: ParamValues = { trendGate: 'off', volGate: 'off', entryStyle: 'limit', minStopAtr: 0, breakEvenR: 0 };

export const cpScalpMeta: StrategyMeta = {
  id: 'cp-scalp',
  name: 'Craig Percoco · 15m/1m Scalping Model',
  short: 'CP',
  author: 'Craig Percoco',
  source: 'Craig Percoco (Inevitrade) — 15-minute + 1-minute scalping model',
  tagline: 'A 15-minute point of interest, then a 1-minute change of character; enter at the 50% of the 1-minute fair value gap in discount, move to break-even on the next break of structure, aim for 4R.',
  market: 'Intraday reversals at 15-minute points of interest, on the 1-minute chart. A low win rate (≈1 in 4) paid by large winners.',
  timeframes: ['1m'],
  rules: [
    '15-minute chart for direction and context; 1-minute chart for the entry (about fifteen 1m candles make one 15m candle).',
    'Step 1: price reaches and reacts off a 15-minute point of interest: an unmitigated 15m fair value gap (or the previous day high/low). Then a 1-minute change of character in the direction of the reaction.',
    'Step 2: the 1-minute fair value gap left by that shift must sit in discount for buys (below 50% of the swing, ideally on the 61.8% level), premium for sells.',
    'Step 3: entry at the 50% midpoint of the 1-minute gap (consequential encroachment).',
    'Step 4: stop outside the institutional zone: beyond the sweep (the swing extreme) or beyond the order block. Never inside the zone.',
    'Step 5: when price breaks structure in your favour, move the stop to break-even. Target 1:4, or trail toward the next 15-minute gap.',
  ],
  params: [
    { key: 'riskPct', label: 'Risk per trade', type: 'number', min: 0.5, max: 2, step: 0.1, hint: '% of the market’s balance lost if the stop is hit.', group: 'risk' },
    { key: 'rr', label: 'Target', type: 'number', min: 2, max: 8, step: 0.5, hint: 'Craig: 1:4 is his benchmark.', group: 'risk' },
    { key: 'leverage', label: 'Leverage', type: 'number', min: 1, max: 3, step: 1, group: 'risk' },
    {
      key: 'poi',
      label: '15-minute point of interest',
      type: 'select',
      options: [
        { value: 'fvg', label: 'Unmitigated 15m fair value gap' },
        { value: 'fvg+pd', label: '15m gap, or previous day high/low' },
      ],
      group: 'logic',
    },
    {
      key: 'discount',
      label: 'Gap location (Fibonacci)',
      type: 'select',
      options: [
        { value: 'half', label: 'Discount: below 50% of the swing' },
        { value: 'golden', label: 'On the 61.8% level' },
        { value: 'off', label: 'Anywhere' },
      ],
      hint: 'For buys, the gap’s midpoint must be in the lower half of the swing (discount); mirror for sells.',
      group: 'logic',
    },
    {
      key: 'stopAt',
      label: 'Stop',
      type: 'select',
      options: [
        { value: 'sweep', label: 'Beyond the sweep (swing extreme)' },
        { value: 'ob', label: 'Beyond the order block' },
      ],
      group: 'logic',
    },
    {
      key: 'breakEven',
      label: 'Break-even',
      type: 'select',
      options: [
        { value: 'bos', label: 'On the next break of structure in my favour' },
        { value: 'off', label: 'Never' },
      ],
      group: 'logic',
    },
    {
      key: 'exitStyle',
      label: 'Exit',
      type: 'select',
      options: [
        { value: 'target', label: 'Fixed target (R)' },
        { value: 'trail', label: 'Trail the stop' },
      ],
      hint: 'Craig trails his biggest winners (one went +19R).',
      group: 'logic',
    },
    { key: 'trailAtr', label: 'Trailing distance (ATR)', type: 'number', min: 1, max: 10, step: 0.5, group: 'logic' },
    {
      key: 'session',
      label: 'Hours',
      type: 'select',
      options: [
        { value: 'all', label: 'Any time' },
        { value: 'ldn-ny', label: 'London + New York (07:00–21:00 UTC)' },
      ],
      hint: 'Craig watches the volume that comes in at the session opens.',
      group: 'logic',
    },
    { key: 'chochBars', label: 'Minutes for the change of character', type: 'number', min: 5, max: 120, step: 5, hint: 'How long after reaching the 15m zone the 1m change of character may come.', group: 'logic' },
    { key: 'pivotLen', label: 'Swing size (1m)', type: 'number', min: 2, max: 6, step: 1, group: 'logic' },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 1, step: 0.05, group: 'logic' },
  ],
  defaults: { ...NEUTRAL, riskPct: 1, rr: 4, leverage: 2, poi: 'fvg', discount: 'half', stopAt: 'sweep', breakEven: 'bos', exitStyle: 'target', trailAtr: 6, session: 'all', chochBars: 30, pivotLen: 3, slBufferAtr: 0.1 },
  liveOn: {
    symbols: ['BTCUSDT', 'ETHUSDT'],
    timeframes: ['1m'],
    afterBacktest: true,
    requireEdge: true,
    why: 'Craig: one model, one market, a few pairs. Live on Bitcoin and Ethereum (1-minute), and only if the backtest on those markets, all together, makes money.',
  },
};

interface HtfGap {
  dir: 'up' | 'down';
  top: number;
  bottom: number;
  box: ZoneBox;
}

interface Poi {
  dir: 'up' | 'down';
  index: number;
  label: string;
  extreme: number; // furthest price since the tap (the sweep)
  extremeIndex: number;
}

export class CpScalp extends Strategy {
  private ms: MarketStructure;
  private htf = new HigherTimeframe(3);
  private gaps: HtfGap[] = [];
  private day = -1;
  private dayHi = -Infinity;
  private dayLo = Infinity;
  private pdh: number | null = null;
  private pdl: number | null = null;
  private poi: Poi | null = null;
  private armed: { setup: Setup; until: number } | null = null;
  private guard: { side: 'long' | 'short'; until: number } | null = null; // break-even watch
  private lastNote = 'Waiting for price to reach a 15-minute point of interest';

  constructor(params: Record<string, number | boolean | string>) {
    super(cpScalpMeta, params);
    this.ms = new MarketStructure(this.num('pivotLen'), 'ms');
  }

  trendState() {
    return this.ms.trend;
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const cs = this.candles;
    const c = cs[i];
    const tf = c.t - cs[i - 1].t;
    const { bos } = this.ms.push(cs, i);

    // the 15-minute chart and its fair value gaps
    const before = this.htf.candles.length;
    this.htf.push(c, tf);
    if (this.htf.candles.length > before) this.onHtfClose();

    // previous day high / low
    const d = Math.floor(c.t / DAY);
    if (d !== this.day) {
      if (this.day >= 0) ((this.pdh = this.dayHi), (this.pdl = this.dayLo));
      this.day = d;
      this.dayHi = c.h;
      this.dayLo = c.l;
    } else {
      this.dayHi = Math.max(this.dayHi, c.h);
      this.dayLo = Math.min(this.dayLo, c.l);
    }

    // Step 5: break-even on the next break of structure in the trade's favour
    if (this.guard) {
      if (i > this.guard.until) this.guard = null;
      else if (bos && bos.dir === (this.guard.side === 'long' ? 'up' : 'down')) out.push({ type: 'protect', side: this.guard.side, price: c.c, reason: `1-minute break of structure at ${fmt(bos.swing.price)}` });
    }

    // a resting order: filled, invalidated or too late
    const a = this.armed;
    if (a) {
      const long = a.setup.side === 'long';
      if (long ? c.l <= a.setup.entry : c.h >= a.setup.entry) this.armed = null;
      else if ((long ? c.c < a.setup.sl : c.c > a.setup.sl) || i >= a.until) {
        this.armed = null;
        out.push({ type: 'cancel', reason: 'The gap was not retested in time' });
      }
    }

    // Step 1: price reaches a 15-minute point of interest
    if (!this.poi && !this.armed) {
      const tapped = this.gaps.find((g) => (g.dir === 'up' ? c.l <= g.top : c.h >= g.bottom));
      if (tapped) {
        tapped.box.state = 'mitigated';
        tapped.box.t2 = c.t;
        this.gaps = this.gaps.filter((g) => g !== tapped);
        this.startPoi(tapped.dir, i, `15m ${tapped.dir === 'up' ? 'bullish' : 'bearish'} gap`);
      } else if (this.str('poi') === 'fvg+pd') {
        if (this.pdl !== null && c.l < this.pdl) this.startPoi('up', i, 'previous day low');
        else if (this.pdh !== null && c.h > this.pdh) this.startPoi('down', i, 'previous day high');
      }
      const started = this.poi as Poi | null;
      if (started) {
        this.lastNote = `Price reached a ${started.label}: waiting for a 1-minute change of character`;
        out.push({ type: 'log', level: 'signal', message: `${this.lastNote}.` });
      }
    }
    // gaps closed through are gone
    for (const g of this.gaps) if (g.dir === 'up' ? c.c < g.bottom : c.c > g.top) ((g.box.state = 'invalid'), (g.box.t2 = c.t));
    this.gaps = this.gaps.filter((g) => g.box.state === 'fresh');

    // Steps 2–4: the 1-minute change of character, its gap in discount, the entry
    const p = this.poi;
    if (p && p.index !== i) {
      const long = p.dir === 'up';
      if (long ? c.l < p.extreme : c.h > p.extreme) ((p.extreme = long ? c.l : c.h), (p.extremeIndex = i));
      if (bos && bos.choch && bos.dir === p.dir) {
        this.poi = null;
        out.push(...this.entry(p, i));
      } else if (i - p.index > this.num('chochBars')) {
        this.poi = null;
        this.lastNote = 'No 1-minute change of character in time';
      }
    }
    return out;
  }

  private startPoi(dir: 'up' | 'down', i: number, label: string) {
    const c = this.candles[i];
    this.poi = { dir, index: i, label, extreme: dir === 'up' ? c.l : c.h, extremeIndex: i };
    this.addMarker({ t: c.t, price: dir === 'up' ? c.l : c.h, kind: 'sweep', dir, label: '15m POI' });
  }

  private onHtfClose() {
    const h = this.htf.candles;
    if (h.length < 3) return;
    const [c1, c2, c3] = h.slice(-3);
    const gap = c3.l > c1.h ? { dir: 'up' as const, bottom: c1.h, top: c3.l } : c3.h < c1.l ? { dir: 'down' as const, top: c1.l, bottom: c3.h } : null;
    if (!gap) return;
    const box = this.addZone({ t1: c2.t, t2: null, top: gap.top, bottom: gap.bottom, kind: 'fvg', state: 'fresh', label: '15m gap' });
    this.gaps.push({ ...gap, box });
    if (this.gaps.length > 30) this.gaps.shift();
  }

  private entry(p: Poi, i: number): Signal[] {
    const cs = this.candles;
    const c = cs[i];
    const long = p.dir === 'up';
    const lo = p.extremeIndex;
    // the swing: from the sweep extreme to the furthest point of the shift
    let far = long ? -Infinity : Infinity;
    for (let k = lo; k <= i; k++) far = long ? Math.max(far, cs[k].h) : Math.min(far, cs[k].l);
    const swingLo = long ? p.extreme : far;
    const swingHi = long ? far : p.extreme;
    const range = swingHi - swingLo;
    if (!(range > 0)) return [];
    // 1-minute fair value gaps the shift left behind
    const found: { top: number; bottom: number; k: number }[] = [];
    for (let k = Math.max(lo + 1, 1); k < i; k++) {
      const a = cs[k - 1];
      const b = cs[k + 1];
      if (long ? b.l > a.h : b.h < a.l) found.push(long ? { bottom: a.h, top: b.l, k } : { top: a.l, bottom: b.h, k });
    }
    const mode = this.str('discount');
    const golden = long ? swingHi - 0.618 * range : swingLo + 0.618 * range;
    const half = swingLo + 0.5 * range;
    const ok = found.filter((g) => {
      const mid = (g.top + g.bottom) / 2;
      if (mode === 'half') return long ? mid <= half : mid >= half;
      if (mode === 'golden') return g.bottom <= golden && g.top >= golden;
      return true;
    });
    const gap = ok[ok.length - 1];
    if (!gap) {
      this.lastNote = found.length ? 'Change of character, but its 1-minute gap is not in discount' : 'Change of character without a 1-minute gap';
      return [{ type: 'log', level: 'info', message: `${this.lastNote}: no trade.` }];
    }
    if (this.str('session') === 'ldn-ny') {
      const h = new Date(c.t).getUTCHours();
      if (h < 7 || h >= 21) {
        this.lastNote = 'Setup outside London and New York hours: no trade';
        return [{ type: 'log', level: 'info', message: `${this.lastNote}.` }];
      }
    }
    const entry = (gap.top + gap.bottom) / 2;
    const buf = this.num('slBufferAtr') * this.atr[i];
    let stop = long ? p.extreme - buf : p.extreme + buf;
    if (this.str('stopAt') === 'ob') {
      // order block: the last opposite candle before the displacement
      for (let k = gap.k - 1; k >= Math.max(0, lo - 3); k--) {
        const o = cs[k];
        if (long ? o.c < o.o : o.c > o.o) {
          stop = long ? o.l - buf : o.h + buf;
          break;
        }
      }
    }
    if (long ? stop >= entry : stop <= entry) return [];
    const box = this.addZone({ t1: cs[gap.k].t, t2: null, top: gap.top, bottom: gap.bottom, kind: 'fvg', state: 'armed', label: '1m gap · 50%' });
    const s = this.buildSetup(long ? 'long' : 'short', entry, stop, this.num('rr'), i, 30, `${p.label}, 1m change of character, 50% of the 1m gap`, { top: box.top, bottom: box.bottom, t1: box.t1 });
    if (!s) return [];
    this.armed = { setup: s, until: i + 30 };
    if (this.str('breakEven') === 'bos') this.guard = { side: s.side, until: i + 600 };
    this.lastNote = `Limit ${s.side} at the 50% of the 1m gap, ${fmt(entry)}`;
    return [{ type: 'setup', setup: s }];
  }

  activeSetup(): Setup | null {
    return this.armed?.setup ?? null;
  }

  checklist(): ChecklistItem[] {
    const p = this.poi;
    return [
      { key: 'poi', label: '15m point of interest reached', done: !!p || !!this.armed, detail: p ? p.label : `${this.gaps.length} open 15m gaps` },
      { key: 'choch', label: '1m change of character', done: !!this.armed, detail: p ? 'Waiting' : '—' },
      { key: 'gap', label: '1m gap in discount', done: !!this.armed, detail: this.lastNote },
      { key: 'entry', label: 'Entry at 50% · break-even on BOS · 4R', done: false, detail: this.armed ? `Limit at ${fmt(this.armed.setup.entry)}` : '—' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    const last = this.candles[this.candles.length - 1]?.t ?? 0;
    const pd = [
      ...(this.pdh !== null ? [{ id: 'pdh', t1: this.day * DAY - DAY, t2: last, price: this.pdh, kind: 'liquidity' as const, dir: 'up' as const, label: 'PDH' }] : []),
      ...(this.pdl !== null ? [{ id: 'pdl', t1: this.day * DAY - DAY, t2: last, price: this.pdl, kind: 'liquidity' as const, dir: 'down' as const, label: 'PDL' }] : []),
    ];
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: [...this.ms.levels.slice(-30), ...pd],
    };
  }
}
