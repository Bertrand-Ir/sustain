import type { Candle, ChecklistItem, MarkerPoint, Overlays, ParamValues, Setup, StrategyMeta, ZoneBox } from '../../../shared/types.js';
import { ATR, EMA } from '../structure.js';

export type Signal =
  | { type: 'setup'; setup: Setup }
  | { type: 'cancel'; reason: string }
  | { type: 'log'; level: 'info' | 'signal' | 'warn'; message: string }
  /** Move an open position's stop to its entry (only applied when price is already past the entry). */
  | { type: 'protect'; side: 'long' | 'short'; price: number; reason: string };

/** What a strategy may know about other markets (same in backtests and live). */
export interface StrategyContext {
  /** Bitcoin's market-structure trend on the same timeframe, as of the candle opening at `t`. */
  btcTrend?: (t: number) => 'up' | 'down' | 'none';
}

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
  private ema800 = new EMA(800);
  emaSlow: number[] = [];
  context: StrategyContext = {};

  /** This market's structure trend (used as Bitcoin's direction for altcoins). */
  trendState(): 'up' | 'down' | 'none' {
    return 'none';
  }

  constructor(
    public meta: StrategyMeta,
    public params: ParamValues,
  ) {}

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
    this.emaSlow.push(this.ema800.push(c.c));
    const i = this.candles.length - 1;
    if (i < 30) return [];
    return this.manage(this.onCandle(i), i);
  }

  /** Confirmation entries: a setup waiting for price to reject its zone. */
  private watched: Setup | null = null;

  /** Entries wait for a rejection close instead of resting as a limit order. */
  get confirmEntries() {
    return this.str('entryStyle') === 'confirm';
  }

  /** Shared trade management on top of each strategy's own rules (see management() in common.ts). */
  private manage(signals: Signal[], i: number): Signal[] {
    const c = this.candles[i];
    const out: Signal[] = [];
    const tf = c.t - this.candles[i - 1].t;

    // a watched setup: did this candle trade into the entry and close back out of it?
    const w = this.watched;
    if (w) {
      const long = w.side === 'long';
      if (c.t >= w.expiresAt || (long ? c.c <= w.sl : c.c >= w.sl)) this.watched = null;
      else if (long ? c.l <= w.entry && c.c > w.entry && c.c > c.o : c.h >= w.entry && c.c < w.entry && c.c < c.o) {
        this.watched = null;
        const risk = Math.abs(c.c - w.sl);
        const rr = w.trail ? 50 : this.num('rr');
        out.push({
          type: 'setup',
          setup: { ...w, id: this.id('s'), entry: c.c, tp: long ? c.c + rr * risk : c.c - rr * risk, market: true, createdAt: c.t + tf, expiresAt: c.t + 2 * tf, reason: `${w.reason}, confirmed by a rejection close` },
        });
      }
    }

    for (const s of signals) {
      if (s.type !== 'setup') {
        if (s.type === 'cancel') this.watched = null;
        out.push(s);
        continue;
      }
      const st: Setup = { ...s.setup, beR: this.num('breakEvenR') };
      const long = st.side === 'long';
      if (this.str('exitStyle') === 'trail') {
        // no fixed target: the stop trails; a far target only caps runaway moves
        const risk = Math.abs(st.entry - st.sl);
        st.trail = this.num('trailAtr') * this.atr[i];
        st.tp = long ? st.entry + 50 * risk : st.entry - 50 * risk;
      }
      // trade only with the trend (EMA-200, or EMA-800 as a stand-in for the next timeframe up)
      const gate = this.str('trendGate');
      if (gate === 'ema' || gate === 'slow') {
        const e = gate === 'ema' ? this.ema : this.emaSlow;
        const ready = gate === 'ema' ? this.emaReady : this.ema800.ready;
        const back = gate === 'ema' ? 20 : 80;
        const ok = ready && i >= back && (long ? c.c > e[i] && e[i] > e[i - back] : c.c < e[i] && e[i] < e[i - back]);
        if (!ok) {
          out.push({ type: 'log', level: 'info', message: `Setup skipped: against the ${gate === 'ema' ? 'EMA-200' : 'slow'} trend (${st.side}).` });
          continue;
        }
      }
      const vol = this.str('volGate');
      if (vol !== 'off') {
        const ratio = this.atr[i] / this.atrSlow[i];
        if (vol === 'expanding' ? ratio < 1 : ratio > 1) {
          out.push({ type: 'log', level: 'info', message: `Setup skipped: volatility is not ${vol}.` });
          continue;
        }
      }
      // no micro-stops
      const minStop = this.num('minStopAtr');
      if (minStop > 0 && Math.abs(st.entry - st.sl) < minStop * this.atr[i]) {
        out.push({ type: 'log', level: 'info', message: `Setup skipped: stop closer than ${minStop} ATR.` });
        continue;
      }
      if (this.confirmEntries) {
        this.watched = st;
        out.push({ type: 'log', level: 'signal', message: `Zone ready: waiting for a rejection close at ${st.entry.toPrecision(6)} before entering ${st.side}.` });
      } else out.push({ type: 'setup', setup: st });
    }
    return out;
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
