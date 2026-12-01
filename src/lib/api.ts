import type {
  BacktestResult,
  ReplayCheck,
  Candle,
  ChecklistItem,
  LogEvent,
  Overlays,
  ParamValues,
  StrategyMeta,
  Timeframe,
  Trade,
} from "../../shared/types";

const KEY = "sustain.key";
export const getKey = () => localStorage.getItem(KEY) ?? "";
export const setKey = (k: string) =>
  k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY);

/** Called when the server says we're locked (password set and missing/wrong). */
let onLocked: () => void = () => {};
export const setLockedHandler = (fn: () => void) => (onLocked = fn);

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "x-sustain-key": getKey() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) onLocked();
  if (!res.ok)
    throw new Error(
      (data as { error?: string }).error ?? `Request failed (${res.status})`,
    );
  return data as T;
}

export async function checkAuth(
  key: string,
): Promise<{ required: boolean; ok: boolean }> {
  const res = await fetch("/api/auth", { headers: { "x-sustain-key": key } });
  return res.json();
}

export interface Meta {
  strategies: StrategyMeta[];
  symbols: string[];
  timeframes: Timeframe[];
  gridTimeframes: Timeframe[];
  backtestCandles: Record<Timeframe, number>;
  edge: Record<string, number>;
}

export interface Analysis {
  overlays: Overlays;
  checklist: ChecklistItem[];
  warming: boolean;
  notes: LogEvent[];
}

const enc = encodeURIComponent;

export const api = {
  meta: () => req<Meta>("GET", "/api/meta"),
  candles: (symbol: string, tf: Timeframe, limit = 1000, end?: number) =>
    req<Candle[]>(
      "GET",
      `/api/candles?symbol=${symbol}&tf=${tf}&limit=${limit}${end ? `&end=${end}` : ""}`,
    ),
  analysis: (scenarioId: string) =>
    req<Analysis>("GET", `/api/scenarios/${enc(scenarioId)}/analysis`),
  closePosition: (scenarioId: string) =>
    req("POST", `/api/scenarios/${enc(scenarioId)}/close`, {}),
  cancelOrder: (scenarioId: string) =>
    req("POST", `/api/scenarios/${enc(scenarioId)}/cancel`, {}),
  updateStrategy: (
    id: string,
    patch: { enabled?: boolean; params?: ParamValues },
  ) => req("PATCH", `/api/strategies/${enc(id)}`, patch),
  resetStrategy: (id: string) =>
    req("POST", `/api/strategies/${enc(id)}/reset`, {}),
  rerunBacktests: (id: string) =>
    req("POST", `/api/strategies/${enc(id)}/backtests`, {}),
  replayCheck: (id: string) =>
    req<ReplayCheck>("GET", `/api/strategies/${enc(id)}/replay`),
  backtest: (b: {
    strategyId: string;
    symbol: string;
    timeframe: Timeframe;
    params: ParamValues;
    candles: number;
    capital: number;
  }) => req<BacktestResult>("POST", "/api/backtest", b),
  trades: () => req<Trade[]>("GET", "/api/trades"),
  annotate: (
    id: string,
    patch: Partial<Pick<Trade, "note" | "emotion" | "reviewed">>,
  ) => req<Trade>("PATCH", `/api/trades/${enc(id)}`, patch),
  setEngine: (running: boolean) => req("POST", "/api/engine", { running }),
  updateAccount: (patch: {
    makerFee?: number;
    takerFee?: number;
    dailyLossLimitPct?: number;
  }) => req("PATCH", "/api/account", patch),
  reset: (strategyCapital: number) =>
    req("POST", "/api/account/reset", { strategyCapital }),
};
