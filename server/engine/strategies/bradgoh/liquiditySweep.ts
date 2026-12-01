import type { ChecklistItem, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../../shared/types.js';
import { MarketStructure } from '../../structure.js';
import type { Signal } from '../base.js';
import { fmt } from '../common.js';
import { AUTHOR, BradGohStrategy, BRAD_LIVE, btcSpec, pivotSpec, riskSpecs, SOURCE, withNeutral } from './shared.js';

const risk = riskSpecs({ min: 3, max: 3, def: 3 });

export const bgLiquiditySweepMeta: StrategyMeta = {
  id: 'bg-liquidity-sweep',
  name: 'Brad Goh · Liquidity Sweep Reversal',
  short: 'LS',
  author: AUTHOR,
  source: SOURCE,
  tagline: 'Let smart money spring the trap: wait for the sweep of equal/swing lows into an institutional zone, then the structure shift, and trade with the side in control.',
  market: 'Any trend, at the stop-hunts: equal lows in an uptrend, equal highs in a downtrend.',
  rules: [
    'Determine who controls order flow on the higher timeframe and only trade with them.',
    'Spot the inducement: equal lows (in an uptrend) or equal highs (in a downtrend), or clean swing lows/highs where retail stops cluster.',
    'Do not enter early at the equal lows. Wait for price to dip below them, trigger the stops, and tap into an unmitigated institutional zone underneath.',
    'Wait for the sharp reversal: a market structure shift confirming smart money absorbed the liquidity.',
    'Enter right after the sweep as price shifts off the swept zone. Stop just beyond the extreme of the sweeping candle. Target 3R.',
  ],
  params: [
    ...risk.specs,
    {
      key: 'entryMode',
      label: 'Entry',
      type: 'select',
      options: [
        { value: 'shift', label: 'Right after the shift (next candle open)' },
        { value: 'retest', label: 'Limit on a retest of the swept level' },
      ],
      hint: 'Brad: enter right after the sweep completes and price shifts off the swept zone.',
      group: 'logic',
    },
    {
      key: 'pools',
      label: 'Liquidity to sweep',
      type: 'select',
      options: [
        { value: 'any', label: 'Equal lows/highs or clean swing lows/highs' },
        { value: 'equal', label: 'Equal lows/highs only' },
      ],
      group: 'logic',
    },
    { key: 'requireZone', label: 'Sweep must tap an institutional zone', type: 'boolean', hint: 'Brad: the sweep taps into an unmitigated zone underneath (the origin of an earlier break of structure).', group: 'logic' },
    btcSpec,
    pivotSpec,
    { key: 'eqTolAtr', label: 'Equal-level tolerance (ATR)', type: 'number', min: 0.05, max: 0.5, step: 0.05, hint: 'Two swing lows this close count as equal lows.', group: 'logic' },
    { key: 'shiftBars', label: 'Candles allowed for the shift', type: 'number', min: 3, max: 60, step: 1, group: 'logic' },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 0.5, step: 0.05, group: 'logic' },
  ],
  defaults: withNeutral({ ...risk.defaults, entryMode: 'shift', pools: 'any', requireZone: true, btcAlign: true, pivotLen: 3, eqTolAtr: 0.15, shiftBars: 20, slBufferAtr: 0.05 }),
  liveOn: { ...BRAD_LIVE, timeframes: [...BRAD_LIVE.timeframes], afterBacktest: true },
};

interface Pool {
  price: number;
  index: number;
  equal: boolean;
}

interface Zone {
  dir: 'up' | 'down'; // demand (up) or supply (down)
  top: number;
  bottom: number;
  box: ZoneBox;
}

interface Sweep {
  dir: 'up' | 'down'; // the trade direction
  level: number; // the swept pool
  extreme: number; // furthest price of the sweep
  index: number;
  zone: Zone | null; // institutional zone tapped
  shiftLevel: number; // close beyond this = structure shift
}

export class BgLiquiditySweep extends BradGohStrategy {
  private internal = new MarketStructure(2, 'int');
  private lows: Pool[] = [];
  private highs: Pool[] = [];
  private inst: Zone[] = [];
  private sweep: Sweep | null = null;
  private armed: { setup: Setup; until: number } | null = null;
  private lastNote = 'Mapping liquidity';

