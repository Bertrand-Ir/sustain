// CLI backtest: npx tsx scripts/backtest.ts [symbol] [timeframe] [candles]
import type { StrategyId, Timeframe } from '../shared/types.js';
import { runBacktest } from '../server/engine/backtest.js';
import { normalizeParams, STRATEGIES } from '../server/engine/strategies/index.js';
import { fetchCandles } from '../server/market.js';

const symbol = process.argv[2] ?? 'BTCUSDT';
const tf = (process.argv[3] ?? '15m') as Timeframe;
const count = Number(process.argv[4] ?? 3000);

const candles = await fetchCandles(symbol, tf, count);
console.log(`${symbol} ${tf} · ${candles.length} candles · ${new Date(candles[0].t).toISOString()} → ${new Date(candles.at(-1)!.t).toISOString()}\n`);
for (const s of STRATEGIES) {
  const r = runBacktest({
    strategyId: s.id as StrategyId,
    symbol,
    timeframe: tf,
    params: normalizeParams(s.id, {}),
    capital: 10_000,
    makerFee: 0.0002,
    takerFee: 0.0005,
    slippage: 0.0002,
    dailyLossLimitPct: 3,
    maxCostPctOfRisk: Number(process.env.MAX_COST_PCT ?? 15),
    candles,
  });
  const m = r.metrics;
  console.log(
    `${s.name.padEnd(26)} trades ${String(m.trades).padStart(3)}  win ${(m.winRate * 100).toFixed(0).padStart(3)}%  exp ${m.expectancyR.toFixed(2).padStart(5)}R  PF ${m.profitFactor.toFixed(2).padStart(5)}  net ${m.netPnl.toFixed(0).padStart(6)}  DD ${m.maxDrawdownPct.toFixed(1)}%  avgL ${m.avgLossR.toFixed(2)}R fees ${m.fees.toFixed(0)}  (${r.durationMs}ms)`,
  );
}
