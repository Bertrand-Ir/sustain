import type { ChecklistItem, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../shared/types.js';
import { MarketStructure, type Swing } from '../structure.js';
import { Strategy, type Signal } from './base.js';
import { fmt, management, riskParams } from './common.js';

const mgmt = management();

const risk = riskParams(3);

export const trendPullbackMeta: StrategyMeta = {
  id: 'trend-pullback',
  name: 'Trend Pullback',
  short: 'TP',
  tagline: 'Join the trend after a pullback into demand/supply that sweeps internal liquidity.',
  market: 'Trending — price moving in waves (HH/HL or LH/LL)',
  rules: [
    'Trend confirmed by consecutive breaks of structure on a full candle close — never sideways chop.',
    'Mark the zone at the origin of the impulse that broke structure; delete it if price closes through.',
    'Wait for the pullback to sweep internal liquidity (a minor low/high formed after the break).',
    'Enter on mitigation of the zone. Stop beyond the zone, target a fixed R multiple.',
  ],
  params: [
    ...risk.specs,
    { key: 'pivotLen', label: 'Swing strength', type: 'number', min: 2, max: 10, step: 1, hint: 'Candles each side that define a structural swing.', group: 'logic' },
    { key: 'minTrendBos', label: 'Breaks to confirm trend', type: 'number', min: 1, max: 4, step: 1, hint: 'Consecutive same-direction breaks of structure required.', group: 'logic' },
    { key: 'requireSweep', label: 'Require liquidity sweep', type: 'boolean', hint: 'Only arm the entry after the pullback takes out internal liquidity.', group: 'logic' },
    { key: 'maxZoneAtr', label: 'Max zone height (ATR)', type: 'number', min: 0.5, max: 3, step: 0.1, hint: 'Refines wide zones to the extreme part.', group: 'logic' },
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 1, step: 0.05, group: 'logic' },
    { key: 'expiryBars', label: 'Zone expiry (bars)', type: 'number', min: 10, max: 300, step: 5, group: 'logic' },
    ...mgmt.specs,
  ],
  defaults: { ...risk.defaults, ...mgmt.defaults, pivotLen: 5, minTrendBos: 2, requireSweep: true, maxZoneAtr: 1.5, slBufferAtr: 0.15, expiryBars: 80 },
};

interface Poi {
  dir: 'up' | 'down';
  zone: ZoneBox;
  createdIndex: number;
  bosIndex: number;
  swept: boolean;
  armed: Setup | null;
}

export class TrendPullback extends Strategy {
  private ms: MarketStructure;
  private internal = new MarketStructure(2, 'int');
  private poi: Poi | null = null;

  constructor(params: Record<string, number | boolean | string>) {
    super(trendPullbackMeta, params);
    this.ms = new MarketStructure(this.num('pivotLen'), 'ms');
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const c = this.candles[i];
    const atr = this.atr[i];
    const { bos } = this.ms.push(this.candles, i);
    this.internal.push(this.candles, i);

    // 1) Manage the existing point of interest
    if (this.poi) {
      const p = this.poi;
      const z = p.zone;
      const blown = p.dir === 'up' ? c.c < z.bottom : c.c > z.top;
      const expired = i - p.createdIndex > this.num('expiryBars');
      const flipped = bos && bos.dir !== p.dir;
      if (blown || expired || flipped) {
        z.state = 'invalid';
        z.t2 = c.t;
        if (p.armed) out.push({ type: 'cancel', reason: blown ? 'Zone closed through — deleted' : flipped ? 'Structure flipped' : 'Zone expired' });
        if (blown) out.push({ type: 'log', level: 'info', message: `${p.dir === 'up' ? 'Demand' : 'Supply'} zone ${fmt(z.bottom)}–${fmt(z.top)} closed through. Deleted.` });
        this.poi = null;
      } else {
        const touched = p.dir === 'up' ? c.l <= z.top : c.h >= z.bottom;
        if (touched && z.state !== 'mitigated' && p.armed) z.state = 'mitigated';
        // liquidity sweep of internal structure formed after the break
        if (!p.swept) {
          const internals = this.internal.swingsSince(p.bosIndex, p.dir === 'up' ? 'low' : 'high');
          const target = internals.find((s) => (p.dir === 'up' ? s.price > z.top && c.l < s.price : s.price < z.bottom && c.h > s.price) && s.index < i);
          if (target) {
            p.swept = true;
            this.addMarker({ t: c.t, price: p.dir === 'up' ? c.l : c.h, kind: 'sweep', dir: p.dir, label: 'Sweep' });
            out.push({ type: 'log', level: 'signal', message: `Internal liquidity swept at ${fmt(target.price)} — pullback in progress.` });
          }
        }
        if (!p.armed && (p.swept || !this.bool('requireSweep')) && z.state === 'fresh') {
          const s = this.arm(p, i);
          if (s) out.push({ type: 'setup', setup: s });
        }
      }
    }

    // 2) New break of structure in an established trend → new point of interest
    if (bos && this.ms.streak >= this.num('minTrendBos')) {
      const poi = this.originZone(bos.dir, bos.swing, bos.index, atr);
      if (poi) {
        if (this.poi?.armed) out.push({ type: 'cancel', reason: 'Fresher zone formed' });
        if (this.poi) {
          this.poi.zone.state = 'invalid';
          this.poi.zone.t2 = c.t;
        }
        this.poi = poi;
        out.push({
          type: 'log',
          level: 'info',
          message: `${bos.dir === 'up' ? 'Bullish' : 'Bearish'} BOS at ${fmt(bos.swing.price)} (trend streak ${this.ms.streak}). ${bos.dir === 'up' ? 'Demand' : 'Supply'} zone marked ${fmt(poi.zone.bottom)}–${fmt(poi.zone.top)}.`,
        });
        if (!this.bool('requireSweep')) {
          const s = this.arm(poi, i);
          if (s) out.push({ type: 'setup', setup: s });
        }
      }
    }
    return out;
  }

