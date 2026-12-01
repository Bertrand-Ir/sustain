/**
 * Trend Breakout as one account: fresh coins + money simulation.
 *
 *   npx tsx scripts/portfolio.ts
 *
 * 1. Runs Trend Breakout UNCHANGED (4h, 100-bar channel, 2-ATR stop, 6-ATR trail) on every coin.
 * 2. Simulates one shared account: each trade risks a fixed % of the account's equity at entry,
 *    trades overlap across coins, profits compound. Reports yearly returns and the worst drop.
 */
import type { Trade } from "../shared/types.js";
import { SYMBOLS, TF_MS } from "../shared/types.js";
import { runBacktest } from "../server/engine/backtest.js";
import { bulkRange } from "../server/bulk.js";
import { normalizeParams } from "../server/engine/strategies/index.js";
import { DEFAULT_RULES } from "../server/store.js";

export const ORIGINAL = SYMBOLS.map((s) => s as string);
// established coins with 4h data since Jan 2022 and still trading (rule fixed before any results were seen)
export const FRESH = [
  "ADA",
  "DOT",
  "LTC",
  "BCH",
  "TRX",
  "ATOM",
  "NEAR",
  "FIL",
  "UNI",
  "AAVE",
  "ETC",
  "XLM",
  "ALGO",
  "ICP",
  "HBAR",
  "VET",
  "SAND",
  "MANA",
  "AXS",
  "EGLD",
  "THETA",
  "RUNE",
  "CRV",
  "GRT",
  "SHIB",
  "CHZ",
  "ENJ",
  "KAVA",
  "ZEC",
  "DASH",
  "XTZ",
  "NEO",
  "QTUM",
  "ZIL",
  "IOTA",
  "INJ",
].map((c) => `${c}USDT`);

const FEES = {
  makerFee: 0.0002,
  takerFee: 0.0005,
  slippage: 0.0002,
  dailyLossLimitPct: 0,
  maxCostPctOfRisk: DEFAULT_RULES.maxCostPctOfRisk,
};
const end = Math.floor(Date.now() / 86_400_000) * 86_400_000;
const f = (n: number, d = 2) => (n >= 0 ? "+" : "") + n.toFixed(d);
const avg = (xs: { r: number }[]) =>
  xs.length ? xs.reduce((a, t) => a + t.r, 0) / xs.length : 0;

type T = Trade & { coin: string };
async function tradesFor(symbols: string[]) {
  const out: T[] = [];
  for (const s of symbols) {
    const candles = await bulkRange(s, "4h", end - 13_000 * TF_MS["4h"], end);
    if (candles.length < 500) continue;
    const res = runBacktest({
      strategyId: "trend-breakout",
      symbol: s,
      timeframe: "4h",
      params: normalizeParams("trend-breakout", {}, DEFAULT_RULES),
      capital: 100,
      ...FEES,
      candles,
    });
    out.push(...res.trades.map((t) => ({ ...t, coin: s.replace("USDT", "") })));
  }
  return out;
}

function summary(name: string, ts: T[]) {
  const n = ts.length;
  const a = avg(ts);
  const sd = Math.sqrt(
    ts.reduce((s, t) => s + (t.r - a) ** 2, 0) / Math.max(1, n - 1),
  );
  const coins = [...new Set(ts.map((t) => t.coin))];
  const pos = coins.filter(
    (c) => avg(ts.filter((t) => t.coin === c)) > 0,
  ).length;
  const years = [
    ...new Set(ts.map((t) => new Date(t.openedAt).getUTCFullYear())),
  ].sort();
  console.log(
    `${name}: ${n} trades, avg ${f(avg(ts))}R, t=${((a / sd) * Math.sqrt(n)).toFixed(2)}, win ${((ts.filter((t) => t.r > 0).length / n) * 100).toFixed(0)}%, coins positive ${pos}/${coins.length}`,
  );
  console.log(
    `   by year: ${years.map((y) => `${y} ${f(avg(ts.filter((t) => new Date(t.openedAt).getUTCFullYear() === y)))} (${ts.filter((t) => new Date(t.openedAt).getUTCFullYear() === y).length})`).join(" · ")}`,
  );
  return { n, a };
}

