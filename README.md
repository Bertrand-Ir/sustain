# Sustain

A strategy arena and paper-trading bot for crypto. Run several strategies side by side on a demo
account, compare live results with backtests, and only move to a live account once a strategy has
shown an edge.

## Run it

```bash
npm install
npm run dev        # engine on :8787, terminal UI on http://localhost:5173
```

Production: `npm run build && npm start`, then open http://localhost:8787.

CLI backtest of all strategies: `npm run backtest -- BTCUSDT 1h 3000`

## Deploy to Render (free)

Render's free web service is used because Railway no longer has an always-free tier. Render gives
750 free instance hours a month, enough for one service running around the clock (a 31-day month
is 744 hours). Two limits matter:

- **Sleep:** a free service sleeps after 15 minutes without inbound traffic. Sustain pings its own
  public URL every ~10 minutes (`server/keepalive.ts`), so it stays awake. A GitHub Actions
  workflow (`.github/workflows/keepalive.yml`) is the backup and wakes it if it ever falls asleep.
- **Disk:** the free filesystem is wiped on every restart and deploy. Connect a free Upstash
  Redis database so the demo account, trades and journal survive.

### Steps

1. **Push to GitHub.** Create an empty repo, then:
   ```bash
   git init && git add . && git commit -m "Sustain" && git branch -M main
   git remote add origin https://github.com/<you>/sustain.git && git push -u origin main
   ```
2. **Create the database.** Go to [console.upstash.com](https://console.upstash.com), choose Redis, and create a database (free plan, region Frankfurt). Open its **REST API** section and copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
3. **Create the service.** In [dashboard.render.com](https://dashboard.render.com), choose **New → Blueprint** and pick the repo. Render reads `render.yaml`. When asked, fill in:
   - `SUSTAIN_PASSWORD`: the password that locks your terminal. Without it, anyone with the URL can control your bots.
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from step 2.
4. **Wait for the deploy.** Then open `https://<service>.onrender.com` and unlock it with your password.
5. **Turn on the backup pinger.** In the GitHub repo, go to **Settings → Secrets and variables → Actions → Variables** and add `SUSTAIN_URL` = `https://<service>.onrender.com`.

The blueprint uses the **Frankfurt** region on purpose: Binance does not serve market data to
US-based IPs. Keep it outside the US.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `SUSTAIN_PASSWORD` | none (open) | Locks the UI and API. `/api/health` stays public for pings. |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | none (file storage) | Persistent storage on hosts without a disk. |
| `SAVE_INTERVAL_SECONDS` | `20` | Minimum gap between Upstash writes. Keeps usage around 130k commands a month, within the 500k free limit. |
| `KEEPALIVE_URL` | `RENDER_EXTERNAL_URL` | Public URL to ping. Set it on hosts other than Render. |
| `KEEPALIVE_MINUTES` | `10` | Ping interval (1–14). |
| `KEEPALIVE` | on | Set to `off` to disable. |

## Install on your phone (PWA)

Sustain is a Progressive Web App: it can be installed, has its own icon, opens full-screen, and
updates itself.

- **Android / Chrome / Edge:** open the site and choose **Settings → Install Sustain**, or **Install app** in the browser menu.
- **iPhone / iPad:** open the site in Safari, tap **Share**, then **Add to Home Screen**.

The service worker caches only the app shell. Market data, positions and orders always come live
from the engine and are never served stale.

## What's inside

| Screen | Purpose |
|---|---|
| **Terminal** | Live chart of the selected bot with what it sees drawn on it (structure, BOS/CHoCH, demand/supply zones, fair value gaps, liquidity pools, sweeps, entry/stop/target). The right panel shows the entry checklist, the open position or resting order, and live vs backtest stats. The bottom panel shows the bot's activity log, positions and orders, and history. |
| **Strategy Arena** | How capital is split across bots, a return race (live or backtest), and a leaderboard. Also go-live gates for each bot. |
| **Backtest Lab** | Replays any strategy, market, timeframe and parameter set through the same engine code the live bots run. You can deploy the result as a bot. |
| **Journal** | The 90-day path (Demo, then Small live, then Scale). A count toward 100 logged trades, a replay chart of each trade, emotion tags, notes, and a review status. |
| **Settings** | Theme, risk rules, the daily loss limit, fees, and a demo account reset. |

## Engine

- **Market data:** Binance public market-data endpoints (`data-api.binance.vision`, websocket
  `data-stream.binance.vision`). No API keys, read-only.
- **Strategies** (`server/engine/strategies/`) are incremental state machines that receive one closed
  candle at a time. They do this the same way in backtests and live, so there is no lookahead.
  - *Trend Pullback:* trend confirmed by consecutive close-based breaks of structure. A zone at the origin of the impulse, a sweep of internal liquidity, then entry when price comes back into the zone.
  - *Breakout Retest:* boxed consolidation, a momentum breakout with the EMA-200 trend filter, the fair value gap it leaves, and entry on the retest at the gap's 50% level.
  - *Liquidity Sweep Reversal:* a wick through swing or equal highs/lows that closes back inside, a market-structure shift, then entry when price returns to the sweep zone.
- **Paper broker** (`server/engine/broker.ts`): isolated sub-account per bot, one position at a time,
  limit entries, and a stop and target on every trade. Maker fees apply to entries and targets; taker fees plus slippage apply to stops. If a bar hits both the stop and the target, it counts as a loss.
- **Risk rules:** risk per trade is clamped to 0.5–2% and leverage to 1–3×. A daily loss limit halts a bot until 00:00 UTC.
- **State** is saved to `data/sustain.json`. After a restart, each bot replays any candles it missed through the broker before going live again.

## Going live

This build trades on paper only. The broker interface (`place`, `cancel`, `process`, `close`) is
where a real exchange adapter would plug in. Only do that once a bot passes its go-live gates.
