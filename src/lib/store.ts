import { create } from 'zustand';
import type { Candle, LogEvent, ServerMessage, Snapshot, Timeframe } from '../../shared/types';
import { api, getKey, setLockedHandler, type Meta } from './api';
import { applyTheme, initialTheme, type Theme } from './theme';

export type Route = 'strategies' | 'strategy' | 'charts' | 'settings';
export type StrategyTab = 'overview' | 'markets' | 'live' | 'backtest' | 'journal' | 'rules';
export const STRATEGY_TABS: StrategyTab[] = ['overview', 'markets', 'live', 'backtest', 'journal', 'rules'];

/** A coin × timeframe. */
export interface Market {
  symbol: string;
  tf: Timeframe;
}

export interface Toast {
  id: number;
  tone: 'up' | 'down' | 'info' | 'warn';
  title: string;
  message?: string;
}

interface Location {
  route: Route;
  strategyId: string | null;
  tab: StrategyTab;
}

interface State extends Location {
  meta: Meta | null;
  snap: Snapshot | null;
  socket: 'connecting' | 'open' | 'closed';
  locked: boolean;
  theme: Theme;
  /** Market shown on the Live tab, per strategy. */
  market: Record<string, Market>;
  /** Market to pre-fill on the Backtest tab (set from the Markets tab). */
  backtestPreset: Market | null;
  /** Market shown on the Charts page. */
  chartMarket: Market;
  setChartMarket: (m: Market) => void;
  toasts: Toast[];
  setTheme: (t: Theme) => void;
  go: (r: 'strategies' | 'charts' | 'settings') => void;
  openStrategy: (id: string, tab?: StrategyTab, market?: Market) => void;
  setMarket: (strategyId: string, m: Market) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

/** #/charts (home) · #/strategies · #/strategy/<id>/<tab> · #/settings */
const fromHash = (): Location => {
  const [a, id, tab] = location.hash.replace(/^#\/?/, '').split('/');
  if (a === 'strategy' && id) return { route: 'strategy', strategyId: decodeURIComponent(id), tab: STRATEGY_TABS.includes(tab as StrategyTab) ? (tab as StrategyTab) : 'overview' };
  if (a === 'settings') return { route: 'settings', strategyId: null, tab: 'overview' };
  if (a === 'charts') return { route: 'charts', strategyId: null, tab: 'overview' };
  if (a === 'strategies') return { route: 'strategies', strategyId: null, tab: 'overview' };
  return { route: 'charts', strategyId: null, tab: 'overview' };
};

const setHash = (h: string) => {
  if (location.hash !== h) location.hash = h;
};

let toastSeq = 1;

export const useStore = create<State>((set, get) => ({
  meta: null,
  snap: null,
  socket: 'connecting',
  locked: false,
  theme: initialTheme(),
  ...fromHash(),
  market: JSON.parse(localStorage.getItem('sustain.market') ?? '{}'),
  backtestPreset: null,
  chartMarket: JSON.parse(localStorage.getItem('sustain.chart') ?? 'null') ?? { symbol: 'BTCUSDT', tf: '1h' },
  setChartMarket: (m) => {
    localStorage.setItem('sustain.chart', JSON.stringify(m));
    set({ chartMarket: m });
  },
  toasts: [],
  setTheme: (t) => {
    applyTheme(t);
    set({ theme: t });
  },
  go: (r) => {
    setHash(`#/${r}`);
    set({ route: r, strategyId: null });
  },
  openStrategy: (id, tab = 'overview', market) => {
    if (market) {
      if (tab === 'backtest') set({ backtestPreset: market });
      else get().setMarket(id, market);
    }
    setHash(`#/strategy/${encodeURIComponent(id)}/${tab}`);
    set({ route: 'strategy', strategyId: id, tab });
    window.scrollTo({ top: 0 });
  },
  setMarket: (strategyId, m) => {
    const market = { ...get().market, [strategyId]: m };
    localStorage.setItem('sustain.market', JSON.stringify(market));
    set({ market });
  },
  toast: (t) => {
    const id = toastSeq++;
    set({ toasts: [...get().toasts.slice(-3), { ...t, id }] });
    setTimeout(() => get().dismiss(id), 4500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

window.addEventListener('hashchange', () => useStore.setState(fromHash()));
applyTheme(useStore.getState().theme);

/* ---------------- realtime ---------------- */

type CandleListener = (c: Candle, closed: boolean) => void;
const candleListeners = new Set<{ symbol: string; tf: Timeframe; fn: CandleListener }>();
let ws: WebSocket | null = null;
let wanted: { symbol: string; tf: Timeframe } | null = null;
let retry = 0;

function connect() {
  useStore.setState({ socket: 'connecting' });
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?key=${encodeURIComponent(getKey())}`);
  ws.onopen = () => {
    retry = 0;
    useStore.setState({ socket: 'open' });
    if (wanted) ws?.send(JSON.stringify({ type: 'subscribe', symbol: wanted.symbol, timeframe: wanted.tf }));
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data) as ServerMessage;
    if (msg.type === 'snapshot') {
      useStore.setState({ snap: msg.data });
    } else if (msg.type === 'tick') {
      const snap = useStore.getState().snap;
      if (snap) useStore.setState({ snap: applyTick(snap, msg.data.prices) });
    } else if (msg.type === 'log') {
      onLog(msg.data);
    } else if (msg.type === 'candle') {
      const d = msg.data;
      for (const l of candleListeners) if (l.symbol === d.symbol && l.tf === d.timeframe) l.fn(d.candle, d.closed);
    }
  };
  ws.onclose = (e) => {
    useStore.setState({ socket: 'closed' });
    if (e.code === 4401) {
      useStore.setState({ locked: true });
      return; // wait for the password instead of hammering the server
    }
    setTimeout(connect, Math.min(10_000, 500 * 2 ** retry++));
  };
}

/** Move open positions to their latest price and roll the totals up, without a full snapshot. */
function applyTick(snap: Snapshot, prices: Record<string, [number, number]>): Snapshot {
  let changed = false;
  const strategies = snap.strategies.map((st) => {
    if (!st.scenarios.some((x) => prices[x.id])) return st;
    changed = true;
    const scenarios = st.scenarios.map((x) => {
      const p = prices[x.id];
      return p ? { ...x, lastPrice: p[0], unrealized: p[1], equity: x.balance + p[1] } : x;
    });
    const unrealized = scenarios.reduce((a, x) => a + x.unrealized, 0);
    const equity = scenarios.reduce((a, x) => a + x.equity, 0);
    return { ...st, scenarios, unrealized, equity, dayPnl: st.dayPnl - st.unrealized + unrealized };
  });
  if (!changed) return snap;
  const sum = (f: (s: (typeof strategies)[number]) => number) => strategies.reduce((a, s) => a + f(s), 0);
  return { ...snap, strategies, account: { ...snap.account, equity: sum((s) => s.equity), unrealizedPnl: sum((s) => s.unrealized), dayPnl: sum((s) => s.dayPnl) } };
}

function onLog(ev: LogEvent) {
  const s = useStore.getState();
  if (s.snap) useStore.setState({ snap: { ...s.snap, log: [...s.snap.log.slice(-199), ev] } });
  // only closed trades pop up: with 40 markets per strategy, fills and orders would be noise
  if (ev.level === 'win' || ev.level === 'loss') {
    const name = s.meta?.strategies.find((m) => m.id === ev.strategyId)?.name ?? 'Trade closed';
    s.toast({ tone: ev.level === 'win' ? 'up' : 'down', title: name, message: ev.message });
  }
}

export function subscribeCandles(symbol: string, tf: Timeframe, fn: CandleListener) {
  const entry = { symbol, tf, fn };
  candleListeners.add(entry);
  wanted = { symbol, tf };
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'subscribe', symbol, timeframe: tf }));
  return () => {
    candleListeners.delete(entry);
  };
}

setLockedHandler(() => useStore.setState({ locked: true }));

/** Re-open the realtime connection after the password was entered. */
export function unlock() {
  useStore.setState({ locked: false });
  if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  else connect();
  if (!useStore.getState().meta) void boot(false);
}

export async function boot(withSocket = true) {
  if (withSocket) connect();
  try {
    useStore.setState({ meta: await api.meta() });
  } catch {
    if (!useStore.getState().locked) setTimeout(() => boot(false), 2000);
  }
}

/** Run an API action with toast feedback. */
export async function act<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const out = await fn();
    if (success) useStore.getState().toast({ tone: 'up', title: success });
    return out;
  } catch (e) {
    useStore.getState().toast({ tone: 'down', title: 'Action failed', message: (e as Error).message });
    return undefined;
  }
}
