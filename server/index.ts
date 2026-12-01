import "./env.js";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type {
  ClientMessage,
  ServerMessage,
  Timeframe,
} from "../shared/types.js";
import { GRID_TIMEFRAMES, SYMBOLS, TIMEFRAMES } from "../shared/types.js";
import { BT_CANDLES, EDGE, Engine } from "./engine/engine.js";
import { isStrategy, STRATEGIES } from "./engine/strategies/index.js";
import { fetchCandles, restStatus, type KlineUpdate } from "./market.js";
import { startKeepAlive } from "./keepalive.js";
import {
  flush,
  freshState,
  load,
  storageIsEphemeral,
  storageName,
} from "./store.js";

const PORT = Number(process.env.PORT ?? 8787);
const PASSWORD = process.env.SUSTAIN_PASSWORD ?? "";
const startedAt = Date.now();
const engine = new Engine((await load()) ?? freshState());
engine.start();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));

/* ---------------- health & auth ---------------- */

// Public: used by the keep-alive pinger and the host's health check.
app.get("/api/health", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    ok: true,
    uptime: Math.round((Date.now() - startedAt) / 1000),
    markets: engine.runners.size,
    feed: engine.feed.connected,
    binance: restStatus(),
  });
});

const safeEqual = (a: string, b: string) => {
  const x = crypto.createHash("sha256").update(a).digest();
  const y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
};
const authorized = (key: unknown) =>
  !PASSWORD || (typeof key === "string" && safeEqual(key, PASSWORD));

app.get("/api/auth", (req, res) =>
  res.json({ required: !!PASSWORD, ok: authorized(req.get("x-sustain-key")) }),
);

// Everything else under /api needs the password when SUSTAIN_PASSWORD is set.
app.use("/api", (req, res, next) => {
  if (authorized(req.get("x-sustain-key"))) return next();
  res.status(401).json({ error: "Locked — enter your Sustain password." });
});

const wrap =
  (fn: (req: Request, res: Response) => unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };
const isTf = (v: unknown): v is Timeframe =>
  TIMEFRAMES.includes(v as Timeframe);
const isSymbol = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Z0-9]{5,20}$/.test(v);

app.get("/api/meta", (_req, res) =>
  res.json({
    strategies: STRATEGIES,
    symbols: SYMBOLS,
    timeframes: TIMEFRAMES,
    gridTimeframes: GRID_TIMEFRAMES,
    backtestCandles: BT_CANDLES,
    edge: EDGE,
  }),
);
app.get("/api/snapshot", (_req, res) =>
  res
    .type("json")
    .send(
      JSON.stringify(engine.snapshot(), (_k, v) =>
        typeof v === "number" && !Number.isInteger(v)
          ? Number(v.toPrecision(7))
          : v,
      ),
    ),
);

app.get(
  "/api/candles",
  wrap(async (req) => {
    const { symbol, tf } = req.query;
    if (!isSymbol(symbol) || !isTf(tf))
      throw new Error("Bad symbol or timeframe");
    const limit = Math.min(5000, Math.max(50, Number(req.query.limit ?? 1000)));
    const end = req.query.end ? Number(req.query.end) : undefined;
    return fetchCandles(symbol, tf, limit, end, false, true);
  }),
);

/* strategies */
const strategyParam = (req: Request) => {
  const id = String(req.params.id);
  if (!isStrategy(id)) throw new Error("Unknown strategy");
  return id;
};
app.patch(
  "/api/strategies/:id",
  wrap((req) => {
    const b = req.body ?? {};
    return engine.updateStrategy(strategyParam(req), {
      enabled: typeof b.enabled === "boolean" ? b.enabled : undefined,
      params: b.params && typeof b.params === "object" ? b.params : undefined,
    });
  }),
);
app.post(
  "/api/strategies/:id/reset",
  wrap((req) => engine.resetStrategy(strategyParam(req))),
);
app.post(
  "/api/strategies/:id/backtests",
  wrap((req) => engine.queueStaleBacktests(strategyParam(req))),
);
app.get(
  "/api/strategies/:id/replay",
  wrap((req) => engine.replayCheck(strategyParam(req))),
);

/* one strategy on one market */
app.get(
  "/api/scenarios/:id/analysis",
  wrap((req) => engine.analysis(String(req.params.id))),
);
app.post(
  "/api/scenarios/:id/close",
  wrap((req) => engine.closePosition(String(req.params.id))),
);
app.post(
  "/api/scenarios/:id/cancel",
  wrap((req) => engine.cancelOrder(String(req.params.id))),
);

app.post(
  "/api/backtest",
  wrap((req) => {
    const b = req.body ?? {};
    if (!isStrategy(b.strategyId)) throw new Error("Unknown strategy");
    if (!isSymbol(b.symbol) || !isTf(b.timeframe))
      throw new Error("Bad symbol or timeframe");
    return engine.backtest({
      strategyId: b.strategyId,
      symbol: b.symbol,
      timeframe: b.timeframe,
      params: b.params,
      candles: Number(b.candles ?? 3000),
      capital: Number(b.capital ?? 100),
    });
  }),
);

