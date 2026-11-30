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
| `TUNE_VARIANTS` | `32` | Setting combinations tried per strategy per market. More is more thorough and slower. |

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
| **Charts** (home) | A full-size chart with every strategy's open trades and orders drawn on it, each labelled with the strategy that made it. Pick the timeframe at the top and the coin on the right; coins with trades list them with their timeframe, and picking one jumps to that timeframe. |
| **Strategy → Markets** | A coin × timeframe grid coloured by result (backtest or live; average per trade, return, win rate or trade count). Click a square for that market's numbers. |
| **Strategy → Live** | Pick a coin and timeframe to see the chart with everything the strategy sees drawn on it, its entry checklist, open position or order, and activity. |
| **Strategy → Backtest** | Replay the strategy on any coin, timeframe and settings. If a setting does better, apply it to the strategy in one click. |
| **Strategy → Journal** | Every closed trade of that strategy with a replay chart, emotion tags, notes and a review status, plus progress toward 100 trades and 30 days. |
| **Strategy → Rules & settings** | The rules in order, the settings (risk, target, leverage, logic), pause/resume, and a reset of its paper account. |
| **Settings** | Theme, install, risk rules, daily loss limit, fees, and a reset of the whole demo account. |

Panels on the Live, Backtest and Journal tabs can be resized by dragging the gaps between them and hidden from their header; the Layout button in the top bar brings them back.

## Settings search and which markets trade live

Every strategy × coin × timeframe (120 markets) gets its own settings search, on long histories from
Binance's bulk files: about 4 months of 5m, 1 year of 15m, 3 years of 1h, 5 years of 4h, 8 years of 1d.

1. The history is split: the older 70% to search on, the newest 30% kept unseen.
2. The strategy's own settings plus up to 15 other combinations of its logic settings and target
   (`TUNE_VARIANTS`, default 16) are replayed on the older part. The best (average R × √trades, at
   least 25 trades) is kept. Risk per trade and leverage are never searched: they don't change R.
3. The winner is replayed over the whole history and its result on the unseen 30% is recorded.

A market trades live, with its tuned settings, only when **the unseen data** shows the edge: at least
20 trades there, more than +0.10R per trade after costs, profit factor of at least 1.2, and the older
part agrees (more than +0.10R). Whole-history numbers are flattered by the choosing, so they are shown
but never decide. The rules live in `shared/edge.ts`.

**Costs rule:** a setup is skipped, live and in backtests, when its stop is so tight that fees and
slippage (about 0.09% of the price per round trip) would take more than 15% of the amount risked.
Without it, 5m/15m setups with 0.1–0.3% stops paid 0.2–0.6R per trade in costs, which is what turned
"no edge" into steady losses in the first live trades.

The strategy's money is spread evenly over the markets that pass. The chosen settings are re-checked on
fresh data daily and the full search is redone weekly (and after any settings or fee change), so markets
join or drop out on their own. The rest are still analysed but take no trades.

The Markets tab has an **Unseen data** view showing only the stretch the search never saw.

## Strategy research

- `scripts/research.ts`: compares variants pooled over all 8 coins, with the newest 25% held out.
- `scripts/walkforward.ts`: tests a **selection rule** ("pick what worked over the last N months") by
  trading its picks on the following month, month after month, then stitching those months together.

Decision of Dec 2026 (all results after fees and slippage, in R per trade):

| Selection rule, judged on months it hadn't seen | Avg R | Note |
|---|---|---|
| Pick the best strategy/coin/timeframe from the last 6–12 months | −0.01 to +0.02 | Picking past winners doesn't work |
| Best 3-strategy mix, re-picked monthly | +0.10 (t≈1.8) | Carried by Trend Breakout |
| **Trend Breakout, 4h, all 8 coins, fixed settings** | **+0.23 (t≈2.5)** | Positive every year 2021–2026, 718 trades |

Every nearby setting (channel 60–150 bars, trail 4–8 ATR, initial stop 1.5–3 ATR) is also positive.
So Sustain now runs **Trend Breakout on 4h only**. Trend Pullback, Breakout Retest and Liquidity Sweep
Reversal are retired (their code stays, listed as `RETIRED` in `server/engine/strategies/index.ts`).

What to expect: about 1 win in 4. A few big trends (+10R to +18R) pay for many small losses, and
the worst stretch in the test was −46.6R across all coins (about −6% of the strategy's money at 1%
risk per trade). Leverage doesn't change results in R. Risk per trade (0.5–2%) scales gains and drawdowns alike.

## Adding a strategy

1. Create `server/engine/strategies/myStrategy.ts` exporting a `StrategyMeta` (name, two-letter tag, rules, settings) and a class extending `Strategy` (see the existing three).
2. Add one line to the registry in `server/engine/strategies/index.ts`.
3. Deploy. On start it gets its own $100, its settings are searched on all 40 markets in the background, and it starts paper trading on the markets that pass.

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
- **Binance limits:** markets subscribe to live candles (one websocket) the moment they start, so prices, fills, stops and targets never depend on the API. History comes mostly from Binance's public bulk files on `data.binance.vision`, which don't count against the API limit. The files are kept on disk once downloaded. The API only fills the newest day or two, about one request per market; a full start needs roughly 50 API requests instead of 270. API requests are paced (2 at a time, 250 ms apart). Markets that trade go first and backtests use spare budget. On a 429 or 418 every API request pauses until Binance's stated time. Meanwhile charts and backtests use the bulk files, and markets still loading keep the live candles that arrive, then catch up when the API is back.
- **State** is saved in three parts (account state, trades, backtests) to `data/` locally or to Upstash. After a restart, every market replays any candles it missed through the broker before going live again.

## Going live

This build trades on paper only. The broker interface (`place`, `cancel`, `process`, `close`) is
where a real exchange adapter would plug in. Only do that once a strategy passes its go-live checks on the markets you want to trade.
