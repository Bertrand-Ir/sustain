/**
 * Walk-forward test of "pick what works".
 *
 *   npx tsx scripts/walkforward.ts
 *
 * 1. Backtest every candidate (strategy variant × coin × timeframe) over its full history. Strategies
 *    only ever see past candles, so each trade is a fair "as it happened" trade.
 * 2. Every month T: look back at trades CLOSED in [T − lookback, T), select candidates by a rule.
 * 3. Record the selected candidates' trades OPENED in [T, T + 1 month): data the selection never saw.
 * 4. Stitch those out-of-sample months together. That is what the selection rule really earns.
 *
 * Results are in R (multiples of the amount risked), after fees and slippage. Risk per trade and
 * leverage scale money, not R: they can't turn a losing rule into a winning one.
 */
import type { ParamValues, StrategyId, Timeframe } from '../shared/types.js';
import { SYMBOLS, TF_MS } from '../shared/types.js';
import { runBacktest } from '../server/engine/backtest.js';
import { bulkRange } from '../server/bulk.js';
import { normalizeParams } from '../server/engine/strategies/index.js';
import { DEFAULT_RULES } from '../server/store.js';

const VARIANTS: Record<string, { id: StrategyId; p: ParamValues }> = {
  'TP base': { id: 'trend-pullback', p: {} },
  'TP trend': { id: 'trend-pullback', p: { trendGate: 'ema' } },
  'TP min1': { id: 'trend-pullback', p: { minStopAtr: 1 } },
  'TP trail4': { id: 'trend-pullback', p: { exitStyle: 'trail', trailAtr: 4 } },
  'TP trend+min1': { id: 'trend-pullback', p: { trendGate: 'ema', minStopAtr: 1 } },
  'BR base': { id: 'breakout-retest', p: {} },
  'BR trail4': { id: 'breakout-retest', p: { exitStyle: 'trail', trailAtr: 4 } },
  'BR calm+trail4': { id: 'breakout-retest', p: { volGate: 'calm', exitStyle: 'trail', trailAtr: 4 } },
  'LS base': { id: 'liquidity-sweep', p: {} },
  'LS trail4': { id: 'liquidity-sweep', p: { exitStyle: 'trail', trailAtr: 4 } },
  'LS slow+trail4': { id: 'liquidity-sweep', p: { trendGate: 'slow', exitStyle: 'trail', trailAtr: 4 } },
  'LS exp+trail4': { id: 'liquidity-sweep', p: { volGate: 'expanding', exitStyle: 'trail', trailAtr: 4 } },
  'TB L55 t4': { id: 'trend-breakout', p: { lookback: 55, trailAtr: 4 } },
  'TB L100 t6': { id: 'trend-breakout', p: { lookback: 100, trailAtr: 6 } },
  'TB L100 t6 ema': { id: 'trend-breakout', p: { lookback: 100, trailAtr: 6, trendGate: 'ema' } },
  'TB L20 t4': { id: 'trend-breakout', p: { lookback: 20, trailAtr: 4 } },
  'TB L100 t6 stop3': { id: 'trend-breakout', p: { lookback: 100, trailAtr: 6, stopAtr: 3 } },
};
const TFS: Timeframe[] = ['15m', '1h', '4h', '1d'];
const LENGTH: Record<string, number> = { '15m': 35_000, '1h': 26_000, '4h': 13_000, '1d': 3000 };
const FEES = { makerFee: 0.0002, takerFee: 0.0005, slippage: 0.0002, dailyLossLimitPct: DEFAULT_RULES.dailyLossLimitPct, maxCostPctOfRisk: DEFAULT_RULES.maxCostPctOfRisk };
const MONTH = 30 * 86_400_000;

interface T {
  key: string; // variant|symbol|tf
  variant: string;
  strategy: string;
  symbol: string;
  tf: Timeframe;
  open: number;
  close: number;
  r: number;
}

// ---------- 1. every candidate's trades, as they would have happened ----------
const end = Math.floor(Date.now() / 86_400_000) * 86_400_000;
const trades: T[] = [];
const t0 = Date.now();
for (const tf of TFS)
  for (const sym of SYMBOLS) {
    const candles = await bulkRange(sym, tf, end - LENGTH[tf] * TF_MS[tf], end);
    for (const [variant, v] of Object.entries(VARIANTS)) {
      const res = runBacktest({ strategyId: v.id, symbol: sym, timeframe: tf, params: normalizeParams(v.id, v.p, DEFAULT_RULES), capital: 100, ...FEES, candles });
      for (const t of res.trades) trades.push({ key: `${variant}|${sym}|${tf}`, variant, strategy: variant.slice(0, 2), symbol: sym, tf, open: t.openedAt, close: t.closedAt, r: t.r });
    }
  }
console.log(`${trades.length.toLocaleString()} candidate trades from ${Object.keys(VARIANTS).length * TFS.length * SYMBOLS.length} candidates in ${Math.round((Date.now() - t0) / 1000)}s\n`);

