/**
 * Craig Percoco's 15m + 1m scalping model, backtested on every condition his rules allow.
 *
 *   npx tsx scripts/percoco.ts            → docs/craig-percoco-backtest.md + docs/craig-percoco-backtest.json
 *   npx tsx scripts/percoco.ts --quick    → Bitcoin only, his default settings, 30 days (a smoke test)
 *
 * Markets: 8 coins on the 1-minute chart (the 15-minute chart is built from the same candles),
 * DAYS days of history from Binance's bulk files.
 * Conditions (only the choices Craig's rules leave open):
 *   15m point of interest: unmitigated 15m gap | 15m gap or previous day high/low
 *   1m gap location:       discount (below 50%) | on the 61.8% level
 *   stop:                  beyond the sweep | beyond the order block
 *   exit:                  fixed 4R | trail toward the next 15m gap
 *   hours:                 any | London + New York
 * Always: entry at the 50% of the 1m gap, break-even on the next favourable 1m break of structure.
 * Each with costs (Sustain's cost rule on | off) and once before any costs (to see if the entries alone have an edge).
 * Cost rule: (skip setups whose stop is so tight that fees and slippage
 * take > 15% of the risk; not Craig's rule, but at 1-minute it matters most).
 *
 * Every trade is "as it happened": the strategy only sees closed candles; fills start on the next one.
 * Results are in R (multiples of the amount risked), after fees and slippage.
 * The honest check: choose the best condition on the OLDER 70% of each history only, then look at how
 * that choice did on the NEWEST 30%, which the choice never saw.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Candle, ParamValues } from '../shared/types.js';
import { SYMBOLS } from '../shared/types.js';
import { bulkRange } from '../server/bulk.js';
import { runBacktest } from '../server/engine/backtest.js';
import { normalizeParams } from '../server/engine/strategies/index.js';
import { DEFAULT_RULES } from '../server/store.js';

const QUICK = process.argv.includes('--quick');
const DAYS = QUICK ? 30 : 120;
const ID = 'cp-scalp' as const;
const LIVE = ['BTCUSDT', 'ETHUSDT'];
const FEES = { makerFee: 0.0002, takerFee: 0.0005, slippage: 0.0002, dailyLossLimitPct: DEFAULT_RULES.dailyLossLimitPct };
const COST_RULE = DEFAULT_RULES.maxCostPctOfRisk;

interface Cond {
  label: string;
  params: ParamValues;
  canonical: boolean; // Craig's default (what trades live)
}
const CONDITIONS: Cond[] = [];
for (const poi of ['fvg', 'fvg+pd'])
  for (const discount of ['half', 'golden'])
    for (const stopAt of ['sweep', 'ob'])
      for (const exitStyle of ['target', 'trail'])
        for (const session of ['all', 'ldn-ny'])
          CONDITIONS.push({
            label: [
              poi === 'fvg' ? '15m gap' : '15m gap or PDH/PDL',
              discount === 'half' ? 'discount <50%' : 'on 61.8%',
              stopAt === 'sweep' ? 'stop past sweep' : 'stop past order block',
              exitStyle === 'target' ? '4R target' : 'trail',
              session === 'all' ? 'any hour' : 'London + NY',
            ].join(' · '),
            params: { poi, discount, stopAt, exitStyle, session },
            canonical: poi === 'fvg' && discount === 'half' && stopAt === 'sweep' && exitStyle === 'target' && session === 'all',
          });
const conds = QUICK ? CONDITIONS.filter((c) => c.canonical) : CONDITIONS;
const symbols = QUICK ? ['BTCUSDT'] : [...SYMBOLS];

interface Run {
  cond: string;
  canonical: boolean;
  costRule: boolean;
  symbol: string;
  split: number;
  trades: { open: number; close: number; r: number; hours: number; stopPct?: number }[];
}

// ---------- 1. every run (one child process per coin, as many at once as there are cores) ----------
// Binance publishes a month's bulk file a few days after it ends: history runs to the end of last month.
const now = new Date();
const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (now.getUTCDate() < 4 ? 1 : 0), 1);
const from = end - DAYS * 86_400_000;
const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** Every condition on one coin; with costs (rule on / off) and before any costs. */
async function coinRuns(symbol: string): Promise<{ runs: Run[]; gross: Run[] }> {
  const candles: Candle[] = await bulkRange(symbol, '1m', from, end);
  if (candles.length < 5000) return { runs: [], gross: [] };
  const split = candles[Math.floor(candles.length * 0.7)].t;
  const runs: Run[] = [];
  const gross: Run[] = [];
  for (const c of conds)
    for (const mode of ['rule', 'off', 'gross'] as const) {
      const res = runBacktest({
        strategyId: ID,
        symbol,
        timeframe: '1m',
        params: normalizeParams(ID, c.params, DEFAULT_RULES),
        capital: 100,
        ...(mode === 'gross' ? { makerFee: 0, takerFee: 0, slippage: 0, dailyLossLimitPct: FEES.dailyLossLimitPct } : FEES),
        maxCostPctOfRisk: mode === 'rule' ? COST_RULE : 0,
        candles,
      });
      const rr = Number(normalizeParams(ID, c.params).rr);
      (mode === 'gross' ? gross : runs).push({
        cond: c.label,
        canonical: c.canonical,
        costRule: mode === 'rule',
        symbol,
        split,
        trades: res.trades.map((t) => ({
          open: t.openedAt,
          close: t.closedAt,
          r: t.r,
          hours: (t.closedAt - t.openedAt) / 3_600_000,
          stopPct: c.params.exitStyle === 'target' ? (Math.abs(t.tp - t.entry) / rr / t.entry) * 100 : undefined,
        })),
      });
    }
  return { runs, gross };
}

