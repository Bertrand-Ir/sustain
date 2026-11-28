import { EventEmitter } from 'node:events';
import type {
  AccountView,
  BacktestResult,
  BotConfig,
  BotState,
  BotStatus,
  BotView,
  Candle,
  LogEvent,
  ParamValues,
  Snapshot,
  StrategyId,
  Timeframe,
  Trade,
} from '../../shared/types.js';
import { TF_MS } from '../../shared/types.js';
import { fetchCandles, MarketFeed, type KlineUpdate } from '../market.js';
import { freshState, save, type Persisted, type PersistedBotState } from '../store.js';
import { runBacktest } from './backtest.js';
import { PaperBroker, type BrokerEvent } from './broker.js';
import { computeMetrics, equityCurve } from './metrics.js';
import type { Strategy, Signal } from './strategies/base.js';
import { fmt } from './strategies/common.js';
import { createStrategy, getMeta, normalizeParams } from './strategies/index.js';

const WARMUP = 1000;
const BACKTEST_CANDLES = 3000;
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
const dayOf = (t: number) => Math.floor(t / 86_400_000);

class Runner {
  strategy: Strategy;
  broker: PaperBroker;
  warming = true;
  error: string | null = null;
  lastPrice: number | null = null;
  private curT = 0;
  private seenHi = -Infinity;
  private seenLo = Infinity;
  lastCandleAt: number | null;
  stopped = false;

  constructor(public config: BotConfig, persisted: PersistedBotState, private engine: Engine) {
    this.strategy = createStrategy(config.strategyId, config.params);
    this.broker = new PaperBroker(persisted.balance, engine.brokerOptions(config));
    this.broker.restore(persisted);
    this.lastCandleAt = persisted.lastCandleAt;
  }

  get accepting() {
    return this.engine.state.account.engineRunning && this.config.enabled;
  }

  async start() {
    this.warming = true;
    this.error = null;
    try {
      const candles = await fetchCandles(this.config.symbol, this.config.timeframe, WARMUP);
      if (this.stopped) return;
      const catchUpFrom = this.lastCandleAt;
      for (const c of candles) {
        const live = catchUpFrom !== null && c.t > catchUpFrom;
        if (live) this.handleBroker(this.broker.process(c.t, c.o, c.h, c.l, c.c), c.c);
        const signals = this.strategy.push(c);
        if (live) this.handleSignals(signals, c);
      }
      const last = candles[candles.length - 1];
      if (last) {
        this.lastPrice = last.c;
        if (catchUpFrom === null && this.accepting && !this.broker.position && !this.broker.pending) {
          const s = this.strategy.activeSetup();
          if (s && s.expiresAt > Date.now()) {
            this.broker.place(s);
            this.engine.log(this.config.id, 'signal', `Resting setup found on warm-up: ${s.side} limit ${fmt(s.entry)}, SL ${fmt(s.sl)}, TP ${fmt(s.tp)}.`);
          }
        }
        this.lastCandleAt = last.t;
      }
      this.warming = false;
      this.engine.feed.acquire(this.config.symbol, this.config.timeframe);
      this.engine.persistBot(this);
      this.engine.log(this.config.id, 'info', `Online · analysing ${candles.length} candles of ${this.config.symbol} ${this.config.timeframe}.`);
    } catch (e) {
      this.error = (e as Error).message;
      this.engine.log(this.config.id, 'warn', `Could not load market data: ${this.error}. Retrying in 15s.`);
      setTimeout(() => !this.stopped && this.start(), 15_000);
    }
    this.engine.dirty();
  }

  stop() {
    this.stopped = true;
    if (!this.warming) this.engine.feed.release(this.config.symbol, this.config.timeframe);
  }

