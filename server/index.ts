import './env.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMessage, ServerMessage, StrategyId, Timeframe } from '../shared/types.js';
import { SYMBOLS, TIMEFRAMES } from '../shared/types.js';
import { Engine } from './engine/engine.js';
import { STRATEGIES } from './engine/strategies/index.js';
import { fetchCandles, type KlineUpdate } from './market.js';
import { startKeepAlive } from './keepalive.js';
import { flush, freshState, load, storageIsEphemeral, storageName } from './store.js';

const PORT = Number(process.env.PORT ?? 8787);
const PASSWORD = process.env.SUSTAIN_PASSWORD ?? '';
const startedAt = Date.now();
const engine = new Engine((await load()) ?? freshState());
engine.start();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

/* ---------------- health & auth ---------------- */

// Public: used by the keep-alive pinger and the host's health check.
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, uptime: Math.round((Date.now() - startedAt) / 1000), bots: engine.runners.size, feed: engine.feed.connected });
});

const safeEqual = (a: string, b: string) => {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
};
const authorized = (key: unknown) => !PASSWORD || (typeof key === 'string' && safeEqual(key, PASSWORD));

app.get('/api/auth', (req, res) => res.json({ required: !!PASSWORD, ok: authorized(req.get('x-sustain-key')) }));

// Everything else under /api needs the password when SUSTAIN_PASSWORD is set.
app.use('/api', (req, res, next) => {
  if (authorized(req.get('x-sustain-key'))) return next();
  res.status(401).json({ error: 'Locked — enter your Sustain password.' });
});

const wrap = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    next(e);
  }
};
const isTf = (v: unknown): v is Timeframe => TIMEFRAMES.includes(v as Timeframe);
const isSymbol = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9]{5,20}$/.test(v);

app.get('/api/meta', (_req, res) => res.json({ strategies: STRATEGIES, symbols: SYMBOLS, timeframes: TIMEFRAMES }));
app.get('/api/snapshot', (_req, res) => res.json(engine.snapshot()));

app.get(
  '/api/candles',
  wrap(async (req) => {
    const { symbol, tf } = req.query;
    if (!isSymbol(symbol) || !isTf(tf)) throw new Error('Bad symbol or timeframe');
    const limit = Math.min(5000, Math.max(50, Number(req.query.limit ?? 1000)));
    const end = req.query.end ? Number(req.query.end) : undefined;
    return fetchCandles(symbol, tf, limit, end);
  }),
);

app.get('/api/bots/:id/analysis', wrap((req) => engine.analysis(String(req.params.id))));

app.post(
  '/api/bots',
  wrap((req) => {
    const b = req.body ?? {};
    if (!STRATEGIES.some((s) => s.id === b.strategyId)) throw new Error('Unknown strategy');
    if (!isSymbol(b.symbol) || !isTf(b.timeframe)) throw new Error('Bad symbol or timeframe');
    return engine.createBot({ strategyId: b.strategyId as StrategyId, symbol: b.symbol, timeframe: b.timeframe, allocation: Number(b.allocation), name: b.name, params: b.params });
  }),
);

app.patch(
  '/api/bots/:id',
  wrap((req) => {
    const b = req.body ?? {};
    if (b.symbol !== undefined && !isSymbol(b.symbol)) throw new Error('Bad symbol');
    if (b.timeframe !== undefined && !isTf(b.timeframe)) throw new Error('Bad timeframe');
    return engine.updateBot(String(req.params.id), { name: b.name, enabled: b.enabled, params: b.params, symbol: b.symbol, timeframe: b.timeframe });
  }),
);
app.delete('/api/bots/:id', wrap((req) => engine.deleteBot(String(req.params.id))));
app.post('/api/bots/:id/allocate', wrap((req) => engine.allocate(String(req.params.id), Number(req.body?.amount))));
app.post('/api/bots/:id/close', wrap((req) => engine.closePosition(String(req.params.id))));
app.post('/api/bots/:id/cancel', wrap((req) => engine.cancelOrder(String(req.params.id))));
app.post('/api/bots/:id/backtest', wrap((req) => engine.backtestBot(String(req.params.id))));

