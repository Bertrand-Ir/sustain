# Sustain

A strategy lab and paper-trading bot for crypto. Every strategy is backtested on all 8 coins × 5
timeframes (40 markets) and paper-trades live only on the markets where its backtest found an edge,
with its own $100 spread over them. You see exactly where each strategy works before moving to a
live account.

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
   - `SUSTAIN_PASSWORD`: the password that locks your terminal. Without it, anyone with the URL can control your strategies.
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
| `SAVE_INTERVAL_SECONDS` | `30` | Minimum gap between saves of the account state to Upstash. About 90k commands and 3 GB a month, inside the free 500k commands and 10 GB. |
| `STORAGE_PREFIX` | `sustain` | Prefix of the Upstash keys (`sustain:core`, `sustain:trades`, `sustain:backtests`). |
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
| **Strategies** | The home page. One row per strategy: its paper account, live trades, a thumbnail of its backtest on all 40 markets, where it works best, and a verdict. |
| **Strategy → Overview** | A plain-language summary, live vs backtest side by side, the go-live checklist, the paper account curve, and the markets where it works (and where to avoid it). |
| **Charts** | A full-size chart of any market with every strategy's open trades and orders drawn on it, each labelled with the strategy that made it. The list on the right marks the markets that have open trades (filled dot) or waiting orders (ring), coloured by strategy. |
| **Strategy → Markets** | A coin × timeframe grid coloured by result (backtest or live; average per trade, return, win rate or trade count). Click a square for that market's numbers. |
| **Strategy → Live** | Pick a coin and timeframe to see the chart with everything the strategy sees drawn on it, its entry checklist, open position or order, and activity. |
| **Strategy → Backtest** | Replay the strategy on any coin, timeframe and settings. If a setting does better, apply it to the strategy in one click. |
| **Strategy → Journal** | Every closed trade of that strategy with a replay chart, emotion tags, notes and a review status, plus progress toward 100 trades and 30 days. |
| **Strategy → Rules & settings** | The rules in order, the settings (risk, target, leverage, logic), pause/resume, and a reset of its paper account. |
| **Settings** | Theme, install, risk rules, daily loss limit, fees, and a reset of the whole demo account. |

Panels on the Live, Backtest and Journal tabs can be resized by dragging the gaps between them and hidden from their header; the Layout button in the top bar brings them back.

## Which markets trade live

A market (strategy × coin × timeframe) paper-trades live only when its backtest passes every check:

1. at least 15 trades,
2. more than +0.10R per trade after fees,
3. profit factor of at least 1.3,
4. profitable in both the older and the newer half of the history (so one lucky stretch doesn't count).

The strategy's money is spread evenly over the markets that pass; a market with an open position keeps
its share until the trade closes. Backtests are redone every day and after any settings change, so markets
join or drop out on their own. Markets that don't pass are still analysed (their chart and checklist stay
live) but take no trades. The rules live in `shared/edge.ts`.

## Adding a strategy

1. Create `server/engine/strategies/myStrategy.ts` exporting a `StrategyMeta` (name, two-letter tag, rules, settings) and a class extending `Strategy` (see the existing three).
2. Add one line to the registry in `server/engine/strategies/index.ts`.
3. Deploy. On start it gets its own $100, its 40 backtests run in the background, and it starts paper trading on the markets that pass.

## Engine

- **Market data:** Binance public market-data endpoints (`data-api.binance.vision`, and one combined
  websocket on `data-stream.binance.vision`). No API keys, read-only.
- **The grid:** 8 coins × 5m, 15m, 1h, 4h, 1d. 1m is left out of live trading: fees swallow most edges there and it would multiply server load; it is still available on the Backtest tab.
- **Strategies** (`server/engine/strategies/`) are incremental state machines that receive one closed
  candle at a time, the same way in backtests and live, so there is no lookahead.
  - *Trend Pullback:* trend confirmed by consecutive close-based breaks of structure. A zone at the origin of the impulse, a sweep of internal liquidity, then entry when price comes back into the zone.
  - *Breakout Retest:* boxed consolidation, a momentum breakout with the EMA-200 trend filter, the fair value gap it leaves, and entry on the retest at the gap's 50% level.
  - *Liquidity Sweep Reversal:* a wick through swing or equal highs/lows that closes back inside, a market-structure shift, then entry when price returns to the sweep zone.
- **Paper broker** (`server/engine/broker.ts`): an isolated sub-account per strategy per market, one position at a time,
  limit entries, and a stop and target on every trade. Maker fees apply to entries and targets; taker fees plus slippage apply to stops. If a bar hits both the stop and the target, it counts as a loss.
- **Automatic backtests:** every market of every strategy is backtested in the background (≈ 35 days of 5m, 83 days of 15m, 250 days of 1h, 500 days of 4h, 4 years of 1d), refreshed daily and after any settings or fee change.
- **Risk rules:** risk per trade is clamped to 0.5–2% and leverage to 1–3×. A daily loss limit pauses a market until 00:00 UTC.
- **State** is saved in three parts (account state, trades, backtests) to `data/` locally or to Upstash. After a restart, every market replays any candles it missed through the broker before going live again.

## Going live

This build trades on paper only. The broker interface (`place`, `cancel`, `process`, `close`) is
where a real exchange adapter would plug in. Only do that once a strategy passes its go-live checks on the markets you want to trade.
