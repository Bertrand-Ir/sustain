/**
 * Brad Goh's three setups, backtested on every condition his rules allow.
 *
 *   npx tsx scripts/bradgoh.ts            → docs/brad-goh-backtest.md + docs/brad-goh-backtest.json
 *
 * Markets: 8 coins × 5m/15m/1h/4h/1d, long histories from Binance's bulk files.
 * Conditions (only choices Brad's rules leave open):
 *   Trend Pullback:     target 2R | 3R  ×  zone: full pivot | refined origin candle
 *   Breakout & Retest:  target 2R | 3R  ×  entry: edge | 50%  ×  stop: past the imbalance | past the momentum candle
 *   Liquidity Sweep:    target 3R  ×  entry: right after the shift | retest of the swept level
 *                       ×  liquidity: equal or swing lows | equal lows only  ×  institutional-zone tap required | not
 * On top of each: "never fight Bitcoin" on | off (altcoins), and Sustain's cost rule on | off
 * (skip setups whose stop is so tight that fees and slippage take > 15% of the risk; not Brad's rule).
 *
 * Every trade is "as it happened": strategies only see closed candles; fills start on the next one.
 * Results are in R (multiples of the amount risked), after fees and slippage.
 * The honest check: choose the best condition on the OLDER 70% of each history only, then look at how
 * that choice did on the NEWEST 30%, which the choice never saw.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Candle, ParamValues, StrategyId, Timeframe } from '../shared/types.js';
import { SYMBOLS, TF_MS } from '../shared/types.js';
import { bulkRange } from '../server/bulk.js';
import { runBacktest } from '../server/engine/backtest.js';
import { getMeta, normalizeParams } from '../server/engine/strategies/index.js';
import { DEFAULT_RULES } from '../server/store.js';

const TFS: Timeframe[] = ['5m', '15m', '1h', '4h', '1d'];
const LENGTH: Record<string, number> = { '5m': 50_000, '15m': 35_000, '1h': 26_000, '4h': 13_000, '1d': 3000 };
const LIVE = { symbols: ['BTCUSDT', 'ETHUSDT'], timeframes: ['15m', '1h', '4h', '1d'] };
const FEES = { makerFee: 0.0002, takerFee: 0.0005, slippage: 0.0002, dailyLossLimitPct: DEFAULT_RULES.dailyLossLimitPct };
const COST_RULE = DEFAULT_RULES.maxCostPctOfRisk;

interface Cond {
  strategy: StrategyId;
  label: string; // the rule choices, in words
  params: ParamValues;
  canonical: boolean; // Brad's default (what trades live)
}

const CONDITIONS: Cond[] = [];
for (const rr of [2, 3])
  for (const zoneMode of ['full', 'refined']) CONDITIONS.push({ strategy: 'bg-trend-pullback', label: `${rr}R · ${zoneMode === 'full' ? 'full pivot' : 'refined zone'}`, params: { rr, zoneMode }, canonical: rr === 3 && zoneMode === 'full' });
for (const rr of [2, 3])
  for (const entryLevel of ['edge', 'mid'])
    for (const stopAt of ['gap', 'candle'])
      CONDITIONS.push({
        strategy: 'bg-breakout-retest',
        label: `${rr}R · entry ${entryLevel === 'mid' ? '50%' : 'edge'} · stop past ${stopAt === 'gap' ? 'imbalance' : 'momentum candle'}`,
        params: { rr, entryLevel, stopAt },
        canonical: rr === 2 && entryLevel === 'mid' && stopAt === 'gap',
      });
for (const entryMode of ['shift', 'retest'])
  for (const pools of ['any', 'equal'])
    for (const requireZone of [true, false])
      CONDITIONS.push({
        strategy: 'bg-liquidity-sweep',
        label: `3R · entry ${entryMode === 'shift' ? 'after shift' : 'retest'} · ${pools === 'any' ? 'equal or swing lows' : 'equal lows only'} · zone tap ${requireZone ? 'required' : 'not required'}`,
        params: { entryMode, pools, requireZone },
        canonical: entryMode === 'shift' && pools === 'any' && requireZone,
      });

interface Run {
  strategy: StrategyId;
  cond: string;
  canonical: boolean;
  btcAlign: boolean;
  costRule: boolean;
  symbol: string;
  tf: Timeframe;
  split: number; // time of the 70% cut of this market's history
  trades: { open: number; close: number; r: number }[];
}

// ---------- 1. every run ----------
const end = Math.floor(Date.now() / 86_400_000) * 86_400_000;
const runs: Run[] = [];
const t0 = Date.now();
let done = 0;
const total = TFS.length * SYMBOLS.length;
for (const tf of TFS) {
  const btc = await bulkRange('BTCUSDT', tf, end - LENGTH[tf] * TF_MS[tf], end);
  for (const symbol of SYMBOLS) {
    const candles: Candle[] = symbol === 'BTCUSDT' ? btc : await bulkRange(symbol, tf, end - LENGTH[tf] * TF_MS[tf], end);
    done++;
    if (candles.length < 500) continue;
    const split = candles[Math.floor(candles.length * 0.7)].t;
    for (const c of CONDITIONS)
      for (const btcAlign of symbol === 'BTCUSDT' ? [true] : [true, false])
        for (const costRule of [true, false]) {
          const res = runBacktest({
            strategyId: c.strategy,
            symbol,
            timeframe: tf,
            params: normalizeParams(c.strategy, { ...c.params, btcAlign }, DEFAULT_RULES),
            capital: 100,
            ...FEES,
            maxCostPctOfRisk: costRule ? COST_RULE : 0,
            candles,
            btcCandles: symbol === 'BTCUSDT' ? undefined : btc,
          });
          runs.push({ strategy: c.strategy, cond: c.label, canonical: c.canonical, btcAlign, costRule, symbol, tf, split, trades: res.trades.map((t) => ({ open: t.openedAt, close: t.closedAt, r: t.r })) });
        }
    process.stdout.write(`\r${done}/${total} markets · ${runs.length} backtests · ${Math.round((Date.now() - t0) / 1000)}s   `);
  }
}
console.log(`\n${runs.length.toLocaleString()} backtests, ${runs.reduce((a, r) => a + r.trades.length, 0).toLocaleString()} trades, ${Math.round((Date.now() - t0) / 1000)}s\n`);

// ---------- 2. statistics ----------
interface Stats {
  n: number;
  win: number;
  avg: number;
  pf: number;
  t: number;
  dd: number; // worst drop of cumulative R
  older: { n: number; avg: number };
  newer: { n: number; avg: number };
}
function stats(rs: Run[]): Stats {
  const all = rs.flatMap((r) => r.trades.map((t) => ({ ...t, newer: t.open >= r.split })));
  const n = all.length;
  const sum = all.reduce((a, t) => a + t.r, 0);
  const avg = n ? sum / n : 0;
  const sd = n > 1 ? Math.sqrt(all.reduce((a, t) => a + (t.r - avg) ** 2, 0) / (n - 1)) : 0;
  const gw = all.filter((t) => t.r > 0).reduce((a, t) => a + t.r, 0);
  const gl = -all.filter((t) => t.r <= 0).reduce((a, t) => a + t.r, 0);
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const t of [...all].sort((a, b) => a.close - b.close)) {
    eq += t.r;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const part = (xs: typeof all) => ({ n: xs.length, avg: xs.length ? xs.reduce((a, t) => a + t.r, 0) / xs.length : 0 });
  return {
    n,
    win: n ? all.filter((t) => t.r > 0).length / n : 0,
    avg,
    pf: gl > 0 ? gw / gl : gw > 0 ? 99 : 0,
    t: sd > 0 ? avg / (sd / Math.sqrt(n)) : 0,
    dd,
    older: part(all.filter((t) => !t.newer)),
    newer: part(all.filter((t) => t.newer)),
  };
}

const name = (id: StrategyId) => getMeta(id).name.replace('Brad Goh · ', '');
const R = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const statCells = (s: Stats) => [s.n, `${(s.win * 100).toFixed(0)}%`, R(s.avg), s.pf >= 99 ? '∞' : s.pf.toFixed(2), s.t.toFixed(1), `${s.dd.toFixed(1)}R`, s.older.n ? R(s.older.avg) : '—', s.newer.n ? `${R(s.newer.avg)} (${s.newer.n})` : '—'];
const HEAD = ['Trades', 'Won', 'Avg per trade', 'PF', 't', 'Worst drop', 'Older 70%', 'Newest 30% (trades)'];
const isLive = (r: Run) => LIVE.symbols.includes(r.symbol) && LIVE.timeframes.includes(r.tf);
const STRATS = [...new Set(CONDITIONS.map((c) => c.strategy))];

const md: string[] = [];
md.push(`# Brad Goh's setups: backtest on every condition`, '');
md.push(`Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/bradgoh.ts\`. ${runs.length.toLocaleString()} backtests, ${runs.reduce((a, r) => a + r.trades.length, 0).toLocaleString()} trades.`, '');
md.push('All results are in R (1R = the amount risked on a trade), after fees and slippage. "t" is how sure the average is: about 2 or more means it is unlikely to be luck. "Older 70%" and "Newest 30%" split each market\'s history in time.', '');
md.push(`History per market: ${TFS.map((tf) => `${tf} ${Math.round((LENGTH[tf] * TF_MS[tf]) / 86_400_000)} days`).join(', ')} (or since the coin was listed).`, '');

// A. Brad's default settings (what trades live)
md.push(`## 1. Brad's default settings`, '');
md.push(`These are the settings Sustain trades live (Bitcoin rule and cost rule on). Live trading runs on **BTC and ETH, 15m to 1d**, as Brad says to start.`, '');
for (const id of STRATS) {
  const canon = CONDITIONS.find((c) => c.strategy === id && c.canonical)!;
  md.push(`### ${getMeta(id).name}`, '', `Settings: ${canon.label}.`, '');
  md.push(row(['Markets', ...HEAD]), row(Array(HEAD.length + 1).fill('---')));
  const base = runs.filter((r) => r.strategy === id && r.canonical && r.btcAlign && r.costRule);
  md.push(row(['**BTC + ETH, 15m–1d (live)**', ...statCells(stats(base.filter(isLive)))]));
  for (const tf of TFS) md.push(row([`BTC + ETH ${tf}`, ...statCells(stats(base.filter((r) => LIVE.symbols.includes(r.symbol) && r.tf === tf)))]));
  for (const tf of TFS) md.push(row([`All 8 coins ${tf}`, ...statCells(stats(base.filter((r) => r.tf === tf)))]));
  md.push(row(['**All 8 coins, all timeframes**', ...statCells(stats(base))]), '');
}

// B. every condition, pooled over the 8 coins and 5 timeframes
md.push(`## 2. Every condition`, '');
md.push('Each row pools all 8 coins and all 5 timeframes.', '');
for (const id of STRATS) {
  md.push(`### ${name(id)}`, '');
  md.push(row(['Condition', 'Never fight BTC', 'Cost rule', ...HEAD]), row(Array(HEAD.length + 3).fill('---')));
  const rows: { s: Stats; cells: string[] }[] = [];
  for (const c of CONDITIONS.filter((x) => x.strategy === id))
    for (const btcAlign of [true, false])
      for (const costRule of [true, false]) {
        const rs = runs.filter((r) => r.strategy === id && r.cond === c.label && r.costRule === costRule && (r.symbol === 'BTCUSDT' || r.btcAlign === btcAlign));
        const s = stats(rs);
        rows.push({ s, cells: [`${c.label}${c.canonical ? ' **(default)**' : ''}`, btcAlign ? 'on' : 'off', costRule ? 'on' : 'off', ...statCells(s).map(String)] });
      }
  rows.sort((a, b) => b.s.avg - a.s.avg);
  for (const r of rows) md.push(row(r.cells));
  md.push('');
}

// C. the honest check: pick on the older 70%, judge on the newest 30%
md.push(`## 3. The honest check: choose on old data, judge on new data`, '');
md.push(
  'For each strategy and timeframe, the condition with the best average on the **older 70%** (at least 30 trades, all 8 coins pooled) is picked. The last column is what that pick did on the **newest 30%**, which the pick never saw. If picking worked, the last column stays positive.',
  '',
);
md.push(row(['Strategy', 'Timeframe', 'Picked on old data', 'Old 70%', 'New 30% (trades)']), row(Array(5).fill('---')));
const picks: { avg: number; n: number }[] = [];
for (const id of STRATS)
  for (const tf of TFS) {
    let best: { label: string; older: Stats['older']; newer: Stats['newer'] } | null = null;
    for (const c of CONDITIONS.filter((x) => x.strategy === id))
      for (const btcAlign of [true, false])
        for (const costRule of [true, false]) {
          const s = stats(runs.filter((r) => r.strategy === id && r.tf === tf && r.cond === c.label && r.costRule === costRule && (r.symbol === 'BTCUSDT' || r.btcAlign === btcAlign)));
          if (s.older.n >= 30 && (!best || s.older.avg > best.older.avg)) best = { label: `${c.label} · BTC rule ${btcAlign ? 'on' : 'off'} · cost rule ${costRule ? 'on' : 'off'}`, older: s.older, newer: s.newer };
        }
    if (!best) {
      md.push(row([name(id), tf, 'not enough trades', '—', '—']));
      continue;
    }
    picks.push({ avg: best.newer.avg, n: best.newer.n });
    md.push(row([name(id), tf, best.label, R(best.older.avg), best.newer.n ? `${R(best.newer.avg)} (${best.newer.n})` : '—']));
  }
const pn = picks.reduce((a, p) => a + p.n, 0);
md.push('', `All picks together on the newest 30%: **${pn ? R(picks.reduce((a, p) => a + p.avg * p.n, 0) / pn) : '—'} per trade** over ${pn} trades.`, '');

// D. what each rule choice does (all else pooled)
md.push(`## 4. What each choice does`, '');
md.push('Average R per trade with each choice, everything else pooled (all coins, timeframes and other choices).', '');
md.push(row(['Strategy', 'Choice', 'Option', 'Trades', 'Avg per trade', 'Newest 30%']), row(Array(6).fill('---')));
const choice = (id: StrategyId, what: string, pick: (r: Run) => string) => {
  const groups = new Map<string, Run[]>();
  for (const r of runs.filter((x) => x.strategy === id)) {
    const k = pick(r);
    if (k) groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [k, rs] of groups) {
    const s = stats(rs);
    md.push(row([name(id), what, k, s.n, R(s.avg), s.newer.n ? R(s.newer.avg) : '—']));
  }
};
for (const id of STRATS) {
  choice(id, 'Never fight BTC (altcoins)', (r) => (r.symbol === 'BTCUSDT' ? '' : r.btcAlign ? 'on' : 'off'));
  choice(id, 'Cost rule', (r) => (r.costRule ? 'on' : 'off'));
  choice(id, 'Timeframe', (r) => r.tf);
  for (const part of [...new Set(CONDITIONS.filter((c) => c.strategy === id).flatMap((c) => c.label.split(' · ')))].length ? [0, 1, 2, 3] : []) choice(id, `Rule choice ${part + 1}`, (r) => r.cond.split(' · ')[part] ?? '');
}
md.push('');

// E. per coin with the defaults
md.push(`## 5. Per coin (default settings, all timeframes)`, '');
md.push(row(['Strategy', ...SYMBOLS.map((s) => s.replace('USDT', ''))]), row(Array(SYMBOLS.length + 1).fill('---')));
for (const id of STRATS) {
  const base = runs.filter((r) => r.strategy === id && r.canonical && r.btcAlign && r.costRule);
  md.push(
    row([
      name(id),
      ...SYMBOLS.map((sym) => {
        const s = stats(base.filter((r) => r.symbol === sym));
        return s.n ? `${R(s.avg)} (${s.n})` : '—';
      }),
    ]),
  );
}
md.push('');

const out = path.resolve('docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'brad-goh-backtest.md'), md.join('\n'));
const json = runs.map((r) => ({ ...r, stats: stats([r]), trades: undefined }));
fs.writeFileSync(path.join(out, 'brad-goh-backtest.json'), JSON.stringify({ generated: new Date().toISOString(), conditions: CONDITIONS, runs: json }, null, 0));
console.log(`Report: docs/brad-goh-backtest.md`);
for (const id of STRATS) {
  const base = runs.filter((r) => r.strategy === id && r.canonical && r.btcAlign && r.costRule);
  const live = stats(base.filter(isLive));
  const all = stats(base);
  console.log(`${name(id).padEnd(26)} defaults · live markets (BTC+ETH 15m–1d): ${live.n} trades, ${R(live.avg)} (t ${live.t.toFixed(1)}), newest 30% ${R(live.newer.avg)} · all 40 markets: ${all.n} trades, ${R(all.avg)} (t ${all.t.toFixed(1)})`);
}
console.log(`Picked on old data, judged on new: ${pn ? R(picks.reduce((a, p) => a + p.avg * p.n, 0) / pn) : '—'} over ${pn} trades`);