  onKline(u: KlineUpdate) {
    if (this.warming || this.stopped) return;
    const c = u.candle;
    if (this.lastCandleAt !== null && c.t <= this.lastCandleAt) return;
    const prev = this.lastPrice ?? c.o;
    let hi: number;
    let lo: number;
    if (c.t !== this.curT) {
      this.curT = c.t;
      hi = c.h;
      lo = c.l;
    } else {
      hi = c.h > this.seenHi ? c.h : Math.max(prev, c.c);
      lo = c.l < this.seenLo ? c.l : Math.min(prev, c.c);
    }
    this.seenHi = c.h;
    this.seenLo = c.l;
    this.lastPrice = c.c;
    this.handleBroker(this.broker.process(Date.now(), prev, hi, lo, c.c), c.c);

    if (u.closed) {
      const signals = this.strategy.push(c);
      this.handleSignals(signals, c);
      this.lastCandleAt = c.t;
      this.engine.persistBot(this);
      this.engine.candleClosed(this);
    }
    this.engine.dirty();
  }

  private handleSignals(signals: Signal[], c: Candle) {
    for (const s of signals) {
      if (s.type === 'log') this.engine.log(this.config.id, s.level, s.message, c.t + TF_MS[this.config.timeframe]);
      else if (s.type === 'cancel') {
        if (this.broker.pending && !this.broker.position) {
          this.broker.cancel();
          this.engine.log(this.config.id, 'info', `Order cancelled — ${s.reason}.`);
        }
      } else if (s.type === 'setup') {
        if (!this.accepting) {
          this.engine.log(this.config.id, 'info', `Setup ignored (bot paused): ${s.setup.side} @ ${fmt(s.setup.entry)}.`);
        } else if (this.broker.position) {
          this.engine.log(this.config.id, 'info', 'New setup skipped — already in a position.');
        } else if (this.broker.place(s.setup)) {
          const st = s.setup;
          this.engine.log(this.config.id, 'signal', `${st.side === 'long' ? 'Long' : 'Short'} limit armed at ${fmt(st.entry)} · SL ${fmt(st.sl)} · TP ${fmt(st.tp)}. ${st.reason}.`);
        }
      }
    }
    this.engine.persistBot(this);
  }

  private handleBroker(events: BrokerEvent[], price: number) {
    for (const e of events) {
      if (e.type === 'filled') {
        const p = e.position;
        this.engine.log(this.config.id, 'trade', `Filled ${p.side} ${p.qty.toPrecision(4)} ${this.config.symbol.replace('USDT', '')} @ ${fmt(p.entry)} · risking $${p.riskAmount.toFixed(2)}.`);
      } else if (e.type === 'closed') {
        this.engine.recordTrade(this, e.trade);
      } else if (e.type === 'expired') {
        this.engine.log(this.config.id, 'info', `Setup expired unfilled (${e.setup.side} @ ${fmt(e.setup.entry)}).`);
      } else if (e.type === 'halted') {
        this.engine.log(this.config.id, 'warn', `Daily loss limit reached ($${e.dayPnl.toFixed(2)}). Bot halted until 00:00 UTC.`);
      }
    }
    if (events.length) this.engine.persistBot(this);
    void price;
  }

  status(): { status: BotStatus; text: string } {
    if (this.error) return { status: 'error', text: this.error };
    if (this.warming) return { status: 'warming', text: 'Loading history & mapping structure' };
    if (this.broker.halted) return { status: 'halted', text: 'Daily loss limit hit — resumes 00:00 UTC' };
    if (this.broker.position) return { status: 'in-position', text: `${this.broker.position.side === 'long' ? 'Long' : 'Short'} from ${fmt(this.broker.position.entry)}` };
    if (this.broker.pending) return { status: 'armed', text: `Limit ${this.broker.pending.side} at ${fmt(this.broker.pending.entry)}` };
    if (!this.accepting) return { status: 'paused', text: 'Analysing only — not taking trades' };
    const next = this.strategy.checklist().find((c) => !c.done);
    return { status: 'watching', text: next ? `Waiting: ${next.label.toLowerCase()}` : 'Watching' };
  }
}

export class Engine extends EventEmitter {
  feed = new MarketFeed();
  runners = new Map<string, Runner>();
  private dirtyTimer: NodeJS.Timeout | null = null;
  private seq = 0;

