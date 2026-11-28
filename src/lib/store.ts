import { create } from 'zustand';
import type { Candle, LogEvent, ServerMessage, Snapshot, Timeframe } from '../../shared/types';
import { api, getKey, setLockedHandler, type Meta } from './api';
import { applyTheme, initialTheme, type Theme } from './theme';

export type Route = 'terminal' | 'arena' | 'lab' | 'journal' | 'settings';
const ROUTES: Route[] = ['terminal', 'arena', 'lab', 'journal', 'settings'];

export interface Toast {
  id: number;
  tone: 'up' | 'down' | 'info' | 'warn';
  title: string;
  message?: string;
}

interface State {
  meta: Meta | null;
  snap: Snapshot | null;
  socket: 'connecting' | 'open' | 'closed';
  locked: boolean;
  theme: Theme;
  route: Route;
  botId: string | null;
  toasts: Toast[];
  setTheme: (t: Theme) => void;
  go: (r: Route, botId?: string) => void;
  selectBot: (id: string) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

const routeFromHash = (): Route => {
  const h = location.hash.replace(/^#\/?/, '').split('/')[0] as Route;
  return ROUTES.includes(h) ? h : 'terminal';
};

let toastSeq = 1;

export const useStore = create<State>((set, get) => ({
  meta: null,
  snap: null,
  socket: 'connecting',
  locked: false,
  theme: initialTheme(),
  route: routeFromHash(),
  botId: localStorage.getItem('sustain.bot'),
  toasts: [],
  setTheme: (t) => {
    applyTheme(t);
    set({ theme: t });
  },
  go: (r, botId) => {
    if (botId) get().selectBot(botId);
    if (location.hash !== `#/${r}`) location.hash = `#/${r}`;
    set({ route: r });
  },
  selectBot: (id) => {
    localStorage.setItem('sustain.bot', id);
    set({ botId: id });
  },
  toast: (t) => {
    const id = toastSeq++;
    set({ toasts: [...get().toasts.slice(-3), { ...t, id }] });
    setTimeout(() => get().dismiss(id), 4500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

window.addEventListener('hashchange', () => useStore.setState({ route: routeFromHash() }));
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
      const s = useStore.getState();
      useStore.setState({ snap: msg.data });
      if (!s.botId || !msg.data.bots.some((b) => b.config.id === s.botId)) {
        const first = msg.data.bots[0];
        if (first) s.selectBot(first.config.id);
      }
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

function onLog(ev: LogEvent) {
  const s = useStore.getState();
  if (s.snap) useStore.setState({ snap: { ...s.snap, log: [...s.snap.log.slice(-199), ev] } });
  if (ev.level === 'win' || ev.level === 'loss' || ev.level === 'trade') {
    const bot = s.snap?.bots.find((b) => b.config.id === ev.botId);
    s.toast({ tone: ev.level === 'win' ? 'up' : ev.level === 'loss' ? 'down' : 'info', title: bot?.config.name ?? 'Trade', message: ev.message });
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
