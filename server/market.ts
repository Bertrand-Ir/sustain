import { EventEmitter } from 'node:events';
import type { Candle, Timeframe } from '../shared/types.js';
import { TF_MS } from '../shared/types.js';

// Binance public market-data endpoints (no API key, read-only).
const REST = 'https://data-api.binance.vision/api/v3/klines';
const WS = 'wss://data-stream.binance.vision/ws';

type Raw = [number, string, string, string, string, string, ...unknown[]];
const parse = (k: Raw): Candle => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });

const cache = new Map<string, { at: number; candles: Candle[] }>();

/** Fetch the most recent `count` CLOSED candles (paginates beyond 1000). */
export async function fetchCandles(symbol: string, tf: Timeframe, count: number, endTime?: number): Promise<Candle[]> {
  const key = `${symbol}:${tf}:${count}:${endTime ?? 'now'}`;
  const hit = cache.get(key);
  const ttl = endTime ? 3_600_000 : Math.min(TF_MS[tf] / 3, 60_000);
  if (hit && Date.now() - hit.at < ttl) return hit.candles;

  const out: Candle[] = [];
  let end = endTime ?? Date.now();
  while (out.length < count) {
    const limit = Math.min(1000, count - out.length + 1);
    const url = `${REST}?symbol=${symbol}&interval=${tf}&limit=${limit}&endTime=${end}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Market data ${res.status}: ${await res.text()}`);
    const rows = ((await res.json()) as Raw[]).map(parse);
    if (!rows.length) break;
    out.unshift(...rows.filter((r) => !out.length || r.t < out[0].t));
    end = rows[0].t - 1;
    if (rows.length < limit) break;
  }
  const now = Date.now();
  const closed = out.filter((c) => c.t + TF_MS[tf] <= (endTime ?? now));
  const result = closed.slice(-count);
  cache.set(key, { at: Date.now(), candles: result });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return result;
}

export interface KlineUpdate {
  symbol: string;
  tf: Timeframe;
  candle: Candle;
  closed: boolean;
}

/** One websocket per symbol/timeframe, reference counted, with auto-reconnect. */
export class MarketFeed extends EventEmitter {
  private sockets = new Map<string, { ws: WebSocket | null; refs: number; retry: number; timer?: NodeJS.Timeout; alive: boolean }>();

  get connected() {
    return [...this.sockets.values()].some((s) => s.alive);
  }
  get streams() {
    return this.sockets.size;
  }

  acquire(symbol: string, tf: Timeframe) {
    const key = `${symbol}:${tf}`;
    const s = this.sockets.get(key);
    if (s) {
      s.refs++;
      return;
    }
    this.sockets.set(key, { ws: null, refs: 1, retry: 0, alive: false });
    this.connect(symbol, tf);
  }

  release(symbol: string, tf: Timeframe) {
    const key = `${symbol}:${tf}`;
    const s = this.sockets.get(key);
    if (!s) return;
    if (--s.refs <= 0) {
      this.sockets.delete(key);
      clearTimeout(s.timer);
      s.ws?.close();
    }
  }

  private connect(symbol: string, tf: Timeframe) {
    const key = `${symbol}:${tf}`;
    const entry = this.sockets.get(key);
    if (!entry) return;
    const ws = new WebSocket(`${WS}/${symbol.toLowerCase()}@kline_${tf}`);
    entry.ws = ws;
    ws.onopen = () => {
      entry.retry = 0;
      entry.alive = true;
      this.emit('status');
    };
    ws.onmessage = (msg) => {
      try {
        const d = JSON.parse(String(msg.data));
        const k = d.k;
        if (!k) return;
        const update: KlineUpdate = { symbol, tf, candle: { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }, closed: !!k.x };
        this.emit('kline', update);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      entry.alive = false;
      this.emit('status');
      if (!this.sockets.has(key) || this.sockets.get(key) !== entry) return;
      const delay = Math.min(30_000, 1000 * 2 ** entry.retry++);
      entry.timer = setTimeout(() => {
        this.emit('reconnect', { symbol, tf });
        this.connect(symbol, tf);
      }, delay);
    };
    ws.onerror = () => ws.close();
  }
}