app.post(
  '/api/backtest',
  wrap((req) => {
    const b = req.body ?? {};
    if (!STRATEGIES.some((s) => s.id === b.strategyId)) throw new Error('Unknown strategy');
    if (!isSymbol(b.symbol) || !isTf(b.timeframe)) throw new Error('Bad symbol or timeframe');
    return engine.backtest({ strategyId: b.strategyId, symbol: b.symbol, timeframe: b.timeframe, params: b.params, candles: Number(b.candles ?? 3000), capital: Number(b.capital ?? 10_000) });
  }),
);

app.get('/api/trades', (_req, res) => res.json(engine.state.trades.filter((t) => t.source === 'live')));
app.patch('/api/trades/:id', wrap((req) => engine.annotateTrade(String(req.params.id), req.body ?? {})));

app.post('/api/engine', wrap((req) => engine.setEngine(!!req.body?.running)));
app.patch('/api/account', wrap((req) => engine.updateAccount(req.body ?? {})));
app.post('/api/account/reset', wrap((req) => engine.reset(Number(req.body?.startingBalance ?? 10_000))));

// production: serve the built terminal
const dist = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(dist)) {
  app.use(
    express.static(dist, {
      setHeaders(res, file) {
        const name = path.basename(file);
        // the service worker, shell and manifest must revalidate so updates roll out; hashed assets never change
        if (name === 'sw.js' || name === 'index.html' || name.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
        else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (name.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
      },
    }),
  );
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err.message });
});

/* ---------------- realtime ---------------- */

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const subs = new Map<WebSocket, { symbol: string; tf: Timeframe } | null>();

const send = (ws: WebSocket, msg: ServerMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
const broadcast = (msg: ServerMessage) => {
  const raw = JSON.stringify(msg);
  for (const ws of subs.keys()) if (ws.readyState === ws.OPEN) ws.send(raw);
};

wss.on('connection', (ws, req) => {
  const key = new URL(req.url ?? '/', 'http://localhost').searchParams.get('key');
  if (!authorized(key)) {
    ws.close(4401, 'locked');
    return;
  }
  subs.set(ws, null);
  send(ws, { type: 'snapshot', data: engine.snapshot() });
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as ClientMessage;
      if (msg.type === 'subscribe' && isSymbol(msg.symbol) && isTf(msg.timeframe)) {
        const prev = subs.get(ws);
        if (prev) engine.feed.release(prev.symbol, prev.tf);
        subs.set(ws, { symbol: msg.symbol, tf: msg.timeframe });
        engine.feed.acquire(msg.symbol, msg.timeframe);
      }
    } catch {
      /* ignore */
    }
  });
  ws.on('close', () => {
    const prev = subs.get(ws);
    if (prev) engine.feed.release(prev.symbol, prev.tf);
    subs.delete(ws);
  });
});

engine.on('snapshot', (data) => broadcast({ type: 'snapshot', data }));
engine.on('log', (data) => broadcast({ type: 'log', data }));
engine.on('candle', (u: KlineUpdate) => {
  const raw = JSON.stringify({ type: 'candle', data: { symbol: u.symbol, timeframe: u.tf, candle: u.candle, closed: u.closed } } satisfies ServerMessage);
  for (const [ws, s] of subs) if (s && s.symbol === u.symbol && s.tf === u.tf && ws.readyState === ws.OPEN) ws.send(raw);
});

server.listen(PORT, () => {
  console.log(`\n  Sustain engine  ·  http://localhost:${PORT}  ·  demo account $${engine.state.account.startingBalance.toLocaleString()}`);
  console.log(`  storage         ${storageName}`);
  console.log(`  password        ${PASSWORD ? 'on' : 'off'}`);
  if (storageIsEphemeral) console.warn('  ! This host wipes local files on restart. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to keep your demo account.');
  startKeepAlive();
  console.log('');
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  await flush();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