app.get("/api/trades", (_req, res) =>
  res.json(engine.state.trades.filter((t) => t.source === "live")),
);
app.patch(
  "/api/trades/:id",
  wrap((req) => engine.annotateTrade(String(req.params.id), req.body ?? {})),
);

app.post(
  "/api/engine",
  wrap((req) => engine.setEngine(!!req.body?.running)),
);
app.patch(
  "/api/account",
  wrap((req) => engine.updateAccount(req.body ?? {})),
);
app.post(
  "/api/account/reset",
  wrap((req) => engine.reset(Number(req.body?.strategyCapital ?? 100))),
);

// production: serve the built terminal
const dist = path.resolve(process.cwd(), "dist");
if (fs.existsSync(dist)) {
  app.use(
    express.static(dist, {
      setHeaders(res, file) {
        const name = path.basename(file);
        // the service worker, shell and manifest must revalidate so updates roll out; hashed assets never change
        if (
          name === "sw.js" ||
          name === "index.html" ||
          name.endsWith(".webmanifest")
        )
          res.setHeader("Cache-Control", "no-cache");
        else if (file.includes(`${path.sep}assets${path.sep}`))
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        if (name.endsWith(".webmanifest"))
          res.setHeader("Content-Type", "application/manifest+json");
      },
    }),
  );
  app.get(/^(?!\/api).*/, (_req, res) =>
    res.sendFile(path.join(dist, "index.html")),
  );
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err.message });
});

/* ---------------- realtime ---------------- */

const server = http.createServer(app);
// compressed: snapshots are repetitive JSON and shrink about 10×
const wss = new WebSocketServer({
  server,
  path: "/ws",
  perMessageDeflate: { threshold: 1024 },
});
const subs = new Map<WebSocket, { symbol: string; tf: Timeframe } | null>();

const send = (ws: WebSocket, msg: ServerMessage) =>
  ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
const broadcast = (msg: ServerMessage) => {
  const raw = JSON.stringify(msg);
  for (const ws of subs.keys()) if (ws.readyState === ws.OPEN) ws.send(raw);
};

wss.on("connection", (ws, req) => {
  const key = new URL(req.url ?? "/", "http://localhost").searchParams.get(
    "key",
  );
  if (!authorized(key)) {
    ws.close(4401, "locked");
    return;
  }
  subs.set(ws, null);
  send(ws, { type: "snapshot", data: engine.snapshot() });
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as ClientMessage;
      if (
        msg.type === "subscribe" &&
        isSymbol(msg.symbol) &&
        isTf(msg.timeframe)
      ) {
        const prev = subs.get(ws);
        if (prev) engine.feed.release(prev.symbol, prev.tf);
        subs.set(ws, { symbol: msg.symbol, tf: msg.timeframe });
        engine.feed.acquire(msg.symbol, msg.timeframe);
      }
    } catch {
      /* ignore */
    }
  });
  ws.on("close", () => {
    const prev = subs.get(ws);
    if (prev) engine.feed.release(prev.symbol, prev.tf);
    subs.delete(ws);
  });
});

// 7 significant digits is plenty for prices and P&L, and roughly halves the payload
const compact = (_k: string, v: unknown) =>
  typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(7)) : v;
engine.on("snapshot", (data) => {
  const raw = JSON.stringify(
    { type: "snapshot", data } satisfies ServerMessage,
    compact,
  );
  for (const ws of subs.keys()) if (ws.readyState === ws.OPEN) ws.send(raw);
});
engine.on("tick", (data) => broadcast({ type: "tick", data }));
engine.on("log", (data) => broadcast({ type: "log", data }));
engine.on("candle", (u: KlineUpdate) => {
  const raw = JSON.stringify({
    type: "candle",
    data: {
      symbol: u.symbol,
      timeframe: u.tf,
      candle: u.candle,
      closed: u.closed,
    },
  } satisfies ServerMessage);
  for (const [ws, s] of subs)
    if (
      s &&
      s.symbol === u.symbol &&
      s.tf === u.tf &&
      ws.readyState === ws.OPEN
    )
      ws.send(raw);
});

server.listen(PORT, () => {
  console.log(
    `\n  Sustain engine  ·  http://localhost:${PORT}  ·  ${STRATEGIES.length} strategies · ${STRATEGIES.reduce((n, m) => n + (m.timeframes ?? GRID_TIMEFRAMES).length * SYMBOLS.length, 0)} markets · $${engine.state.account.strategyCapital} per strategy`,
  );
  console.log(`  storage         ${storageName}`);
  console.log(`  password        ${PASSWORD ? "on" : "off"}`);
  if (storageIsEphemeral)
    console.warn(
      "  ! This host wipes local files on restart. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to keep your demo account.",
    );
  startKeepAlive();
  console.log("");
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  await flush();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
