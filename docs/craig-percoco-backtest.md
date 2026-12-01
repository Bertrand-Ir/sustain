# Craig Percoco's 15m/1m scalping model: backtest on every condition

Generated 2026-12-01 by `scripts/percoco.ts`. 768 backtests, 102,987 trades, 120 days of 1-minute candles per coin.

All results are in R (1R = the amount risked on a trade), after fees (0.02% maker, 0.05% taker) and 0.02% slippage. "t" is how sure the average is: about 2 or more means it is unlikely to be luck. "Older 70%" and "Newest 30%" split each coin's history in time.

What is automated: 15m fair value gaps (unmitigated until price returns), previous day high/low, the 1m change of character after the 15m zone is reached, the 1m gap left by the shift, its Fibonacci location, entry at the gap's 50%, stop beyond the sweep or order block, break-even on the next favourable 1m break of structure, 4R or trailing exit. Not automated: Craig's hand-drawn liquidity inflection trendlines and reading volume by eye.

## 1. Craig's default settings

Settings: 15m gap · discount <50% · stop past sweep · 4R target · any hour. Live trading uses these on **BTC and ETH**, as Craig says: one model, a few pairs.

| Markets | Cost rule | Trades | Per coin per day | Won | Avg per trade | PF | t | Worst drop | Best trade | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **BTC + ETH (live)** | on | 1 | 0.0 | 0% | −0.13R | 0.00 | 0.0 | 0.1R | −0.13R | −0.13R | — |
| BTC | on | 0 | 0.0 | 0% | +0.00R | 0.00 | 0.0 | 0.0R | — | — | — |
| ETH | on | 1 | 0.0 | 0% | −0.13R | 0.00 | 0.0 | 0.1R | −0.13R | −0.13R | — |
| SOL | on | 5 | 0.0 | 0% | −0.93R | 0.00 | -4.5 | 4.6R | −0.10R | −0.80R | −1.13R (2) |
| BNB | on | 0 | 0.0 | 0% | +0.00R | 0.00 | 0.0 | 0.0R | — | — | — |
| XRP | on | 9 | 0.1 | 22% | +0.56R | 2.76 | 0.9 | 2.4R | +3.97R | +0.56R | — |
| DOGE | on | 4 | 0.0 | 0% | −0.35R | 0.00 | -1.4 | 1.4R | −0.07R | −0.09R | −1.11R (1) |
| AVAX | on | 5 | 0.0 | 20% | +0.30R | 1.63 | 0.3 | 2.4R | +3.95R | +0.67R | −1.14R (1) |
| LINK | on | 4 | 0.0 | 0% | −0.88R | 0.00 | -3.5 | 3.5R | −0.13R | −0.80R | −1.13R (1) |
| **All 8 coins** | on | 28 | 0.0 | 11% | −0.11R | 0.79 | -0.4 | 5.6R | +3.97R | +0.11R | −1.13R (5) |
| **BTC + ETH (live)** | off | 1084 | 4.5 | 12% | −1.83R | 0.18 | -17.3 | 1982.2R | +3.89R | −1.91R | −1.66R (354) |
| BTC | off | 586 | 4.9 | 13% | −2.03R | 0.17 | -15.5 | 1189.3R | +3.89R | −2.11R | −1.87R (193) |
| ETH | off | 498 | 4.2 | 12% | −1.59R | 0.20 | -9.3 | 792.9R | +3.89R | −1.68R | −1.41R (161) |
| SOL | off | 438 | 3.6 | 12% | −0.96R | 0.32 | -10.8 | 430.2R | +3.91R | −0.89R | −1.07R (161) |
| BNB | off | 561 | 4.7 | 15% | −1.40R | 0.25 | -14.6 | 788.6R | +3.93R | −1.34R | −1.52R (191) |
| XRP | off | 467 | 3.9 | 18% | −0.75R | 0.46 | -7.4 | 352.6R | +3.97R | −0.88R | −0.48R (152) |
| DOGE | off | 467 | 3.9 | 16% | −0.69R | 0.45 | -7.6 | 327.7R | +3.91R | −0.80R | −0.49R (157) |
| AVAX | off | 474 | 4.0 | 19% | −0.49R | 0.59 | -5.0 | 235.5R | +4.00R | −0.57R | −0.33R (154) |
| LINK | off | 500 | 4.2 | 15% | −0.75R | 0.43 | -8.3 | 374.1R | +3.93R | −0.80R | −0.62R (134) |
| **All 8 coins** | off | 3991 | 4.2 | 15% | −1.12R | 0.32 | -27.3 | 4469.2R | +4.00R | −1.17R | −1.02R (1303) |
| BTC + ETH, before any costs | no costs | 1086 | 4.5 | 12% | −0.16R | 0.75 | -3.3 | 197.0R | +4.00R | −0.15R | −0.18R (356) |
| All 8 coins, before any costs | no costs | 4012 | 4.2 | 15% | −0.04R | 0.94 | -1.3 | 207.9R | +6.04R | −0.04R | −0.04R (1320) |

