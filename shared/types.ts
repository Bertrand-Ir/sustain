// Shared contract between the Sustain engine (server) and the terminal (client).

export type Side = "long" | "short";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
export const SYMBOLS = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "AVAXUSDT",
  "LINKUSDT",
] as const;
/** Every strategy is run (live on paper, and backtested) on every coin × these timeframes. */
export const GRID_TIMEFRAMES: Timeframe[] = ["5m", "15m", "1h", "4h", "1d"];

export const TF_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

export interface Candle {
  t: number; // open time, ms
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Strategies are registered in server/engine/strategies/index.ts; new ones appear automatically. */
export type StrategyId = string;

/* ---------- Analysis overlays: everything the bot "sees", drawn on the chart ---------- */

export interface SwingPoint {
  t: number;
  price: number;
  kind: "high" | "low";
  label?: "HH" | "HL" | "LH" | "LL";
}

export interface LevelLine {
  id: string;
  t1: number;
  t2: number;
  price: number;
  kind: "bos" | "choch" | "liquidity";
  dir: "up" | "down";
  label: string;
}

export interface ZoneBox {
  id: string;
  t1: number;
  t2: number | null; // null = extends to now
  top: number;
  bottom: number;
  kind: "demand" | "supply" | "range" | "fvg";
  state: "fresh" | "armed" | "mitigated" | "invalid";
  label: string;
}

export interface MarkerPoint {
  t: number;
  price: number;
  kind: "sweep" | "momentum" | "entry" | "exit-win" | "exit-loss";
  dir: "up" | "down";
  label: string;
}

export interface Overlays {
  swings: SwingPoint[];
  levels: LevelLine[];
  zones: ZoneBox[];
  markers: MarkerPoint[];
}

/** The strategy's live confluence checklist (what it is waiting for). */
export interface ChecklistItem {
  key: string;
  label: string;
  done: boolean;
  detail?: string;
}

export interface Setup {
  id: string;
  side: Side;
  entry: number;
  sl: number;
  tp: number;
  createdAt: number;
  expiresAt: number;
  reason: string;
  zone?: { top: number; bottom: number; t1: number };
  /** Enter at the next candle's open (after a confirmation close) instead of a resting limit. */
  market?: boolean;
  /** Move the stop to the entry once the trade is this many R in profit (0 = never). */
  beR?: number;
  /** Trailing exit: the stop follows the best price at this distance (price units); no fixed target. */
  trail?: number;
}

/* ---------- Strategy metadata & params ---------- */

export interface ParamSpec {
  key: string;
  label: string;
  type: "number" | "boolean" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  hint?: string;
  group: "risk" | "logic";
}

export type ParamValues = Record<string, number | boolean | string>;

export interface StrategyMeta {
  id: StrategyId;
  name: string;
  short: string;
  tagline: string;
  market: string; // which market regime it is built for
  rules: string[];
  params: ParamSpec[];
  defaults: ParamValues;
  /**
   * Pooled strategy: trades every coin on these timeframes with its own (research-chosen) settings,
   * instead of searching settings per market. For edges found across all coins together.
   */
  liveOn?: {
    timeframes: Timeframe[];
    /** Coins traded live (default: all). */
    symbols?: string[];
    /** A market starts trading only once its backtest result is in. */
    afterBacktest?: boolean;
    /**
     * Trade live only if the backtest of ALL the live markets together (trade-weighted) makes money.
     * A whole-setup decision: no picking of individual coins or timeframes.
     */
    requireEdge?: boolean;
    why: string;
  };
  /** The timeframes this strategy runs on (its market grid). Default: GRID_TIMEFRAMES. */
  timeframes?: Timeframe[];
  /** Whose method this is, shown next to the name (e.g. "Brad Goh"). */
  author?: string;
  /** Where the rules come from. */
  source?: string;
}

/* ---------- Trading ---------- */

export interface Position {
  side: Side;
  entry: number;
  qty: number;
  sl: number;
  tp: number;
  openedAt: number;
  setupId: string;
  riskAmount: number;
  fees: number;
  reason: string;
  zone?: Setup["zone"];
  beR?: number;
  /** The stop has been moved to the entry. */
  beDone?: boolean;
  trail?: number;
  /** Best price reached since entry (for the trailing stop). */
  best?: number;
}

export type Emotion =
  "calm" | "confident" | "anxious" | "fomo" | "greedy" | "frustrated" | "bored";

export interface Trade {
  id: string;
  scenarioId: string;
  strategyId: StrategyId;
  symbol: string;
  timeframe: Timeframe;
  side: Side;
  entry: number;
  exit: number;
  qty: number;
  sl: number;
  tp: number;
  openedAt: number;
  closedAt: number;
  pnl: number; // net of fees
  fees: number;
  r: number; // result in R multiples (net)
  outcome: "win" | "loss" | "breakeven";
  exitReason: "tp" | "sl" | "manual" | "reset";
  reason: string;
  zone?: Setup["zone"];
  source: "live" | "backtest";
  // journal
  note?: string;
  emotion?: Emotion;
  reviewed?: boolean;
}

export interface Metrics {
  trades: number;
  wins: number;
  losses: number;
  winRate: number; // 0..1
  netPnl: number;
  returnPct: number;
  profitFactor: number; // Infinity -> capped in UI
  expectancyR: number; // avg R per trade
  avgWinR: number;
  avgLossR: number;
  maxDrawdownPct: number;
  sharpe: number; // per-trade sharpe of R
  bestR: number;
  worstR: number;
  longestLosingStreak: number;
  fees: number;
}

export interface EquityPoint {
  t: number;
  equity: number;
}

export interface BacktestResult {
  strategyId: StrategyId;
  symbol: string;
  timeframe: Timeframe;
  params: ParamValues;
  startingCapital: number;
  from: number;
  to: number;
  candles: number;
  metrics: Metrics;
  equity: EquityPoint[];
  trades: Trade[];
  ranAt: number;
  durationMs: number;
}

/** The handful of numbers that matter for comparing markets. */
export interface MetricsLite {
  trades: number;
  wins: number;
  winRate: number;
  expectancyR: number;
  netPnl: number;
  returnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
}

/** Stored result of the automatic backtest of one strategy on one market. */
export interface BacktestCell extends MetricsLite {
  candles: number;
  from: number;
  to: number;
  ranAt: number;
  paramsKey: string;
  /** Sums of winning and losing R, so profit factor can be combined across markets. */
  sumWinR: number;
  sumLossR: number;
  /** The settings used: the best of the combinations tried on the older part of history. */
  params: ParamValues;
  /** How many setting combinations were tried. */
  variants: number;
  tunedAt: number;
  /** Start of the unseen part of history (the newest 30%). */
  splitAt: number;
  /** Result on the part the settings were chosen on, and on the unseen part. */
  train: MetricsLite;
  test: MetricsLite;
  /** The strategy's own settings on the same history, for comparison. */
  baseline: { trades: number; expectancyR: number } | null;
  /** Equity sampled to ~24 points, for sparklines. */
  curve: number[];
}

export type ScenarioStatus =
  | "paused"
  | "standby"
  | "warming"
  | "watching"
  | "armed"
  | "in-position"
  | "halted"
  | "error";

/** One strategy running on one market (coin × timeframe) with its own isolated slice of capital. */
export interface ScenarioView {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  status: ScenarioStatus;
  statusText: string;
  capital: number;
  balance: number;
  equity: number;
  unrealized: number;
  lastPrice: number | null;
  position: Position | null;
  pending: Setup | null;
  live: MetricsLite;
  backtest: BacktestCell | null;
  /** Passed its backtest, so it trades live. Other markets are only watched. */
  approved: boolean;
}

export interface StrategyBacktestSummary {
  trades: number;
  expectancyR: number; // trade-weighted across markets
  winRate: number;
  profitFactor: number;
  marketsTested: number;
  marketsWithEdge: number; // markets that pass every rule in shared/edge.ts
  done: number;
  total: number;
  running: boolean;
  ranAt: number | null;
}

export interface LiveGate {
  /** Every live market's backtest is in. */
  ready: boolean;
  trades: number;
  expectancyR: number;
  pass: boolean;
}

export interface StrategyView {
  id: StrategyId;
  enabled: boolean;
  params: ParamValues;
  createdAt: number;
  capital: number;
  equity: number;
  unrealized: number;
  dayPnl: number;
  live: Metrics;
  equityCurve: EquityPoint[];
  backtest: StrategyBacktestSummary;
  openPositions: number;
  pendingOrders: number;
  /** Markets traded live (passed their backtest). */
  approvedMarkets: number;
  /** Pooled strategies: the backtest of all their live markets together, which decides whether they trade. */
  liveGate?: LiveGate;
  scenarios: ScenarioView[];
}

/** Live trading compared with a backtest replay of exactly the same days and markets. */
export interface ReplayCheck {
  since: number;
  ranAt: number;
  live: { trades: number; sumR: number };
  replay: { trades: number; sumR: number };
  markets: {
    symbol: string;
    timeframe: Timeframe;
    live: number;
    replay: number;
    liveR: number;
    replayR: number;
  }[];
}

export interface AccountView {
  createdAt: number;
  strategyCapital: number; // starting capital given to each strategy
  startingBalance: number; // sum over strategies
  equity: number;
  realizedPnl: number;
  unrealizedPnl: number;
  dayPnl: number;
  openPositions: number;
  engineRunning: boolean;
  makerFee: number;
  takerFee: number;
  rules: GlobalRules;
}

export interface GlobalRules {
  minRiskPct: number;
  maxRiskPct: number;
  maxLeverage: number;
  dailyLossLimitPct: number; // per market; halts that market for the day
  /** Skip a setup when its round-trip costs (fees + slippage) would exceed this % of the amount risked. */
  maxCostPctOfRisk: number;
  requireStops: true;
  isolatedMargin: true;
}

export interface LogEvent {
  id: string;
  t: number;
  strategyId: string | null;
  scenarioId: string | null;
  level: "info" | "signal" | "trade" | "win" | "loss" | "warn";
  message: string;
}

export interface Snapshot {
  account: AccountView;
  strategies: StrategyView[];
  log: LogEvent[];
  /** restPausedUntil: Binance asked us to slow down; history requests resume at this time. */
  feed: { connected: boolean; streams: number; restPausedUntil: number | null };
}

/* ---------- Socket messages ---------- */

export type ServerMessage =
  | { type: "snapshot"; data: Snapshot }
  /** Between snapshots: latest price and unrealized P&L of every open position, keyed by market id. */
  | {
      type: "tick";
      data: {
        t: number;
        prices: Record<string, [price: number, unrealized: number]>;
      };
    }
  | { type: "log"; data: LogEvent }
  | {
      type: "candle";
      data: {
        symbol: string;
        timeframe: Timeframe;
        candle: Candle;
        closed: boolean;
      };
    };

export type ClientMessage = {
  type: "subscribe";
  symbol: string;
  timeframe: Timeframe;
};
