import { EventEmitter } from 'node:events';
import type { Candle, Timeframe } from '../shared/types.js';
import { TF_MS } from '../shared/types.js';

// Binance public market-data endpoints (no API key, read-only).
const REST = 'https://data-api.binance.vision/api/v3/klines';
const WS = 'wss://data-stream.binance.vision/stream';

type Raw = [number, string, string, string, string, string, ...unknown[]];
const parse = (k: Raw): Candle => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });

const cache = new Map<string, { at: number; candles: Candle[] }>();
const inflight = new Map<string, Promise<Candle[]>>();

/** Fetch the most recent `count` CLOSED candles (paginates beyond 1000). Identical concurrent requests share one download. */
export async function fetchCandles(symbol: string, tf: Timeframe, count: number, endTime?: number): Promise<Candle[]> {
  const key = `${symbol}:${tf}:${count}:${endTime ?? 'now'}`;
  const hit = cache.get(key);
  const ttl = endTime ? 3_600_000 : Math.min(TF_MS[tf] / 3, 60_000);
  if (hit && Date.now() - hit.at < ttl) return hit.candles;
  const running = inflight.get(key);
  if (running) return running;
  const p = download(symbol, tf, count, endTime, key).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* At most 4 requests in flight, so starting 120 markets at once doesn't flood the network or Binance. */
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  while (active >= 4) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/** GET with a timeout and up to 3 attempts. */
async function getRows(url: string): Promise<Raw[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await slot(async () => {
        const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(`Market data ${res.status}: ${(await res.text()).slice(0, 200)}`);
        return (await res.json()) as Raw[];
      });
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

async function download(symbol: string, tf: Timeframe, count: number, endTime: number | undefined, key: string): Promise<Candle[]> {
  const out: Candle[] = [];
  let end = endTime ?? Date.now();
  while (out.length < count) {
    const limit = Math.min(1000, count - out.length + 1);
    const url = `${REST}?symbol=${symbol}&interval=${tf}&limit=${limit}&endTime=${end}`;
    const rows = (await getRows(url)).map(parse);
    if (!rows.length) break;
    out.unshift(...rows.filter((r) => !out.length || r.t < out[0].t));
    end = rows[0].t - 1;
    if (rows.length < limit) break;
  }
  const now = Date.now();
  const closed = out.filter((c) => c.t + TF_MS[tf] <= (endTime ?? now));
  const result = closed.slice(-count);
  // keep memory bounded: drop stale entries, then the oldest
  for (const [k, v] of cache) if (now - v.at > 10 * 60_000) cache.delete(k);
  cache.set(key, { at: now, candles: result });
  while (cache.size > 30) cache.delete(cache.keys().next().value!);
  return result;
}

export interface KlineUpdate {
  symbol: string;
  tf: Timeframe;
  candle: Candle;
  closed: boolean;
}

/**
 * Live candles for every market in use, over ONE websocket (Binance combined stream).
 * Streams are reference counted and (un)subscribed in batches; the socket reconnects with backoff.
 */
export class MarketFeed extends EventEmitter {
  private refs = new Map<string, number>(); // "btcusdt@kline_5m" -> users
  private subscribed = new Set<string>();
  private ws: WebSocket | null = null;
  private alive = false;
  private retry = 0;
  private reqId = 1;
  private syncTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  get connected() {
    return this.alive;
  }
  get streams() {
    return this.refs.size;
  }

  acquire(symbol: string, tf: Timeframe) {
    const name = `${symbol.toLowerCase()}@kline_${tf}`;
    this.refs.set(name, (this.refs.get(name) ?? 0) + 1);
    this.scheduleSync();
  }

  release(symbol: string, tf: Timeframe) {
    const name = `${symbol.toLowerCase()}@kline_${tf}`;
    const n = (this.refs.get(name) ?? 0) - 1;
    if (n > 0) this.refs.set(name, n);
    else this.refs.delete(name);
    this.scheduleSync();
  }

  private scheduleSync() {
    if (!this.ws && !this.reconnectTimer) this.connect();
    if (this.syncTimer) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.sync();
    }, 250);
  }

  private sync() {
    const ws = this.ws;
    if (!ws || !this.alive) return;
    const want = [...this.refs.keys()];
    const add = want.filter((s) => !this.subscribed.has(s));
    const drop = [...this.subscribed].filter((s) => !this.refs.has(s));
    if (add.length) ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: add, id: this.reqId++ }));
    if (drop.length) ws.send(JSON.stringify({ method: 'UNSUBSCRIBE', params: drop, id: this.reqId++ }));
    for (const s of add) this.subscribed.add(s);
    for (const s of drop) this.subscribed.delete(s);
  }

  private lastMessage = 0;
  private watchdog: NodeJS.Timeout | null = null;

  private connect() {
    if (this.ws) return;
    const ws = new WebSocket(WS);
    this.ws = ws;
    // a stalled handshake never opens or closes: give up after 15s and retry
    const openTimeout = setTimeout(() => ws.readyState !== WebSocket.OPEN && this.drop(ws, 'connect timeout'), 15_000);
    ws.onopen = () => {
      clearTimeout(openTimeout);
      this.alive = true;
      this.retry = 0;
      this.lastMessage = Date.now();
      this.subscribed.clear();
      this.sync();
      this.emit('status');
    };
    ws.onmessage = (msg) => {
      this.lastMessage = Date.now();
      try {
        const k = JSON.parse(String(msg.data))?.data?.k;
        if (!k) return;
        this.emit('kline', { symbol: k.s, tf: k.i, candle: { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v }, closed: !!k.x } satisfies KlineUpdate);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = (e) => {
      clearTimeout(openTimeout);
      this.drop(ws, `closed ${e.code}${e.reason ? ` ${e.reason}` : ''}`);
    };
    // a close event always follows an error; closing here again would recurse
    ws.onerror = () => {};
    // prices arrive every few seconds; a silent connection is a dead one
    if (!this.watchdog)
      this.watchdog = setInterval(() => {
        if (this.ws && this.alive && Date.now() - this.lastMessage > 60_000) this.drop(this.ws, 'no data for 60s');
      }, 20_000);
  }

  /** Forget a socket (closed, stalled or silent) and schedule a reconnect with backoff. */
  private drop(ws: WebSocket, why: string) {
    if (this.ws !== ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    try {
      ws.close();
    } catch {
      /* already gone */
    }
    console.warn(`[feed] market stream ${why}, reconnecting`);
    const wasAlive = this.alive;
    this.alive = false;
    this.ws = null;
    this.subscribed.clear();
    if (wasAlive) this.emit('status');
    if (!this.refs.size || this.reconnectTimer) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
