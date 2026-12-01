import type { ChecklistItem, Overlays, Setup, StrategyMeta, ZoneBox } from '../../../../shared/types.js';
import { MarketStructure, type BosEvent } from '../../structure.js';
import type { Signal } from '../base.js';
import { fmt } from '../common.js';
import { AUTHOR, BradGohStrategy, BRAD_LIVE, btcSpec, pivotSpec, riskSpecs, SOURCE, withNeutral } from './shared.js';

const risk = riskSpecs({ min: 2, max: 3, def: 3 });

export const bgTrendPullbackMeta: StrategyMeta = {
  id: 'bg-trend-pullback',
  name: 'Brad Goh · Trend Pullback',
  short: 'TP',
  author: AUTHOR,
  source: SOURCE,
  tagline: 'Trending market: after a close-confirmed break of structure, buy the pullback into demand once it sweeps liquidity (mirror for shorts).',
  market: 'Trending — higher highs and higher lows (or lower highs and lower lows). Never sideways.',
  rules: [
    'Trend: higher highs and higher lows, and a Break of Structure confirmed by a full candle BODY close above the prior swing high. A wick through it is only a sweep.',
    'In an uptrend only buys, never shorts. Mark the demand zones: from the extreme low that started the break up to any continuation zones inside the impulse.',
    'Never buy the top of the leg. If price closes straight through a nearer demand zone, delete that zone: sellers are still in control.',
    'Liquidity sweep is mandatory: a zone is only traded when an obvious swing low sits above it, so price must take those stops before it can reach the zone.',
    'Entry on mitigation of the zone. Stop safely below the zone. Target 2R to 3R.',
  ],
  params: [
    ...risk.specs,
    {
      key: 'zoneMode',
      label: 'Zone',
      type: 'select',
      options: [
        { value: 'full', label: 'Full pivot range' },
        { value: 'refined', label: 'Refined to the origin candle' },
      ],
      hint: 'Brad: mark the full pivot, or refine it to the candle where sellers flipped to buyers.',
      group: 'logic',
    },
    btcSpec,
    pivotSpec,
    { key: 'slBufferAtr', label: 'Stop buffer (ATR)', type: 'number', min: 0, max: 0.5, step: 0.05, hint: '"Safely below the zone": a small cushion past the zone, in ATR.', group: 'logic' },
  ],
  defaults: withNeutral({ ...risk.defaults, zoneMode: 'full', btcAlign: true, pivotLen: 3, slBufferAtr: 0.1 }),
  liveOn: { ...BRAD_LIVE, timeframes: [...BRAD_LIVE.timeframes], afterBacktest: true },
};

interface Zone {
  box: ZoneBox;
  pivot: number; // index of the pivot candle
}

interface Leg {
  dir: 'up' | 'down';
  bos: number; // index of the break candle
  zones: Zone[]; // nearest to price first
  armed: { zone: Zone; setup: Setup } | null;
}

export class BgTrendPullback extends BradGohStrategy {
  /** Small swings inside the move: the "obvious" stops that must be swept. */
  private internal = new MarketStructure(2, 'int');
  private leg: Leg | null = null;
  private lastNote = 'Waiting for a trend';

  constructor(params: Record<string, number | boolean | string>) {
    super(bgTrendPullbackMeta, params);
  }