// ---------- 2–4. walk forward ----------
type Group = (t: T) => string;
interface Policy {
  name: string;
  group: Group; // what is selected as one unit
  lookback: number; // months
  minTrades: number;
  minAvgR: number;
  onePerMarket?: boolean; // keep only the best unit per strategy × coin × timeframe
}
const policies: Policy[] = [
  { name: 'A per coin+tf, 6m, ≥8t, >+0.2R', group: (t) => t.key, lookback: 6, minTrades: 8, minAvgR: 0.2, onePerMarket: true },
  { name: 'B per coin+tf, 12m, ≥12t, >+0.2R', group: (t) => t.key, lookback: 12, minTrades: 12, minAvgR: 0.2, onePerMarket: true },
  { name: 'C variant+tf all coins, 6m, ≥30t, >+0.1R', group: (t) => `${t.variant}|${t.tf}`, lookback: 6, minTrades: 30, minAvgR: 0.1 },
  { name: 'D variant+tf all coins, 12m, ≥40t, >+0.1R', group: (t) => `${t.variant}|${t.tf}`, lookback: 12, minTrades: 40, minAvgR: 0.1 },
  { name: 'E best 3 variant+tf, 12m (the mix)', group: (t) => `${t.variant}|${t.tf}`, lookback: 12, minTrades: 40, minAvgR: 0, onePerMarket: false },
  { name: 'F always TB L100 t6 on 4h (no picking)', group: (t) => `${t.variant}|${t.tf}`, lookback: 0, minTrades: 0, minAvgR: -99 },
];

const first = Math.min(...trades.map((t) => t.open));
const f = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(3);
for (const P of policies) {
  const oos: T[] = [];
  const picksPerMonth: number[] = [];
  for (let T = first + 6 * MONTH; T + MONTH <= end; T += MONTH) {
    let chosen: Set<string>;
    if (P.name.startsWith('F')) chosen = new Set(['TB L100 t6|4h']);
    else {
      const past = new Map<string, number[]>();
      for (const t of trades) if (t.close < T && t.open >= T - P.lookback * MONTH) (past.get(P.group(t)) ?? past.set(P.group(t), []).get(P.group(t))!).push(t.r);
      let ranked = [...past.entries()].map(([k, rs]) => ({ k, n: rs.length, avg: rs.reduce((a, b) => a + b, 0) / rs.length })).filter((x) => x.n >= P.minTrades && x.avg > P.minAvgR);
      ranked.sort((a, b) => b.avg - a.avg);
      if (P.name.startsWith('E')) ranked = ranked.slice(0, 3);
      if (P.onePerMarket) {
        const seen = new Set<string>();
        ranked = ranked.filter((x) => {
          const [variant, sym, tf] = x.k.split('|');
          const m = `${variant.slice(0, 2)}|${sym}|${tf}`;
          if (seen.has(m)) return false;
          seen.add(m);
          return true;
        });
      }
      chosen = new Set(ranked.map((x) => x.k));
    }
    picksPerMonth.push(chosen.size);
    for (const t of trades) if (t.open >= T && t.open < T + MONTH && chosen.has(P.group(t))) oos.push(t);
  }
  const n = oos.length;
  const avg = n ? oos.reduce((a, t) => a + t.r, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(oos.reduce((a, t) => a + (t.r - avg) ** 2, 0) / (n - 1)) : 0;
  // equity in R, one unit per trade, in time order
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const t of [...oos].sort((a, b) => a.close - b.close)) {
    eq += t.r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const byYear: Record<string, number[]> = {};
  for (const t of oos) (byYear[new Date(t.open).getUTCFullYear()] ??= []).push(t.r);
  const years = Object.entries(byYear)
    .sort()
    .map(([y, rs]) => `${y}: ${rs.length}t ${f(rs.reduce((a, b) => a + b, 0) / rs.length)}`)
    .join(' · ');
  const byStrat: Record<string, number[]> = {};
  for (const t of oos) (byStrat[`${t.strategy} ${t.tf}`] ??= []).push(t.r);
  const top = Object.entries(byStrat)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 6)
    .map(([k, rs]) => `${k} ${rs.length}t ${f(rs.reduce((a, b) => a + b, 0) / rs.length)}`)
    .join(' · ');
  console.log(`${P.name}`);
  console.log(
    `   out-of-sample: ${n} trades, avg ${f(avg)}R, total ${f(avg * n)}R, t=${(sd ? (avg / sd) * Math.sqrt(n) : 0).toFixed(2)}, worst drawdown ${dd.toFixed(1)}R, picks/month ${(picksPerMonth.reduce((a, b) => a + b, 0) / Math.max(1, picksPerMonth.length)).toFixed(1)}`,
  );
  console.log(`   by year: ${years}`);
  console.log(`   what it traded: ${top}\n`);
}
