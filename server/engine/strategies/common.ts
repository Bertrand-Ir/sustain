import type { ParamSpec } from '../../../shared/types.js';

export const riskParams = (rr: number): { specs: ParamSpec[]; defaults: Record<string, number> } => ({
  specs: [
    { key: 'riskPct', label: 'Risk per trade', type: 'number', min: 0.5, max: 2, step: 0.1, hint: '% of the market’s balance lost if the stop is hit. Rule: 0.5%–2%.', group: 'risk' },
    { key: 'rr', label: 'Target', type: 'number', min: 1, max: 6, step: 0.5, hint: 'Take profit distance as a multiple of the stop distance.', group: 'risk' },
    { key: 'leverage', label: 'Leverage', type: 'number', min: 1, max: 3, step: 1, hint: 'Isolated margin. Rule: 1x–3x while building the edge.', group: 'risk' },
  ],
  defaults: { riskPct: 1, rr, leverage: 2 },
});

/**
 * Trade management shared by every strategy (applied by the Strategy base class and the broker,
 * identically live and in backtests). Defaults are set from the research in scripts/research.ts.
 */
export const management = (
  defaults: { trendGate?: string; volGate?: string; entryStyle?: string; minStopAtr?: number; breakEvenR?: number; exitStyle?: string; trailAtr?: number } = {},
): { specs: ParamSpec[]; defaults: Record<string, number | string> } => ({
  specs: [
    {
      key: 'trendGate',
      label: 'Trade with the trend',
      type: 'select',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'ema', label: 'EMA-200 side and slope' },
        { value: 'slow', label: 'Slow trend (EMA-800, ≈ next timeframe up)' },
      ],
      hint: 'Only longs above a rising EMA-200, only shorts below a falling one.',
      group: 'logic',
    },
    {
      key: 'entryStyle',
      label: 'Entry',
      type: 'select',
      options: [
        { value: 'limit', label: 'Limit order at the zone' },
        { value: 'confirm', label: 'Wait for a rejection close' },
      ],
      hint: 'Confirm: when price trades into the zone, enter only after a candle closes back out of it in the trade direction.',
      group: 'logic',
    },
    {
      key: 'volGate',
      label: 'Volatility',
      type: 'select',
      options: [
        { value: 'off', label: 'Any' },
        { value: 'expanding', label: 'Only when expanding' },
        { value: 'calm', label: 'Only when calm' },
      ],
      hint: 'Compares short-term volatility (ATR-14) with its longer average (ATR-50).',
      group: 'logic',
    },
    { key: 'minStopAtr', label: 'Minimum stop (ATR)', type: 'number', min: 0, max: 3, step: 0.25, hint: 'Skip setups whose stop is closer than this many ATR. 0 = off.', group: 'logic' },
    { key: 'breakEvenR', label: 'Break-even after (R)', type: 'number', min: 0, max: 3, step: 0.5, hint: 'Move the stop to the entry once the trade is this many R in profit. 0 = never.', group: 'logic' },
    {
      key: 'exitStyle',
      label: 'Exit',
      type: 'select',
      options: [
        { value: 'target', label: 'Fixed target (R)' },
        { value: 'trail', label: 'Trailing stop' },
      ],
      hint: 'Trailing: no fixed target; the stop follows the best price so a winner runs until the move turns.',
      group: 'logic',
    },
    { key: 'trailAtr', label: 'Trailing distance (ATR)', type: 'number', min: 1, max: 6, step: 0.5, hint: 'How far the trailing stop follows behind the best price.', group: 'logic' },
  ],
  defaults: { trendGate: 'off', volGate: 'off', entryStyle: 'limit', minStopAtr: 0, breakEvenR: 0, exitStyle: 'target', trailAtr: 3, ...defaults },
});

export const fmt = (n: number) => (n >= 1000 ? n.toFixed(1) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));
