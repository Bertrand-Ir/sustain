import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Overlays, Position, Setup } from '../../../shared/types';

export interface OverlayColors {
  up: string;
  down: string;
  brand: string;
  info: string;
  text: string;
  text2: string;
  text3: string;
  surface: string;
}

export interface OverlayLayers {
  structure: boolean;
  zones: boolean;
  liquidity: boolean;
  trades: boolean;
}

export interface TradeBox {
  side: 'long' | 'short';
  entry: number;
  sl: number;
  tp: number;
  t1: number;
  t2: number | null;
  live: boolean;
}

interface Model {
  overlays: Overlays | null;
  boxes: TradeBox[];
  pending: Setup | null;
  firstT: number;
  tf: number;
  layers: OverlayLayers;
  colors: OverlayColors;
}

const alpha = (hex: string, a: number) => {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/**
 * Draws what the strategy "sees" onto the price pane: supply/demand & range boxes, fair value gaps,
 * structure breaks, liquidity pools, swing labels and the risk/reward boxes of trades.
 */
export class AnalysisPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private requestUpdate: (() => void) | null = null;
  model: Model;

  constructor(colors: OverlayColors) {
    this.model = { overlays: null, boxes: [], pending: null, firstT: 0, tf: 60_000, layers: { structure: true, zones: true, liquidity: true, trades: true }, colors };
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<'Candlestick'>;
    this.requestUpdate = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  update(patch: Partial<Model>) {
    Object.assign(this.model, patch);
    this.requestUpdate?.();
  }

  updateAllViews() {}

  paneViews(): readonly IPrimitivePaneView[] {
    return [
      { zOrder: () => 'bottom', renderer: () => this.renderer('bottom') },
      { zOrder: () => 'top', renderer: () => this.renderer('top') },
    ];
  }

  private x(t: number): number | null {
    if (!this.chart || !this.model.firstT) return null;
    const idx = Math.round((t - this.model.firstT) / this.model.tf);
    return this.chart.timeScale().logicalToCoordinate(idx as never);
  }
  private y(p: number): number | null {
    return this.series?.priceToCoordinate(p) ?? null;
  }

  private renderer(layer: 'bottom' | 'top'): IPrimitivePaneRenderer {
    return {
      draw: (target: CanvasRenderingTarget2D) => {
        target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          if (layer === 'bottom') this.drawBottom(ctx, mediaSize.width);
          else this.drawTop(ctx, mediaSize.width);
        });
      },
    };
  }

  private drawBottom(ctx: CanvasRenderingContext2D, width: number) {
    const { overlays, layers, colors: c, boxes } = this.model;
    ctx.save();
    ctx.font = '500 10px Inter Variable, Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';

    if (overlays && layers.zones) {
      for (const z of overlays.zones) {
        const x1 = this.x(z.t1);
        const x2 = z.t2 === null ? width : this.x(z.t2);
        const y1 = this.y(z.top);
        const y2 = this.y(z.bottom);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const left = Math.max(-2, x1);
        const right = Math.min(width + 2, z.t2 === null ? width : Math.max(x2, x1 + 4));
        if (right < 0 || left > width) continue;
        const base = z.kind === 'demand' ? c.up : z.kind === 'supply' ? c.down : z.kind === 'fvg' ? c.info : c.text3;
        const faded = z.state === 'invalid' || z.state === 'mitigated';
        const fillA = z.kind === 'range' ? 0.07 : faded ? 0.06 : 0.14;
        ctx.fillStyle = alpha(base, fillA);
        const h = Math.max(1, y2 - y1);
        ctx.fillRect(left, y1, right - left, h);
        ctx.strokeStyle = alpha(base, faded ? 0.3 : 0.65);
        ctx.lineWidth = 1;
        ctx.setLineDash(z.kind === 'range' || z.state === 'invalid' ? [4, 3] : []);
        if (z.kind === 'range') ctx.strokeRect(left + 0.5, y1 + 0.5, right - left - 1, h - 1);
        else {
          ctx.beginPath();
          ctx.moveTo(left, Math.round(y1) + 0.5);
          ctx.lineTo(right, Math.round(y1) + 0.5);
          ctx.moveTo(left, Math.round(y2) - 0.5);
          ctx.lineTo(right, Math.round(y2) - 0.5);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        if (z.state === 'armed') {
          ctx.fillStyle = c.brand;
          ctx.fillRect(left, y1, 2, h);
        }
        if (h > 11 && right - left > 40 && !faded) {
          ctx.fillStyle = alpha(base, 0.95);
          const label = z.state === 'armed' ? `${z.label} · armed` : z.label;
          ctx.fillText(label, left + 6, y1 + 3);
        }
      }
    }

    if (layers.trades) {
      for (const b of boxes) {
        const x1 = this.x(b.t1);
        const x2 = b.t2 === null ? width : this.x(b.t2);
        const ye = this.y(b.entry);
        const ys = this.y(b.sl);
        const yt = this.y(b.tp);
        if (x1 === null || x2 === null || ye === null || ys === null || yt === null) continue;
        const right = Math.max(x2, x1 + 6);
        ctx.fillStyle = alpha(c.up, b.live ? 0.13 : 0.08);
        ctx.fillRect(x1, Math.min(ye, yt), right - x1, Math.abs(yt - ye));
        ctx.fillStyle = alpha(c.down, b.live ? 0.13 : 0.08);
        ctx.fillRect(x1, Math.min(ye, ys), right - x1, Math.abs(ys - ye));
        ctx.strokeStyle = alpha(c.text2, 0.6);
        ctx.beginPath();
        ctx.moveTo(x1, Math.round(ye) + 0.5);
        ctx.lineTo(right, Math.round(ye) + 0.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTop(ctx: CanvasRenderingContext2D, width: number) {
    const { overlays, layers, colors: c } = this.model;
    if (!overlays) return;
    ctx.save();
    ctx.font = '600 9.5px Inter Variable, Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';

    for (const l of overlays.levels) {
      const isLiq = l.kind === 'liquidity';
      if (isLiq ? !layers.liquidity : !layers.structure) continue;
      const x1 = this.x(l.t1);
      const x2 = this.x(l.t2);
      const y = this.y(l.price);
      if (x1 === null || x2 === null || y === null) continue;
      if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > width) continue;
      const color = isLiq ? alpha(l.dir === 'down' ? c.down : c.up, 0.7) : l.kind === 'choch' ? c.brand : c.text2;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash(isLiq ? [2, 3] : l.kind === 'choch' ? [5, 3] : []);
      const yy = Math.round(y) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x1, yy);
      ctx.lineTo(x2, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      const label = l.label || (isLiq ? '$' : '');
      if (label) {
        ctx.fillStyle = color;
        ctx.textBaseline = l.dir === 'up' ? 'bottom' : 'top';
        const lx = isLiq ? Math.min(x2, width) - 14 : (x1 + x2) / 2;
        ctx.fillText(label, lx, l.dir === 'up' ? yy - 2 : yy + 2);
      }
    }

    if (layers.structure) {
      ctx.font = '500 9px Inter Variable, Inter, system-ui, sans-serif';
      ctx.fillStyle = c.text3;
      for (const s of overlays.swings) {
        if (!s.label) continue;
        const x = this.x(s.t);
        const y = this.y(s.price);
        if (x === null || y === null || x < 0 || x > width) continue;
        ctx.textBaseline = s.kind === 'high' ? 'bottom' : 'top';
        ctx.fillText(s.label, x, s.kind === 'high' ? y - 4 : y + 4);
      }
    }
    ctx.restore();
  }
}

export type { Position };