  private originZone(dir: 'up' | 'down', broken: Swing, bosIdx: number, atr: number): Poi | null {
    // origin of the impulse = extreme candle between the broken swing and the break
    let j = -1;
    for (let k = broken.index + 1; k <= bosIdx; k++) {
      const ck = this.candles[k];
      if (j < 0 || (dir === 'up' ? ck.l < this.candles[j].l : ck.h > this.candles[j].h)) j = k;
    }
    if (j < 0) return null;
    const o = this.candles[j];
    const z = dir === 'up' ? this.clampZone(o.l, Math.max(o.o, o.c), atr, this.num('maxZoneAtr'), 'bottom') : this.clampZone(Math.min(o.o, o.c), o.h, atr, this.num('maxZoneAtr'), 'top');
    // the impulse must not have already traded back through the zone
    const zone = this.addZone({
      t1: o.t,
      t2: null,
      top: z.top,
      bottom: z.bottom,
      kind: dir === 'up' ? 'demand' : 'supply',
      state: 'fresh',
      label: dir === 'up' ? 'Demand' : 'Supply',
    });
    return { dir, zone, createdIndex: bosIdx, bosIndex: bosIdx, swept: false, armed: null };
  }

  private arm(p: Poi, i: number): Setup | null {
    const atr = this.atr[i];
    const buf = this.num('slBufferAtr') * atr;
    const z = p.zone;
    const setup =
      p.dir === 'up'
        ? this.buildSetup('long', z.top, z.bottom - buf, this.num('rr'), i, Math.max(1, this.num('expiryBars') - (i - p.createdIndex)), 'Trend pullback into demand after sweep', { top: z.top, bottom: z.bottom, t1: z.t1 })
        : this.buildSetup('short', z.bottom, z.top + buf, this.num('rr'), i, Math.max(1, this.num('expiryBars') - (i - p.createdIndex)), 'Trend pullback into supply after sweep', { top: z.top, bottom: z.bottom, t1: z.t1 });
    if (setup) {
      p.armed = setup;
      z.state = 'armed';
    }
    return setup;
  }

  activeSetup(): Setup | null {
    return this.poi?.armed && this.poi.zone.state === 'armed' ? this.poi.armed : null;
  }

  checklist(): ChecklistItem[] {
    const trendOk = this.ms.trend !== 'none' && this.ms.streak >= this.num('minTrendBos');
    const p = this.poi;
    return [
      { key: 'trend', label: 'Trend confirmed', done: trendOk, detail: this.ms.trend === 'none' ? 'No structure yet' : `${this.ms.trend === 'up' ? 'Uptrend' : 'Downtrend'} · ${this.ms.streak} BOS` },
      { key: 'zone', label: 'Zone marked', done: !!p, detail: p ? `${fmt(p.zone.bottom)} – ${fmt(p.zone.top)}` : 'Waiting for a break of structure' },
      { key: 'sweep', label: 'Liquidity swept', done: !!p?.swept || (!!p && !this.bool('requireSweep')), detail: this.bool('requireSweep') ? (p?.swept ? 'Internal liquidity taken' : 'Waiting for pullback sweep') : 'Not required' },
      { key: 'mitigation', label: 'Zone mitigation', done: p?.zone.state === 'mitigated', detail: p?.armed ? `Limit armed at ${fmt(p.armed.entry)}` : 'Not armed' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: this.ms.levels.slice(-30),
    };
  }
}