const child = arg('--coin');
if (child) {
  fs.writeFileSync(arg('--out')!, JSON.stringify(await coinRuns(child)));
  process.exit(0);
}

const runs: Run[] = [];
const grossRuns: Run[] = [];
const t0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'percoco-'));
let done = 0;
const queue = [...symbols];
const worker = async () => {
  for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
    const out = path.join(tmp, `${symbol}.json`);
    const args = [...process.execArgv, process.argv[1], '--coin', symbol, '--out', out, ...(QUICK ? ['--quick'] : [])];
    await new Promise<void>((ok, fail) => spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', (code) => (code === 0 ? ok() : fail(new Error(`${symbol} failed (${code})`)))));
    const got = JSON.parse(fs.readFileSync(out, 'utf8')) as { runs: Run[]; gross: Run[] };
    if (!got.runs.length) console.log(`\n${symbol}: not enough 1-minute history, skipped`);
    runs.push(...got.runs);
    grossRuns.push(...got.gross);
    done++;
    process.stdout.write(`\r${done}/${symbols.length} coins · ${runs.length + grossRuns.length} backtests · ${Math.round((Date.now() - t0) / 1000)}s   `);
  }
};
await Promise.all(Array.from({ length: Math.min(os.cpus().length, symbols.length) }, worker));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${(runs.length + grossRuns.length).toLocaleString()} backtests, ${runs.reduce((a, r) => a + r.trades.length, 0).toLocaleString()} trades with costs, ${Math.round((Date.now() - t0) / 1000)}s\n`);

// ---------- 2. statistics ----------
interface Stats {
  n: number;
  win: number;
  avg: number;
  pf: number;
  t: number;
  dd: number;
  best: number;
  perDay: number;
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
  const markets = new Set(rs.map((r) => r.symbol)).size || 1;
  return {
    n,
    win: n ? all.filter((t) => t.r > 0).length / n : 0,
    avg,
    pf: gl > 0 ? gw / gl : gw > 0 ? 99 : 0,
    t: sd > 0 ? avg / (sd / Math.sqrt(n)) : 0,
    dd,
    best: n ? Math.max(...all.map((t) => t.r)) : 0,
    perDay: n / markets / DAYS,
    older: part(all.filter((t) => !t.newer)),
    newer: part(all.filter((t) => t.newer)),
  };
}

const R = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`;
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const statCells = (s: Stats) => [s.n, s.perDay.toFixed(1), `${(s.win * 100).toFixed(0)}%`, R(s.avg), s.pf >= 99 ? '∞' : s.pf.toFixed(2), s.t.toFixed(1), `${s.dd.toFixed(1)}R`, s.n ? R(s.best) : '—', s.older.n ? R(s.older.avg) : '—', s.newer.n ? `${R(s.newer.avg)} (${s.newer.n})` : '—'];
const HEAD = ['Trades', 'Per coin per day', 'Won', 'Avg per trade', 'PF', 't', 'Worst drop', 'Best trade', 'Older 70%', 'Newest 30% (trades)'];

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
if (QUICK) {
  for (const r of grossRuns) {
    const s = stats([r]);
    console.log(`${r.symbol} before any costs: ${s.n} trades, ${(s.win * 100).toFixed(0)}% won, ${R(s.avg)} per trade, PF ${s.pf.toFixed(2)}, t ${s.t.toFixed(1)}, median stop ${median(r.trades.flatMap((t) => (t.stopPct === undefined ? [] : [t.stopPct]))).toFixed(3)}%`);
  }
  for (const r of runs) {
    const s = stats([r]);
    console.log(`${r.symbol} cost rule ${r.costRule ? 'on ' : 'off'}: ${s.n} trades (${s.perDay.toFixed(1)}/day), ${(s.win * 100).toFixed(0)}% won, ${R(s.avg)} per trade, PF ${s.pf.toFixed(2)}, t ${s.t.toFixed(1)}, best ${R(s.best)}`);
  }
  process.exit(0);
}

