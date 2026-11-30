import type { ChecklistItem, LevelLine, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../shared/types.js';
import { MarketStructure, type Swing } from '../structure.js';
import { Strategy, type Signal } from './base.js';
import { fmt, management, riskParams } from './common.js';

const mgmt = management();

const risk = riskParams(3);

export const liquiditySweepMeta: StrategyMeta = {
  id: 'liquidity-sweep',
  name: 'Liquidity Sweep Reversal',
  short: 'LS',
  tagline: 'Let price hunt the stops, wait for the shift, enter where the sweep came from.',
  market: 'Turning points — stop hunts at equal / swing highs and lows',
  rules: [
    'Map liquidity pools: swing lows/highs and equal lows/highs where stops cluster.',
    'A sweep is a wick through the pool that closes back inside — a sharp rejection.',
    'Require a market-structure shift: a close beyond the last internal swing after the sweep.',
    'Enter on mitigation of the zone that swept liquidity. Stop beyond the sweep extreme, target 3R.',
  ],
  params: [
    ...risk.specs,
    { key: 'pivotLen', label: 'Pool swing strength', type: 'number', min: 2, max: 10, step: 1, hint: 'Candles each side that make a swing a liquidity pool.', group: 'logic' },
    { key: 'eqTolAtr', label: 'Equal-level tolerance (ATR)', type: 'number', min: 0.05, max: 0.5, step: 0.05, group: 'logic' },
    { key: 'shiftBars', label: 'Bars allowed for shift', type: 'number', min: 3, max: 60, step: 1, group: 'logic' },
    { key: 'requireCounterTrend', label: 'Only against prior trend', type: 'boolean', hint: 'Confluence: only take sweeps that reverse the prevailing structure.', group: 'logic' },
    { key: 'maxZoneAtr', label: 'Max zone height (ATR)', type: 'number', min: 0.5, max: 3, step: 0.1, group: 'logic' },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 1, step: 0.05, group: 'logic' },
    { key: 'expiryBars', label: 'Mitigation window (bars)', type: 'number', min: 5, max: 200, step: 5, group: 'logic' },
    ...mgmt.specs,
  ],
  defaults: { ...risk.defaults, ...mgmt.defaults, pivotLen: 3, eqTolAtr: 0.15, shiftBars: 20, requireCounterTrend: false, maxZoneAtr: 1.2, slBufferAtr: 0.1, expiryBars: 40 },
};

interface Pool {
  swing: Swing;
  equal: boolean;
  line: LevelLine;
}

interface SweepCandidate {
  dir: 'up' | 'down'; // direction of the expected reversal
  index: number;
  extreme: number;
  pool: Pool;
  shiftLevel: number;
  deadline: number;
}

interface Armed {
  dir: 'up' | 'down';
  zone: ZoneBox;
  setup: Setup;
  createdIndex: number;
  extreme: number;
}

export class LiquiditySweep extends Strategy {
  private ms: MarketStructure;
  private internal = new MarketStructure(2, 'int');
  private pools: Pool[] = [];
  private spent: LevelLine[] = [];
  private candidate: SweepCandidate | null = null;
  private armed: Armed | null = null;
  private status = 'Mapping liquidity';

