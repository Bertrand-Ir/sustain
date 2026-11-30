import { CandlestickSeries, HistogramSeries, LineStyle, createChart, createSeriesMarkers, type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type MouseEventParams, type SeriesMarker, type Time } from 'lightweight-charts';
import { useEffect, useRef, useState } from 'react';
import type { Candle, Overlays, Position, Setup, Timeframe, Trade } from '../../../shared/types';
import { TF_MS } from '../../../shared/types';
import { api } from '../../lib/api';
import { price as fmtPrice, priceDecimals } from '../../lib/format';
import { subscribeCandles, useStore } from '../../lib/store';
import { cssVar } from '../../lib/strategy';
import { AnalysisPrimitive, type OverlayLayers, type TradeBox } from './overlayPrimitive';
import { chartOptions, chartTime, overlayColors } from './theme';

/** One strategy's open position and/or resting order on this market (Charts page). */
export interface BookEntry {
  key: string;
  /** Short strategy tag drawn on the chart, e.g. "TP". */
  tag: string;
  /** CSS colour, may be var(--s-1). */
  color: string;
  position: Position | null;
  pending: Setup | null;
}

export interface CandleChartProps {
  symbol: string;
  tf: Timeframe;
  overlays?: Overlays | null;
  position?: Position | null;
  pending?: Setup | null;
  /** Several strategies at once: every open trade and order, labelled with its strategy. */
  book?: BookEntry[];
  /** Prefix for a closed trade's markers (its strategy tag). */
  tradeTag?: (t: Trade) => string;
  trades?: Trade[];
  layers?: OverlayLayers;
  /** Static mode: show a fixed candle window (journal / backtest replays). */
  candles?: Candle[];
  focus?: { from: number; to: number };
  onLastPrice?: (p: number) => void;
  height?: number | string;
}

const resolve = (c: string) => (c.startsWith('var(') ? cssVar(c.slice(4, -1)) : c);

const ALL_LAYERS: OverlayLayers = { structure: true, zones: true, liquidity: true, trades: true };