/** One shared account: each trade risks `risk` of equity at entry; overlapping trades; compounding. */
function simulate(ts: T[], risk: number, from: number) {
  const ev: { t: number; kind: 0 | 1; i: number }[] = [];
  const list = ts.filter((t) => t.openedAt >= from);
  list.forEach((t, i) =>
    ev.push({ t: t.openedAt, kind: 0, i }, { t: t.closedAt, kind: 1, i }),
  );
  ev.sort((a, b) => a.t - b.t || a.kind - b.kind); // at equal times: open before close
  let eq = 1;
  let peak = 1;
  let dd = 0;
  let open = 0;
  let maxOpen = 0;
  const atRisk = new Map<number, number>();
  const yearStart = new Map<number, number>();
  const monthly = new Map<string, number>();
  for (const e of ev) {
    const y = new Date(e.t).getUTCFullYear();
    if (!yearStart.has(y)) yearStart.set(y, eq);
    if (e.kind === 0) {
      atRisk.set(e.i, eq * risk);
      maxOpen = Math.max(maxOpen, ++open);
    } else {
      const before = eq;
      eq += list[e.i].r * atRisk.get(e.i)!;
      open--;
      const m = new Date(e.t).toISOString().slice(0, 7);
      monthly.set(m, (monthly.get(m) ?? 1) * (eq / before));
      peak = Math.max(peak, eq);
      dd = Math.max(dd, 1 - eq / peak);
    }
  }
  const yrs = (ev[ev.length - 1].t - ev[0].t) / (365.25 * 86_400_000);
  const ys = [...yearStart.keys()].sort();
  const yearly = ys.map((y, k) => ({
    y,
    ret:
      (k + 1 < ys.length ? yearStart.get(ys[k + 1])! : eq) / yearStart.get(y)! -
      1,
  }));
  const months = [...monthly.values()];
  return {
    cagr: eq ** (1 / yrs) - 1,
    total: eq - 1,
    dd,
    maxOpen,
    yearly,
    upMonths: months.filter((m) => m > 1).length / months.length,
  };
}

const original = await tradesFor(ORIGINAL);
const fresh = await tradesFor(FRESH);
console.log("--- does it hold on coins it was never tested on? ---");
summary("8 original coins", original);
const fr = summary(`${FRESH.length} fresh coins`, fresh);
const byCoin = [...new Set(fresh.map((t) => t.coin))].map(
  (c) => `${c} ${f(avg(fresh.filter((t) => t.coin === c)), 2)}`,
);
console.log(`   fresh coins: ${byCoin.join(" · ")}`);
const all = [...original, ...fresh];
summary("all 44 coins", all);

console.log(
  "\n--- one account, all 44 coins, from 2022 (when every coin had data) ---",
);
const from = Date.UTC(2022, 0, 1);
const yearsTraded = (end - from) / (365.25 * 86_400_000);
console.log(
  `trades per month: ${(all.filter((t) => t.openedAt >= from).length / (yearsTraded * 12)).toFixed(0)} (vs ${(original.filter((t) => t.openedAt >= from).length / (yearsTraded * 12)).toFixed(0)} on the 8 original coins)`,
);
for (const [name, ts] of [
  ["8 original coins", original],
  ["all 44 coins", all],
] as const) {
  console.log(`\n${name}:`);
  for (const risk of [0.0025, 0.005, 0.01]) {
    const s = simulate(ts, risk, from);
    console.log(
      `  risk ${(risk * 100).toFixed(2)}% per trade: ${f(s.cagr * 100, 0)}% a year, worst drop −${(s.dd * 100).toFixed(0)}%, up months ${(s.upMonths * 100).toFixed(0)}%, most open at once ${s.maxOpen} | ${s.yearly.map((x) => `${x.y} ${f(x.ret * 100, 0)}%`).join(" · ")}`,
    );
  }
}
void fr;
