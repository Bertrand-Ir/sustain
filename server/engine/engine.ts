import { EventEmitter } from "node:events";
import type {
  AccountView,
  BacktestCell,
  LiveGate,
  BacktestResult,
  Candle,
  LogEvent,
  Metrics,
  MetricsLite,
  ParamValues,
  ReplayCheck,
  ScenarioStatus,
  ScenarioView,
  Snapshot,
  StrategyBacktestSummary,
  StrategyId,
  StrategyView,
  Timeframe,
  Trade,
} from "../../shared/types.js";
import { GRID_TIMEFRAMES, SYMBOLS, TF_MS, TIMEFRAMES } from "../../shared/types.js";
import { EDGE_RULES, qualifies } from "../../shared/edge.js";
import {
  fetchCandles,
  MarketFeed,
  RateLimitError,
  restEvents,
  restStatus,
  type KlineUpdate,
} from "../market.js";
import {
  DEFAULT_RULES,
  deleteTrades,
  freshState,
  saveBacktests,
  saveCore,
  saveTrade,
  wipe,
  type PersistedScenario,
  type Persisted,
} from "../store.js";
import { runBacktestAsync } from "./backtest.js";
import { tune } from "./optimizer.js";
import { trendSeries } from "./btcTrend.js";
import { PaperBroker, type BrokerEvent } from "./broker.js";
import { computeMetrics, equityCurve } from "./metrics.js";
import type { Signal, Strategy } from "./strategies/base.js";
import { fmt } from "./strategies/common.js";
import {
  createStrategy,
  getMeta,
  normalizeParams,
  STRATEGIES,
} from "./strategies/index.js";

/** Candles loaded when a market starts: 1,000, or 3,000 (2 days) on 1m so the 15m picture and yesterday's high/low exist. */
const warmupFor = (tf: Timeframe) => (tf === "1m" ? 3000 : 1000);
/** A market keeps its candles in memory; past this many it rebuilds from its own latest warm-up (no download). */
const rebaseAt = (tf: Timeframe) => warmupFor(tf) * 3;
/**
 * History used for the automatic backtest of each timeframe: ≈ 4 months of 5m, 1 year of 15m,
 * 3 years of 1h, 5 years of 4h, 8 years of 1d. Long histories give enough trades for the unseen
 * 30% to mean something; they come from Binance's bulk files, so they cost no API budget.
 */
export const BT_CANDLES: Record<Timeframe, number> = {
  "1m": 43_200, // 30 days
  "5m": 35_000,
  "15m": 35_000,
  "1h": 26_000,
  "4h": 11_000,
  "1d": 3000,
};
/** Bump when the backtest method changes so every stored result is redone. */
const BT_VERSION = 4;
/** Fixed settings are re-checked on fresh data daily; the full settings search is redone weekly. */
const BT_MAX_AGE = 24 * 3_600_000;
const TUNE_MAX_AGE = 7 * 24 * 3_600_000;
/** Setting combinations tried per strategy per market. */
export const TUNE_VARIANTS = Math.max(
  1,
  Math.min(200, Number(process.env.TUNE_VARIANTS ?? 16)),
);
export const EDGE = EDGE_RULES;