export function CandleChart(props: CandleChartProps) {
  const { symbol, tf, overlays, position, pending, book, tradeTag, trades, layers = ALL_LAYERS, candles: staticCandles, focus } = props;
  const theme = useStore((s) => s.theme);
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const prim = useRef<AnalysisPrimitive | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const data = useRef<Candle[]>([]);
  const [legend, setLegend] = useState<Candle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Bumped to retry a failed history load (e.g. while Binance has paused us). */
  const [attempt, setAttempt] = useState(0);
  const onLastPrice = useRef(props.onLastPrice);
  onLastPrice.current = props.onLastPrice;

  // create chart once
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, chartOptions());
    const s = c.addSeries(CandlestickSeries, { priceLineVisible: true, lastValueVisible: true });
    const v = c.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 }, visible: false });
    const p = new AnalysisPrimitive(overlayColors());
    s.attachPrimitive(p);
    chart.current = c;
    series.current = s;
    volume.current = v;
    prim.current = p;
    markers.current = createSeriesMarkers(s, []);
    const onMove = (e: MouseEventParams<Time>) => {
      const bar = e.time ? (e.seriesData.get(s) as { open: number; high: number; low: number; close: number } | undefined) : undefined;
      if (bar && e.logical !== undefined) {
        const d = data.current[Math.round(e.logical)];
        setLegend(d ?? null);
      } else setLegend(null);
    };
    c.subscribeCrosshairMove(onMove);
    return () => {
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  // theme
  useEffect(() => {
    const c = chart.current;
    const s = series.current;
    if (!c || !s) return;
    c.applyOptions(chartOptions());
    const up = cssVar('--up');
    const down = cssVar('--down');
    s.applyOptions({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
    prim.current?.update({ colors: overlayColors() });
    applyVolumeColors();
    drawMarkers();
    drawLines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  const applyVolumeColors = () => {
    const v = volume.current;
    if (!v) return;
    const up = cssVar('--up');
    const down = cssVar('--down');
    const toA = (hex: string) => hex + '33';
    v.setData(data.current.map((d) => ({ time: chartTime(d.t), value: d.v, color: toA(d.c >= d.o ? up : down) })));
  };

  // data load + live stream
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    // a new coin or timeframe starts from an empty chart: live candles of the new market must
    // never be drawn onto the previous market's history while the new history loads
    data.current = [];
    s.setData([]);
    volume.current?.setData([]);
    setLegend(null);
    const tfMs = TF_MS[tf];
    const apply = (cs: Candle[]) => {
      data.current = cs;
      const dec = priceDecimals(cs[cs.length - 1]?.c ?? 1000);
      s.applyOptions({ priceFormat: { type: 'price', precision: dec, minMove: 1 / 10 ** dec } });
      s.setData(cs.map((d) => ({ time: chartTime(d.t), open: d.o, high: d.h, low: d.l, close: d.c })));
      applyVolumeColors();
      prim.current?.update({ firstT: cs[0]?.t ?? 0, tf: tfMs });
      if (focus && cs.length) {
        const a = Math.max(0, cs.findIndex((c) => c.t >= focus.from) - 25);
        const bIdx = cs.findIndex((c) => c.t >= focus.to);
        const b = (bIdx === -1 ? cs.length - 1 : bIdx) + 15;
        chart.current?.timeScale().setVisibleLogicalRange({ from: a, to: b });
      } else {
        // about 7px per candle: ~160 on desktop, ~50 on a phone so labels stay readable
        const bars = Math.max(40, Math.min(180, Math.round((el.current?.clientWidth ?? 1100) / 7)));
        chart.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, cs.length - bars), to: cs.length + 6 });
      }
      drawMarkers();
      setLoading(false);
    };

    if (staticCandles) {
      s.applyOptions({ priceLineVisible: false, lastValueVisible: false });
      apply(staticCandles);
      return;
    }
    let retry: ReturnType<typeof setTimeout> | undefined;
    api
      .candles(symbol, tf, 1000)
      .then((cs) => !cancelled && apply(cs))
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        setLoading(false);
        retry = setTimeout(() => setAttempt((n) => n + 1), 30_000);
      });

    const unsub = subscribeCandles(symbol, tf, (c) => {
      if (cancelled || !data.current.length) return;
      const last = data.current[data.current.length - 1];
      if (c.t < last.t) return;
      if (c.t === last.t) data.current[data.current.length - 1] = c;
      else data.current.push(c);
      s.update({ time: chartTime(c.t), open: c.o, high: c.h, low: c.l, close: c.c });
      volume.current?.update({ time: chartTime(c.t), value: c.v, color: (c.c >= c.o ? cssVar('--up') : cssVar('--down')) + '33' });
      onLastPrice.current?.(c.c);
    });
    return () => {
      cancelled = true;
      clearTimeout(retry);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, tf, staticCandles, attempt]);

  // re-centre when the focused trade changes (static replays)
  useEffect(() => {
    const cs = data.current;
    if (!focus || !cs.length || !chart.current) return;
    const a = Math.max(0, cs.findIndex((c) => c.t >= focus.from) - 25);
    const bIdx = cs.findIndex((c) => c.t >= focus.to);
    chart.current.timeScale().setVisibleLogicalRange({ from: a, to: (bIdx === -1 ? cs.length - 1 : bIdx) + 15 });
  }, [focus?.from, focus?.to]);

  // overlays & trade boxes
  useEffect(() => {
    const tfMs = TF_MS[tf];
    const snap = (t: number) => Math.floor(t / tfMs) * tfMs;
    const boxes: TradeBox[] = [];
    if (layers.trades) {
      for (const t of trades ?? []) boxes.push({ side: t.side, entry: t.entry, sl: t.sl, tp: t.tp, t1: snap(t.openedAt), t2: snap(t.closedAt), live: false });
      if (position) boxes.push({ side: position.side, entry: position.entry, sl: position.sl, tp: position.tp, t1: snap(position.openedAt), t2: null, live: true });
      for (const b of book ?? []) if (b.position) boxes.push({ side: b.position.side, entry: b.position.entry, sl: b.position.sl, tp: b.position.tp, t1: snap(b.position.openedAt), t2: null, live: true });
    }
    prim.current?.update({ overlays: overlays ?? null, layers, boxes });
    drawMarkers();
    drawLines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlays, trades, position, pending, book, layers.structure, layers.zones, layers.liquidity, layers.trades, tf]);

  function drawMarkers() {
    const m = markers.current;
    if (!m) return;
    const tfMs = TF_MS[tf];
    const snap = (t: number) => Math.floor(t / tfMs) * tfMs;
    const first = data.current[0]?.t ?? 0;
    const out: SeriesMarker<Time>[] = [];
    const up = cssVar('--up');
    const down = cssVar('--down');
    const brand = cssVar('--brand');
    if (overlays && layers.liquidity) {
      for (const k of overlays.markers) {
        if (k.t < first) continue;
        if (k.kind === 'sweep') out.push({ time: chartTime(snap(k.t)), position: k.dir === 'up' ? 'belowBar' : 'aboveBar', shape: 'circle', color: brand, size: 0.6, text: k.label });
        else if (k.kind === 'momentum') out.push({ time: chartTime(snap(k.t)), position: k.dir === 'up' ? 'aboveBar' : 'belowBar', shape: 'square', color: cssVar('--info'), size: 0.5, text: k.label });
      }
    }
    if (layers.trades) {
      for (const t of trades ?? []) {
        if (t.openedAt < first) continue;
        const long = t.side === 'long';
        const tag = tradeTag ? `${tradeTag(t)} ` : '';
        out.push({ time: chartTime(snap(t.openedAt)), position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: long ? up : down, text: `${tag}${long ? 'Long' : 'Short'}` });
        out.push({ time: chartTime(snap(t.closedAt)), position: long ? 'aboveBar' : 'belowBar', shape: 'circle', color: t.pnl > 0 ? up : down, size: 0.7, text: `${tag}${t.r >= 0 ? '+' : ''}${t.r.toFixed(1)}R` });
      }
      for (const b of book ?? []) {
        const p = b.position;
        if (!p || p.openedAt < first) continue;
        const long = p.side === 'long';
        out.push({ time: chartTime(snap(p.openedAt)), position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: resolve(b.color), text: `${b.tag} ${long ? 'Long' : 'Short'}` });
      }
      if (position && position.openedAt >= first) {
        const long = position.side === 'long';
        out.push({ time: chartTime(snap(position.openedAt)), position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: long ? up : down, text: long ? 'Long' : 'Short' });
      }
    }
    out.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(out);
  }

  function drawLines() {
    const s = series.current;
    if (!s) return;
    for (const l of lines.current) s.removePriceLine(l);
    lines.current = [];
    if (!layers.trades) return;
    const up = cssVar('--up');
    const down = cssVar('--down');
    const text2 = cssVar('--text-2');
    const brand = cssVar('--brand');
    const add = (price: number, color: string, title: string, style: LineStyle = LineStyle.Solid) => lines.current.push(s.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: style, axisLabelVisible: true }));
    for (const b of book ?? []) {
      const c = resolve(b.color);
      if (b.position) {
        add(b.position.entry, c, `${b.tag} ${b.position.side === 'long' ? 'Long' : 'Short'}`);
        add(b.position.sl, down, `${b.tag} Stop`);
        add(b.position.tp, up, `${b.tag} Target`);
      } else if (b.pending) {
        add(b.pending.entry, c, `${b.tag} limit ${b.pending.side}`, LineStyle.Dashed);
        add(b.pending.sl, down, `${b.tag} SL`, LineStyle.Dotted);
        add(b.pending.tp, up, `${b.tag} TP`, LineStyle.Dotted);
      }
    }
    if (position) {
      add(position.entry, text2, position.side === 'long' ? 'Entry · Long' : 'Entry · Short');
      add(position.sl, down, 'Stop');
      add(position.tp, up, 'Target');
    } else if (pending) {
      add(pending.entry, brand, `Limit ${pending.side}`, LineStyle.Dashed);
      add(pending.sl, down, 'SL', LineStyle.Dotted);
      add(pending.tp, up, 'TP', LineStyle.Dotted);
    }
  }

  const last = data.current[data.current.length - 1];
  const shown = legend ?? last;
  const prev = shown ? data.current[data.current.indexOf(shown) - 1] : undefined;
  const chg = shown && prev ? ((shown.c - prev.c) / prev.c) * 100 : 0;

  return (
    <div className="candle-chart" style={{ height: props.height ?? '100%' }}>
      <div ref={el} className="candle-chart-canvas" />
      {shown && (
        <div className="chart-legend num">
          <span>
            <i>O</i>
            {fmtPrice(shown.o)}
          </span>
          <span>
            <i>H</i>
            {fmtPrice(shown.h)}
          </span>
          <span>
            <i>L</i>
            {fmtPrice(shown.l)}
          </span>
          <span>
            <i>C</i>
            <b className={shown.c >= shown.o ? 'up' : 'down'}>{fmtPrice(shown.c)}</b>
          </span>
          <span className={chg >= 0 ? 'up' : 'down'}>
            {chg >= 0 ? '+' : '−'}
            {Math.abs(chg).toFixed(2)}%
          </span>
        </div>
      )}
      {loading && (
        <div className="chart-state">
          <div className="skeleton" style={{ width: 140, height: 10 }} />
        </div>
      )}
      {error && <div className="chart-state faint">Chart history unavailable: {error}. Retrying automatically.</div>}
    </div>
  );
}