  constructor(params: Record<string, number | boolean | string>) {
    super(liquiditySweepMeta, params);
    this.ms = new MarketStructure(this.num('pivotLen'), 'ms');
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const c = this.candles[i];
    const atr = this.atr[i];
    const trendBefore = this.ms.trend;
    const { newSwings } = this.ms.push(this.candles, i);
    this.internal.push(this.candles, i);

    // map new pools
    for (const s of newSwings) {
      const tol = this.num('eqTolAtr') * atr;
      const twin = this.pools.find((p) => p.swing.kind === s.kind && Math.abs(p.swing.price - s.price) <= tol);
      if (twin) twin.equal = true;
      const line: LevelLine = { id: this.id('liq'), t1: s.t, t2: c.t, price: s.price, kind: 'liquidity', dir: s.kind === 'low' ? 'down' : 'up', label: '' };
      this.pools.push({ swing: s, equal: !!twin, line });
      if (twin) twin.line.label = s.kind === 'low' ? 'EQL' : 'EQH';
      if (twin) line.label = s.kind === 'low' ? 'EQL' : 'EQH';
    }
    if (this.pools.length > 24) this.pools.splice(0, this.pools.length - 24);
    for (const p of this.pools) p.line.t2 = c.t;

    // manage armed order
    if (this.armed) {
      const a = this.armed;
      const touched = a.dir === 'up' ? c.l <= a.zone.top : c.h >= a.zone.bottom;
      const blown = a.dir === 'up' ? c.c < a.extreme : c.c > a.extreme;
      const expired = i - a.createdIndex > this.num('expiryBars');
      if (touched && a.zone.state === 'armed') {
        a.zone.state = 'mitigated';
        a.zone.t2 = c.t;
        this.armed = null;
        this.status = 'Zone mitigated';
      } else if (blown || expired) {
        a.zone.state = 'invalid';
        a.zone.t2 = c.t;
        out.push({ type: 'cancel', reason: blown ? 'Sweep extreme taken out' : 'Mitigation window expired' });
        this.armed = null;
        this.status = 'Mapping liquidity';
      }
    }

    // track candidate sweep → structure shift
    if (this.candidate) {
      const k = this.candidate;
      const newExtreme = k.dir === 'up' ? c.l < k.extreme : c.h > k.extreme;
      if (newExtreme && (k.dir === 'up' ? c.c < k.pool.swing.price : c.c > k.pool.swing.price)) {
        this.candidate = null; // it wasn't a sweep, it was a breakdown
        this.status = 'Pool broke — not a sweep';
      } else {
        if (newExtreme) k.extreme = k.dir === 'up' ? c.l : c.h;
        const shifted = k.dir === 'up' ? c.c > k.shiftLevel : c.c < k.shiftLevel;
        if (shifted) {
          this.levelsShift.push({ id: this.id('mss'), t1: this.candles[k.index].t, t2: c.t, price: k.shiftLevel, kind: 'choch', dir: k.dir, label: 'MSS' });
          if (this.levelsShift.length > 30) this.levelsShift.shift();
          const sc = this.candles[k.index];
          const z = k.dir === 'up' ? this.clampZone(k.extreme, Math.max(sc.o, sc.c), atr, this.num('maxZoneAtr'), 'bottom') : this.clampZone(Math.min(sc.o, sc.c), k.extreme, atr, this.num('maxZoneAtr'), 'top');
          const zone = this.addZone({ t1: sc.t, t2: null, top: z.top, bottom: z.bottom, kind: k.dir === 'up' ? 'demand' : 'supply', state: 'armed', label: 'Sweep zone' });
          const buf = this.num('slBufferAtr') * atr;
          const setup =
            k.dir === 'up'
              ? this.buildSetup('long', z.top, k.extreme - buf, this.num('rr'), i, this.num('expiryBars'), 'Sell-side liquidity swept, structure shifted up', { top: z.top, bottom: z.bottom, t1: sc.t })
              : this.buildSetup('short', z.bottom, k.extreme + buf, this.num('rr'), i, this.num('expiryBars'), 'Buy-side liquidity swept, structure shifted down', { top: z.top, bottom: z.bottom, t1: sc.t });
          this.candidate = null;
          if (setup) {
            if (this.armed) {
              this.armed.zone.state = 'invalid';
              out.push({ type: 'cancel', reason: 'Fresher sweep zone' });
            }
            this.armed = { dir: k.dir, zone, setup, createdIndex: i, extreme: k.extreme };
            this.status = 'Waiting for mitigation';
            out.push({ type: 'log', level: 'signal', message: `Market structure shift ${k.dir} through ${fmt(k.shiftLevel)}. Sweep zone ${fmt(z.bottom)}–${fmt(z.top)} armed.` });
            out.push({ type: 'setup', setup });
          }
        } else if (i > k.deadline) {
          this.candidate = null;
          this.status = 'No shift after sweep';
        }
      }
    }

    // detect a fresh sweep: wick through a pool, close back inside
    if (!this.candidate) {
      let best: Pool | null = null;
      let dir: 'up' | 'down' | null = null;
      for (const p of this.pools) {
        if (p.swing.index >= i) continue;
        if (p.swing.kind === 'low' && c.l < p.swing.price && c.c > p.swing.price) {
          if (!best || dir !== 'up' || p.swing.price < best.swing.price) ((best = p), (dir = 'up'));
        } else if (p.swing.kind === 'high' && c.h > p.swing.price && c.c < p.swing.price && !(best && dir === 'up')) {
          if (!best || p.swing.price > best.swing.price) ((best = p), (dir = 'down'));
        }
      }
      // pools that were closed through are spent
      this.pools = this.pools.filter((p) => {
        const gone = p.swing.kind === 'low' ? c.l < p.swing.price : c.h > p.swing.price;
        if (gone) {
          p.line.t2 = c.t;
          this.spent.push(p.line);
          if (this.spent.length > 20) this.spent.shift();
        }
        return !gone;
      });
      if (best && dir) {
        const counterOk = !this.bool('requireCounterTrend') || (dir === 'up' ? trendBefore === 'down' : trendBefore === 'up');
        const shiftSwing = this.internalBefore(dir === 'up' ? 'high' : 'low', i);
        if (counterOk && shiftSwing) {
          this.candidate = {
            dir,
            index: i,
            extreme: dir === 'up' ? c.l : c.h,
            pool: best,
            shiftLevel: shiftSwing.price,
            deadline: i + this.num('shiftBars'),
          };
          this.addMarker({ t: c.t, price: dir === 'up' ? c.l : c.h, kind: 'sweep', dir, label: best.equal ? (dir === 'up' ? 'EQL sweep' : 'EQH sweep') : 'Sweep' });
          this.status = 'Sweep — waiting for structure shift';
          out.push({ type: 'log', level: 'signal', message: `${dir === 'up' ? 'Sell-side' : 'Buy-side'} liquidity swept at ${fmt(best.swing.price)}${best.equal ? ' (equal levels)' : ''}. Watching for a shift through ${fmt(shiftSwing.price)}.` });
        }
      }
    }
    return out;
  }

