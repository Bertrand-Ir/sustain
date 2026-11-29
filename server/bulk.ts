import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { Candle, Timeframe } from '../shared/types.js';

/**
 * Candle history from Binance's public bulk data (data.binance.vision): one zip per symbol,
 * timeframe and month (complete months) or day (complete days). These are static files on a CDN,
 * not the trading API, so they don't use the per-IP API request budget. Only the newest day or two
 * (not published yet) still comes from the API.
 */
const BULK = process.env.BINANCE_BULK_URL ?? 'https://data.binance.vision/data/spot';
const DAY = 86_400_000;

let filesFetched = 0;
let filesFromDisk = 0;
export const bulkStats = () => ({ filesFetched, filesFromDisk });

/** Published bulk files never change, so each is downloaded once and kept on disk (lost on a Render restart, which is fine). */
const CACHE_DIR = process.env.BULK_CACHE_DIR ?? path.join(os.tmpdir(), 'sustain-bulk');
const cachePath = (name: string) => path.join(CACHE_DIR, name);
function readCache(name: string): Buffer | null {
  try {
    return fs.readFileSync(cachePath(name));
  } catch {
    return null;
  }
}
function writeCache(name: string, buf: Buffer) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cachePath(name), buf);
  } catch {
    /* a full or read-only disk only costs a re-download */
  }
}

/* ---------------- tiny zip reader (one entry, stored or deflated) ---------------- */

function unzipFirst(buf: Buffer): string {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('not a zip file');
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('bad zip directory');
  const method = buf.readUInt16LE(cd + 10);
  const size = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  return (method === 0 ? data : inflateRawSync(data)).toString('utf8');
}

/** CSV rows: open_time, open, high, low, close, volume, … (times are ms, or µs in newer files). */
function parseCsv(text: string): Candle[] {
  const out: Candle[] = [];
  for (const line of text.split('\n')) {
    if (!line || line.charCodeAt(0) < 48 || line.charCodeAt(0) > 57) continue; // header / blank
    const c = line.split(',');
    let t = Number(c[0]);
    if (t > 1e14) t = Math.floor(t / 1000);
    out.push({ t, o: +c[1], h: +c[2], l: +c[3], c: +c[4], v: +c[5] });
  }
  return out;
}

/* ---------------- fetching, max 4 files at a time ---------------- */

/* Trading (live markets, charts) first; backtests use what's left, as with the API. */
let active = 0;
const waiting: (() => void)[] = [];
const waitingBackground: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>, background: boolean): Promise<T> {
  while (active >= 4 || (background && waiting.length)) await new Promise<void>((r) => (background ? waitingBackground : waiting).push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    (waiting.shift() ?? waitingBackground.shift())?.();
  }
}

/** One bulk file, or null when it doesn't exist (not listed yet / not published yet). */
async function file(kind: 'monthly' | 'daily', symbol: string, tf: Timeframe, period: string, background: boolean): Promise<Candle[] | null> {
  const name = `${symbol}-${tf}-${period}.zip`;
  const url = `${BULK}/${kind}/klines/${symbol}/${tf}/${name}`;
  const cached = readCache(name);
  if (cached) {
    try {
      filesFromDisk++;
      return parseCsv(unzipFirst(cached));
    } catch {
      /* damaged copy: download it again */
    }
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const buf = await limited(async () => {
        const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        if (res.status === 404 || res.status === 403) return null;
        if (!res.ok) throw new Error(`bulk ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      }, background);
      if (!buf) return null;
      filesFetched++;
      const candles = parseCsv(unzipFirst(buf));
      writeCache(name, buf);
      return candles;
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
    }
  }
}

const ym = (t: number) => new Date(t).toISOString().slice(0, 7);
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const monthStart = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
const nextMonth = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

/**
 * Candles with from ≤ t < end, as far as the bulk files reach: complete months as monthly files,
 * then (with `daily`) complete days of the current month as daily files. Stops at the first missing
 * file after data has started, so the result never has holes; the caller fills the rest from the API.
 */
export async function bulkRange(symbol: string, tf: Timeframe, from: number, end: number, background = false, daily = true): Promise<Candle[]> {
  const parts: { kind: 'monthly' | 'daily'; period: string }[] = [];
  const endMonth = monthStart(end);
  const today = Math.floor(end / DAY) * DAY;
  for (let m = monthStart(from); m < endMonth; m = nextMonth(m)) parts.push({ kind: 'monthly', period: ym(m) });
  if (daily) for (let d = Math.max(endMonth, Math.floor(from / DAY) * DAY); d < today; d += DAY) parts.push({ kind: 'daily', period: ymd(d) });
  const got = await Promise.all(parts.map((p) => file(p.kind, symbol, tf, p.period, background).catch(() => null)));
  const out: Candle[] = [];
  let started = false;
  for (const g of got) {
    if (!g) {
      if (started) break; // a hole: stop here, the API fills from the last good candle
      continue; // before the coin was listed
    }
    started = true;
    for (const c of g) if (c.t >= from && c.t < end) out.push(c);
  }
  return out;
}