const coins = symbols.filter((x) => runs.some((r) => r.symbol === x));
const md: string[] = [];
md.push(`# Craig Percoco's 15m/1m scalping model: backtest on every condition`, '');
md.push(`Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/percoco.ts\`. ${(runs.length + grossRuns.length).toLocaleString()} backtests, ${runs.reduce((a, r) => a + r.trades.length, 0).toLocaleString()} trades, ${DAYS} days of 1-minute candles per coin.`, '');
md.push('All results are in R (1R = the amount risked on a trade), after fees (0.02% maker, 0.05% taker) and 0.02% slippage. "t" is how sure the average is: about 2 or more means it is unlikely to be luck. "Older 70%" and "Newest 30%" split each coin\'s history in time.', '');
md.push(
  "What is automated: 15m fair value gaps (unmitigated until price returns), previous day high/low, the 1m change of character after the 15m zone is reached, the 1m gap left by the shift, its Fibonacci location, entry at the gap's 50%, stop beyond the sweep or order block, break-even on the next favourable 1m break of structure, 4R or trailing exit. Not automated: Craig's hand-drawn liquidity inflection trendlines and reading volume by eye.",
  '',
);

md.push(`## 1. Craig's default settings`, '');
md.push(`Settings: ${CONDITIONS.find((c) => c.canonical)!.label}. Live trading uses these on **BTC and ETH**, as Craig says: one model, a few pairs.`, '');
md.push(row(['Markets', 'Cost rule', ...HEAD]), row(Array(HEAD.length + 2).fill('---')));
for (const costRule of [true, false]) {
  const base = runs.filter((r) => r.canonical && r.costRule === costRule);
  md.push(row([`**BTC + ETH (live)**`, costRule ? 'on' : 'off', ...statCells(stats(base.filter((r) => LIVE.includes(r.symbol))))]));
  for (const sym of coins) md.push(row([sym.replace('USDT', ''), costRule ? 'on' : 'off', ...statCells(stats(base.filter((r) => r.symbol === sym)))]));
  md.push(row([`**All ${coins.length} coins**`, costRule ? 'on' : 'off', ...statCells(stats(base))]));
}
{
  const g = grossRuns.filter((r) => r.canonical);
  md.push(row([`BTC + ETH, before any costs`, 'no costs', ...statCells(stats(g.filter((r) => LIVE.includes(r.symbol))))]));
  md.push(row([`All ${coins.length} coins, before any costs`, 'no costs', ...statCells(stats(g))]));
}
md.push('');
md.push(`### Why costs decide it on 1-minute`, '');
md.push(
  `A round trip costs about ${((FEES.makerFee + FEES.takerFee + 2 * FEES.slippage) * 100).toFixed(2)}% of the price when the stop is hit (limit entry at the maker fee, stop at the taker fee, slippage both ways). The median stop of Craig's default setup is shown below; when the stop is about that small, a loss costs about 2R instead of 1R. "Cost rule on" skips every setup where costs take more than ${COST_RULE}% of the risk.`,
  '',
);
md.push(row(['Coin', 'Median stop', 'Setups with a stop under 0.3%']), row(['---', '---', '---']));
for (const sym of coins) {
  const st = grossRuns.filter((r) => r.canonical && r.symbol === sym).flatMap((r) => r.trades.flatMap((t) => (t.stopPct === undefined ? [] : [t.stopPct])));
  md.push(row([sym.replace('USDT', ''), st.length ? `${median(st).toFixed(3)}%` : '—', st.length ? `${Math.round((st.filter((x) => x < 0.3).length / st.length) * 100)}%` : '—']));
}
md.push('');