### Why costs decide it on 1-minute

A round trip costs about 0.11% of the price when the stop is hit (limit entry at the maker fee, stop at the taker fee, slippage both ways). The median stop of Craig's default setup is shown below; when the stop is about that small, a loss costs about 2R instead of 1R. "Cost rule on" skips every setup where costs take more than 15% of the risk.

| Coin | Median stop | Setups with a stop under 0.3% |
| --- | --- | --- |
| BTC | 0.066% | 99% |
| ETH | 0.087% | 95% |
| SOL | 0.123% | 93% |
| BNB | 0.074% | 99% |
| XRP | 0.115% | 90% |
| DOGE | 0.134% | 91% |
| AVAX | 0.150% | 87% |
| LINK | 0.136% | 90% |

## 2. Every condition

Each row pools all 8 coins. Sorted by average per trade.

| Condition | Cost rule | Trades | Per coin per day | Won | Avg per trade | PF | t | Worst drop | Best trade | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15m gap · on 61.8% · stop past sweep · trail · London + NY | on | 12 | 0.0 | 33% | +1.02R | 3.01 | 1.2 | 1.4R | +8.30R | +0.68R | +2.01R (3) |
| 15m gap · on 61.8% · stop past order block · trail · London + NY | on | 10 | 0.0 | 30% | +1.00R | 3.03 | 1.0 | 1.4R | +8.30R | +0.57R | +2.01R (3) |
| 15m gap · on 61.8% · stop past sweep · 4R target · London + NY | on | 12 | 0.0 | 33% | +0.81R | 2.61 | 1.2 | 1.4R | +3.97R | +0.90R | +0.55R (3) |
| 15m gap · on 61.8% · stop past order block · 4R target · London + NY | on | 10 | 0.0 | 30% | +0.69R | 2.40 | 1.0 | 1.4R | +3.97R | +0.75R | +0.55R (3) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · London + NY | on | 15 | 0.0 | 27% | +0.56R | 2.14 | 1.0 | 2.4R | +3.97R | +0.56R | +0.55R (3) |
| 15m gap · discount <50% · stop past order block · 4R target · London + NY | on | 14 | 0.0 | 21% | +0.46R | 2.20 | 0.9 | 2.3R | +3.97R | +0.73R | −1.14R (2) |
| 15m gap · on 61.8% · stop past sweep · 4R target · any hour | on | 13 | 0.0 | 23% | +0.43R | 1.88 | 0.7 | 2.4R | +3.97R | +0.79R | −0.80R (3) |
| 15m gap · discount <50% · stop past order block · 4R target · any hour | on | 15 | 0.0 | 20% | +0.36R | 1.82 | 0.7 | 3.1R | +3.97R | +0.59R | −1.14R (2) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · London + NY | on | 9 | 0.0 | 22% | +0.34R | 1.64 | 0.5 | 2.5R | +3.97R | +0.53R | −1.13R (1) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · London + NY | on | 15 | 0.0 | 33% | +0.34R | 1.71 | 0.7 | 2.4R | +3.57R | +0.43R | −0.02R (3) |
| 15m gap · on 61.8% · stop past order block · 4R target · any hour | on | 9 | 0.0 | 22% | +0.33R | 1.60 | 0.5 | 2.3R | +3.97R | +0.75R | −1.14R (2) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · any hour | on | 19 | 0.0 | 21% | +0.31R | 1.60 | 0.7 | 3.6R | +3.97R | +0.40R | +0.07R (5) |
| 15m gap · discount <50% · stop past order block · trail · London + NY | on | 14 | 0.0 | 29% | +0.29R | 1.78 | 0.7 | 2.3R | +3.42R | +0.53R | −1.14R (2) |
| 15m gap · on 61.8% · stop past sweep · trail · any hour | on | 13 | 0.0 | 23% | +0.28R | 1.57 | 0.6 | 2.4R | +3.57R | +0.60R | −0.80R (3) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · London + NY | on | 9 | 0.0 | 22% | +0.20R | 1.38 | 0.3 | 2.5R | +3.42R | +0.37R | −1.13R (1) |
| 15m gap · discount <50% · stop past order block · trail · any hour | on | 15 | 0.0 | 27% | +0.20R | 1.46 | 0.5 | 2.6R | +3.42R | +0.40R | −1.14R (2) |
| 15m gap · on 61.8% · stop past order block · trail · any hour | on | 9 | 0.0 | 22% | +0.19R | 1.34 | 0.3 | 2.3R | +3.42R | +0.57R | −1.14R (2) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · any hour | on | 11 | 0.0 | 18% | +0.17R | 1.31 | 0.3 | 3.7R | +3.97R | +0.30R | −1.13R (1) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · any hour | on | 19 | 0.0 | 26% | +0.14R | 1.27 | 0.4 | 3.6R | +3.57R | +0.28R | −0.27R (5) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · London + NY | on | 15 | 0.0 | 13% | +0.10R | 1.23 | 0.2 | 5.2R | +3.97R | +0.21R | −0.61R (2) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · any hour | on | 22 | 0.0 | 14% | +0.08R | 1.16 | 0.2 | 8.8R | +3.97R | −0.05R | +0.50R (5) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · any hour | on | 11 | 0.0 | 18% | +0.05R | 1.10 | 0.1 | 3.7R | +3.42R | +0.17R | −1.13R (1) |
| 15m gap · discount <50% · stop past sweep · trail · London + NY | on | 24 | 0.0 | 21% | +0.04R | 1.09 | 0.1 | 4.5R | +3.57R | +0.27R | −1.13R (4) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · any hour | on | 22 | 0.0 | 18% | +0.02R | 1.04 | 0.1 | 8.8R | +4.33R | −0.21R | +0.80R (5) |
| 15m gap · discount <50% · stop past sweep · 4R target · London + NY | on | 24 | 0.0 | 13% | +0.01R | 1.03 | 0.0 | 4.5R | +3.97R | +0.24R | −1.13R (4) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · London + NY | on | 15 | 0.0 | 13% | −0.09R | 0.80 | -0.3 | 5.2R | +3.23R | −0.00R | −0.61R (2) |
| 15m gap · discount <50% · stop past sweep · trail · any hour | on | 28 | 0.0 | 18% | −0.09R | 0.83 | -0.3 | 5.6R | +3.57R | +0.14R | −1.13R (5) |
| 15m gap · discount <50% · stop past sweep · 4R target · any hour **(default)** | on | 28 | 0.0 | 11% | −0.11R | 0.79 | -0.4 | 5.6R | +3.97R | +0.11R | −1.13R (5) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · London + NY | on | 32 | 0.0 | 16% | −0.13R | 0.71 | -0.6 | 6.8R | +3.57R | −0.03R | −0.46R (7) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · any hour | on | 46 | 0.0 | 15% | −0.19R | 0.64 | -1.0 | 13.3R | +4.33R | −0.21R | −0.16R (14) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · any hour | on | 46 | 0.0 | 9% | −0.19R | 0.64 | -1.0 | 13.3R | +3.97R | −0.23R | −0.11R (14) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · London + NY | on | 32 | 0.0 | 6% | −0.20R | 0.55 | -1.0 | 7.9R | +3.97R | −0.06R | −0.69R (7) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · London + NY | off | 2318 | 2.4 | 16% | −0.99R | 0.37 | -21.0 | 2290.3R | +3.99R | −1.02R | −0.91R (723) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · London + NY | off | 3367 | 3.5 | 16% | −1.00R | 0.36 | -20.5 | 3368.6R | +3.97R | −1.04R | −0.92R (1081) |
| 15m gap · discount <50% · stop past sweep · 4R target · London + NY | off | 2299 | 2.4 | 16% | −1.04R | 0.35 | -18.2 | 2392.2R | +3.97R | −1.09R | −0.94R (759) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · London + NY | off | 2275 | 2.4 | 14% | −1.05R | 0.33 | -18.6 | 2391.8R | +33.84R | −1.10R | −0.93R (708) |
| 15m gap · on 61.8% · stop past sweep · 4R target · London + NY | off | 1548 | 1.6 | 16% | −1.06R | 0.34 | -18.0 | 1643.7R | +3.99R | −1.11R | −0.94R (497) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · any hour | off | 3881 | 4.0 | 16% | −1.07R | 0.34 | -29.3 | 4138.4R | +3.99R | −1.08R | −1.04R (1184) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · London + NY | off | 3305 | 3.4 | 14% | −1.08R | 0.33 | -19.3 | 3563.5R | +33.84R | −1.14R | −0.95R (1055) |
| 15m gap · discount <50% · stop past sweep · trail · London + NY | off | 2260 | 2.4 | 14% | −1.08R | 0.33 | -16.1 | 2446.1R | +28.02R | −1.17R | −0.90R (742) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · any hour | off | 5503 | 5.7 | 16% | −1.09R | 0.33 | -30.3 | 5986.9R | +4.00R | −1.13R | −1.00R (1728) |
| 15m gap · on 61.8% · stop past sweep · 4R target · any hour | off | 2731 | 2.8 | 16% | −1.10R | 0.33 | -25.1 | 3017.2R | +3.99R | −1.12R | −1.08R (870) |
| 15m gap · discount <50% · stop past sweep · 4R target · any hour **(default)** | off | 3991 | 4.2 | 15% | −1.12R | 0.32 | -27.3 | 4469.2R | +4.00R | −1.17R | −1.02R (1303) |
| 15m gap · on 61.8% · stop past sweep · trail · London + NY | off | 1528 | 1.6 | 13% | −1.13R | 0.31 | -16.1 | 1720.7R | +28.02R | −1.22R | −0.93R (491) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · any hour | off | 3817 | 4.0 | 13% | −1.15R | 0.30 | -27.0 | 4376.9R | +39.67R | −1.17R | −1.10R (1166) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · any hour | off | 5362 | 5.6 | 13% | −1.19R | 0.28 | -29.1 | 6373.9R | +39.67R | −1.24R | −1.07R (1670) |
| 15m gap · on 61.8% · stop past sweep · trail · any hour | off | 2697 | 2.8 | 13% | −1.20R | 0.28 | -24.1 | 3237.0R | +28.02R | −1.23R | −1.13R (861) |
| 15m gap · discount <50% · stop past sweep · trail · any hour | off | 3928 | 4.1 | 13% | −1.20R | 0.28 | -25.7 | 4730.0R | +31.59R | −1.27R | −1.06R (1275) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · London + NY | off | 2354 | 2.5 | 17% | −1.39R | 0.30 | -23.9 | 3277.1R | +3.98R | −1.43R | −1.31R (732) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · London + NY | off | 2295 | 2.4 | 13% | −1.46R | 0.29 | -20.2 | 3345.5R | +36.65R | −1.52R | −1.31R (715) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · London + NY | off | 3460 | 3.6 | 18% | −1.52R | 0.29 | -23.4 | 5247.8R | +3.97R | −1.59R | −1.37R (1107) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · any hour | off | 3956 | 4.1 | 17% | −1.52R | 0.27 | -28.0 | 6031.6R | +3.98R | −1.56R | −1.44R (1210) |
| 15m gap · on 61.8% · stop past order block · 4R target · London + NY | off | 1556 | 1.6 | 17% | −1.53R | 0.27 | -20.3 | 2377.4R | +3.98R | −1.63R | −1.31R (500) |
| 15m gap · on 61.8% · stop past order block · trail · London + NY | off | 1534 | 1.6 | 12% | −1.57R | 0.27 | -16.8 | 2403.8R | +32.48R | −1.70R | −1.29R (492) |
| 15m gap · discount <50% · stop past order block · 4R target · London + NY | off | 2320 | 2.4 | 18% | −1.62R | 0.27 | -19.9 | 3772.0R | +3.97R | −1.77R | −1.34R (768) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · any hour | off | 3866 | 4.0 | 12% | −1.63R | 0.25 | -25.9 | 6320.2R | +49.86R | −1.68R | −1.53R (1186) |
| 15m gap · on 61.8% · stop past order block · 4R target · any hour | off | 2744 | 2.9 | 17% | −1.65R | 0.25 | -22.8 | 4532.7R | +3.98R | −1.73R | −1.48R (875) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · London + NY | off | 3352 | 3.5 | 12% | −1.66R | 0.26 | -22.0 | 5579.2R | +36.65R | −1.75R | −1.48R (1074) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · any hour | off | 5687 | 5.9 | 17% | −1.69R | 0.25 | -27.2 | 9627.6R | +3.99R | −1.79R | −1.49R (1792) |
| 15m gap · discount <50% · stop past order block · trail · London + NY | off | 2271 | 2.4 | 12% | −1.72R | 0.26 | -17.8 | 3908.1R | +33.83R | −1.86R | −1.44R (749) |
| 15m gap · on 61.8% · stop past order block · trail · any hour | off | 2706 | 2.8 | 12% | −1.77R | 0.23 | -21.8 | 4777.9R | +32.48R | −1.85R | −1.59R (863) |
| 15m gap · discount <50% · stop past order block · 4R target · any hour | off | 4037 | 4.2 | 17% | −1.80R | 0.23 | -22.3 | 7259.3R | +3.99R | −1.95R | −1.48R (1327) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · any hour | off | 5489 | 5.7 | 11% | −1.87R | 0.22 | -26.5 | 10261.2R | +49.86R | −1.97R | −1.65R (1719) |
| 15m gap · discount <50% · stop past order block · trail · any hour | off | 3962 | 4.1 | 11% | −1.98R | 0.20 | -22.6 | 7838.4R | +33.83R | −2.13R | −1.66R (1298) |

