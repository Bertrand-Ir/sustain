import type { Candle, ChecklistItem, MarkerPoint, Overlays, ParamValues, Setup, StrategyMeta, ZoneBox } from '../../../shared/types.js';
import { ATR, EMA } from '../structure.js';

export type Signal =
  | { type: 'setup'; setup: Setup }
  | { type: 'cancel'; reason: string }
  | { type: 'log'; level: 'info' | 'signal' | 'warn'; message: string };

/**
 * Base for all strategies. Strategies are incremental state machines: they receive one CLOSED
 * candle at a time — identically in backtests and live — so a backtest is an honest replay of
 * what the live bot would have done.
 */
export abstract class Strategy {
  candles: Candle[] = [];
  atr: number[] = [];
  atrSlow: number[] = [];
  ema: number[] = [];
  protected zones: ZoneBox[] = [];
  protected markers: MarkerPoint[] = [];
  protected seq = 0;
  private atr14 = new ATR(14);
  private atr50 = new ATR(50);
  private ema200 = new EMA(200);

  constructor(public meta: StrategyMeta, public params: ParamValues) {}

  num(key: string): number {
    const v = this.params[key];
    return typeof v === 'number' ? v : Number(this.meta.defaults[key]);
  }
  bool(key: string): boolean {
    const v = this.params[key];
    return typeof v === 'boolean' ? v : Boolean(this.meta.defaults[key]);
  }
  str(key: string): string {
    const v = this.params[key];
    return typeof v === 'string' ? v : String(this.meta.defaults[key]);
  }

  /** Feed one closed candle. */
  push(c: Candle): Signal[] {
    this.candles.push(c);
    this.atr.push(this.atr14.push(c));
    this.atrSlow.push(this.atr50.push(c));
    this.ema.push(this.ema200.push(c.c));
    const i = this.candles.length - 1;
    if (i < 30) return [];
    return this.onCandle(i);
  }

  get emaReady() {
    return this.ema200.ready;
  }

  protected abstract onCandle(i: number): Signal[];
  abstract checklist(): ChecklistItem[];
  abstract structureOverlays(): Pick<Overlays, 'swings' | 'levels'>;
  /** The setup the strategy would like resting right now (used after warm-up). */
  abstract activeSetup(): Setup | null;

  overlays(): Overlays {
    const s = this.structureOverlays();
    return { swings: s.swings, levels: s.levels, zones: this.zones.slice(-40), markers: this.markers.slice(-60) };
  }

  protected id(p: string) {
    return `${p}-${this.seq++}`;
  }

  protected addZone(z: Omit<ZoneBox, 'id'>): ZoneBox {
    const zone = { ...z, id: this.id('z') };
    this.zones.push(zone);
    if (this.zones.length > 120) this.zones.splice(0, this.zones.length - 120);
    return zone;
  }

  protected addMarker(m: MarkerPoint) {
    this.markers.push(m);
    if (this.markers.length > 200) this.markers.splice(0, this.markers.length - 200);
  }

  /** Size a zone so it is never a sliver nor an over-wide box. */
  protected clampZone(bottom: number, top: number, atr: number, maxAtr: number, anchor: 'bottom' | 'top') {
    const minH = 0.2 * atr;
    const maxH = maxAtr * atr;
    let h = top - bottom;
    if (h < minH) h = minH;
    if (h > maxH) h = maxH;
    return anchor === 'bottom' ? { bottom, top: bottom + h } : { top, bottom: top - h };
  }

  protected buildSetup(side: 'long' | 'short', entry: number, stop: number, rr: number, i: number, expiryBars: number, reason: string, zone?: Setup['zone']): Setup | null {
    const risk = Math.abs(entry - stop);
    if (!(risk > 0) || !Number.isFinite(risk)) return null;
    const tf = this.candles[i].t - this.candles[i - 1].t;
    return {
      id: this.id('s'),
      side,
      entry,
      sl: stop,
      tp: side === 'long' ? entry + rr * risk : entry - rr * risk,
      createdAt: this.candles[i].t + tf,
      expiresAt: this.candles[i].t + tf * (expiryBars + 1),
      reason,
      zone,
    };
  }
}
