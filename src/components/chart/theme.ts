import { ColorType, CrosshairMode, LineStyle, type DeepPartial, type ChartOptions, type UTCTimestamp } from 'lightweight-charts';
import { cssVar } from '../../lib/strategy';
import type { OverlayColors } from './overlayPrimitive';

/** Charts show local time: lightweight-charts renders UTC, so shift by the local offset. */
export const chartTime = (t: number) => Math.floor((t - new Date(t).getTimezoneOffset() * 60_000) / 1000) as UTCTimestamp;

export function chartOptions(): DeepPartial<ChartOptions> {
  const text3 = cssVar('--text-3');
  const border = cssVar('--border');
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: 'transparent' },
      textColor: text3,
      fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
      fontSize: 11,
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: cssVar('--chart-grid') },
      horzLines: { color: cssVar('--chart-grid') },
    },
    rightPriceScale: { borderColor: border, scaleMargins: { top: 0.1, bottom: 0.08 } },
    timeScale: { borderColor: border, timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 7 },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: cssVar('--border-strong'), style: LineStyle.Dashed, width: 1, labelBackgroundColor: cssVar('--text') },
      horzLine: { color: cssVar('--border-strong'), style: LineStyle.Dashed, width: 1, labelBackgroundColor: cssVar('--text') },
    },
    localization: { locale: 'en-US' },
  };
}

export function overlayColors(): OverlayColors {
  return {
    up: cssVar('--up'),
    down: cssVar('--down'),
    brand: cssVar('--brand'),
    info: cssVar('--info'),
    text: cssVar('--text'),
    text2: cssVar('--text-2'),
    text3: cssVar('--text-3'),
    surface: cssVar('--surface'),
  };
}
