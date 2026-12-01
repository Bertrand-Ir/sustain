import type { BacktestCell, BacktestResult, Candle, MetricsLite, ParamSpec, ParamValues, StrategyId, Timeframe, Trade } from '../../shared/types.js';
import { runBacktestAsync, type BacktestInput } from './backtest.js';
import { computeMetrics } from './metrics.js';
import { getMeta, normalizeParams } from './strategies/index.js';

/**
 * Settings search for one strategy on one market.
 *
 * 1. Split the history: the older 70% to search on, the newest 30% kept unseen.
 * 2. Try the strategy's own settings plus up to `variants − 1` other combinations of its logic
 *    settings and target, on the older part only. Score = average R × √trades (rewards an edge that
 *    holds over many trades, not one lucky trade).
 * 3. Replay the winner over the whole history. Its result on the unseen 30% shows whether the edge
 *    is real or just fitted to the past; shared/edge.ts decides whether it trades live.
 */
export const TRAIN_SHARE = 0.7;
const MIN_TRAIN_TRADES = 25;

type Common = Omit<BacktestInput, 'params' | 'candles'>;

export interface TuneJob {
  strategyId: StrategyId;
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  capital: number;
  base: ParamValues; // the strategy's own settings (risk settings are always kept)
  fees: Pick<BacktestInput, 'makerFee' | 'takerFee' | 'slippage' | 'dailyLossLimitPct' | 'maxCostPctOfRisk'>;
  rules: { minRiskPct: number; maxRiskPct: number; maxLeverage: number };
  variants: number;
  /** Re-check fixed settings instead of searching (daily refresh). */
  fixed?: ParamValues;
  /** Bitcoin's candles on the same timeframe (altcoins only). */
  btcCandles?: Candle[];
}

export type TunedCell = Omit<BacktestCell, 'paramsKey'>;

export async function tune(job: TuneJob): Promise<TunedCell> {
  const common: Common = { strategyId: job.strategyId, symbol: job.symbol, timeframe: job.timeframe, capital: job.capital, ...job.fees, btcCandles: job.btcCandles };
  const split = Math.floor(job.candles.length * TRAIN_SHARE);
  const splitAt = job.candles[split]?.t ?? Date.now();
  const older = job.candles.slice(0, split);
  const keepRisk = (p: ParamValues) => normalizeParams(job.strategyId, { ...p, riskPct: job.base.riskPct, leverage: job.base.leverage }, job.rules);

  let best = keepRisk(job.fixed ?? job.base);
  let tried = 1;
  if (!job.fixed) {
    let bestScore = -Infinity;
    for (const v of variantsFor(job.strategyId, job.base, job.variants, `${job.strategyId}:${job.symbol}:${job.timeframe}`)) {
      const params = keepRisk(v);
      const m = (await runBacktestAsync({ ...common, params, candles: older })).metrics;
      const score = m.trades >= MIN_TRAIN_TRADES ? m.expectancyR * Math.sqrt(m.trades) : -Infinity;
      if (score > bestScore) {
        bestScore = score;
        best = params;
      }
      tried++;
    }
    tried--; // the loop counted the base too
  }

  const full = await runBacktestAsync({ ...common, params: best, candles: job.candles });
  const same = JSON.stringify(best) === JSON.stringify(keepRisk(job.base));
  const base = same ? full : await runBacktestAsync({ ...common, params: keepRisk(job.base), candles: job.candles });
  return summarize(full, splitAt, best, job.fixed ? 1 : tried, { trades: base.metrics.trades, expectancyR: base.metrics.expectancyR });
}

function summarize(res: BacktestResult, splitAt: number, params: ParamValues, variants: number, baseline: TunedCell['baseline']): TunedCell {
  const curve = res.equity.map((p) => p.equity);
  const step = Math.max(1, Math.ceil(curve.length / 24));
  const sampled = curve.filter((_, i) => i % step === 0);
  if (curve.length) sampled.push(curve[curve.length - 1]);
  const part = (ts: Trade[]) => lite(computeMetrics(ts, res.startingCapital));
  return {
    ...lite(res.metrics),
    sumWinR: res.trades.filter((t) => t.r > 0).reduce((a, t) => a + t.r, 0),
    sumLossR: -res.trades.filter((t) => t.r <= 0).reduce((a, t) => a + t.r, 0),
    candles: res.candles,
    from: res.from,
    to: res.to,
    ranAt: res.ranAt,
    curve: sampled,
    params,
    variants,
    tunedAt: Date.now(),
    splitAt,
    train: part(res.trades.filter((t) => t.openedAt < splitAt)),
    test: part(res.trades.filter((t) => t.openedAt >= splitAt)),
    baseline,
  };
}

const lite = (m: ReturnType<typeof computeMetrics>): MetricsLite => ({
  trades: m.trades,
  wins: m.wins,
  winRate: m.winRate,
  expectancyR: m.expectancyR,
  netPnl: m.netPnl,
  returnPct: m.returnPct,
  profitFactor: m.profitFactor,
  maxDrawdownPct: m.maxDrawdownPct,
});

/* ---------------- the search space ---------------- */

/** Values worth trying for one setting. Risk per trade and leverage don't change results in R, so they are never searched. */
export function choices(spec: ParamSpec, base: ParamValues[string]): ParamValues[string][] {
  if (spec.type === 'boolean') return [true, false];
  if (spec.type === 'select') return (spec.options ?? []).map((o) => o.value);
  if (spec.key === 'riskPct' || spec.key === 'leverage') return [base];
  const min = spec.min ?? Number(base);
  const max = spec.max ?? Number(base);
  const step = spec.step ?? 1;
  const snap = (v: number) => Number((Math.round((v - min) / step) * step + min).toFixed(4));
  // the target is part of the playbook (2–3R); explore around it, not to the extremes
  if (spec.key === 'rr') return [2, 2.5, 3, 4].filter((v) => v >= min && v <= max);
  const b = Number(base);
  return [...new Set([min, snap((min + b) / 2), b, snap((b + max) / 2), max])];
}

/** The strategy's own settings first, then distinct random combinations (same every run for a market). */
export function variantsFor(id: StrategyId, base: ParamValues, n: number, seedText: string): ParamValues[] {
  const specs = getMeta(id).params;
  const rand = mulberry32(hash(seedText));
  const seen = new Set<string>();
  const out: ParamValues[] = [];
  const add = (v: ParamValues) => {
    const k = JSON.stringify(v);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(v);
  };
  add({ ...base });
  // half the budget: one setting changed at a time (shows what each setting does on this market)
  const singles = specs.flatMap((s) =>
    choices(s, base[s.key])
      .filter((v) => v !== base[s.key])
      .map((v) => ({ ...base, [s.key]: v })),
  );
  for (let i = singles.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [singles[i], singles[j]] = [singles[j], singles[i]];
  }
  for (const v of singles) if (out.length < Math.ceil(n / 2)) add(v);
  // the other half: random combinations of all settings at once
  for (let guard = 0; out.length < n && guard < n * 20; guard++) {
    const v: ParamValues = { ...base };
    for (const s of specs) {
      const c = choices(s, base[s.key]);
      v[s.key] = c[Math.floor(rand() * c.length)];
    }
    add(v);
  }
  return out;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