### Every condition before any costs

Not tradable: shows whether the entries themselves pick direction better than chance, before fees and slippage.

| Condition | Trades | Per coin per day | Won | Avg per trade | PF | t | Worst drop | Best trade | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15m gap · on 61.8% · stop past order block · trail · London + NY | 1534 | 1.6 | 17% | +0.11R | 1.17 | 1.5 | 83.2R | +33.40R | +0.08R | +0.19R (492) |
| 15m gap · discount <50% · stop past order block · trail · London + NY | 2272 | 2.4 | 16% | +0.11R | 1.16 | 1.7 | 86.7R | +34.52R | +0.13R | +0.07R (750) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · London + NY | 2295 | 2.4 | 17% | +0.09R | 1.13 | 1.5 | 118.6R | +37.66R | +0.06R | +0.16R (715) |
| 15m gap · discount <50% · stop past sweep · trail · London + NY | 2261 | 2.4 | 18% | +0.08R | 1.12 | 1.4 | 89.7R | +28.82R | +0.06R | +0.11R (743) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · London + NY | 3361 | 3.5 | 16% | +0.06R | 1.09 | 1.2 | 211.6R | +37.66R | +0.06R | +0.07R (1078) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · London + NY | 2276 | 2.4 | 19% | +0.06R | 1.10 | 1.1 | 96.2R | +34.77R | +0.04R | +0.11R (708) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · London + NY | 3319 | 3.5 | 18% | +0.05R | 1.08 | 1.1 | 169.3R | +34.77R | +0.04R | +0.07R (1062) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · London + NY | 3469 | 3.6 | 18% | +0.05R | 1.07 | 1.4 | 95.7R | +12.60R | +0.06R | +0.02R (1112) |
| 15m gap · on 61.8% · stop past sweep · trail · London + NY | 1528 | 1.6 | 19% | +0.04R | 1.07 | 0.7 | 92.1R | +28.82R | +0.01R | +0.12R (491) |
| 15m gap · discount <50% · stop past order block · 4R target · London + NY | 2321 | 2.4 | 18% | +0.04R | 1.05 | 0.9 | 95.2R | +12.60R | +0.05R | +0.01R (769) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · London + NY | 3381 | 3.5 | 16% | +0.03R | 1.04 | 0.9 | 92.2R | +6.04R | +0.03R | +0.01R (1088) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · London + NY | 2319 | 2.4 | 16% | +0.02R | 1.04 | 0.6 | 80.6R | +4.48R | +0.01R | +0.04R (723) |
| 15m gap · on 61.8% · stop past order block · trail · any hour | 2706 | 2.8 | 16% | +0.01R | 1.02 | 0.3 | 127.9R | +33.40R | +0.03R | −0.01R (863) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · London + NY | 2354 | 2.5 | 17% | +0.01R | 1.02 | 0.4 | 99.0R | +5.06R | +0.01R | +0.03R (732) |
| 15m gap · discount <50% · stop past sweep · 4R target · London + NY | 2300 | 2.4 | 16% | +0.01R | 1.02 | 0.4 | 85.6R | +6.04R | +0.03R | −0.02R (760) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · trail · any hour | 3873 | 4.0 | 15% | +0.01R | 1.02 | 0.3 | 255.7R | +50.00R | +0.02R | −0.01R (1188) |
| 15m gap · on 61.8% · stop past sweep · 4R target · London + NY | 1548 | 1.6 | 16% | +0.00R | 1.01 | 0.1 | 94.5R | +4.48R | −0.00R | +0.02R (497) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · trail · any hour | 3843 | 4.0 | 18% | +0.00R | 1.00 | 0.0 | 205.2R | +39.92R | +0.01R | −0.02R (1176) |
| 15m gap · on 61.8% · stop past order block · 4R target · London + NY | 1556 | 1.6 | 17% | −0.00R | 1.00 | -0.1 | 102.2R | +5.06R | −0.02R | +0.03R (500) |
| 15m gap · on 61.8% · stop past sweep · trail · any hour | 2697 | 2.8 | 18% | −0.01R | 0.99 | -0.2 | 137.6R | +28.82R | −0.01R | −0.01R (861) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · trail · any hour | 5596 | 5.8 | 15% | −0.01R | 0.99 | -0.2 | 423.7R | +50.00R | −0.00R | −0.02R (1759) |
| 15m gap or PDH/PDL · discount <50% · stop past order block · 4R target · any hour | 5768 | 6.0 | 17% | −0.01R | 0.99 | -0.4 | 147.1R | +12.60R | +0.00R | −0.03R (1821) |
| 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · any hour | 3909 | 4.1 | 16% | −0.01R | 0.98 | -0.5 | 122.9R | +5.13R | −0.00R | −0.04R (1194) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · 4R target · any hour | 5622 | 5.9 | 16% | −0.02R | 0.98 | -0.6 | 199.1R | +6.04R | −0.01R | −0.03R (1770) |
| 15m gap · on 61.8% · stop past sweep · 4R target · any hour | 2731 | 2.8 | 16% | −0.02R | 0.97 | -0.5 | 125.2R | +4.48R | −0.00R | −0.05R (870) |
| 15m gap or PDH/PDL · on 61.8% · stop past order block · 4R target · any hour | 3964 | 4.1 | 17% | −0.02R | 0.97 | -0.6 | 127.7R | +6.05R | −0.01R | −0.05R (1212) |
| 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · any hour | 5506 | 5.7 | 17% | −0.02R | 0.97 | -0.6 | 381.4R | +39.92R | −0.02R | −0.01R (1717) |
| 15m gap · discount <50% · stop past sweep · trail · any hour | 3950 | 4.1 | 17% | −0.02R | 0.96 | -0.6 | 231.8R | +33.36R | −0.04R | +0.01R (1293) |
| 15m gap · on 61.8% · stop past order block · 4R target · any hour | 2744 | 2.9 | 17% | −0.03R | 0.96 | -0.8 | 138.1R | +5.06R | −0.02R | −0.05R (875) |
| 15m gap · discount <50% · stop past order block · 4R target · any hour | 4045 | 4.2 | 17% | −0.03R | 0.96 | -0.9 | 155.6R | +12.60R | −0.03R | −0.03R (1334) |
| 15m gap · discount <50% · stop past order block · trail · any hour | 3972 | 4.1 | 15% | −0.03R | 0.95 | -0.8 | 254.4R | +34.52R | −0.03R | −0.05R (1307) |
| 15m gap · discount <50% · stop past sweep · 4R target · any hour **(default)** | 4012 | 4.2 | 15% | −0.04R | 0.94 | -1.3 | 207.9R | +6.04R | −0.04R | −0.04R (1320) |