  private levelsShift: LevelLine[] = [];

  private internalBefore(kind: 'high' | 'low', i: number): Swing | null {
    const list = this.internal.swings;
    for (let j = list.length - 1; j >= 0; j--) if (list[j].kind === kind && list[j].index < i) return list[j];
    return null;
  }

  activeSetup(): Setup | null {
    return this.armed && this.armed.zone.state === 'armed' ? this.armed.setup : null;
  }

  checklist(): ChecklistItem[] {
    const control = this.ms.trend === 'none' ? 'Undetermined' : this.ms.trend === 'up' ? 'Buyers in control' : 'Sellers in control';
    const k = this.candidate;
    const a = this.armed;
    return [
      { key: 'control', label: 'Who is in control', done: this.ms.trend !== 'none', detail: control },
      { key: 'pools', label: 'Liquidity mapped', done: this.pools.length > 0, detail: `${this.pools.length} pools · ${this.pools.filter((p) => p.equal).length} equal` },
      { key: 'sweep', label: 'Liquidity swept', done: !!k || !!a, detail: k ? `Swept ${fmt(k.pool.swing.price)}` : a ? 'Done' : 'Waiting' },
      { key: 'shift', label: 'Structure shift', done: !!a, detail: k ? `Needs close ${k.dir === 'up' ? 'above' : 'below'} ${fmt(k.shiftLevel)}` : a ? 'Confirmed' : '—' },
      { key: 'mitigation', label: 'Zone mitigation', done: false, detail: a ? `Limit at ${fmt(a.setup.entry)}` : this.status },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: [...this.pools.map((p) => p.line), ...this.spent.slice(-8), ...this.levelsShift.slice(-12)],
    };
  }
}
