import fs from 'node:fs';
import path from 'node:path';
import type { BacktestCell, GlobalRules, LogEvent, ParamValues, Position, Setup, Trade } from '../shared/types.js';

/* ---------------------------------------------------------------------------
   What is saved, and where

   State is split in three so that frequent saves stay small (Upstash's free tier
   allows 10 GB of transfer a month):
   - core       account, strategy settings and the broker state of every market.
                Small; saved at most every SAVE_INTERVAL_SECONDS.
   - trades     one entry per trade (a Redis hash), written only when a trade
                closes or its journal entry changes.
   - backtests  the automatic backtest of every market; written when they change.

   Backends: a local folder (default) or Upstash Redis over REST when
   UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set. Free hosts like
   Render wipe their disk on restart, so use Upstash there.
   --------------------------------------------------------------------------- */

export interface PersistedScenario {
  capital: number;
  balance: number;
  position: Position | null;
  pending: Setup | null;
  halted: boolean;
  dayPnl: number;
  day: number;
  dayStartBalance: number;
  lastCandleAt: number | null;
}

export interface PersistedStrategy {
  enabled: boolean;
  params: ParamValues;
  createdAt: number;
  capital: number;
}

export interface Core {
  version: 2;
  account: {
    createdAt: number;
    strategyCapital: number;
    makerFee: number;
    takerFee: number;
    slippage: number;
    engineRunning: boolean;
    rules: GlobalRules;
  };
  strategies: Record<string, PersistedStrategy>;
  scenarios: Record<string, PersistedScenario>;
  log: LogEvent[];
}

export interface Persisted extends Core {
  trades: Trade[];
  backtests: Record<string, BacktestCell>;
}

export const DEFAULT_RULES: GlobalRules = {
  minRiskPct: 0.5,
  maxRiskPct: 2,
  maxLeverage: 3,
  dailyLossLimitPct: 3,
  maxCostPctOfRisk: 15,
  requireStops: true,
  isolatedMargin: true,
};

export function freshState(strategyCapital = 100): Persisted {
  return {
    version: 2,
    account: {
      createdAt: Date.now(),
      strategyCapital,
      makerFee: 0.0002,
      takerFee: 0.0005,
      slippage: 0.0002,
      engineRunning: true,
      rules: { ...DEFAULT_RULES },
    },
    strategies: {},
    scenarios: {},
    log: [],
    trades: [],
    backtests: {},
  };
}

/* ---------------- backends ---------------- */

interface Backend {
  name: string;
  /** Minimum ms between core writes. */
  coreThrottleMs: number;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  hset(key: string, entries: Record<string, string>): Promise<void>;
  hvals(key: string): Promise<string[]>;
  hdel(key: string, fields: string[]): Promise<void>;
  del(keys: string[]): Promise<void>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const fileOf = (key: string) => path.join(DATA_DIR, `${key.replace(/[^a-z0-9_-]/gi, '-')}.json`);

const fileBackend: Backend = {
  name: `file (${path.relative(process.cwd(), DATA_DIR)}${path.sep})`,
  coreThrottleMs: 1000,
  async get(key) {
    try {
      return fs.readFileSync(fileOf(key), 'utf8');
    } catch {
      return null;
    }
  },
  async set(key, value) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const file = fileOf(key);
    fs.writeFileSync(file + '.tmp', value);
    fs.renameSync(file + '.tmp', file);
  },
  async hset(key, entries) {
    const cur = JSON.parse((await this.get(key)) ?? '{}') as Record<string, string>;
    await this.set(key, JSON.stringify({ ...cur, ...entries }));
  },
  async hvals(key) {
    return Object.values(JSON.parse((await this.get(key)) ?? '{}') as Record<string, string>);
  },
  async hdel(key, fields) {
    const cur = JSON.parse((await this.get(key)) ?? '{}') as Record<string, string>;
    for (const f of fields) delete cur[f];
    await this.set(key, JSON.stringify(cur));
  },
  async del(keys) {
    for (const k of keys) fs.rmSync(fileOf(k), { force: true });
  },
};