  constructor(public state: Persisted) {
    super();
    this.feed.on('kline', (u: KlineUpdate) => {
      for (const r of this.runners.values()) if (r.config.symbol === u.symbol && r.config.timeframe === u.tf) r.onKline(u);
      this.emit('candle', u);
    });
    this.feed.on('status', () => this.dirty());
  }

  start() {
    if (!this.state.bots.length) this.seedDefaults();
    for (const b of this.state.bots) this.spawn(b);
    for (const b of this.state.bots) if (!this.state.backtests[b.id]) void this.backtestBot(b.id);
  }

  private seedDefaults() {
    const defaults: { strategyId: StrategyId; share: number }[] = [
      { strategyId: 'trend-pullback', share: 0.3 },
      { strategyId: 'breakout-retest', share: 0.3 },
      { strategyId: 'liquidity-sweep', share: 0.3 },
    ];
    for (const d of defaults) this.createBot({ strategyId: d.strategyId, symbol: 'BTCUSDT', timeframe: '15m', allocation: Math.floor(this.state.account.startingBalance * d.share) }, false);
  }

  brokerOptions(c: BotConfig) {
    const a = this.state.account;
    return {
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      slippage: a.slippage,
      riskPct: Number(c.params.riskPct),
      leverage: Number(c.params.leverage),
      dailyLossLimitPct: a.rules.dailyLossLimitPct,
    };
  }

  private spawn(config: BotConfig) {
    const persisted = this.state.botStates[config.id];
    const r = new Runner(config, persisted, this);
    this.runners.set(config.id, r);
    void r.start();
  }

  persistBot(r: Runner) {
    this.state.botStates[r.config.id] = { ...r.broker.dump(), balance: r.broker.balance, lastCandleAt: r.lastCandleAt };
    save(this.state);
  }

  /* ---------------- events ---------------- */

  log(botId: string | null, level: LogEvent['level'], message: string, t = Date.now()) {
    const ev: LogEvent = { id: `l${Date.now().toString(36)}${this.seq++}`, t, botId, level, message };
    this.state.log.push(ev);
    if (this.state.log.length > 500) this.state.log.splice(0, this.state.log.length - 500);
    save(this.state);
    this.emit('log', ev);
  }

  recordTrade(r: Runner, t: Omit<Trade, 'id' | 'botId' | 'strategyId' | 'symbol' | 'timeframe' | 'source'>) {
    const trade: Trade = { ...t, id: uid('tr'), botId: r.config.id, strategyId: r.config.strategyId, symbol: r.config.symbol, timeframe: r.config.timeframe, source: 'live' };
    this.state.trades.push(trade);
    const sign = trade.pnl >= 0 ? '+' : '−';
    this.log(
      r.config.id,
      trade.pnl > 0 ? 'win' : 'loss',
      `Closed ${trade.side} at ${trade.exitReason === 'tp' ? 'target' : trade.exitReason === 'sl' ? 'stop' : 'market'} ${fmt(trade.exit)} · ${sign}$${Math.abs(trade.pnl).toFixed(2)} (${trade.r >= 0 ? '+' : ''}${trade.r.toFixed(2)}R). Log it in the journal.`,
    );
    save(this.state);
  }

  candleClosed(r: Runner) {
    this.emit('analysis', r.config.id);
  }

  dirty() {
    if (this.dirtyTimer) return;
    this.dirtyTimer = setTimeout(() => {
      this.dirtyTimer = null;
      this.emit('snapshot', this.snapshot());
    }, 500);
  }

  /* ---------------- views ---------------- */