  protected onCandle(i: number): Signal[] {
    const out: Signal[] = [];
    const c = this.candles[i];
    const { bos } = this.ms.push(this.candles, i);
    this.internal.push(this.candles, i);

    // 1) the active leg: zones that fail are deleted; a touched zone is used up
    const leg = this.leg;
    if (leg) {
      const up = leg.dir === 'up';
      if (leg.armed) {
        const z = leg.armed.zone.box;
        if (up ? c.l <= z.top : c.h >= z.bottom) {
          // mitigated: the order fills (or the move came and went); either way this leg is done
          z.state = 'mitigated';
          z.t2 = c.t;
          this.leg = null;
          this.lastNote = 'Zone mitigated';
        }
      }
      if (this.leg) {
        for (const z of [...leg.zones]) {
          // touched while not armed (no liquidity yet, or Bitcoin disagreed): no longer unmitigated
          if (leg.armed?.zone !== z && (up ? c.l <= z.box.top : c.h >= z.box.bottom) && !(up ? c.c < z.box.bottom : c.c > z.box.top)) {
            z.box.state = 'mitigated';
            z.box.t2 = c.t;
            leg.zones = leg.zones.filter((x) => x !== z);
            continue;
          }
          if (up ? c.c < z.box.bottom : c.c > z.box.top) {
            z.box.state = 'invalid';
            z.box.t2 = c.t;
            leg.zones = leg.zones.filter((x) => x !== z);
            if (leg.armed?.zone === z) {
              leg.armed = null;
              out.push({ type: 'cancel', reason: `${up ? 'Demand' : 'Supply'} zone closed through, deleted` });
            }
            out.push({ type: 'log', level: 'info', message: `${up ? 'Demand' : 'Supply'} zone ${fmt(z.box.bottom)}–${fmt(z.box.top)} closed through: deleted (the other side is still in control).` });
          }
        }
        if (!leg.zones.length) {
          this.leg = null;
          this.lastNote = 'All zones failed';
        }
      }
    }

    // 2) a new break of structure
    if (bos) {
      if (this.leg && (this.leg.dir !== bos.dir || bos.index !== this.leg.bos)) {
        if (this.leg.armed) out.push({ type: 'cancel', reason: this.leg.dir !== bos.dir ? 'Structure broke the other way' : 'New break: zones re-marked' });
        for (const z of this.leg.zones) if (z.box.state !== 'mitigated') ((z.box.state = 'invalid'), (z.box.t2 = c.t));
        this.leg = null;
      }
      // a clear trend: the break comes after a higher low (up) or a lower high (down)
      const clear = bos.dir === 'up' ? this.ms.lastLow?.label === 'HL' : this.ms.lastHigh?.label === 'LH';
      if (!clear) {
        this.lastNote = 'Break of structure without a clear trend (no higher low / lower high)';
      } else {
        const zones = this.markZones(bos, i);
        if (zones.length) {
          this.leg = { dir: bos.dir, bos: i, zones, armed: null };
          out.push({
            type: 'log',
            level: 'info',
            message: `${bos.dir === 'up' ? 'Bullish' : 'Bearish'} break of structure closed beyond ${fmt(bos.swing.price)}. ${zones.length} ${bos.dir === 'up' ? 'demand' : 'supply'} zone${zones.length > 1 ? 's' : ''} marked.`,
          });
        }
      }
    }

    // 3) arm the nearest zone that has liquidity in front of it
    const l = this.leg;
    if (l && !l.armed) {
      const z = l.zones.find((x) => x.box.state === 'fresh' && this.hasLiquidity(l.dir, x));
      if (!z) this.lastNote = 'Zones marked, but none has a swing low/high in front of it to sweep';
      else {
        const side = l.dir === 'up' ? 'long' : 'short';
        const blocked = this.btcBlocks(side, c.t);
        if (blocked) this.lastNote = `${blocked}: no ${side}s`;
        else {
          const buf = this.num('slBufferAtr') * this.atr[i];
          const b = z.box;
          const s =
            side === 'long'
              ? this.buildSetup('long', b.top, b.bottom - buf, this.num('rr'), i, 500, 'Pullback swept liquidity into demand', { top: b.top, bottom: b.bottom, t1: b.t1 })
              : this.buildSetup('short', b.bottom, b.top + buf, this.num('rr'), i, 500, 'Pullback swept liquidity into supply', { top: b.top, bottom: b.bottom, t1: b.t1 });
          if (s) {
            l.armed = { zone: z, setup: s };
            b.state = 'armed';
            this.lastNote = `Limit ${side} waiting at ${fmt(s.entry)}`;
            out.push({ type: 'setup', setup: s });
          }
        }
      }
    }
    return out;
  }