md.push(`## 2. Every condition`, '');
md.push(`Each row pools all ${coins.length} coins. Sorted by average per trade.`, '');
md.push(row(['Condition', 'Cost rule', ...HEAD]), row(Array(HEAD.length + 2).fill('---')));
const rows: { s: Stats; cells: string[] }[] = [];
for (const c of CONDITIONS)
  for (const costRule of [true, false]) {
    const s = stats(runs.filter((r) => r.cond === c.label && r.costRule === costRule));
    rows.push({ s, cells: [`${c.label}${c.canonical ? ' **(default)**' : ''}`, costRule ? 'on' : 'off', ...statCells(s).map(String)] });
  }
rows.sort((a, b) => b.s.avg - a.s.avg);
for (const r of rows) md.push(row(r.cells));
md.push('');
md.push(`### Every condition before any costs`, '', 'Not tradable: shows whether the entries themselves pick direction better than chance, before fees and slippage.', '');
md.push(row(['Condition', ...HEAD]), row(Array(HEAD.length + 1).fill('---')));
const grossRows = CONDITIONS.map((c) => ({ c, s: stats(grossRuns.filter((r) => r.cond === c.label)) })).sort((a, b) => b.s.avg - a.s.avg);
for (const { c, s } of grossRows) md.push(row([`${c.label}${c.canonical ? ' **(default)**' : ''}`, ...statCells(s).map(String)]));
md.push('');

md.push(`## 3. The honest check: choose on old data, judge on new data`, '');
type Choice = { label: string; older: Stats['older']; newer: Stats['newer'] } | null;
let best: Choice = null as Choice;
let bestLive: Choice = null as Choice;
for (const c of CONDITIONS)
  for (const costRule of [true, false]) {
    const label = `${c.label} · cost rule ${costRule ? 'on' : 'off'}`;
    const s = stats(runs.filter((r) => r.cond === c.label && r.costRule === costRule));
    if (s.older.n >= 30 && (!best || s.older.avg > best.older.avg)) best = { label, older: s.older, newer: s.newer };
    const l = stats(runs.filter((r) => r.cond === c.label && r.costRule === costRule && LIVE.includes(r.symbol)));
    if (l.older.n >= 30 && (!bestLive || l.older.avg > bestLive.older.avg)) bestLive = { label, older: l.older, newer: l.newer };
  }