  botView(cfg: BotConfig): BotView {
    const r = this.runners.get(cfg.id);
    const trades = this.state.trades.filter((t) => t.botId === cfg.id && t.source === 'live');
    const price = r?.lastPrice ?? null;
    const balance = r?.broker.balance ?? this.state.botStates[cfg.id]?.balance ?? cfg.allocation;
    const unrealized = r && price !== null ? r.broker.unrealized(price) : 0;
    const curve = equityCurve(trades, cfg.allocation, cfg.createdAt);
    curve.push({ t: Date.now(), equity: balance + unrealized });
    const st = r?.status() ?? { status: 'warming' as BotStatus, text: 'Starting' };
    const today = dayOf(Date.now());
    const state: BotState = {
      id: cfg.id,
      status: st.status,
      statusText: st.text,
      balance,
      equity: balance + unrealized,
      unrealized,
      lastPrice: price,
      position: r?.broker.position ?? null,
      pending: r?.broker.pending ?? null,
      checklist: r && !r.warming ? r.strategy.checklist() : [],
      metrics: computeMetrics(trades, cfg.allocation),
      equityCurve: curve,
      dayPnl: trades.filter((t) => dayOf(t.closedAt) === today).reduce((a, t) => a + t.pnl, 0) + unrealized,
      halted: r?.broker.halted ?? false,
      lastCandleAt: r?.lastCandleAt ?? null,
    };
    return { config: cfg, state, backtest: this.state.backtests[cfg.id] ?? null };
  }

  account(bots: BotView[]): AccountView {
    const a = this.state.account;
    const allocated = bots.reduce((s, b) => s + b.state.balance, 0);
    const unrealized = bots.reduce((s, b) => s + b.state.unrealized, 0);
    const realized = this.state.trades.filter((t) => t.source === 'live').reduce((s, t) => s + t.pnl, 0);
    return {
      startingBalance: a.startingBalance,
      createdAt: a.createdAt,
      pool: a.pool,
      allocated,
      equity: a.pool + allocated + unrealized,
      realizedPnl: realized,
      unrealizedPnl: unrealized,
      dayPnl: bots.reduce((s, b) => s + b.state.dayPnl, 0),
      engineRunning: a.engineRunning,
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      rules: a.rules,
    };
  }

  snapshot(): Snapshot {
    const bots = this.state.bots.map((b) => this.botView(b));
    return { account: this.account(bots), bots, log: this.state.log.slice(-150), feed: { connected: this.feed.connected, streams: this.feed.streams } };
  }

  analysis(botId: string) {
    const r = this.runners.get(botId);
    if (!r) throw new Error('Bot not found');
    return { overlays: r.strategy.overlays(), checklist: r.warming ? [] : r.strategy.checklist(), warming: r.warming };
  }

  /* ---------------- commands ---------------- */

  createBot(input: { strategyId: StrategyId; symbol: string; timeframe: Timeframe; allocation: number; name?: string; params?: ParamValues }, start = true): BotConfig {
    const meta = getMeta(input.strategyId);
    const allocation = Math.max(0, Math.round(Number(input.allocation) || 0));
    if (allocation > this.state.account.pool + 1e-6) throw new Error(`Only $${this.state.account.pool.toFixed(2)} is unallocated.`);
    const sameKind = this.state.bots.filter((b) => b.strategyId === input.strategyId).length;
    const cfg: BotConfig = {
      id: uid('bot'),
      name: input.name?.trim() || (sameKind ? `${meta.name} ${sameKind + 1}` : meta.name),
      strategyId: input.strategyId,
      symbol: input.symbol,
      timeframe: input.timeframe,
      params: normalizeParams(input.strategyId, input.params, this.state.account.rules),
      allocation,
      enabled: true,
      createdAt: Date.now(),
    };
    this.state.account.pool -= allocation;
    this.state.bots.push(cfg);
    this.state.botStates[cfg.id] = { balance: allocation, position: null, pending: null, halted: false, dayPnl: 0, day: -1, dayStartBalance: allocation, lastCandleAt: null };
    this.log(cfg.id, 'info', `Bot created with $${allocation.toLocaleString()} on ${cfg.symbol} ${cfg.timeframe}.`);
    save(this.state);
    if (start) {
      this.spawn(cfg);
      void this.backtestBot(cfg.id);
    }
    this.dirty();
    return cfg;
  }