  constructor(params: Record<string, number | boolean | string>) {
    super(bgLiquiditySweepMeta, params);
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const cs = this.candles;
    const c = cs[i];
    const atr = this.atr[i];
    const { newSwings, bos } = this.ms.push(cs, i);
    this.internal.push(cs, i);
    this.htf.push(c, this.tfMs(i));

    // institutional zones: the origin of each break of structure
    if (bos) {
      const up = bos.dir === 'up';
      let ext = -1;
      for (let k = bos.swing.index + 1; k <= i; k++) if (ext < 0 || (up ? cs[k].l < cs[ext].l : cs[k].h > cs[ext].h)) ext = k;
      if (ext >= 0) {
        const o = cs[ext];
        const z = up ? { bottom: o.l, top: Math.max(o.o, o.c) } : { top: o.h, bottom: Math.min(o.o, o.c) };
        const box = this.addZone({ t1: o.t, t2: null, ...z, kind: up ? 'demand' : 'supply', state: 'fresh', label: up ? 'Demand' : 'Supply' });
        this.inst.push({ dir: bos.dir, ...z, box });
        if (this.inst.length > 30) this.inst.shift();
      }
    }

    // liquidity pools: swing lows/highs, flagged equal when two sit within tolerance
    const tol = this.num('eqTolAtr') * atr;
    for (const s of newSwings) {
      const list = s.kind === 'low' ? this.lows : this.highs;
      const twin = list.find((p) => Math.abs(p.price - s.price) <= tol);
      if (twin) twin.equal = true;
      list.push({ price: s.price, index: s.index, equal: !!twin });
      if (list.length > 40) list.shift();
    }

    // a waiting retest order
    if (this.armed) {
      const s = this.armed.setup;
      const long = s.side === 'long';
      if (long ? c.l <= s.entry : c.h >= s.entry) this.armed = null;
      else if (i >= this.armed.until || (long ? c.c < s.sl : c.c > s.sl)) {
        this.armed = null;
        out.push({ type: 'cancel', reason: 'No retest in time' });
      }
    }

    // an active sweep: extend it, or confirm the structure shift
    const sw = this.sweep;
    if (sw) {
      const long = sw.dir === 'up';
      sw.extreme = long ? Math.min(sw.extreme, c.l) : Math.max(sw.extreme, c.h);
      if (!sw.zone) sw.zone = this.tappedZone(sw.dir, c.l, c.h, sw.level);
      if (long ? c.c > sw.shiftLevel : c.c < sw.shiftLevel) {
        this.sweep = null;
        this.addMarker({ t: c.t, price: c.c, kind: 'entry', dir: sw.dir, label: 'Shift' });
        if (this.bool('requireZone') && !sw.zone) {
          this.lastNote = 'Shift after the sweep, but no institutional zone was tapped: no trade';
          out.push({ type: 'log', level: 'info', message: this.lastNote + '.' });
        } else {
          const side = long ? 'long' : 'short';
          const blocked = this.btcBlocks(side, c.t);
          if (blocked) {
            this.lastNote = `${blocked}: no ${side}s`;
            out.push({ type: 'log', level: 'info', message: `Sweep and shift confirmed, but ${blocked.toLowerCase()}: no ${side}.` });
          } else out.push(...this.enter(sw, i));
        }
      } else if (i - sw.index > this.num('shiftBars') || (sw.zone && (long ? c.c < sw.zone.bottom : c.c > sw.zone.top))) {
        this.sweep = null;
        this.lastNote = 'Swept, but no structure shift followed';
      }
    }

    // a new sweep of liquidity, in the direction of the side in control
    const control = this.htf.trend;
    if (!this.sweep && !this.armed && control !== 'none') {
      const long = control === 'up';
      const pools = (long ? this.lows : this.highs).filter((p) => p.index < i && (this.str('pools') === 'equal' ? p.equal : true));
      const swept = pools.filter((p) => (long ? c.l < p.price : c.h > p.price));
      if (swept.length) {
        const level = long ? Math.min(...swept.map((p) => p.price)) : Math.max(...swept.map((p) => p.price));
        const list = long ? this.lows : this.highs;
        for (const p of swept) list.splice(list.indexOf(p), 1); // these stops are gone now
        // the shift level: the last internal swing high (low) before the sweep
        const shift = [...this.internal.swings].reverse().find((s) => s.index < i && s.kind === (long ? 'high' : 'low') && (long ? s.price > c.l : s.price < c.h));
        if (shift) {
          this.sweep = { dir: control, level, extreme: long ? c.l : c.h, index: i, zone: this.tappedZone(control, c.l, c.h, level), shiftLevel: shift.price };
          this.addMarker({ t: c.t, price: long ? c.l : c.h, kind: 'sweep', dir: control, label: swept.some((p) => p.equal) ? 'Equal lows swept' : 'Sweep' });
          this.lastNote = `Liquidity swept at ${fmt(level)}: waiting for a close ${long ? 'above' : 'below'} ${fmt(shift.price)}`;
          out.push({ type: 'log', level: 'signal', message: this.lastNote + '.' });
        }
      }
    }

    // zones are used up once touched outside a sweep
    for (const z of this.inst) if (z.box.state === 'fresh' && (z.dir === 'up' ? c.l <= z.top : c.h >= z.bottom) && this.sweep?.zone !== z) ((z.box.state = 'mitigated'), (z.box.t2 = c.t));
    this.inst = this.inst.filter((z) => z.box.state === 'fresh' || this.sweep?.zone === z);
    return out;
  }

