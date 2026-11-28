import type { ParamSpec } from '../../../shared/types.js';

export const riskParams = (rr: number): { specs: ParamSpec[]; defaults: Record<string, number> } => ({
  specs: [
    { key: 'riskPct', label: 'Risk per trade', type: 'number', min: 0.5, max: 2, step: 0.1, hint: '% of the market’s balance lost if the stop is hit. Rule: 0.5%–2%.', group: 'risk' },
    { key: 'rr', label: 'Target', type: 'number', min: 1, max: 6, step: 0.5, hint: 'Take profit distance as a multiple of the stop distance.', group: 'risk' },
    { key: 'leverage', label: 'Leverage', type: 'number', min: 1, max: 3, step: 1, hint: 'Isolated margin. Rule: 1x–3x while building the edge.', group: 'risk' },
  ],
  defaults: { riskPct: 1, rr, leverage: 2 },
});

export const fmt = (n: number) => (n >= 1000 ? n.toFixed(1) : n >= 1 ? n.toFixed(3) : n.toPrecision(4));
