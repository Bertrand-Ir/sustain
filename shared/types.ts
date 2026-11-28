// Shared contract between the Sustain engine (server) and the terminal (client).

export type Side = 'long' | 'short';
export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
export const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT'] as const;

export const TF_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

export interface Candle {
  t: number; // open time, ms
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type StrategyId = 'trend-pullback' | 'breakout-retest' | 'liquidity-sweep';

/* ---------- Analysis overlays: everything the bot "sees", drawn on the chart ---------- */

export interface SwingPoint {
  t: number;
  price: number;
  kind: 'high' | 'low';
  label?: 'HH' | 'HL' | 'LH' | 'LL';
}

export interface LevelLine {
  id: string;
  t1: number;
  t2: number;
  price: number;
  kind: 'bos' | 'choch' | 'liquidity';
  dir: 'up' | 'down';
  label: string;
}

export interface ZoneBox {
  id: string;
  t1: number;
  t2: number | null; // null = extends to now
  top: number;
  bottom: number;
  kind: 'demand' | 'supply' | 'range' | 'fvg';
  state: 'fresh' | 'armed' | 'mitigated' | 'invalid';
  label: string;
}

export interface MarkerPoint {
  t: number;
  price: number;
  kind: 'sweep' | 'momentum' | 'entry' | 'exit-win' | 'exit-loss';
  dir: 'up' | 'down';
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
}

/* ---------- Strategy metadata & params ---------- */

export interface ParamSpec {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'select';
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
  hint?: string;
  group: 'risk' | 'logic';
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
  zone?: Setup['zone'];
}

export type Emotion = 'calm' | 'confident' | 'anxious' | 'fomo' | 'greedy' | 'frustrated' | 'bored';

export interface Trade {
  id: string;
  botId: string;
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
  outcome: 'win' | 'loss' | 'breakeven';
  exitReason: 'tp' | 'sl' | 'manual' | 'reset';
  reason: string;
  zone?: Setup['zone'];
  source: 'live' | 'backtest';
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
  botId?: string;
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

export type BotStatus = 'paused' | 'warming' | 'watching' | 'armed' | 'in-position' | 'halted' | 'error';

export interface BotConfig {
  id: string;
  name: string;
  strategyId: StrategyId;
  symbol: string;
  timeframe: Timeframe;
  params: ParamValues;
  allocation: number; // capital assigned from the demo pool (deposits net of withdrawals)
  enabled: boolean;
  createdAt: number;
}

export interface BotState {
  id: string;
  status: BotStatus;
  statusText: string;
  balance: number; // realized cash of the sub-account
  equity: number; // balance + unrealized
  unrealized: number;
  lastPrice: number | null;
  position: Position | null;
  pending: Setup | null;
  checklist: ChecklistItem[];
  metrics: Metrics;
  equityCurve: EquityPoint[];
  dayPnl: number;
  halted: boolean;
  lastCandleAt: number | null;
}

export interface BotView {
  config: BotConfig;
  state: BotState;
  backtest: BacktestSummary | null;
}

export interface BacktestSummary {
  metrics: Metrics;
  equity: EquityPoint[];
  candles: number;
  from: number;
  to: number;
  ranAt: number;
  running?: boolean;
}

export interface AccountView {
  startingBalance: number;
  createdAt: number;
  pool: number; // unallocated cash
  allocated: number;
  equity: number; // pool + sum(bot equity)
  realizedPnl: number;
  unrealizedPnl: number;
  dayPnl: number;
  engineRunning: boolean;
  makerFee: number;
  takerFee: number;
  rules: GlobalRules;
}

export interface GlobalRules {
  minRiskPct: number;
  maxRiskPct: number;
  maxLeverage: number;
  dailyLossLimitPct: number; // per bot; halts the bot for the day
  requireStops: true;
  isolatedMargin: true;
}

export interface LogEvent {
  id: string;
  t: number;
  botId: string | null;
  level: 'info' | 'signal' | 'trade' | 'win' | 'loss' | 'warn';
  message: string;
}

export interface Snapshot {
  account: AccountView;
  bots: BotView[];
  log: LogEvent[];
  feed: { connected: boolean; streams: number };
}

/* ---------- Socket messages ---------- */

export type ServerMessage =
  | { type: 'snapshot'; data: Snapshot }
  | { type: 'log'; data: LogEvent }
  | { type: 'candle'; data: { symbol: string; timeframe: Timeframe; candle: Candle; closed: boolean } };

export type ClientMessage = { type: 'subscribe'; symbol: string; timeframe: Timeframe };