  /** Demand (or supply) zones of the impulse that broke structure: the extreme first, then continuation pivots. */
  private markZones(bos: BosEvent, i: number): Zone[] {
    const up = bos.dir === 'up';
    // the extreme: the lowest low (highest high) between the broken swing and the break
    let ext = -1;
    for (let k = bos.swing.index + 1; k <= i; k++) if (ext < 0 || (up ? this.candles[k].l < this.candles[ext].l : this.candles[k].h > this.candles[ext].h)) ext = k;
    if (ext < 0) return [];
    const pivots = [ext, ...this.internal.swings.filter((s) => s.kind === (up ? 'low' : 'high') && s.index > ext && s.index < i).map((s) => s.index)];
    const zones: Zone[] = [];
    for (const p of pivots) {
      const zz = this.zoneAt(up, p);
      if (!zz) continue;
      // unmitigated: once price has left the zone, it hasn't come back into it
      let left = -1;
      for (let k = p + 1; k <= i && left < 0; k++) if (up ? this.candles[k].l > zz.top : this.candles[k].h < zz.bottom) left = k;
      if (left < 0) continue; // price never left it: not a zone the move launched from
      let touched = false;
      for (let k = left + 1; k <= i; k++) if (up ? this.candles[k].l <= zz.top : this.candles[k].h >= zz.bottom) touched = true;
      if (touched) continue;
      const box = this.addZone({ t1: this.candles[p].t, t2: null, top: zz.top, bottom: zz.bottom, kind: up ? 'demand' : 'supply', state: 'fresh', label: p === ext ? (up ? 'Extreme demand' : 'Extreme supply') : up ? 'Demand' : 'Supply' });
      zones.push({ box, pivot: p });
    }
    // nearest to price first
    return zones.sort((a, b) => (up ? b.box.top - a.box.top : a.box.bottom - b.box.bottom));
  }

  /** Full pivot (the V: low of the pivot to the highest body of its neighbours) or the refined origin candle. */
  private zoneAt(up: boolean, p: number): { top: number; bottom: number } | null {
    const cs = this.candles;
    const piv = cs[p];
    if (this.str('zoneMode') === 'refined') {
      // origin candle: the last candle against the move at or just before the pivot
      for (let k = p; k >= Math.max(0, p - 3); k--) {
        const o = cs[k];
        if (up ? o.c < o.o : o.c > o.o) return up ? { bottom: Math.min(o.l, piv.l), top: o.o } : { top: Math.max(o.h, piv.h), bottom: o.o };
      }
      return up ? { bottom: piv.l, top: Math.max(piv.o, piv.c) } : { top: piv.h, bottom: Math.min(piv.o, piv.c) };
    }
    const span = [cs[p - 1], piv, cs[p + 1]].filter(Boolean);
    return up ? { bottom: piv.l, top: Math.max(...span.map((x) => Math.max(x.o, x.c))) } : { top: piv.h, bottom: Math.min(...span.map((x) => Math.min(x.o, x.c))) };
  }

  /** Is there an obvious swing low (high) between the zone and price, formed after the zone? Its stops must be swept first. */
  private hasLiquidity(dir: 'up' | 'down', z: Zone): boolean {
    return this.internal.swings.some((s) => s.index > z.pivot + 1 && (dir === 'up' ? s.kind === 'low' && s.price > z.box.top : s.kind === 'high' && s.price < z.box.bottom));
  }

  activeSetup(): Setup | null {
    return this.leg?.armed?.setup ?? null;
  }

  checklist(): ChecklistItem[] {
    const l = this.leg;
    const trend = this.ms.trend;
    const clear = trend === 'up' ? this.ms.lastLow?.label === 'HL' || this.ms.lastLow?.label === undefined : trend === 'down' ? this.ms.lastHigh?.label === 'LH' || this.ms.lastHigh?.label === undefined : false;
    return [
      { key: 'trend', label: 'Clear trend + BOS on a body close', done: !!l || (trend !== 'none' && clear), detail: trend === 'none' ? 'No structure yet' : `${trend === 'up' ? 'Higher highs & lows' : 'Lower highs & lows'}` },
      { key: 'zones', label: 'Zones marked (extreme → continuation)', done: !!l, detail: l ? `${l.zones.length} unmitigated` : this.lastNote },
      { key: 'liquidity', label: 'Liquidity in front of the zone', done: !!l?.armed, detail: l?.armed ? 'Swing stops sit above the zone' : l ? this.lastNote : '—' },
      { key: 'entry', label: 'Mitigation entry · stop below zone · 2–3R', done: false, detail: l?.armed ? `Limit at ${fmt(l.armed.setup.entry)}` : 'Not armed' },
    ];
  }

  structureOverlays(): Pick<Overlays, 'swings' | 'levels'> {
    return {
      swings: this.ms.swings.slice(-60).map(({ t, price, kind, label }) => ({ t, price, kind, label })),
      levels: this.ms.levels.slice(-30),
    };
  }
}
