import { EventEmitter } from 'node:events';
import type { Candle, Timeframe } from '../shared/types.js';
import { TF_MS } from '../shared/types.js';
import { bulkRange, bulkStats } from './bulk.js';

// Binance public market-data endpoints (no API key, read-only).
const REST = process.env.BINANCE_REST_URL ?? 'https://data-api.binance.vision/api/v3/klines';
const WS = 'wss://data-stream.binance.vision/stream';

type Raw = [number, string, string, string, string, string, ...unknown[]];
const parse = (k: Raw): Candle => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] });

const cache = new Map<string, { at: number; candles: Candle[] }>();
const inflight = new Map<string, Promise<Candle[]>>();

/**
 * The most recent `count` CLOSED candles. History comes from Binance's bulk files (no API budget);
 * the API only fills the newest day or two. Identical concurrent requests share one download.
 * - background: backtests; queued behind anything trading needs.
 * - partialOk: when the API is paused, return what the bulk files have (charts, backtests) instead of failing.
 */
export async function fetchCandles(symbol: string, tf: Timeframe, count: number, endTime?: number, background = false, partialOk = false): Promise<Candle[]> {
  const key = `${symbol}:${tf}:${count}:${endTime ?? 'now'}`;
  const hit = cache.get(key);
  const ttl = endTime ? 3_600_000 : Math.min(TF_MS[tf] / 3, 60_000);
  if (hit && Date.now() - hit.at < ttl) return hit.candles;
  const running = inflight.get(key);
  if (running) return running;
  const p = download(symbol, tf, count, endTime, key, background, partialOk).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* ---------------------------------------------------------------------------
   Binance request governor

   Binance allows 6,000 request weight per minute per IP (a candle request weighs 2) and answers
   429 when that is exceeded. Retrying after a 429 gets the IP banned (418) for minutes to days, and
   bans grow with every repeat. Render's free servers also share their IP with other customers, so
   our share of that budget is smaller than it looks. So:
   - at most 2 requests in flight, at least 250 ms apart (≤ 480 weight a minute from us),
   - slow down when Binance reports the IP's weight above half the limit,
   - on 429 or 418 stop ALL history requests until Binance says we may come back; never retry them,
   - only network errors and 5xx are retried.
   Live prices come over the websocket and are not affected.
   --------------------------------------------------------------------------- */

export class RateLimitError extends Error {
  constructor(public until: number) {
    super(`Binance asked us to slow down; history requests resume at ${new Date(until).toISOString().slice(11, 16)} UTC`);
  }
}

/** Fires 'change' when history requests are paused or resumed. */
export const restEvents = new EventEmitter();
let pausedUntil = 0;
let usedWeight = 0;

let apiRequests = 0;
export const restStatus = () => ({ pausedUntil: pausedUntil > Date.now() ? pausedUntil : null, usedWeight, apiRequests, bulkFiles: bulkStats().filesFetched });

function pause(until: number, why: string) {
  if (until <= pausedUntil) return;
  pausedUntil = until;
  console.warn(`[market] ${why}; pausing history requests until ${new Date(until).toISOString()}`);
  restEvents.emit('change');
  setTimeout(() => restEvents.emit('change'), Math.max(0, until - Date.now()) + 50);
}

let active = 0;
let lastStart = 0;
/** Trading (live markets, charts) goes first; backtests only use the budget nobody else needs. */
const waiting: (() => void)[] = [];
const waitingBackground: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>, background = false): Promise<T> {
  while (active >= 2 || (background && waiting.length)) await new Promise<void>((r) => (background ? waitingBackground : waiting).push(r));
  active++;
  try {
    const gap = lastStart + 250 - Date.now();
    if (gap > 0) await new Promise((r) => setTimeout(r, gap));
    lastStart = Date.now();
    return await fn();
  } finally {
    active--;
    (waiting.shift() ?? waitingBackground.shift())?.();
  }
}