  /** An unmitigated institutional zone underneath (above) the swept level that this candle reached. */
  private tappedZone(dir: 'up' | 'down', low: number, high: number, level: number): Zone | null {
    return this.inst.find((z) => z.dir === dir && z.box.state === 'fresh' && (dir === 'up' ? z.top < level && low <= z.top : z.bottom > level && high >= z.bottom)) ?? null;
  }

  private enter(sw: Sweep, i: number): Signal[] {
    const c = this.candles[i];
    const long = sw.dir === 'up';
    const buf = this.num('slBufferAtr') * this.atr[i];
    const stop = long ? sw.extreme - buf : sw.extreme + buf;
    const rr = this.num('rr');
    const zone = sw.zone ? { top: sw.zone.top, bottom: sw.zone.bottom, t1: sw.zone.box.t1 } : undefined;
    if (sw.zone) ((sw.zone.box.state = 'mitigated'), (sw.zone.box.t2 = c.t));
    if (this.str('entryMode') === 'retest') {
      const s = this.buildSetup(long ? 'long' : 'short', sw.level, stop, rr, i, 20, 'Retest of the swept level after a liquidity sweep and structure shift', zone);
      if (!s || (long ? s.sl >= s.entry : s.sl <= s.entry)) return [];
      this.armed = { setup: s, until: i + 20 };
      this.lastNote = `Limit ${s.side} at the swept level ${fmt(s.entry)}`;
      return [{ type: 'setup', setup: s }];
    }
    // right after the shift: enter at the next candle's open
    const tf = this.tfMs(i);
    const risk = Math.abs(c.c - stop);
    if (!(risk > 0)) return [];
    const s: Setup = {
      id: this.id('s'),
      side: long ? 'long' : 'short',
      entry: c.c,
      sl: stop,
      tp: long ? c.c + rr * risk : c.c - rr * risk,
      market: true,
      createdAt: c.t + tf,
      expiresAt: c.t + 2 * tf,
      reason: `Liquidity sweep${sw.zone ? ' into an institutional zone' : ''}, then a structure shift`,
      zone,
    };
    this.lastNote = `Entering ${s.side} after the shift`;
    return [{ type: 'setup', setup: s }];
  }

  activeSetup(): Setup | null {
    return this.armed?.setup ?? null;
  }

  checklist(): ChecklistItem[] {
    const control = this.htf.trend;
    const sw = this.sweep;
    const pools = control === 'up' ? this.lows : control === 'down' ? this.highs : [];
    return [
      { key: 'control', label: 'Side in control (higher timeframe)', done: control !== 'none', detail: control === 'none' ? 'Unclear' : control === 'up' ? 'Buyers' : 'Sellers' },
      { key: 'pools', label: 'Equal / swing lows mapped', done: pools.length > 0, detail: `${pools.length} pools · ${pools.filter((p) => p.equal).length} equal` },
      { key: 'sweep', label: 'Swept into an institutional zone', done: !!sw, detail: sw ? `Swept ${fmt(sw.level)}${sw.zone ? ' into a zone' : ''}` : this.lastNote },
      { key: 'shift', label: 'Structure shift · enter · 3R', done: false, detail: sw ? `Needs a close ${sw.dir === 'up' ? 'above' : 'below'} ${fmt(sw.shiftLevel)}` : this.armed ? `Limit at ${fmt(this.armed.setup.entry)}` : '—' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    const liq = [...this.lows.map((p) => ({ ...p, dir: 'down' as const })), ...this.highs.map((p) => ({ ...p, dir: 'up' as const }))].slice(-12);
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: [
        ...this.ms.levels.slice(-20),
        ...liq.map((p, k) => ({ id: `liq-${k}-${p.index}`, t1: this.candles[p.index]?.t ?? 0, t2: this.candles[this.candles.length - 1].t, price: p.price, kind: 'liquidity' as const, dir: p.dir, label: p.equal ? 'Equal' : '$' })),
      ],
    };
  }
}
