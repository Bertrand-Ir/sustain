import type { BacktestResult, Candle, ParamValues, StrategyId, Timeframe, Trade } from '../../shared/types.js';
import { PaperBroker } from './broker.js';
import { trendSeries } from './btcTrend.js';
import { computeMetrics, equityCurve } from './metrics.js';
import { createStrategy } from './strategies/index.js';

export interface BacktestInput {
  strategyId: StrategyId;
  symbol: string;
  timeframe: Timeframe;
  params: ParamValues;
  capital: number;
  makerFee: number;
  takerFee: number;
  slippage: number;
  dailyLossLimitPct: number;
  maxCostPctOfRisk: number;
  candles: Candle[];
  /** Bitcoin's candles on the same timeframe (altcoins only): for Brad Goh's "never fight Bitcoin" rule. */
  btcCandles?: Candle[];
}

/**
 * Replays candles through exactly the same strategy + broker code the live bots use.
 * Signals from a closed candle can only fill from the next candle onwards — no lookahead.
 */
function replay(input: BacktestInput) {
  const started = Date.now();
  const strat = createStrategy(input.strategyId, input.params);
  if (input.btcCandles?.length && input.symbol !== 'BTCUSDT') strat.context.btcTrend = trendSeries(input.btcCandles, Number(input.params.pivotLen ?? 3));
  const broker = new PaperBroker(input.capital, {
    makerFee: input.makerFee,
    takerFee: input.takerFee,
    slippage: input.slippage,
    riskPct: Number(input.params.riskPct),
    leverage: Number(input.params.leverage),
    dailyLossLimitPct: input.dailyLossLimitPct,
    maxCostPctOfRisk: input.maxCostPctOfRisk,
  });
  const trades: Trade[] = [];
  let seq = 0;
  return {
    step(c: Candle) {
      // 1) the bar trades against whatever was resting from previous closes
      for (const e of broker.process(c.t, c.o, c.h, c.l, c.c)) {
        if (e.type === 'closed') trades.push({ ...e.trade, id: `bt-${seq++}`, scenarioId: 'backtest', strategyId: input.strategyId, symbol: input.symbol, timeframe: input.timeframe, source: 'backtest' });
      }
      // 2) the strategy sees the closed bar and may arm / cancel orders for the next bars
      for (const s of strat.push(c)) {
        if (s.type === 'setup') broker.place(s.setup);
        else if (s.type === 'cancel' && !broker.position) broker.cancel();
        else if (s.type === 'protect') broker.breakEven(s.side, s.price);
      }
    },
    finish(): BacktestResult {
      const from = input.candles[0]?.t ?? 0;
      const to = input.candles[input.candles.length - 1]?.t ?? 0;
      return {
        strategyId: input.strategyId,
        symbol: input.symbol,
        timeframe: input.timeframe,
        params: input.params,
        startingCapital: input.capital,
        from,
        to,
        candles: input.candles.length,
        metrics: computeMetrics(trades, input.capital),
        equity: equityCurve(trades, input.capital, from),
        trades,
        ranAt: Date.now(),
        durationMs: Date.now() - started,
      };
    },
  };
}

export function runBacktest(input: BacktestInput): BacktestResult {
  const r = replay(input);
  for (const c of input.candles) r.step(c);
  return r.finish();
}

/** Same as runBacktest, but hands control back to the server every ~2,000 candles so live trading never stalls. */
export async function runBacktestAsync(input: BacktestInput): Promise<BacktestResult> {
  const r = replay(input);
  const cs = input.candles;
  for (let i = 0; i < cs.length; i++) {
    r.step(cs[i]);
    if (i % 2000 === 1999) await new Promise((res) => setImmediate(res));
  }
  return r.finish();
}
