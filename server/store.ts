import fs from 'node:fs';
import path from 'node:path';
import type { BacktestSummary, BotConfig, GlobalRules, LogEvent, Position, Setup, Trade } from '../shared/types.js';

export interface PersistedBotState {
  balance: number;
  position: Position | null;
  pending: Setup | null;
  halted: boolean;
  dayPnl: number;
  day: number;
  dayStartBalance: number;
  lastCandleAt: number | null;
}

export interface Persisted {
  version: 1;
  account: {
    startingBalance: number;
    createdAt: number;
    pool: number;
    makerFee: number;
    takerFee: number;
    slippage: number;
    engineRunning: boolean;
    rules: GlobalRules;
  };
  bots: BotConfig[];
  botStates: Record<string, PersistedBotState>;
  trades: Trade[];
  log: LogEvent[];
  backtests: Record<string, BacktestSummary>;
}

export const DEFAULT_RULES: GlobalRules = {
  minRiskPct: 0.5,
  maxRiskPct: 2,
  maxLeverage: 3,
  dailyLossLimitPct: 3,
  requireStops: true,
  isolatedMargin: true,
};

export function freshState(startingBalance = 10_000): Persisted {
  return {
    version: 1,
    account: {
      startingBalance,
      createdAt: Date.now(),
      pool: startingBalance,
      makerFee: 0.0002,
      takerFee: 0.0005,
      slippage: 0.0002,
      engineRunning: true,
      rules: { ...DEFAULT_RULES },
    },
    bots: [],
    botStates: {},
    trades: [],
    log: [],
    backtests: {},
  };
}

/* ---------------------------------------------------------------------------
   Storage backends
   - File (default): data/sustain.json — fine locally or on a host with a disk.
   - Upstash Redis (REST): used when UPSTASH_REDIS_REST_URL/TOKEN are set. Free
     hosts like Render wipe the filesystem on every restart, so the demo account,
     trades and journal would otherwise be lost.
   --------------------------------------------------------------------------- */

interface Backend {
  name: string;
  read(): Promise<string | null>;
  write(data: string): Promise<void>;
  /** Minimum ms between writes (protects free-tier command quotas). */
  throttleMs: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'sustain.json');

const fileBackend: Backend = {
  name: `file (${path.relative(process.cwd(), FILE)})`,
  throttleMs: 750,
  async read() {
    try {
      return fs.readFileSync(FILE, 'utf8');
    } catch {
      return null;
    }
  },
  async write(data) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, FILE);
  },
};

function upstashBackend(url: string, token: string, key: string): Backend {
  const call = async (cmd: unknown[]) => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (!res.ok || body.error) throw new Error(body.error ?? `Upstash ${res.status}`);
    return body.result;
  };
  return {
    name: 'Upstash Redis',
    throttleMs: Number(process.env.SAVE_INTERVAL_SECONDS ?? 20) * 1000,
    async read() {
      const r = await call(['GET', key]);
      return typeof r === 'string' ? r : null;
    },
    async write(data) {
      await call(['SET', key, data]);
    },
  };
}

const backend: Backend =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? upstashBackend(process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, ''), process.env.UPSTASH_REDIS_REST_TOKEN, process.env.STORAGE_KEY ?? 'sustain:state')
    : fileBackend;

export const storageName = backend.name;
export const storageIsEphemeral = backend === fileBackend && !!process.env.RENDER;

export async function load(): Promise<Persisted | null> {
  try {
    const raw = await backend.read();
    if (!raw) return null;
    const data = JSON.parse(raw) as Persisted;
    return data.version === 1 ? data : null;
  } catch (e) {
    console.error(`[store] could not load state from ${backend.name}:`, (e as Error).message);
    return null;
  }
}

let latest: Persisted | null = null;
let timer: NodeJS.Timeout | null = null;
let lastWrite = 0;
let writing: Promise<void> | null = null;

/** Throttled write: at most one write per backend.throttleMs, always ends with the latest state. */
export function save(state: Persisted, immediate = false) {
  latest = state;
  if (immediate) {
    void flush();
    return;
  }
  if (timer) return;
  const wait = Math.max(0, lastWrite + backend.throttleMs - Date.now());
  timer = setTimeout(() => void flush(), wait);
}

export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!latest) return;
  if (writing) await writing;
  const data = JSON.stringify(latest);
  lastWrite = Date.now();
  writing = backend.write(data).catch((e) => console.error(`[store] save failed (${backend.name}):`, (e as Error).message));
  await writing;
  writing = null;
}