## 3. The honest check: choose on old data, judge on new data

The condition with the best average on the **older 70%** (at least 30 trades) is picked; the last column is what it did on the **newest 30%**, which the pick never saw.

| Pool | Picked on old data | Old 70% | New 30% (trades) |
| --- | --- | --- | --- |
| All 8 coins | 15m gap or PDH/PDL · discount <50% · stop past sweep · trail · any hour · cost rule on | −0.21R | −0.16R (14) |
| BTC + ETH | 15m gap or PDH/PDL · on 61.8% · stop past sweep · 4R target · London + NY · cost rule off | −1.60R | −1.46R (202) |

## 4. What each choice does

Average R per trade with each choice, everything else pooled (all coins and other choices).

| Choice | Option | Trades | Won | Avg per trade | Newest 30% |
| --- | --- | --- | --- | --- | --- |
| Cost rule | on | 588 | 19% | +0.12R | −0.28R |
| Cost rule | off | 102399 | 15% | −1.39R | −1.25R |
| 15m point of interest | 15m gap | 42362 | 14% | −1.43R | −1.25R |
| 15m point of interest | 15m gap or PDH/PDL | 60625 | 15% | −1.36R | −1.24R |
| 1m gap location | discount <50% | 60985 | 14% | −1.42R | −1.25R |
| 1m gap location | on 61.8% | 42002 | 15% | −1.33R | −1.23R |
| Stop | stop past sweep | 51188 | 15% | −1.10R | −1.01R |
| Stop | stop past order block | 51799 | 14% | −1.67R | −1.47R |
| Exit | 4R target | 52046 | 16% | −1.33R | −1.21R |
| Exit | trail | 50941 | 13% | −1.44R | −1.28R |
| Hours | any hour | 64683 | 14% | −1.44R | −1.30R |
| Hours | London + NY | 38304 | 15% | −1.30R | −1.15R |
