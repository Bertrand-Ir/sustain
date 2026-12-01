import type { ParamValues, StrategyId, StrategyMeta } from '../../../shared/types.js';
import type { Strategy } from './base.js';
import { BgBreakoutRetest, bgBreakoutRetestMeta } from './bradgoh/breakoutRetest.js';
import { BgLiquiditySweep, bgLiquiditySweepMeta } from './bradgoh/liquiditySweep.js';
import { BgTrendPullback, bgTrendPullbackMeta } from './bradgoh/trendPullback.js';
import { BreakoutRetest, breakoutRetestMeta } from './breakoutRetest.js';
import { CpScalp, cpScalpMeta } from './percoco/scalpModel.js';
import { LiquiditySweep, liquiditySweepMeta } from './liquiditySweep.js';
import { TrendBreakout, trendBreakoutMeta } from './trendBreakout.js';
import { TrendPullback, trendPullbackMeta } from './trendPullback.js';

/**
 * Every strategy Sustain knows about. To add one:
 *   1. create `myStrategy.ts` next to this file: a `StrategyMeta` plus a class extending `Strategy`
 *   2. add one line below
 * On the next start it appears in the app with its own $100, trades every coin × timeframe on
 * paper, and is backtested on all of them automatically.
 */
const REGISTRY: { meta: StrategyMeta; create: (params: ParamValues) => Strategy }[] = [
  // Brad Goh's three setups, rebuilt from his rules (Dec 2026). See scripts/bradgoh.ts for the full backtest.
  { meta: bgTrendPullbackMeta, create: (p) => new BgTrendPullback(p) },
  { meta: bgBreakoutRetestMeta, create: (p) => new BgBreakoutRetest(p) },
  { meta: bgLiquiditySweepMeta, create: (p) => new BgLiquiditySweep(p) },
  // Craig Percoco's 15m + 1m scalping model (Dec 2026). Runs on 1-minute markets. See scripts/percoco.ts.
  { meta: cpScalpMeta, create: (p) => new CpScalp(p) },
];

/**
 * Not running. Trend Breakout (Sustain's own research strategy) was set aside when the app was
 * restarted around Brad Goh's method. The first versions of his three setups were retired after the
 * walk-forward test of Nov 2026 (scripts/walkforward.ts). Their code stays; add them back to REGISTRY to run them again.
 */
export const RETIRED: { meta: StrategyMeta; create: (params: ParamValues) => Strategy }[] = [
  { meta: trendBreakoutMeta, create: (p) => new TrendBreakout(p) },
  { meta: trendPullbackMeta, create: (p) => new TrendPullback(p) },
  { meta: breakoutRetestMeta, create: (p) => new BreakoutRetest(p) },
  { meta: liquiditySweepMeta, create: (p) => new LiquiditySweep(p) },
];

export const STRATEGIES: StrategyMeta[] = REGISTRY.map((r) => r.meta);

export const isStrategy = (id: unknown): id is StrategyId => REGISTRY.some((r) => r.meta.id === id);

export function getMeta(id: StrategyId): StrategyMeta {
  const r = REGISTRY.find((x) => x.meta.id === id) ?? RETIRED.find((x) => x.meta.id === id);
  if (!r) throw new Error(`Unknown strategy ${id}`);
  return r.meta;
}

/** Merge params with defaults and clamp everything to the spec and the global risk rules. */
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
  const r = REGISTRY.find((x) => x.meta.id === id) ?? RETIRED.find((x) => x.meta.id === id);
  if (!r) throw new Error(`Unknown strategy ${id}`);
  return r.create(params);
}