/** GET candles politely: see the governor notes above. */
async function getRows(url: string, background = false): Promise<Raw[]> {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() < pausedUntil) throw new RateLimitError(pausedUntil);
    let res: Response;
    try {
      res = await slot(() => fetch(url, { signal: AbortSignal.timeout(20_000) }), background);
    } catch (e) {
      if (attempt >= 2) throw e; // network trouble: a couple of calm retries
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    const w = Number(res.headers.get('x-mbx-used-weight-1m'));
    if (Number.isFinite(w) && w > 0) {
      usedWeight = w;
      // the IP is past half its budget (others may share it): wait for the next minute
      if (w > 3000) pause(Math.ceil(Date.now() / 60_000) * 60_000 + 1000, `request weight ${w}/6000 this minute`);
    }
    if (res.status === 429 || res.status === 418) {
      const body = await res.text();
      const retryAfter = Number(res.headers.get('retry-after'));
      const bannedUntil = Number(/until (\d{12,})/.exec(body)?.[1]);
      const until = Number.isFinite(bannedUntil) && bannedUntil > Date.now() ? bannedUntil : Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 120) * 1000;
      pause(until + 5000, `Binance answered ${res.status}`);
      throw new RateLimitError(pausedUntil);
    }
    if (res.status >= 500 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    if (!res.ok) throw new Error(`Market data ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as Raw[];
  }
}

async function download(symbol: string, tf: Timeframe, count: number, endTime: number | undefined, key: string, background: boolean, partialOk: boolean): Promise<Candle[]> {
  const end = endTime ?? Date.now();
  const ms = TF_MS[tf];
  const from = end - (count + 2) * ms;
  // complete months always come from bulk files. The current month: daily files for 5m/15m (one
  // file = a day of candles); for 1h and up one API request covers it, unless the API is paused.
  const dailyFiles = ms <= 900_000 || Date.now() < pausedUntil;
  let older: Candle[] = [];
  try {
    older = await bulkRange(symbol, tf, from, end, background, dailyFiles);
  } catch {
    older = []; // bulk files unreachable: the API does it all, as before
  }
  const lastT = () => (older.length ? older[older.length - 1].t : null);
  const needed = () => {
    const t = lastT();
    return t === null ? count : Math.min(count, Math.ceil((end - t) / ms) + 1);
  };
  let recent: Candle[] = [];
  let partial = false;
  try {
    if (needed() > 0) recent = await apiCandles(symbol, tf, needed(), endTime, background);
  } catch (e) {
    // the API can't help right now: take what the daily files have, then decide
    if (!dailyFiles) {
      const t = lastT();
      const extra = await bulkRange(symbol, tf, t === null ? from : t + ms, end, background, true).catch(() => [] as Candle[]);
      older = [...older, ...extra];
    }
    if (!(partialOk && older.length)) throw e;
    partial = true; // charts and backtests can live without the last day or two
  }
  const byT = new Map<number, Candle>();
  for (const c of older) byT.set(c.t, c);
  for (const c of recent) byT.set(c.t, c);
  const now = Date.now();
  const result = [...byT.values()]
    .sort((a, b) => a.t - b.t)
    .filter((c) => c.t + ms <= (endTime ?? now))
    .slice(-count);
  if (partial) return result; // not cached: the full version is fetched once the API is back
  // keep memory bounded: drop stale entries, then the oldest
  for (const [k, v] of cache) if (now - v.at > 10 * 60_000) cache.delete(k);
  cache.set(key, { at: now, candles: result });
  while (cache.size > 30) cache.delete(cache.keys().next().value!);
  return result;
}

/** The newest `count` candles from the API (paginated backwards, 1,000 per request). */
async function apiCandles(symbol: string, tf: Timeframe, count: number, endTime: number | undefined, background: boolean): Promise<Candle[]> {
  const out: Candle[] = [];
  let end = endTime ?? Date.now();
  while (out.length < count) {
    const limit = Math.min(1000, count - out.length + 1);
    const url = `${REST}?symbol=${symbol}&interval=${tf}&limit=${limit}&endTime=${end}`;
    const rows = (await getRows(url, background)).map(parse);
    apiRequests++;
    if (!rows.length) break;
    out.unshift(...rows.filter((r) => !out.length || r.t < out[0].t));
    end = rows[0].t - 1;
    if (rows.length < limit) break;
  }
  return out;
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