  updateBot(id: string, patch: Partial<Pick<BotConfig, 'name' | 'enabled' | 'params' | 'symbol' | 'timeframe'>>) {
    const cfg = this.state.bots.find((b) => b.id === id);
    if (!cfg) throw new Error('Bot not found');
    const r = this.runners.get(id);
    const marketChange = (patch.symbol && patch.symbol !== cfg.symbol) || (patch.timeframe && patch.timeframe !== cfg.timeframe);
    const paramChange = patch.params !== undefined;
    if ((marketChange || paramChange) && r?.broker.position) throw new Error('Close the open position before changing market or parameters.');
    if (patch.name !== undefined) cfg.name = patch.name.trim() || cfg.name;
    if (patch.enabled !== undefined) {
      cfg.enabled = patch.enabled;
      if (!cfg.enabled && r?.broker.pending) r.broker.cancel();
      this.log(id, 'info', cfg.enabled ? 'Bot resumed — taking trades.' : 'Bot paused — analysing only. Resting order cancelled.');
    }
    if (patch.symbol) cfg.symbol = patch.symbol;
    if (patch.timeframe) cfg.timeframe = patch.timeframe;
    if (paramChange) cfg.params = normalizeParams(cfg.strategyId, { ...cfg.params, ...patch.params }, this.state.account.rules);
    if (marketChange || paramChange) {
      if (r) {
        this.persistBot(r);
        r.stop();
      }
      const st = this.state.botStates[id];
      st.pending = null;
      st.lastCandleAt = null;
      this.spawn(cfg);
      this.log(id, 'info', `Reconfigured${marketChange ? ` → ${cfg.symbol} ${cfg.timeframe}` : ''}. Re-running backtest.`);
      void this.backtestBot(id);
    } else if (r) r.config = cfg;
    save(this.state);
    this.dirty();
    return cfg;
  }

  allocate(id: string, target: number) {
    const cfg = this.state.bots.find((b) => b.id === id);
    const r = this.runners.get(id);
    if (!cfg || !r) throw new Error('Bot not found');
    target = Math.max(0, Math.round(target));
    const delta = target - cfg.allocation;
    if (delta > this.state.account.pool + 1e-6) throw new Error(`Only $${this.state.account.pool.toFixed(2)} is unallocated.`);
    const newBalance = r.broker.balance + delta;
    if (newBalance < 0) throw new Error('This bot has lost more than that — cannot withdraw below zero.');
    const p = r.broker.position;
    if (p && newBalance < (p.qty * p.entry) / Number(cfg.params.leverage)) throw new Error('Withdrawal would undercut the margin of the open position.');
    this.state.account.pool -= delta;
    r.broker.balance = newBalance;
    cfg.allocation = target;
    this.persistBot(r);
    this.log(id, 'info', `${delta >= 0 ? 'Allocated' : 'Withdrew'} $${Math.abs(delta).toLocaleString()} ${delta >= 0 ? 'to' : 'from'} this bot. Capital now $${target.toLocaleString()}.`);
    this.dirty();
  }

  closePosition(id: string) {
    const r = this.runners.get(id);
    if (!r?.broker.position || r.lastPrice === null) throw new Error('No open position');
    const ev = r.broker.close(r.lastPrice, Date.now(), 'manual');
    this.recordTrade(r, ev.trade);
    this.persistBot(r);
    this.dirty();
  }

  cancelOrder(id: string) {
    const r = this.runners.get(id);
    if (!r?.broker.pending) throw new Error('No resting order');
    r.broker.cancel();
    this.persistBot(r);
    this.log(id, 'info', 'Resting order cancelled manually.');
    this.dirty();
  }

  deleteBot(id: string) {
    const r = this.runners.get(id);
    const cfg = this.state.bots.find((b) => b.id === id);
    if (!cfg) throw new Error('Bot not found');
    if (r?.broker.position) this.closePosition(id);
    const balance = r?.broker.balance ?? this.state.botStates[id]?.balance ?? 0;
    r?.stop();
    this.runners.delete(id);
    this.state.account.pool += balance;
    this.state.bots = this.state.bots.filter((b) => b.id !== id);
    delete this.state.botStates[id];
    delete this.state.backtests[id];
    this.log(null, 'info', `${cfg.name} removed. $${balance.toFixed(2)} returned to the pool.`);
    save(this.state);
    this.dirty();
  }