const dayOf = (t: number) => Math.floor(t / 86_400_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const scenarioId = (strategyId: string, symbol: string, tf: Timeframe) =>
  `${strategyId}:${symbol}:${tf}`;
export const parseScenario = (id: string) => {
  const [strategyId, symbol, tf] = id.split(":");
  return { strategyId, symbol, tf: tf as Timeframe };
};
/** A strategy's markets: every coin × its timeframes (default GRID_TIMEFRAMES). */
export const gridFor = (strategyId: StrategyId) => {
  const tfs = STRATEGIES.find((m) => m.id === strategyId)?.timeframes ?? GRID_TIMEFRAMES;
  return SYMBOLS.flatMap((symbol) => tfs.map((tf) => ({ symbol: symbol as string, tf })));
};

export const lite = (m: Metrics): MetricsLite => ({
  trades: m.trades,
  wins: m.wins,
  winRate: m.winRate,
  expectancyR: m.expectancyR,
  netPnl: m.netPnl,
  returnPct: m.returnPct,
  profitFactor: m.profitFactor,
  maxDrawdownPct: m.maxDrawdownPct,
});

const freshScenario = (capital: number): PersistedScenario => ({
  capital,
  balance: capital,
  position: null,
  pending: null,
  halted: false,
  dayPnl: 0,
  day: -1,
  dayStartBalance: capital,
  lastCandleAt: null,
});

/* ==========================================================================
   Runner: one strategy on one market, with its own isolated paper account
   ========================================================================== */

class Runner {
  strategy: Strategy;
  broker: PaperBroker;
  warming = true;
  error: string | null = null;
  lastPrice: number | null = null;
  lastCandleAt: number | null;
  stopped = false;
  private failures = 0;
  /** Binance paused history downloads; the market starts (and replays what it missed) when it may. */
  waitingForBinance = false;
  /** Subscribed to live candles (from the very start, before history is loaded). */
  private live = false;
  /** Closed live candles that arrived while history was still loading. */
  private buffer: Candle[] = [];
  /** The settings this runner was built with (a traded market uses its own tuned settings). */
  paramsSig: string;
  /** What the strategy noticed recently on this market (structure, zones, sweeps…). Not persisted. */
  notes: LogEvent[] = [];
  private curT = 0;
  private seenHi = -Infinity;
  private seenLo = Infinity;

  constructor(
    public id: string,
    public strategyId: StrategyId,
    public symbol: string,
    public tf: Timeframe,
    persisted: PersistedScenario,
    private engine: Engine,
    /** Candles this market already has (rebuilds): no download needed. */
    private seed?: Candle[],
  ) {
    this.paramsSig = JSON.stringify(engine.marketParams(id, strategyId));
    this.strategy = createStrategy(
      strategyId,
      engine.marketParams(id, strategyId),
    );
    this.broker = new PaperBroker(
      persisted.balance,
      engine.brokerOptions(strategyId),
    );
    this.broker.restore(persisted);
    this.lastCandleAt = persisted.lastCandleAt;
  }

  /**
   * Brad Goh's "never fight Bitcoin": an altcoin market reads Bitcoin's structure on the same
   * timeframe. The warm-up uses Bitcoin's history (so replayed candles see what Bitcoin did then);
   * after that, the live Bitcoin market's current structure.
   */
  private async bitcoinContext() {
    if (this.symbol === "BTCUSDT") return;
    const btcId = scenarioId(this.strategyId, "BTCUSDT", this.tf);
    const live = () => this.engine.runners.get(btcId)?.strategy.trendState() ?? "none";
    let history: Candle[] = [];
    const btc = this.engine.runners.get(btcId);
    if (btc && !btc.warming && btc.strategy.candles.length) history = btc.strategy.candles;
    else
      try {
        history = await fetchCandles("BTCUSDT", this.tf, warmupFor(this.tf));
      } catch {
        history = [];
      }
    const until = history.length ? history[history.length - 1].t : -Infinity;
    const past = history.length ? trendSeries(history, Number(this.engine.marketParams(this.id, this.strategyId).pivotLen ?? 3)) : null;
    this.strategy.context.btcTrend = (t) => (past && t <= until ? past(t) : live());
  }

  /** Takes new trades only on markets that passed their backtest. */
  get accepting() {
    return (
      this.engine.state.account.engineRunning &&
      !!this.engine.state.strategies[this.strategyId]?.enabled &&
      this.engine.isApproved(this.id)
    );
  }

  private label() {
    return `${this.symbol.replace("USDT", "")} ${this.tf}`;
  }

  note(level: LogEvent["level"], message: string, t = Date.now()) {
    this.notes.push({
      id: `n${t.toString(36)}${this.notes.length}`,
      t,
      strategyId: this.strategyId,
      scenarioId: this.id,
      level,
      message,
    });
    if (this.notes.length > 40) this.notes.splice(0, this.notes.length - 40);
  }

  async start() {
    // live prices first: they need no history and aren't touched by API limits
    if (!this.live) {
      this.live = true;
      this.engine.feed.acquire(this.symbol, this.tf);
    }
    this.warming = true;
    this.error = null;
    this.waitingForBinance = false;
    try {
      const candles =
        this.seed ?? (await fetchCandles(this.symbol, this.tf, warmupFor(this.tf)));
      this.seed = undefined;
      if (this.stopped) return;
      await this.bitcoinContext();
      if (this.stopped) return;
      const catchUpFrom = this.lastCandleAt;
      for (const c of candles) {
        // after a restart, candles the server missed are replayed through the broker
        const live = catchUpFrom !== null && c.t > catchUpFrom;
        if (live)
          this.handleBroker(this.broker.process(c.t, c.o, c.h, c.l, c.c));
        const signals = this.strategy.push(c);
        if (live) this.handleSignals(signals, c);
      }
      // candles that closed live while the history was loading: they happened, so they count
      // (the downloaded array is shared through the cache, so it is never modified)
      let last: Candle | undefined = candles[candles.length - 1];
      for (const c of this.buffer) {
        if (last && c.t <= last.t) continue;
        this.handleBroker(this.broker.process(c.t, c.o, c.h, c.l, c.c));
        this.handleSignals(this.strategy.push(c), c);
        last = c;
      }
      this.buffer = [];
      if (last) {
        this.lastPrice = last.c;
        if (
          catchUpFrom === null &&
          this.accepting &&
          !this.broker.position &&
          !this.broker.pending
        ) {
          const s = this.strategy.confirmEntries
            ? null
            : this.strategy.activeSetup();
          if (s && s.expiresAt > Date.now() && this.broker.place(s))
            this.engine.log(
              this,
              "signal",
              `${this.label()}: ${s.side === "long" ? "long" : "short"} limit armed at ${fmt(s.entry)} · SL ${fmt(s.sl)} · TP ${fmt(s.tp)}.`,
            );
        }
        this.lastCandleAt = last.t;
      }
      this.warming = false;
      this.engine.persist(this);
      this.failures = 0;
      this.note("info", `Online · analysing ${candles.length} candles.`);
    } catch (e) {
      this.waitingForBinance = e instanceof RateLimitError;
      this.error = this.waitingForBinance ? null : (e as Error).message;
      // wait out a Binance pause (markets spread over 20 s so they don't all knock at once);
      // other failures back off from 30 s up to 10 min
      // the 3 strategies on one market retry together, so they share one download
      const spread = [...`${this.symbol}:${this.tf}`].reduce(
        (h, ch) => (h * 31 + ch.charCodeAt(0)) % 20_000,
        7,
      );
      const wait =
        e instanceof RateLimitError
          ? e.until - Date.now() + spread
          : Math.min(600_000, 30_000 * 2 ** this.failures++);
      this.note(
        "warn",
        `Could not load market data: ${(e as Error).message}. Retrying in ${Math.round(wait / 1000)}s; missed candles will be replayed.`,
      );
      setTimeout(() => !this.stopped && this.start(), wait);
    }
    this.engine.dirty();
  }

  stop() {
    this.stopped = true;
    if (this.live) this.engine.feed.release(this.symbol, this.tf);
    this.live = false;
  }

  onKline(u: KlineUpdate) {
    if (this.stopped) return;
    const c = u.candle;
    // a closed candle that doesn't follow the last one: the feed dropped and candles are missing.
    // Fetch and replay them first, exactly as a backtest would, then carry on.
    if (
      u.closed &&
      !this.warming &&
      this.lastCandleAt !== null &&
      c.t - this.lastCandleAt > TF_MS[this.tf]
    ) {
      this.warming = true;
      this.buffer = [c];
      void this.fillGap();
      return;
    }
    if (this.warming) {
      // still loading history: keep the price current and remember closed candles for later
      this.lastPrice = c.c;
      if (u.closed && !this.buffer.some((b) => b.t === c.t)) {
        this.buffer.push(c);
        if (this.buffer.length > 500) this.buffer.shift();
        this.engine.dirty();
      }
      return;
    }
    if (this.lastCandleAt !== null && c.t <= this.lastCandleAt) return;
    const prev = this.lastPrice ?? c.o;
    let hi: number;
    let lo: number;
    if (c.t !== this.curT) {
      this.curT = c.t;
      hi = c.h;
      lo = c.l;
    } else {
      // only the part of the bar traded since the last tick can fill or stop us now
      hi = c.h > this.seenHi ? c.h : Math.max(prev, c.c);
      lo = c.l < this.seenLo ? c.l : Math.min(prev, c.c);
    }
    this.seenHi = c.h;
    this.seenLo = c.l;
    this.lastPrice = c.c;
    const events = this.broker.process(Date.now(), prev, hi, lo, c.c);
    this.handleBroker(events);

    if (u.closed) {
      this.handleSignals(this.strategy.push(c), c);
      this.lastCandleAt = c.t;
      this.engine.persist(this);
      this.engine.dirty();
      if (this.strategy.candles.length > rebaseAt(this.tf)) this.engine.rebuild(this);
    } else if (events.length) this.engine.dirty();
    else if (this.broker.position) this.engine.dirty("tick");
  }

  private handleSignals(signals: Signal[], c: Candle) {
    const t = c.t + TF_MS[this.tf];
    for (const s of signals) {
      if (s.type === "log") this.note(s.level, s.message, t);
      else if (s.type === "protect") {
        if (this.broker.breakEven(s.side, s.price)) {
          this.note("signal", `Stop moved to break-even: ${s.reason}.`, t);
          this.engine.persist(this);
        }
      } else if (s.type === "cancel") {
        if (this.broker.pending && !this.broker.position) {
          this.broker.cancel();
          this.note("info", `Order cancelled: ${s.reason}.`, t);
        }
      } else if (s.type === "setup") {
        const st = s.setup;
        if (!this.accepting)
          this.note(
            "info",
            `Setup seen but not traded (${this.engine.isApproved(this.id) ? "trading paused" : "this market did not pass its backtest"}): ${st.side} @ ${fmt(st.entry)}.`,
            t,
          );
        else if (this.broker.position)
          this.note("info", "New setup skipped: already in a position.", t);
        else if (this.broker.place(st))
          this.engine.log(
            this,
            "signal",
            `${this.label()}: ${st.side === "long" ? "long" : "short"} limit armed at ${fmt(st.entry)} · SL ${fmt(st.sl)} · TP ${fmt(st.tp)}. ${st.reason}.`,
            t,
          );
        else if (this.broker.rejection)
          this.note(
            "info",
            `Setup skipped, ${this.broker.rejection}: ${st.side} @ ${fmt(st.entry)}.`,
            t,
          );
      }
    }
  }

  private handleBroker(events: BrokerEvent[]) {
    for (const e of events) {
      if (e.type === "filled")
        this.engine.log(
          this,
          "trade",
          `${this.label()}: filled ${e.position.side} @ ${fmt(e.position.entry)}, risking $${e.position.riskAmount.toFixed(2)}.`,
        );
      else if (e.type === "closed")
        this.engine.recordTrade(this, e.trade, e.key);
      else if (e.type === "expired")
        this.note(
          "info",
          `Setup expired unfilled (${e.setup.side} @ ${fmt(e.setup.entry)}).`,
        );
      else if (e.type === "halted")
        this.engine.log(
          this,
          "warn",
          `${this.label()}: daily loss limit reached. Paused until 00:00 UTC.`,
        );
    }
    if (events.length) this.engine.persist(this);
  }

  /** Replay the candles a feed outage skipped, then the ones that arrived meanwhile. */
  private async fillGap() {
    const from = this.lastCandleAt!;
    try {
      const missing = Math.min(
        1000,
        Math.ceil((Date.now() - from) / TF_MS[this.tf]) + 2,
      );
      const got = await fetchCandles(this.symbol, this.tf, missing);
      if (this.stopped) return;
      let n = 0;
      for (const k of [...got, ...this.buffer].sort((a, b) => a.t - b.t)) {
        if (k.t <= this.lastCandleAt!) continue;
        this.handleBroker(this.broker.process(k.t, k.o, k.h, k.l, k.c));
        this.handleSignals(this.strategy.push(k), k);
        this.lastCandleAt = k.t;
        this.lastPrice = k.c;
        n++;
      }
      this.buffer = [];
      this.warming = false;
      this.engine.persist(this);
      this.note(
        "info",
        `Live feed had a gap: replayed ${n} candle${n === 1 ? "" : "s"} so nothing was skipped.`,
      );
    } catch (e) {
      const wait =
        e instanceof RateLimitError ? e.until - Date.now() + 2000 : 30_000;
      this.note(
        "warn",
        `Could not fill a feed gap yet (${(e as Error).message}). Retrying in ${Math.round(wait / 1000)}s.`,
      );
      setTimeout(() => !this.stopped && this.fillGap(), wait);
    }
    this.engine.dirty();
  }

  status(): { status: ScenarioStatus; text: string } {
    if (this.waitingForBinance)
      return {
        status: "warming",
        text: "Waiting for Binance to allow history downloads. Missed candles will be replayed.",
      };
    if (this.error) return { status: "error", text: this.error };
    if (this.warming)
      return {
        status: "warming",
        text: "Loading history and mapping structure",
      };
    if (this.broker.halted)
      return {
        status: "halted",
        text: "Daily loss limit hit. Resumes 00:00 UTC",
      };
    if (this.broker.position)
      return {
        status: "in-position",
        text: `${this.broker.position.side === "long" ? "Long" : "Short"} from ${fmt(this.broker.position.entry)}`,
      };
    if (this.broker.pending)
      return {
        status: "armed",
        text: `Limit ${this.broker.pending.side} at ${fmt(this.broker.pending.entry)}`,
      };
    if (!this.engine.isApproved(this.id))
      return { status: "standby", text: this.engine.standbyReason(this.strategyId, this.symbol, this.tf) };
    if (!this.accepting)
      return { status: "paused", text: "Analysing only, not taking trades" };
    const next = this.strategy.checklist().find((c) => !c.done);
    return {
      status: "watching",
      text: next ? `Waiting: ${next.label.charAt(0).toLowerCase() + next.label.slice(1)}` : "Watching",
    };
  }
}

/* ==========================================================================
   Engine
   ========================================================================== */

export class Engine extends EventEmitter {
  feed = new MarketFeed();
  runners = new Map<string, Runner>();
  private dirtyTimer: NodeJS.Timeout | null = null;
  private fullDirty = false;
  private tickDirty = false;
  private seq = 0;
  private btQueue: { id: string; mode: "tune" | "check" }[] = [];
  private btActive = new Set<string>();
  private btBusy = false;
  private btTimer: NodeJS.Timeout | null = null;
  /** Markets that passed their backtest and trade live. */
  private approved = new Set<string>();

  constructor(public state: Persisted) {
    super();
    this.feed.on("kline", (u: KlineUpdate) => {
      for (const r of this.runners.values())
        if (r.symbol === u.symbol && r.tf === u.tf) r.onKline(u);
      this.emit("candle", u);
    });
    this.feed.on("status", () => this.dirty());
    restEvents.on("change", () => this.dirty());
  }

  start() {
    this.sync();
    // decide what trades before the runners are built, so traded markets start with their tuned settings
    for (const meta of STRATEGIES)
      for (const m of gridFor(meta.id)) {
        const id = scenarioId(meta.id, m.symbol, m.tf);
        const cell = this.state.backtests[id];
        if (
          meta.liveOn
            ? this.pooledLive(meta.id, m.symbol, m.tf, cell)
            : cell &&
              cell.paramsKey === this.paramsKey(meta.id) &&
              qualifies(cell)
        )
          this.approved.add(id);
      }
    // traded markets first, so they are live again soonest after a restart
    const all = STRATEGIES.flatMap((meta) =>
      gridFor(meta.id).map((m) => ({
        meta,
        m,
        traded: this.approved.has(scenarioId(meta.id, m.symbol, m.tf)),
      })),
    );
    for (const x of [
      ...all.filter((x) => x.traded),
      ...all.filter((x) => !x.traded),
    ])
      this.spawn(x.meta.id, x.m.symbol, x.m.tf);
    for (const meta of STRATEGIES) this.refreshApprovals(meta.id, true);
    // live markets load their history first; the backtest queue starts a little later
    setTimeout(() => this.queueStaleBacktests(), 20_000);
    if (!this.btTimer)
      this.btTimer = setInterval(() => this.queueStaleBacktests(), 3_600_000);
  }

  /** Make sure every registered strategy has an account and every market a paper sub-account. */
  private sync() {
    const a = this.state.account;
    a.rules = { ...DEFAULT_RULES, ...a.rules };
    for (const meta of STRATEGIES) {
      let st = this.state.strategies[meta.id];
      if (!st) {
        st = {
          enabled: true,
          params: normalizeParams(meta.id, meta.defaults, a.rules),
          createdAt: Date.now(),
          capital: a.strategyCapital,
        };
        this.state.strategies[meta.id] = st;
        this.log(
          meta.id,
          "info",
          `${meta.name} joined with $${st.capital}: paper trading ${gridFor(meta.id).length} markets and backtesting each one.`,
        );
      } else st.params = normalizeParams(meta.id, st.params, a.rules);
      for (const m of gridFor(meta.id)) {
        const id = scenarioId(meta.id, m.symbol, m.tf);
        if (!this.state.scenarios[id])
          this.state.scenarios[id] = freshScenario(st.capital / gridFor(meta.id).length);
      }
    }
    saveCore(this.state);
  }

  params(strategyId: StrategyId): ParamValues {
    return (
      this.state.strategies[strategyId]?.params ?? getMeta(strategyId).defaults
    );
  }

  /** Settings for one market: a traded market uses the combination its settings search picked; risk always comes from the strategy. */
  marketParams(id: string, strategyId: StrategyId): ParamValues {
    const base = this.params(strategyId);
    const cell = this.state.backtests[id];
    if (this.approved.has(id) && cell?.params)
      return { ...cell.params, riskPct: base.riskPct, leverage: base.leverage };
    return base;
  }

  brokerOptions(strategyId: StrategyId) {
    const a = this.state.account;
    const p = this.params(strategyId);
    return {
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      slippage: a.slippage,
      riskPct: Number(p.riskPct),
      leverage: Number(p.leverage),
      dailyLossLimitPct: a.rules.dailyLossLimitPct,
      maxCostPctOfRisk: a.rules.maxCostPctOfRisk,
    };
  }

  /** Start a market. With `from` (a running market being rebuilt) it reuses that market's candles and notes instead of downloading. */
  private spawn(
    strategyId: StrategyId,
    symbol: string,
    tf: Timeframe,
    from?: Runner,
  ) {
    const id = scenarioId(strategyId, symbol, tf);
    const seed =
      from && !from.warming && from.strategy.candles.length
        ? from.strategy.candles.slice(-warmupFor(tf))
        : undefined;
    const r = new Runner(
      id,
      strategyId,
      symbol,
      tf,
      this.state.scenarios[id],
      this,
      seed,
    );
    if (from) r.notes = from.notes;
    this.runners.set(id, r);
    void r.start();
  }

  /** Rebuild a market's analysis from its own latest candles (keeps memory bounded; no download). */
  rebuild(r: Runner) {
    if (r.stopped || this.runners.get(r.id) !== r) return;
    this.persist(r);
    r.stop();
    this.spawn(r.strategyId, r.symbol, r.tf, r);
  }

  private runnersOf(strategyId: StrategyId) {
    return [...this.runners.values()].filter(
      (r) => r.strategyId === strategyId,
    );
  }

  isApproved(id: string) {
    return this.approved.has(id);
  }

  /** A pooled strategy's market trades live: its coin and timeframe are listed, and (if required) its backtest is in. */
  private pooledLive(strategyId: StrategyId, symbol: string, tf: Timeframe, cell: BacktestCell | undefined) {
    const lo = getMeta(strategyId).liveOn;
    if (!lo) return false;
    if (!lo.timeframes.includes(tf)) return false;
    if (lo.symbols && !lo.symbols.includes(symbol)) return false;
    if (lo.afterBacktest && !(cell && cell.paramsKey === this.paramsKey(strategyId))) return false;
    if (lo.requireEdge && !this.liveGate(strategyId).pass) return false;
    return true;
  }

  /** Why a market is not traded live, in words. */
  standbyReason(strategyId: StrategyId, symbol: string, tf: Timeframe): string {
    const lo = getMeta(strategyId).liveOn;
    if (!lo) return "Not traded: its backtest found no edge. Re-tested daily.";
    if (!lo.timeframes.includes(tf) || (lo.symbols && !lo.symbols.includes(symbol)))
      return `Backtested only: live trading is ${lo.symbols ? lo.symbols.map((x) => x.replace("USDT", "")).join(" and ") : "every coin"} on ${lo.timeframes.join(", ")}.`;
    const g = this.liveGate(strategyId);
    if (!g.ready) return "Waiting for the backtests of the live markets.";
    if (!g.pass) return `Not traded: this setup's backtest on its live markets ${g.trades < 30 ? `has only ${g.trades} trades` : `loses (${g.expectancyR.toFixed(2)}R per trade over ${g.trades} trades)`}. Re-checked with every backtest refresh.`;
    return "Waiting for this market's backtest.";
  }

  /** The backtest of all of a pooled strategy's live markets together. */
  liveGate(strategyId: StrategyId): LiveGate {
    const lo = getMeta(strategyId).liveOn;
    const pk = this.paramsKey(strategyId);
    let ready = true;
    let trades = 0;
    let sumR = 0;
    for (const m of gridFor(strategyId)) {
      if (!lo || !lo.timeframes.includes(m.tf) || (lo.symbols && !lo.symbols.includes(m.symbol))) continue;
      const cell = this.state.backtests[scenarioId(strategyId, m.symbol, m.tf)];
      if (!cell || cell.paramsKey !== pk) {
        ready = false;
        continue;
      }
      trades += cell.trades;
      sumR += cell.expectancyR * cell.trades;
    }
    const expectancyR = trades ? sumR / trades : 0;
    return { ready, trades, expectancyR, pass: ready && trades >= 30 && expectancyR > 0 };
  }

  /**
   * Re-decide which markets trade, from the latest backtests. A market whose backtest is being
   * redone keeps its current status until the new result is in.
   */
  private refreshApprovals(strategyId: StrategyId, quiet = false) {
    const pk = this.paramsKey(strategyId);
    const added: Runner[] = [];
    const removed: Runner[] = [];
    for (const r of this.runnersOf(strategyId)) {
      const cell = this.state.backtests[r.id];
      const pooled = getMeta(strategyId).liveOn;
      if (!pooled && (!cell || cell.paramsKey !== pk)) continue;
      // pooled strategies trade their coins/timeframes (after their backtest if they ask);
      // the rest must pass their own backtest
      const ok = pooled ? this.pooledLive(strategyId, r.symbol, r.tf, cell) : qualifies(cell);
      if (ok && !this.approved.has(r.id)) {
        this.approved.add(r.id);
        added.push(r);
      } else if (!ok && this.approved.has(r.id)) {
        this.approved.delete(r.id);
        removed.push(r);
      }
    }
    // a market that isn't approved must not have an order waiting to fill (e.g. left over from before)
    for (const r of this.runnersOf(strategyId))
      if (!this.approved.has(r.id) && r.broker.pending && !r.broker.position) {
        r.broker.cancel();
        r.note(
          "info",
          "Resting order cancelled: this market is not traded live.",
        );
        this.persist(r);
      }
    // markets whose settings changed (newly traded, dropped, or re-tuned) rebuild their analysis
    for (const r of this.runnersOf(strategyId)) {
      if (JSON.stringify(this.marketParams(r.id, strategyId)) === r.paramsSig)
        continue;
      if (r.broker.pending && !r.broker.position) r.broker.cancel();
      this.persist(r);
      r.stop();
      this.spawn(strategyId, r.symbol, r.tf, r);
    }
    for (const r of removed) {
      if (!quiet)
        this.log(
          r,
          "info",
          `${r.symbol.replace("USDT", "")} ${r.tf}: no longer passes its backtest, so it stops taking new trades.`,
        );
    }
    for (const r of added) {
      const c = this.state.backtests[r.id];
      if (!quiet && getMeta(strategyId).liveOn)
        this.log(
          r,
          "signal",
          `${r.symbol.replace("USDT", "")} ${r.tf}: backtest done${c ? ` (${c.trades} trades, ${c.expectancyR >= 0 ? "+" : ""}${c.expectancyR.toFixed(2)}R per trade)` : ""}. Now trading live.`,
        );
      else if (!quiet && c)
        this.log(
          r,
          "signal",
          `${r.symbol.replace("USDT", "")} ${r.tf}: passed its backtest with tuned settings (${c.expectancyR >= 0 ? "+" : ""}${c.expectancyR.toFixed(2)}R over ${c.trades} trades, ${c.test.expectancyR >= 0 ? "+" : ""}${c.test.expectancyR.toFixed(2)}R on unseen data). Now trading live.`,
        );
    }
    if (quiet || added.length || removed.length) this.rebalance(strategyId);
  }

  /**
   * The strategy's money goes to the markets it trades: free cash is split evenly over the approved
   * markets that are flat. Markets with an open position keep their money until it closes.
   */
  private rebalance(strategyId: StrategyId) {
    const rs = this.runnersOf(strategyId);
    const flat = rs.filter((r) => !r.broker.position);
    const targets = flat.filter((r) => this.approved.has(r.id));
    if (!targets.length) return;
    const cash = flat.reduce((a, r) => a + r.broker.balance, 0);
    const slice = cash / targets.length;
    for (const r of flat) {
      const b = this.approved.has(r.id) ? slice : 0;
      if (Math.abs(r.broker.balance - b) < 1e-9) continue;
      r.broker.setBalance(b);
      this.state.scenarios[r.id] = {
        ...this.state.scenarios[r.id],
        capital: b,
      };
      this.persist(r);
    }
    this.dirty();
  }

  persist(r: Runner) {
    const prev = this.state.scenarios[r.id];
    this.state.scenarios[r.id] = {
      ...r.broker.dump(),
      capital: prev?.capital ?? r.broker.balance,
      balance: r.broker.balance,
      lastCandleAt: r.lastCandleAt,
    };
    saveCore(this.state);
  }

  /* ---------------- events ---------------- */

  log(
    src: Runner | StrategyId | null,
    level: LogEvent["level"],
    message: string,
    t = Date.now(),
  ) {
    const ev: LogEvent = {
      id: `l${Date.now().toString(36)}${this.seq++}`,
      t,
      strategyId:
        src === null ? null : typeof src === "string" ? src : src.strategyId,
      scenarioId: src && typeof src !== "string" ? src.id : null,
      level,
      message,
    };
    if (src && typeof src !== "string") src.note(level, message, t);
    this.state.log.push(ev);
    if (this.state.log.length > 300)
      this.state.log.splice(0, this.state.log.length - 300);
    saveCore(this.state);
    this.emit("log", ev);
  }

  recordTrade(
    r: Runner,
    t: Extract<BrokerEvent, { type: "closed" }>["trade"],
    key: string,
  ) {
    // the id is stable across restarts, so a trade replayed after a crash overwrites itself instead of duplicating
    const trade: Trade = {
      ...t,
      id: `${r.id}:${key}`,
      scenarioId: r.id,
      strategyId: r.strategyId,
      symbol: r.symbol,
      timeframe: r.tf,
      source: "live",
    };
    const i = this.state.trades.findIndex((x) => x.id === trade.id);
    if (i >= 0)
      this.state.trades[i] = {
        ...trade,
        note: this.state.trades[i].note,
        emotion: this.state.trades[i].emotion,
        reviewed: this.state.trades[i].reviewed,
      };
    else this.state.trades.push(trade);
    saveTrade(this.state, trade);
    // the result goes back into the strategy's pool and is spread over its live markets
    setTimeout(() => this.rebalance(r.strategyId), 0);
    const how =
      trade.exitReason === "tp"
        ? "target"
        : trade.exitReason === "sl"
          ? "stop"
          : "market";
    this.log(
      r,
      trade.pnl > 0 ? "win" : "loss",
      `${r.symbol.replace("USDT", "")} ${r.tf}: closed ${trade.side} at ${how} ${fmt(trade.exit)}, ${trade.r >= 0 ? "+" : ""}${trade.r.toFixed(2)}R (${trade.pnl >= 0 ? "+" : "−"}$${Math.abs(trade.pnl).toFixed(2)}).`,
    );
  }

  /**
   * Something changed. 'full' sends a whole snapshot (fills, closes, candle closes, backtests);
   * 'tick' only moves the prices of open positions, which is all that changes between events.
   */
  dirty(kind: "full" | "tick" = "full") {
    if (kind === "full") this.fullDirty = true;
    else this.tickDirty = true;
    if (this.dirtyTimer) return;
    this.dirtyTimer = setTimeout(() => {
      this.dirtyTimer = null;
      if (this.fullDirty) {
        this.fullDirty = this.tickDirty = false;
        this.emit("snapshot", this.snapshot());
      } else if (this.tickDirty) {
        this.tickDirty = false;
        this.emit("tick", this.tick());
      }
    }, 1000);
  }

  tick() {
    const prices: Record<string, [number, number]> = {};
    for (const r of this.runners.values())
      if (r.broker.position && r.lastPrice !== null)
        prices[r.id] = [r.lastPrice, r.broker.unrealized(r.lastPrice)];
    return { t: Date.now(), prices };
  }

  /* ---------------- views ---------------- */

  snapshot(): Snapshot {
    const byScenario = new Map<string, Trade[]>();
    for (const t of this.state.trades) {
      if (t.source !== "live") continue;
      const list = byScenario.get(t.scenarioId);
      if (list) list.push(t);
      else byScenario.set(t.scenarioId, [t]);
    }
    const strategies = STRATEGIES.map((m) =>
      this.strategyView(m.id, byScenario),
    );
    const a = this.state.account;
    const sum = (f: (s: StrategyView) => number) =>
      strategies.reduce((acc, s) => acc + f(s), 0);
    const account: AccountView = {
      createdAt: a.createdAt,
      strategyCapital: a.strategyCapital,
      startingBalance: sum((s) => s.capital),
      equity: sum((s) => s.equity),
      realizedPnl: sum((s) => s.live.netPnl),
      unrealizedPnl: sum((s) => s.unrealized),
      dayPnl: sum((s) => s.dayPnl),
      openPositions: sum((s) => s.openPositions),
      engineRunning: a.engineRunning,
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      rules: a.rules,
    };
    return {
      account,
      strategies,
      log: this.state.log.slice(-150),
      feed: {
        connected: this.feed.connected,
        streams: this.feed.streams,
        restPausedUntil: restStatus().pausedUntil,
      },
    };
  }

  private strategyView(
    id: StrategyId,
    byScenario: Map<string, Trade[]>,
  ): StrategyView {
    const st = this.state.strategies[id];
    const today = dayOf(Date.now());
    const pk = this.paramsKey(id);
    const scenarios: ScenarioView[] = gridFor(id).map((m) => {
      const sid = scenarioId(id, m.symbol, m.tf);
      const r = this.runners.get(sid);
      const ps = this.state.scenarios[sid];
      const trades = byScenario.get(sid) ?? [];
      const price = r?.lastPrice ?? null;
      const balance = r?.broker.balance ?? ps?.balance ?? 0;
      const unrealized = r && price !== null ? r.broker.unrealized(price) : 0;
      const s = r?.status() ?? {
        status: "warming" as ScenarioStatus,
        text: "Starting",
      };
      const cell = this.state.backtests[sid];
      return {
        id: sid,
        symbol: m.symbol,
        timeframe: m.tf,
        status: s.status,
        statusText: s.text,
        capital: ps?.capital ?? 0,
        balance,
        equity: balance + unrealized,
        unrealized,
        lastPrice: price,
        position: r?.broker.position ?? null,
        pending: r?.broker.pending ?? null,
        live: lite(computeMetrics(trades, ps?.capital ?? 0)),
        backtest:
          cell && cell.paramsKey === pk ? { ...cell, paramsKey: "" } : null,
        approved: this.approved.has(sid),
      };
    });
    const trades = scenarios.flatMap((s) => byScenario.get(s.id) ?? []);
    const unrealized = scenarios.reduce((a, s) => a + s.unrealized, 0);
    const equity = scenarios.reduce((a, s) => a + s.equity, 0);
    const curve = equityCurve(trades, st.capital, st.createdAt);
    if (curve.length > 400) curve.splice(1, curve.length - 400);
    curve.push({ t: Date.now(), equity });
    return {
      id,
      enabled: st.enabled,
      params: st.params,
      createdAt: st.createdAt,
      capital: st.capital,
      equity,
      unrealized,
      dayPnl:
        trades
          .filter((t) => dayOf(t.closedAt) === today)
          .reduce((a, t) => a + t.pnl, 0) + unrealized,
      live: computeMetrics(trades, st.capital),
      equityCurve: curve,
      backtest: this.backtestSummary(id, scenarios),
      openPositions: scenarios.filter((s) => s.position).length,
      pendingOrders: scenarios.filter((s) => s.pending && !s.position).length,
      approvedMarkets: scenarios.filter((s) => s.approved).length,
      liveGate: getMeta(id).liveOn?.requireEdge ? this.liveGate(id) : undefined,
      scenarios,
    };
  }

  private backtestSummary(
    id: StrategyId,
    scenarios: ScenarioView[],
  ): StrategyBacktestSummary {
    const cells = scenarios
      .map((s) => s.backtest)
      .filter((c): c is BacktestCell => !!c);
    const trades = cells.reduce((a, c) => a + c.trades, 0);
    const w = (f: (c: BacktestCell) => number) =>
      trades ? cells.reduce((a, c) => a + f(c) * c.trades, 0) / trades : 0;
    const sumWinR = cells.reduce((a, c) => a + c.sumWinR, 0);
    const sumLossR = cells.reduce((a, c) => a + c.sumLossR, 0);
    const running = scenarios.some(
      (s) => this.btQueue.some((q) => q.id === s.id) || this.btActive.has(s.id),
    );
    return {
      trades,
      expectancyR: w((c) => c.expectancyR),
      winRate: w((c) => c.winRate),
      profitFactor: sumLossR > 0 ? sumWinR / sumLossR : sumWinR > 0 ? 99 : 0,
      marketsTested: cells.length,
      marketsWithEdge: cells.filter((c) => qualifies(c)).length,
      done: cells.length,
      total: scenarios.length,
      running,
      ranAt: cells.length ? Math.max(...cells.map((c) => c.ranAt)) : null,
    };
  }

  analysis(id: string) {
    const r = this.runners.get(id);
    if (!r) throw new Error("Market not found");
    return {
      overlays: r.strategy.overlays(),
      checklist: r.warming ? [] : r.strategy.checklist(),
      warming: r.warming,
      notes: r.notes.slice().reverse(),
    };
  }

  /* ---------------- commands ---------------- */

  updateStrategy(
    id: StrategyId,
    patch: { enabled?: boolean; params?: ParamValues },
  ) {
    const st = this.state.strategies[id];
    if (!st) throw new Error("Strategy not found");
    const name = getMeta(id).name;
    if (patch.enabled !== undefined && patch.enabled !== st.enabled) {
      st.enabled = !!patch.enabled;
      if (!st.enabled)
        for (const r of this.runnersOf(id))
          if (r.broker.pending && !r.broker.position) r.broker.cancel();
      this.log(
        id,
        "info",
        st.enabled
          ? `${name} resumed: taking trades on all markets.`
          : `${name} paused: analysing only. Resting orders cancelled; open positions keep their stop and target.`,
      );
    }
    if (patch.params) {
      st.params = normalizeParams(
        id,
        { ...st.params, ...patch.params },
        this.state.account.rules,
      );
      // rebuild the analysis with the new rules; open positions keep their stop and target
      for (const r of this.runnersOf(id)) {
        r.broker.cancel();
        this.persist(r);
        r.stop();
        this.spawn(id, r.symbol, r.tf, r);
      }
      this.log(
        id,
        "info",
        `${name} settings updated. Re-analysing all markets and re-running every backtest.`,
      );
      this.queueStaleBacktests();
    }
    saveCore(this.state);
    this.dirty();
    return st;
  }

  closePosition(id: string) {
    const r = this.runners.get(id);
    if (!r?.broker.position || r.lastPrice === null)
      throw new Error("No open position");
    const ev = r.broker.close(r.lastPrice, Date.now(), "manual");
    this.recordTrade(r, ev.trade, ev.key);
    this.persist(r);
    this.dirty();
  }

  cancelOrder(id: string) {
    const r = this.runners.get(id);
    if (!r?.broker.pending) throw new Error("No resting order");
    r.broker.cancel();
    this.persist(r);
    r.note("info", "Resting order cancelled manually.");
    this.dirty();
  }

  /** Give one strategy a fresh paper account. Its live trades and journal notes are deleted; backtests are kept. */
  async resetStrategy(id: StrategyId) {
    const st = this.state.strategies[id];
    if (!st) throw new Error("Strategy not found");
    for (const r of this.runnersOf(id)) {
      r.stop();
      this.runners.delete(r.id);
    }
    const removed = this.state.trades
      .filter((t) => t.strategyId === id)
      .map((t) => t.id);
    this.state.trades = this.state.trades.filter((t) => t.strategyId !== id);
    st.capital = this.state.account.strategyCapital;
    st.createdAt = Date.now();
    for (const m of gridFor(id)) {
      const sid = scenarioId(id, m.symbol, m.tf);
      this.state.scenarios[sid] = freshScenario(st.capital / gridFor(id).length);
      this.spawn(id, m.symbol, m.tf);
    }
    this.state.log = this.state.log.filter((l) => l.strategyId !== id);
    await deleteTrades(this.state, removed);
    this.log(
      id,
      "info",
      `${getMeta(id).name} reset to a fresh $${st.capital} paper account.`,
    );
    this.dirty();
  }

  setEngine(running: boolean) {
    this.state.account.engineRunning = running;
    if (!running)
      for (const r of this.runners.values())
        if (!r.broker.position) r.broker.cancel();
    this.log(
      null,
      running ? "info" : "warn",
      running
        ? "Engine started: strategies are taking trades."
        : "Engine stopped: strategies analyse only. Open positions keep their stops and targets.",
    );
    for (const r of this.runners.values()) this.persist(r);
    this.dirty();
  }

  updateAccount(patch: {
    makerFee?: number;
    takerFee?: number;
    dailyLossLimitPct?: number;
    maxCostPctOfRisk?: number;
  }) {
    const a = this.state.account;
    if (patch.makerFee !== undefined)
      a.makerFee = Math.max(0, Math.min(0.01, patch.makerFee));
    if (patch.takerFee !== undefined)
      a.takerFee = Math.max(0, Math.min(0.01, patch.takerFee));
    if (patch.dailyLossLimitPct !== undefined)
      a.rules.dailyLossLimitPct = Math.max(
        0,
        Math.min(20, patch.dailyLossLimitPct),
      );
    if (patch.maxCostPctOfRisk !== undefined)
      a.rules.maxCostPctOfRisk = Math.max(
        0,
        Math.min(100, patch.maxCostPctOfRisk),
      );
    for (const r of this.runners.values())
      r.broker.opts = this.brokerOptions(r.strategyId);
    saveCore(this.state);
    this.queueStaleBacktests();
    this.dirty();
  }

  /** Start over: every strategy gets a fresh account with `strategyCapital`. Backtests are kept. */
  async reset(strategyCapital: number) {
    for (const r of this.runners.values()) r.stop();
    this.runners.clear();
    const backtests = this.state.backtests;
    this.state = freshState(Math.max(10, Math.round(strategyCapital)));
    this.state.backtests = backtests;
    await wipe(this.state);
    saveBacktests(this.state);
    this.start();
    this.log(
      null,
      "info",
      `Demo account reset: each strategy starts again with $${this.state.account.strategyCapital}.`,
    );
    this.dirty();
  }

  /* ---------------- backtests ---------------- */

  private paramsKey(id: StrategyId) {
    const a = this.state.account;
    return `v${BT_VERSION}|${JSON.stringify(this.params(id))}|${a.makerFee}|${a.takerFee}|${a.slippage}|${a.rules.dailyLossLimitPct}|${a.rules.maxCostPctOfRisk}`;
  }

  /**
   * Queue the backtest work: a full settings search ('tune') for markets never tuned, tuned with other
   * strategy settings or fees, or tuned over a week ago; a re-check of the chosen settings on fresh
   * data ('check') for results older than a day. Markets that looked best before go first.
   */
  queueStaleBacktests(force?: StrategyId) {
    const now = Date.now();
    const queued = (id: string) =>
      this.btQueue.some((q) => q.id === id) || this.btActive.has(id);
    for (const meta of STRATEGIES) {
      const pk = this.paramsKey(meta.id);
      for (const m of gridFor(meta.id)) {
        const id = scenarioId(meta.id, m.symbol, m.tf);
        const cell = this.state.backtests[id];
        const mode =
          force === meta.id ||
          !cell ||
          cell.paramsKey !== pk ||
          !cell.tunedAt ||
          now - cell.tunedAt > TUNE_MAX_AGE
            ? "tune"
            : now - cell.ranAt > BT_MAX_AGE && this.approved.has(id)
              ? "check"
              : null;
        if (mode && !queued(id)) this.btQueue.push({ id, mode });
      }
    }
    // one history download serves every strategy on a market; promising markets first
    const best = new Map<string, number>();
    for (const q of this.btQueue) {
      const p = parseScenario(q.id);
      const c = this.state.backtests[q.id];
      const k = `${p.symbol}:${p.tf}`;
      best.set(
        k,
        Math.max(best.get(k) ?? -9, c && c.trades >= 10 ? c.expectancyR : -9),
      );
    }
    const key = (id: string) => {
      const p = parseScenario(id);
      // markets that will trade live once their backtest is in go first
      const lo = STRATEGIES.find((m) => m.id === p.strategyId)?.liveOn;
      const live = !!lo && lo.timeframes.includes(p.tf) && (!lo.symbols || lo.symbols.includes(p.symbol));
      return {
        l: live ? 1 : 0,
        b: best.get(`${p.symbol}:${p.tf}`) ?? -9,
        o:
          TIMEFRAMES.indexOf(p.tf) * 100 +
          SYMBOLS.indexOf(p.symbol as (typeof SYMBOLS)[number]),
      };
    };
    this.btQueue.sort((x, y) => {
      const a = key(x.id);
      const b = key(y.id);
      return b.l - a.l || b.b - a.b || a.o - b.o;
    });
    this.dirty();
    void this.pumpBacktests();
  }

  private async pumpBacktests() {
    if (this.btBusy) return;
    this.btBusy = true;
    const touched = new Set<StrategyId>();
    const a = this.state.account;
    while (this.btQueue.length) {
      const first = parseScenario(this.btQueue[0].id);
      const group = this.btQueue.filter((q) => {
        const p = parseScenario(q.id);
        return p.symbol === first.symbol && p.tf === first.tf;
      });
      this.btQueue = this.btQueue.filter((q) => !group.includes(q));
      for (const q of group) this.btActive.add(q.id);
      try {
        const candles = await fetchCandles(
          first.symbol,
          first.tf,
          BT_CANDLES[first.tf],
          undefined,
          true,
          true,
        );
        const btcCandles =
          first.symbol === "BTCUSDT"
            ? undefined
            : await fetchCandles("BTCUSDT", first.tf, BT_CANDLES[first.tf], undefined, true, true);
        for (const q of group) {
          const { strategyId } = parseScenario(q.id);
          if (!this.state.strategies[strategyId]) continue;
          const prev = this.state.backtests[q.id];
          const check = q.mode === "check" && !!prev?.params;
          const cell = await tune({
            strategyId,
            symbol: first.symbol,
            timeframe: first.tf,
            candles,
            capital: 100,
            base: this.params(strategyId),
            fees: {
              makerFee: a.makerFee,
              takerFee: a.takerFee,
              slippage: a.slippage,
              dailyLossLimitPct: a.rules.dailyLossLimitPct,
              maxCostPctOfRisk: a.rules.maxCostPctOfRisk,
            },
            rules: a.rules,
            variants: getMeta(strategyId).liveOn ? 1 : TUNE_VARIANTS, // pooled: no per-market search
            fixed: check ? prev.params : undefined,
            btcCandles,
          });
          this.state.backtests[q.id] = {
            ...cell,
            paramsKey: this.paramsKey(strategyId),
            ...(check
              ? { tunedAt: prev.tunedAt, variants: prev.variants }
              : {}),
          };
          touched.add(strategyId);
          this.btActive.delete(q.id);
          this.dirty();
          await sleep(15);
        }
      } catch (e) {
        if (e instanceof RateLimitError) {
          // put the work back and come back when Binance allows it
          this.btQueue.unshift(...group.filter((q) => this.btActive.has(q.id)));
          for (const q of group) this.btActive.delete(q.id);
          setTimeout(
            () => void this.pumpBacktests(),
            Math.max(5000, e.until - Date.now() + 5000),
          );
          break;
        }
        console.warn(
          `[backtest] ${first.symbol} ${first.tf}: ${(e as Error).message}`,
        );
      }
      for (const q of group) this.btActive.delete(q.id);
      for (const sid of new Set(
        group.map((q) => parseScenario(q.id).strategyId),
      ))
        if (this.state.strategies[sid]) this.refreshApprovals(sid);
      saveBacktests(this.state);
      await sleep(150);
    }
    this.btBusy = false;
    for (const id of touched) {
      const b = this.strategyView(id, new Map()).backtest;
      this.log(
        id,
        "info",
        `Backtests updated on ${b.marketsTested} markets (up to ${TUNE_VARIANTS} setting combinations each): ${b.marketsWithEdge} pass and trade live.`,
      );
    }
    this.dirty();
  }

  private replays = new Map<string, ReplayCheck>();

  /**
   * Does live trading do what the backtest says it would? Replays every traded market over exactly
   * the days the strategy has been live (same code, same settings) and compares with the live trades.
   * When they match, the years of backtest behind the strategy describe what is running live.
   */
  async replayCheck(id: StrategyId): Promise<ReplayCheck> {
    const cached = this.replays.get(id);
    if (cached && Date.now() - cached.ranAt < 10 * 60_000) return cached;
    const st = this.state.strategies[id];
    if (!st) throw new Error("Strategy not found");
    const since = st.createdAt;
    const live = this.state.trades.filter(
      (t) => t.strategyId === id && t.source === "live" && t.openedAt >= since,
    );
    const markets = new Map<string, { symbol: string; tf: Timeframe }>();
    for (const r of this.runnersOf(id))
      if (this.approved.has(r.id))
        markets.set(r.id, { symbol: r.symbol, tf: r.tf });
    for (const t of live)
      markets.set(t.scenarioId, { symbol: t.symbol, tf: t.timeframe });
    const a = this.state.account;
    const out: ReplayCheck["markets"] = [];
    for (const [sid, m] of markets) {
      const bars = Math.ceil((Date.now() - since) / TF_MS[m.tf]) + warmupFor(m.tf);
      const candles = await fetchCandles(
        m.symbol,
        m.tf,
        Math.min(20_000, bars),
        undefined,
        true,
        true,
      );
      const res = await runBacktestAsync({
        strategyId: id,
        symbol: m.symbol,
        timeframe: m.tf,
        params: this.marketParams(sid, id),
        capital: 100,
        makerFee: a.makerFee,
        takerFee: a.takerFee,
        slippage: a.slippage,
        dailyLossLimitPct: a.rules.dailyLossLimitPct,
        maxCostPctOfRisk: a.rules.maxCostPctOfRisk,
        candles,
      });
      const rep = res.trades.filter((t) => t.openedAt >= since);
      const lv = live.filter((t) => t.scenarioId === sid);
      out.push({
        symbol: m.symbol,
        timeframe: m.tf,
        live: lv.length,
        replay: rep.length,
        liveR: lv.reduce((s, t) => s + t.r, 0),
        replayR: rep.reduce((s, t) => s + t.r, 0),
      });
    }
    const sum = (k: "live" | "replay", r: "liveR" | "replayR") => ({
      trades: out.reduce((s, x) => s + x[k], 0),
      sumR: out.reduce((s, x) => s + x[r], 0),
    });
    const check: ReplayCheck = {
      since,
      ranAt: Date.now(),
      live: sum("live", "liveR"),
      replay: sum("replay", "replayR"),
      markets: out.sort((x, y) => y.live + y.replay - (x.live + x.replay)),
    };
    this.replays.set(id, check);
    return check;
  }

  /** A custom backtest from the strategy page. */
  async backtest(input: {
    strategyId: StrategyId;
    symbol: string;
    timeframe: Timeframe;
    params?: ParamValues;
    candles: number;
    capital: number;
    endTime?: number;
  }): Promise<BacktestResult> {
    const n = Math.max(300, Math.min(50_000, Math.round(input.candles)));
    const candles = await fetchCandles(
      input.symbol,
      input.timeframe,
      n,
      input.endTime,
      false,
      true,
    );
    const a = this.state.account;
    const params = normalizeParams(input.strategyId, input.params, a.rules);
    return runBacktestAsync({
      strategyId: input.strategyId,
      symbol: input.symbol,
      timeframe: input.timeframe,
      params,
      capital: input.capital,
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      slippage: a.slippage,
      dailyLossLimitPct: a.rules.dailyLossLimitPct,
      maxCostPctOfRisk: a.rules.maxCostPctOfRisk,
      candles,
    });
  }

  annotateTrade(
    id: string,
    patch: Pick<Trade, "note" | "emotion" | "reviewed">,
  ) {
    const t = this.state.trades.find((x) => x.id === id);
    if (!t) throw new Error("Trade not found");
    if (patch.note !== undefined) t.note = String(patch.note).slice(0, 4000);
    if (patch.emotion !== undefined) t.emotion = patch.emotion;
    if (patch.reviewed !== undefined) t.reviewed = !!patch.reviewed;
    saveTrade(this.state, t);
    return t;
  }
}
