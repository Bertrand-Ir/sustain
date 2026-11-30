/**
 * Strategy research harness.
 *
 *   npx tsx scripts/research.ts research '<variants JSON>' [strategyIds] [timeframes]
 *   npx tsx scripts/research.ts holdout  '<variants JSON>' [strategyIds] [timeframes]
 *
 * Variants are named sets of setting overrides, e.g. '{"base":{},"trend":{"trendGate":"ema"}}'.
 * Every variant runs on all 8 coins and is judged POOLED: an idea that only works on one coin is
 * most likely luck. Each coin's history is split by time: the older 75% is for research, the newest
 * 25% is the holdout ("final exam"), only to be run once the research is finished.
 */
import type { ParamValues, StrategyId, Timeframe, Trade } from '../shared/types.js';
import { SYMBOLS, TF_MS } from '../shared/types.js';
import { runBacktest } from '../server/engine/backtest.js';
import { bulkRange } from '../server/bulk.js';
import { normalizeParams, STRATEGIES } from '../server/engine/strategies/index.js';
import { DEFAULT_RULES } from '../server/store.js';

const [phase = 'research', variantsJson = '{"base":{}}', strategyArg, tfArg] = process.argv.slice(2);
if (phase !== 'research' && phase !== 'holdout') throw new Error('phase must be research or holdout');
const variants = JSON.parse(variantsJson) as Record<string, ParamValues>;
const strategies = strategyArg ? strategyArg.split(',') : STRATEGIES.map((s) => s.id);
const tfs = (tfArg ? tfArg.split(',') : ['15m', '1h', '4h']) as Timeframe[];
const LENGTH: Record<string, number> = { '5m': 35_000, '15m': 35_000, '1h': 26_000, '4h': 13_000, '1d': 3000 };
const HOLDOUT = 0.25;
const FEES = { makerFee: 0.0002, takerFee: 0.0005, slippage: 0.0002, dailyLossLimitPct: DEFAULT_RULES.dailyLossLimitPct, maxCostPctOfRisk: DEFAULT_RULES.maxCostPctOfRisk };

// complete days only (bulk files), so every run sees exactly the same data
const end = Math.floor(Date.now() / 86_400_000) * 86_400_000;
const data = new Map<string, { candles: Awaited<ReturnType<typeof bulkRange>>; split: number }>();
for (const tf of tfs)
  for (const sym of SYMBOLS) {
    const cs = await bulkRange(sym, tf, end - LENGTH[tf] * TF_MS[tf], end);
    data.set(`${sym}:${tf}`, { candles: cs, split: Math.floor(cs.length * (1 - HOLDOUT)) });
  }
const first = data.get(`${SYMBOLS[0]}:${tfs[0]}`)!;
console.log(
  `${phase} · ${tfs.join(', ')} · ${SYMBOLS.length} coins · ${phase === 'research' ? 'older 75%' : 'newest 25% (holdout)'} · e.g. ${SYMBOLS[0]} ${tfs[0]}: ${new Date((phase === 'research' ? first.candles[0] : first.candles[first.split]).t).toISOString().slice(0, 10)} → ${new Date((phase === 'research' ? first.candles[first.split - 1] : first.candles.at(-1)!).t).toISOString().slice(0, 10)}\n`,
);

const f = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(3);
for (const id of strategies) {
  console.log(`== ${STRATEGIES.find((s) => s.id === id)!.name}`);
  for (const [name, over] of Object.entries(variants)) {
    const params = normalizeParams(id as StrategyId, { ...over }, DEFAULT_RULES);
    const all: Trade[] = [];
    const byTf: Record<string, Trade[]> = {};
    let coinsPos = 0;
    let coinsCounted = 0;
    const t0 = Date.now();
    for (const tf of tfs)
      for (const sym of SYMBOLS) {
        const d = data.get(`${sym}:${tf}`)!;
        // the holdout run still warms up on the candles just before it, without counting their trades
        const warm = 600;
        const slice = phase === 'research' ? d.candles.slice(0, d.split) : d.candles.slice(Math.max(0, d.split - warm));
        const from = phase === 'research' ? 0 : d.candles[d.split].t;
        const res = runBacktest({ strategyId: id as StrategyId, symbol: sym, timeframe: tf, params, capital: 100, ...FEES, candles: slice });
        const ts = res.trades.filter((t) => t.openedAt >= from);
        all.push(...ts);
        (byTf[tf] ??= []).push(...ts);
        if (ts.length >= 10) {
          coinsCounted++;
          if (ts.reduce((a, t) => a + t.r, 0) > 0) coinsPos++;
        }
      }
    const n = all.length;
    const avg = n ? all.reduce((a, t) => a + t.r, 0) / n : 0;
    const sd = n > 1 ? Math.sqrt(all.reduce((a, t) => a + (t.r - avg) ** 2, 0) / (n - 1)) : 0;
    const win = all.filter((t) => t.r > 0);
    const gw = win.reduce((a, t) => a + t.r, 0);
    const gl = -all.filter((t) => t.r <= 0).reduce((a, t) => a + t.r, 0);
    const side = (sd2: 'long' | 'short') => {
      const ts = all.filter((t) => t.side === sd2);
      return `${sd2} ${ts.length}t ${f(ts.length ? ts.reduce((a, t) => a + t.r, 0) / ts.length : 0)}`;
    };
    const tfLine = tfs.map((tf) => {
      const ts = byTf[tf] ?? [];
      return `${tf} ${ts.length}t ${f(ts.length ? ts.reduce((a, t) => a + t.r, 0) / ts.length : 0)}`;
    });
    console.log(
      `  ${name.padEnd(22)} ${String(n).padStart(5)}t  avg ${f(avg)}R  t=${(sd ? (avg / sd) * Math.sqrt(n) : 0).toFixed(2).padStart(5)}  PF ${(gl ? gw / gl : 0).toFixed(2)}  win ${((win.length / Math.max(1, n)) * 100).toFixed(0)}%  markets+ ${coinsPos}/${coinsCounted}  | ${tfLine.join(' · ')} | ${side('long')} · ${side('short')}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`,
    );
  }
}