  setEngine(running: boolean) {
    this.state.account.engineRunning = running;
    if (!running) for (const r of this.runners.values()) r.broker.cancel();
    this.log(null, running ? 'info' : 'warn', running ? 'Engine started — bots are taking trades.' : 'Engine stopped — bots analyse only; open positions keep their stops and targets.');
    for (const r of this.runners.values()) this.persistBot(r);
    save(this.state);
    this.dirty();
  }

  updateAccount(patch: { makerFee?: number; takerFee?: number; dailyLossLimitPct?: number }) {
    const a = this.state.account;
    if (patch.makerFee !== undefined) a.makerFee = Math.max(0, Math.min(0.01, patch.makerFee));
    if (patch.takerFee !== undefined) a.takerFee = Math.max(0, Math.min(0.01, patch.takerFee));
    if (patch.dailyLossLimitPct !== undefined) a.rules.dailyLossLimitPct = Math.max(0, Math.min(20, patch.dailyLossLimitPct));
    for (const r of this.runners.values()) r.broker.opts = this.brokerOptions(r.config);
    save(this.state);
    this.dirty();
  }

  reset(startingBalance: number) {
    for (const r of this.runners.values()) r.stop();
    this.runners.clear();
    this.state = freshState(Math.max(100, Math.round(startingBalance)));
    save(this.state, true);
    this.start();
    this.log(null, 'info', `Demo account reset to $${this.state.account.startingBalance.toLocaleString()}.`);
    this.dirty();
  }

  async backtestBot(id: string) {
    const cfg = this.state.bots.find((b) => b.id === id);
    if (!cfg) return;
    const prev = this.state.backtests[id];
    this.state.backtests[id] = { ...(prev ?? { metrics: computeMetrics([], cfg.allocation), equity: [], candles: 0, from: 0, to: 0, ranAt: 0 }), running: true };
    this.dirty();
    try {
      const res = await this.backtest({ strategyId: cfg.strategyId, symbol: cfg.symbol, timeframe: cfg.timeframe, params: cfg.params, candles: BACKTEST_CANDLES, capital: Math.max(cfg.allocation, 100) });
      if (!this.state.bots.find((b) => b.id === id)) return;
      this.state.backtests[id] = { metrics: res.metrics, equity: res.equity, candles: res.candles, from: res.from, to: res.to, ranAt: res.ranAt };
      this.log(id, 'info', `Backtest on ${res.candles} candles: ${res.metrics.trades} trades, ${(res.metrics.winRate * 100).toFixed(0)}% win, ${res.metrics.expectancyR >= 0 ? '+' : ''}${res.metrics.expectancyR.toFixed(2)}R expectancy.`);
    } catch (e) {
      if (this.state.backtests[id]) this.state.backtests[id].running = false;
      this.log(id, 'warn', `Backtest failed: ${(e as Error).message}`);
    }
    save(this.state);
    this.dirty();
  }

  async backtest(input: { strategyId: StrategyId; symbol: string; timeframe: Timeframe; params?: ParamValues; candles: number; capital: number; endTime?: number }): Promise<BacktestResult> {
    const n = Math.max(300, Math.min(20_000, Math.round(input.candles)));
    const candles = await fetchCandles(input.symbol, input.timeframe, n, input.endTime);
    const a = this.state.account;
    return runBacktest({
      strategyId: input.strategyId,
      symbol: input.symbol,
      timeframe: input.timeframe,
      params: normalizeParams(input.strategyId, input.params, a.rules),
      capital: input.capital,
      makerFee: a.makerFee,
      takerFee: a.takerFee,
      slippage: a.slippage,
      dailyLossLimitPct: a.rules.dailyLossLimitPct,
      candles,
    });
  }

  annotateTrade(id: string, patch: Pick<Trade, 'note' | 'emotion' | 'reviewed'>) {
    const t = this.state.trades.find((x) => x.id === id);
    if (!t) throw new Error('Trade not found');
    if (patch.note !== undefined) t.note = String(patch.note).slice(0, 4000);
    if (patch.emotion !== undefined) t.emotion = patch.emotion;
    if (patch.reviewed !== undefined) t.reviewed = !!patch.reviewed;
    save(this.state);
    return t;
  }
}
