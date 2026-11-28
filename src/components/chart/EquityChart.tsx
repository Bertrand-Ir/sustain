import { AreaSeries, LineSeries, LineStyle, createChart, type IChartApi, type ISeriesApi, type MouseEventParams, type Time, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef, useState } from 'react';
import { signedMoney, signedPct, money } from '../../lib/format';
import { useStore } from '../../lib/store';
import { cssVar } from '../../lib/strategy';
import { chartOptions } from './theme';

export interface EquitySeries {
  id: string;
  name: string;
  color: string; // css var() or hex
  points: { t: number; v: number }[];
}

const resolve = (c: string) => (c.startsWith('var(') ? cssVar(c.slice(4, -1)) : c);

function clean(points: { t: number; v: number }[]) {
  const out: { time: UTCTimestamp; value: number }[] = [];
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const time = Math.floor((p.t - new Date(p.t).getTimezoneOffset() * 60_000) / 1000) as UTCTimestamp;
    if (out.length && out[out.length - 1].time >= time) out[out.length - 1] = { time: out[out.length - 1].time, value: p.v };
    else out.push({ time, value: p.v });
  }
  return out;
}

/**
 * Equity / return curves on one shared axis (never dual-axis). One series → filled area,
 * several → thin lines with a live legend that doubles as the crosshair readout.
 */
export function EquityChart({ series, mode, height = 240, baseline = 0 }: { series: EquitySeries[]; mode: 'pct' | 'usd'; height?: number | string; baseline?: number }) {
  const theme = useStore((s) => s.theme);
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const handles = useRef<Map<string, ISeriesApi<'Line'> | ISeriesApi<'Area'>>>(new Map());
  const [hover, setHover] = useState<Record<string, number> | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, { ...chartOptions(), timeScale: { ...chartOptions().timeScale, rightOffset: 2 }, handleScroll: false, handleScale: false });
    chart.current = c;
    const onMove = (e: MouseEventParams<Time>) => {
      if (!e.time) return setHover(null);
      const vals: Record<string, number> = {};
      for (const [id, s] of handles.current) {
        const d = e.seriesData.get(s) as { value?: number } | undefined;
        if (d?.value !== undefined) vals[id] = d.value;
      }
      setHover(vals);
    };
    c.subscribeCrosshairMove(onMove);
    return () => {
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chart.current = null;
      handles.current.clear();
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    c.applyOptions({ ...chartOptions(), timeScale: { ...chartOptions().timeScale, rightOffset: 2 } });
    for (const s of handles.current.values()) c.removeSeries(s);
    handles.current.clear();
    const single = series.length === 1;
    const fmt = mode === 'pct' ? { type: 'custom' as const, formatter: (v: number) => signedPct(v), minMove: 0.01 } : { type: 'custom' as const, formatter: (v: number) => money(v, 0), minMove: 1 };
    series.forEach((s, i) => {
      const color = resolve(s.color);
      const common = { lineWidth: 2 as const, priceFormat: fmt, lastValueVisible: true, priceLineVisible: false, crosshairMarkerRadius: 4 };
      const h = single
        ? c.addSeries(AreaSeries, { ...common, lineColor: color, topColor: color + '29', bottomColor: color + '00' })
        : c.addSeries(LineSeries, { ...common, color });
      h.setData(clean(s.points));
      if (i === 0) h.createPriceLine({ price: baseline, color: cssVar('--border-strong'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' });
      handles.current.set(s.id, h);
    });
    c.timeScale().fitContent();
  }, [series, mode, theme, baseline]);

  const fmt = (v: number) => (mode === 'pct' ? signedPct(v) : money(v, 0));
  const lastOf = (s: EquitySeries) => s.points[s.points.length - 1]?.v ?? 0;

  return (
    <div className="equity-chart" style={{ height }}>
      {series.length > 1 && (
        <div className="equity-legend">
          {series.map((s) => {
            const v = hover?.[s.id] ?? lastOf(s);
            return (
              <span key={s.id} className="row" style={{ gap: 6 }}>
                <span className="swatch" style={{ background: s.color, height: 3, width: 12, borderRadius: 2 }} />
                <span className="muted">{s.name}</span>
                <b className={`num ${v - baseline > 0 ? 'up' : v - baseline < 0 ? 'down' : ''}`}>{fmt(v)}</b>
              </span>
            );
          })}
        </div>
      )}
      {series.length === 1 && hover && hover[series[0].id] !== undefined && (
        <div className="equity-legend">
          <b className="num">{fmt(hover[series[0].id])}</b>
          {mode === 'usd' && <span className={`num ${hover[series[0].id] - baseline >= 0 ? 'up' : 'down'}`}>{signedMoney(hover[series[0].id] - baseline)}</span>}
        </div>
      )}
      <div ref={el} style={{ position: 'absolute', inset: 0, top: series.length > 1 ? 30 : 0 }} />
    </div>
  );
}

export function Sparkline({ points, width = 96, height = 28, color }: { points: number[]; width?: number; height?: number; color?: string }) {
  if (points.length < 2) {
    return (
      <svg width={width} height={height} aria-hidden>
        <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="var(--border-strong)" strokeDasharray="3 3" />
      </svg>
    );
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  if (max - min < 1e-9)
    return (
      <svg width={width} height={height} aria-hidden>
        <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="var(--border-strong)" strokeDasharray="3 3" />
      </svg>
    );
  const span = max - min;
  const d = points.map((p, i) => `${((i / (points.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 2 - ((p - min) / span) * (height - 4)).toFixed(1)}`).join(' ');
  const stroke = color ?? (points[points.length - 1] >= points[0] ? 'var(--up)' : 'var(--down)');
  return (
    <svg width={width} height={height} aria-hidden>
      <polyline points={d} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
