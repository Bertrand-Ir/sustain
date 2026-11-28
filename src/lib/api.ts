import type { BacktestResult, BotConfig, Candle, Overlays, ChecklistItem, ParamValues, StrategyId, StrategyMeta, Timeframe, Trade } from '../../shared/types';

const KEY = 'sustain.key';
export const getKey = () => localStorage.getItem(KEY) ?? '';
export const setKey = (k: string) => (k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY));

/** Called when the server says we're locked (password set and missing/wrong). */
let onLocked: () => void = () => {};
export const setLockedHandler = (fn: () => void) => (onLocked = fn);

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'x-sustain-key': getKey() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) onLocked();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export async function checkAuth(key: string): Promise<{ required: boolean; ok: boolean }> {
  const res = await fetch('/api/auth', { headers: { 'x-sustain-key': key } });
  return res.json();
}

export interface Meta {
  strategies: StrategyMeta[];
  symbols: string[];
  timeframes: Timeframe[];
}

export const api = {
  meta: () => req<Meta>('GET', '/api/meta'),
  candles: (symbol: string, tf: Timeframe, limit = 1000, end?: number) =>
    req<Candle[]>('GET', `/api/candles?symbol=${symbol}&tf=${tf}&limit=${limit}${end ? `&end=${end}` : ''}`),
  analysis: (botId: string) => req<{ overlays: Overlays; checklist: ChecklistItem[]; warming: boolean }>('GET', `/api/bots/${botId}/analysis`),
  createBot: (b: { strategyId: StrategyId; symbol: string; timeframe: Timeframe; allocation: number; name?: string; params?: ParamValues }) => req<BotConfig>('POST', '/api/bots', b),
  updateBot: (id: string, patch: Partial<Pick<BotConfig, 'name' | 'enabled' | 'params' | 'symbol' | 'timeframe'>>) => req<BotConfig>('PATCH', `/api/bots/${id}`, patch),
  deleteBot: (id: string) => req('DELETE', `/api/bots/${id}`),
  allocate: (id: string, amount: number) => req('POST', `/api/bots/${id}/allocate`, { amount }),
  closePosition: (id: string) => req('POST', `/api/bots/${id}/close`, {}),
  cancelOrder: (id: string) => req('POST', `/api/bots/${id}/cancel`, {}),
  rerunBacktest: (id: string) => req('POST', `/api/bots/${id}/backtest`, {}),
  backtest: (b: { strategyId: StrategyId; symbol: string; timeframe: Timeframe; params: ParamValues; candles: number; capital: number }) => req<BacktestResult>('POST', '/api/backtest', b),
  trades: () => req<Trade[]>('GET', '/api/trades'),
  annotate: (id: string, patch: Partial<Pick<Trade, 'note' | 'emotion' | 'reviewed'>>) => req<Trade>('PATCH', `/api/trades/${id}`, patch),
  setEngine: (running: boolean) => req('POST', '/api/engine', { running }),
  updateAccount: (patch: { makerFee?: number; takerFee?: number; dailyLossLimitPct?: number }) => req('PATCH', '/api/account', patch),
  reset: (startingBalance: number) => req('POST', '/api/account/reset', { startingBalance }),
};