function upstashBackend(url: string, token: string): Backend {
  const call = async (cmd: unknown[]) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (!res.ok || body.error) throw new Error(body.error ?? `Upstash ${res.status}`);
    return body.result;
  };
  return {
    name: 'Upstash Redis',
    coreThrottleMs: Number(process.env.SAVE_INTERVAL_SECONDS ?? 30) * 1000,
    async get(key) {
      const r = await call(['GET', key]);
      return typeof r === 'string' ? r : null;
    },
    async set(key, value) {
      await call(['SET', key, value]);
    },
    async hset(key, entries) {
      const flat = Object.entries(entries).flat();
      if (flat.length) await call(['HSET', key, ...flat]);
    },
    async hvals(key) {
      const r = await call(['HVALS', key]);
      return Array.isArray(r) ? (r as string[]) : [];
    },
    async hdel(key, fields) {
      if (fields.length) await call(['HDEL', key, ...fields]);
    },
    async del(keys) {
      await call(['DEL', ...keys]);
    },
  };
}

const backend: Backend = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN ? upstashBackend(process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, ''), process.env.UPSTASH_REDIS_REST_TOKEN) : fileBackend;

const PREFIX = process.env.STORAGE_PREFIX ?? 'sustain';
const K = { core: `${PREFIX}:core`, trades: `${PREFIX}:trades`, backtests: `${PREFIX}:backtests` };

export const storageName = backend.name;
export const storageIsEphemeral = backend === fileBackend && !!process.env.RENDER;

const report = (what: string) => (e: unknown) => console.error(`[store] ${what} failed (${backend.name}):`, (e as Error).message);

export async function load(): Promise<Persisted | null> {
  try {
    const raw = await backend.get(K.core);
    if (!raw) return null;
    const core = JSON.parse(raw) as Core;
    if (core.version !== 2) return null;
    const trades = (await backend.hvals(K.trades)).map((v) => JSON.parse(v) as Trade);
    const backtests = JSON.parse((await backend.get(K.backtests)) ?? '{}') as Record<string, BacktestCell>;
    return { ...core, trades, backtests };
  } catch (e) {
    report('load')(e);
    return null;
  }
}

/* ---------------- throttled writers ---------------- */

function throttled(minMs: () => number, write: () => Promise<void>) {
  let timer: NodeJS.Timeout | null = null;
  let last = 0;
  let running: Promise<void> | null = null;
  const run = async () => {
    timer = null;
    if (running) await running;
    last = Date.now();
    running = write();
    await running;
    running = null;
  };
  return {
    schedule() {
      if (timer) return;
      timer = setTimeout(() => void run(), Math.max(0, last + minMs() - Date.now()));
    },
    async flush() {
      if (!timer) return running ?? undefined;
      clearTimeout(timer);
      await run();
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

let state: Persisted | null = null;
const pendingTrades = new Map<string, Trade>();

const coreWriter = throttled(
  () => backend.coreThrottleMs,
  async () => {
    if (!state) return;
    const core: Core = { version: 2, account: state.account, strategies: state.strategies, scenarios: state.scenarios, log: state.log.slice(-150) };
    await backend.set(K.core, JSON.stringify(core)).catch(report('save'));
  },
);
const tradeWriter = throttled(
  () => 2000,
  async () => {
    const batch = Object.fromEntries([...pendingTrades].map(([id, t]) => [id, JSON.stringify(t)]));
    pendingTrades.clear();
    await backend.hset(K.trades, batch).catch(report('trade save'));
  },
);
const backtestWriter = throttled(
  () => 60_000,
  async () => {
    if (state) await backend.set(K.backtests, JSON.stringify(state.backtests)).catch(report('backtest save'));
  },
);

/** The engine's account, strategy and market state changed. */
export function saveCore(s: Persisted) {
  state = s;
  coreWriter.schedule();
}

/** A trade closed, or its journal entry changed. */
export function saveTrade(s: Persisted, t: Trade) {
  state = s;
  pendingTrades.set(t.id, t);
  tradeWriter.schedule();
  coreWriter.schedule();
}

export function saveBacktests(s: Persisted) {
  state = s;
  backtestWriter.schedule();
}

/** Remove trades (resetting one strategy). */
export async function deleteTrades(s: Persisted, ids: string[]) {
  state = s;
  for (const id of ids) pendingTrades.delete(id);
  await backend.hdel(K.trades, ids).catch(report('trade delete'));
  coreWriter.schedule();
  backtestWriter.schedule();
}

/** Delete everything (demo account reset). */
export async function wipe(s: Persisted) {
  coreWriter.cancel();
  tradeWriter.cancel();
  backtestWriter.cancel();
  pendingTrades.clear();
  state = s;
  await backend.del([K.core, K.trades, K.backtests]).catch(report('reset'));
  coreWriter.schedule();
}

export async function flush() {
  await Promise.all([coreWriter.flush(), tradeWriter.flush(), backtestWriter.flush()]);
}