md.push('The condition with the best average on the **older 70%** (at least 30 trades) is picked; the last column is what it did on the **newest 30%**, which the pick never saw.', '');
md.push(row(['Pool', 'Picked on old data', 'Old 70%', 'New 30% (trades)']), row(Array(4).fill('---')));
for (const [pool, b] of [[`All ${coins.length} coins`, best], ['BTC + ETH', bestLive]] as const)
  md.push(row([pool, b ? b.label : 'not enough trades', b ? R(b.older.avg) : '—', b && b.newer.n ? `${R(b.newer.avg)} (${b.newer.n})` : '—']));
md.push('');

md.push(`## 4. What each choice does`, '');
md.push('Average R per trade with each choice, everything else pooled (all coins and other choices).', '');
md.push(row(['Choice', 'Option', 'Trades', 'Won', 'Avg per trade', 'Newest 30%']), row(Array(6).fill('---')));
const names = ['15m point of interest', '1m gap location', 'Stop', 'Exit', 'Hours'];
const choice = (what: string, pick: (r: Run) => string) => {
  const groups = new Map<string, Run[]>();
  for (const r of runs) groups.set(pick(r), [...(groups.get(pick(r)) ?? []), r]);
  for (const [k, rs] of groups) {
    const s = stats(rs);
    md.push(row([what, k, s.n, `${(s.win * 100).toFixed(0)}%`, R(s.avg), s.newer.n ? R(s.newer.avg) : '—']));
  }
};
choice('Cost rule', (r) => (r.costRule ? 'on' : 'off'));
names.forEach((n, i) => choice(n, (r) => r.cond.split(' · ')[i]));
md.push('');

const out = path.resolve('docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'craig-percoco-backtest.md'), md.join('\n'));
fs.writeFileSync(path.join(out, 'craig-percoco-backtest.json'), JSON.stringify({ generated: new Date().toISOString(), days: DAYS, conditions: CONDITIONS, runs: runs.map((r) => ({ ...r, stats: stats([r]), trades: undefined })), beforeCosts: grossRuns.map((r) => ({ ...r, stats: stats([r]), trades: undefined })) }, null, 0));
console.log('Report: docs/craig-percoco-backtest.md');
for (const costRule of [true, false]) {
  const base = runs.filter((r) => r.canonical && r.costRule === costRule);
  const live = stats(base.filter((r) => LIVE.includes(r.symbol)));
  const all = stats(base);
  console.log(`defaults, cost rule ${costRule ? 'on ' : 'off'} · BTC+ETH: ${live.n} trades, ${(live.win * 100).toFixed(0)}% won, ${R(live.avg)} (t ${live.t.toFixed(1)}), newest 30% ${R(live.newer.avg)} · all coins: ${all.n} trades, ${R(all.avg)} (t ${all.t.toFixed(1)})`);
}
{
  const g = stats(grossRuns.filter((r) => r.canonical));
  console.log(`defaults, before any costs · all coins: ${g.n} trades, ${(g.win * 100).toFixed(0)}% won, ${R(g.avg)} (t ${g.t.toFixed(1)}), newest 30% ${R(g.newer.avg)}`);
  const gb = grossRuns.map((r) => r.cond).filter((v, i, a) => a.indexOf(v) === i).map((cond) => ({ cond, s: stats(grossRuns.filter((r) => r.cond === cond)) })).sort((a, b) => b.s.avg - a.s.avg)[0];
  console.log(`best condition before costs: ${gb.cond}: ${gb.s.n} trades, ${R(gb.s.avg)} (t ${gb.s.t.toFixed(1)}), newest ${R(gb.s.newer.avg)}`);
}
console.log(`Best on old data (all coins): ${best?.label} → new ${best ? R(best.newer.avg) : '—'} (${best?.newer.n})`);
console.log(`Best on old data (BTC+ETH):  ${bestLive?.label} → new ${bestLive ? R(bestLive.newer.avg) : '—'} (${bestLive?.newer.n})`);
console.log(`Top 5 conditions (all coins):`);
for (const r of rows.slice(0, 5)) console.log(`  ${r.cells[0]} · cost ${r.cells[1]}: ${r.s.n} trades, ${R(r.s.avg)}, t ${r.s.t.toFixed(1)}, newest ${R(r.s.newer.avg)}`);
