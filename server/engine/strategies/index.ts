import type { ParamValues, StrategyId, StrategyMeta } from '../../../shared/types.js';
import type { Strategy } from './base.js';
import { BreakoutRetest, breakoutRetestMeta } from './breakoutRetest.js';
import { LiquiditySweep, liquiditySweepMeta } from './liquiditySweep.js';
import { TrendPullback, trendPullbackMeta } from './trendPullback.js';

export const STRATEGIES: StrategyMeta[] = [trendPullbackMeta, breakoutRetestMeta, liquiditySweepMeta];

export function getMeta(id: StrategyId): StrategyMeta {
  const m = STRATEGIES.find((s) => s.id === id);
  if (!m) throw new Error(`Unknown strategy ${id}`);
  return m;
}

/** Merge params with defaults and clamp everything to the spec (global risk rules live in the spec). */
export function normalizeParams(id: StrategyId, input: ParamValues | undefined, rules?: { minRiskPct: number; maxRiskPct: number; maxLeverage: number }): ParamValues {
  const meta = getMeta(id);
  const out: ParamValues = { ...meta.defaults };
  for (const spec of meta.params) {
    const v = input?.[spec.key];
    if (v === undefined) continue;
    if (spec.type === 'number') {
      let n = Number(v);
      if (!Number.isFinite(n)) continue;
      if (spec.min !== undefined) n = Math.max(spec.min, n);
      if (spec.max !== undefined) n = Math.min(spec.max, n);
      out[spec.key] = n;
    } else if (spec.type === 'boolean') out[spec.key] = Boolean(v);
    else if (spec.options?.some((o) => o.value === v)) out[spec.key] = String(v);
  }
  if (rules) {
    out.riskPct = Math.min(rules.maxRiskPct, Math.max(rules.minRiskPct, Number(out.riskPct)));
    out.leverage = Math.min(rules.maxLeverage, Math.max(1, Number(out.leverage)));
  }
  return out;
}

export function createStrategy(id: StrategyId, params: ParamValues): Strategy {
  switch (id) {
    case 'trend-pullback':
      return new TrendPullback(params);
    case 'breakout-retest':
      return new BreakoutRetest(params);
    case 'liquidity-sweep':
      return new LiquiditySweep(params);
  }
}
