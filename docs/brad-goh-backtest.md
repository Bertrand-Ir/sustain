# Brad Goh's setups: backtest on every condition

Generated 2026-12-01 by `scripts/bradgoh.ts`. 3,000 backtests, 126,642 trades.

All results are in R (1R = the amount risked on a trade), after fees and slippage. "t" is how sure the average is: about 2 or more means it is unlikely to be luck. "Older 70%" and "Newest 30%" split each market's history in time.

History per market: 5m 174 days, 15m 365 days, 1h 1083 days, 4h 2167 days, 1d 3000 days (or since the coin was listed).

## 1. Brad's default settings

These are the settings Sustain trades live (Bitcoin rule and cost rule on). Live trading runs on **BTC and ETH, 15m to 1d**, as Brad says to start.

### Brad Goh · Trend Pullback

Settings: 3R · full pivot.

| Markets | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **BTC + ETH, 15m–1d (live)** | 150 | 32% | +0.22R | 1.30 | 1.4 | 20.2R | +0.35R | −0.11R (42) |
| BTC + ETH 5m | 5 | 20% | −0.32R | 0.65 | -0.4 | 2.3R | −0.32R | — |
| BTC + ETH 15m | 25 | 32% | +0.19R | 1.25 | 0.5 | 4.4R | +0.36R | −1.11R (3) |
| BTC + ETH 1h | 63 | 30% | +0.13R | 1.17 | 0.6 | 15.3R | +0.23R | −0.15R (17) |
| BTC + ETH 4h | 51 | 33% | +0.29R | 1.41 | 1.1 | 8.9R | +0.45R | −0.05R (16) |
| BTC + ETH 1d | 11 | 36% | +0.43R | 1.67 | 0.7 | 5.1R | +0.58R | +0.31R (6) |
| All 8 coins 5m | 36 | 14% | −0.55R | 0.43 | -2.3 | 22.0R | −0.31R | −0.86R (16) |
| All 8 coins 15m | 139 | 27% | −0.03R | 0.96 | -0.2 | 28.2R | −0.03R | −0.02R (26) |
| All 8 coins 1h | 301 | 24% | −0.11R | 0.87 | -1.1 | 40.7R | +0.02R | −0.41R (89) |
| All 8 coins 4h | 177 | 32% | +0.26R | 1.36 | 1.8 | 19.1R | +0.37R | −0.00R (54) |
| All 8 coins 1d | 50 | 28% | +0.11R | 1.15 | 0.4 | 8.1R | +0.02R | +0.32R (15) |
| **All 8 coins, all timeframes** | 703 | 26% | −0.01R | 0.99 | -0.1 | 62.7R | +0.08R | −0.23R (200) |

### Brad Goh · Breakout & Retest

Settings: 2R · entry 50% · stop past imbalance.

| Markets | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **BTC + ETH, 15m–1d (live)** | 98 | 26% | −0.31R | 0.62 | -2.3 | 42.0R | −0.33R | −0.23R (25) |
| BTC + ETH 5m | 0 | 0% | +0.00R | 0.00 | 0.0 | 0.0R | — | — |
| BTC + ETH 15m | 1 | 0% | −1.10R | 0.00 | 0.0 | 1.1R | −1.10R | — |
| BTC + ETH 1h | 26 | 31% | −0.17R | 0.78 | -0.6 | 6.9R | −0.04R | −0.59R (6) |
| BTC + ETH 4h | 55 | 24% | −0.36R | 0.56 | -2.1 | 27.1R | −0.56R | +0.22R (14) |
| BTC + ETH 1d | 16 | 25% | −0.28R | 0.64 | -0.8 | 10.5R | +0.07R | −1.05R (5) |
| All 8 coins 5m | 0 | 0% | +0.00R | 0.00 | 0.0 | 0.0R | — | — |
| All 8 coins 15m | 19 | 26% | −0.31R | 0.63 | -1.0 | 6.7R | −0.21R | −1.14R (2) |
| All 8 coins 1h | 148 | 34% | −0.07R | 0.91 | -0.6 | 26.9R | −0.00R | −0.29R (34) |
| All 8 coins 4h | 187 | 26% | −0.28R | 0.65 | -2.8 | 63.0R | −0.22R | −0.43R (51) |
| All 8 coins 1d | 45 | 38% | +0.10R | 1.15 | 0.5 | 15.2R | +0.30R | −0.71R (9) |
| **All 8 coins, all timeframes** | 399 | 30% | −0.16R | 0.79 | -2.3 | 95.1R | −0.08R | −0.42R (96) |

### Brad Goh · Liquidity Sweep Reversal

Settings: 3R · entry after shift · equal or swing lows · zone tap required.

| Markets | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **BTC + ETH, 15m–1d (live)** | 198 | 29% | +0.11R | 1.15 | 0.9 | 18.2R | +0.07R | +0.21R (53) |
| BTC + ETH 5m | 23 | 26% | −0.04R | 0.95 | -0.1 | 12.2R | +0.06R | −1.08R (2) |
| BTC + ETH 15m | 69 | 23% | −0.16R | 0.81 | -0.8 | 16.0R | −0.03R | −0.59R (16) |
| BTC + ETH 1h | 81 | 36% | +0.37R | 1.55 | 1.7 | 10.9R | +0.35R | +0.43R (24) |
| BTC + ETH 4h | 42 | 26% | +0.02R | 1.02 | 0.1 | 15.6R | −0.25R | +0.77R (11) |
| BTC + ETH 1d | 6 | 33% | +0.32R | 1.48 | 0.4 | 2.0R | −0.01R | +0.99R (2) |
| All 8 coins 5m | 142 | 20% | −0.27R | 0.69 | -2.0 | 55.0R | −0.26R | −0.31R (46) |
| All 8 coins 15m | 272 | 24% | −0.12R | 0.86 | -1.1 | 41.1R | −0.07R | −0.23R (80) |
| All 8 coins 1h | 285 | 31% | +0.19R | 1.26 | 1.7 | 25.5R | +0.28R | −0.03R (82) |
| All 8 coins 4h | 130 | 32% | +0.24R | 1.34 | 1.5 | 19.5R | +0.10R | +0.59R (37) |
| All 8 coins 1d | 22 | 27% | +0.08R | 1.11 | 0.2 | 7.0R | +0.06R | +0.14R (7) |
| **All 8 coins, all timeframes** | 851 | 27% | +0.02R | 1.02 | 0.3 | 96.5R | +0.05R | −0.05R (252) |

## 2. Every condition

Each row pools all 8 coins and all 5 timeframes.

### Trend Pullback

| Condition | Never fight BTC | Cost rule | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3R · refined zone | on | on | 898 | 28% | +0.06R | 1.08 | 1.1 | 50.8R | +0.17R | −0.22R (249) |
| 3R · refined zone | off | on | 1085 | 28% | +0.05R | 1.06 | 0.9 | 58.9R | +0.13R | −0.19R (286) |
| 2R · refined zone | on | on | 901 | 35% | −0.00R | 0.99 | -0.1 | 50.6R | +0.09R | −0.24R (249) |
| 3R · full pivot **(default)** | on | on | 703 | 26% | −0.01R | 0.99 | -0.1 | 62.7R | +0.08R | −0.23R (200) |
| 2R · refined zone | off | on | 1090 | 35% | −0.02R | 0.98 | -0.4 | 57.4R | +0.06R | −0.23R (287) |
| 3R · full pivot **(default)** | off | on | 843 | 26% | −0.04R | 0.95 | -0.6 | 65.1R | +0.03R | −0.22R (227) |
| 2R · full pivot | on | on | 706 | 34% | −0.05R | 0.93 | -1.0 | 62.1R | +0.03R | −0.26R (200) |
| 2R · full pivot | off | on | 849 | 33% | −0.08R | 0.89 | -1.5 | 73.0R | −0.01R | −0.25R (227) |
| 3R · full pivot **(default)** | on | off | 1600 | 26% | −0.21R | 0.78 | -4.4 | 373.8R | −0.17R | −0.28R (495) |
| 3R · full pivot **(default)** | off | off | 1882 | 26% | −0.21R | 0.78 | -5.0 | 422.6R | −0.19R | −0.27R (567) |
| 2R · full pivot | on | off | 1610 | 34% | −0.22R | 0.74 | -5.8 | 376.6R | −0.19R | −0.29R (499) |
| 2R · full pivot | off | off | 1900 | 33% | −0.23R | 0.73 | -6.5 | 440.8R | −0.20R | −0.30R (571) |
| 3R · refined zone | off | off | 3277 | 26% | −0.31R | 0.71 | -8.8 | 1073.4R | −0.29R | −0.33R (1021) |
| 3R · refined zone | on | off | 2771 | 26% | −0.33R | 0.69 | -8.5 | 989.3R | −0.32R | −0.34R (871) |
| 2R · refined zone | off | off | 3311 | 34% | −0.34R | 0.64 | -11.6 | 1152.8R | −0.32R | −0.38R (1031) |
| 2R · refined zone | on | off | 2795 | 33% | −0.36R | 0.63 | -11.2 | 1049.6R | −0.36R | −0.38R (878) |

### Breakout & Retest

| Condition | Never fight BTC | Cost rule | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2R · entry edge · stop past momentum candle | off | on | 1138 | 32% | −0.11R | 0.86 | -2.5 | 146.9R | −0.08R | −0.17R (332) |
| 2R · entry edge · stop past momentum candle | on | on | 965 | 31% | −0.13R | 0.83 | -2.8 | 145.6R | −0.09R | −0.21R (288) |
| 2R · entry 50% · stop past momentum candle | off | on | 822 | 31% | −0.14R | 0.81 | -2.9 | 127.3R | −0.12R | −0.21R (233) |
| 2R · entry edge · stop past imbalance | off | on | 859 | 30% | −0.15R | 0.80 | -3.2 | 151.5R | −0.13R | −0.20R (233) |
| 2R · entry 50% · stop past momentum candle | on | on | 688 | 30% | −0.15R | 0.79 | -2.9 | 118.4R | −0.12R | −0.22R (199) |
| 3R · entry edge · stop past imbalance | off | on | 856 | 23% | −0.16R | 0.81 | -2.7 | 158.8R | −0.12R | −0.25R (233) |
| 2R · entry edge · stop past imbalance | on | on | 743 | 30% | −0.16R | 0.79 | -3.1 | 138.8R | −0.13R | −0.24R (206) |
| 2R · entry 50% · stop past imbalance **(default)** | on | on | 399 | 30% | −0.16R | 0.79 | -2.3 | 95.1R | −0.08R | −0.42R (96) |
| 3R · entry edge · stop past momentum candle | off | on | 1121 | 22% | −0.17R | 0.79 | -3.5 | 214.7R | −0.13R | −0.27R (328) |
| 3R · entry edge · stop past imbalance | on | on | 742 | 22% | −0.18R | 0.79 | -2.9 | 155.7R | −0.14R | −0.28R (206) |
| 2R · entry 50% · stop past imbalance **(default)** | off | on | 463 | 30% | −0.18R | 0.76 | -2.8 | 117.3R | −0.12R | −0.38R (112) |
| 3R · entry edge · stop past momentum candle | on | on | 953 | 21% | −0.21R | 0.75 | -3.8 | 215.2R | −0.16R | −0.31R (285) |
| 3R · entry 50% · stop past momentum candle | off | on | 818 | 21% | −0.21R | 0.75 | -3.6 | 183.5R | −0.18R | −0.29R (231) |
| 3R · entry 50% · stop past momentum candle | on | on | 685 | 21% | −0.24R | 0.72 | -3.8 | 171.6R | −0.21R | −0.30R (197) |
| 3R · entry 50% · stop past imbalance | on | on | 399 | 20% | −0.27R | 0.69 | -3.3 | 133.7R | −0.20R | −0.50R (96) |
| 2R · entry edge · stop past momentum candle | off | off | 2463 | 32% | −0.28R | 0.68 | -9.0 | 709.5R | −0.27R | −0.30R (769) |
| 3R · entry 50% · stop past imbalance | off | on | 463 | 20% | −0.28R | 0.68 | -3.7 | 153.0R | −0.22R | −0.47R (112) |
| 2R · entry edge · stop past momentum candle | on | off | 2032 | 31% | −0.30R | 0.67 | -8.8 | 621.9R | −0.28R | −0.34R (647) |
| 3R · entry edge · stop past momentum candle | off | off | 2424 | 24% | −0.31R | 0.69 | -8.4 | 763.8R | −0.29R | −0.34R (759) |
| 3R · entry edge · stop past momentum candle | on | off | 2001 | 23% | −0.33R | 0.67 | -8.3 | 676.0R | −0.32R | −0.36R (639) |
| 3R · entry 50% · stop past momentum candle | off | off | 2220 | 25% | −0.39R | 0.64 | -9.5 | 873.4R | −0.39R | −0.38R (694) |
| 2R · entry 50% · stop past momentum candle | off | off | 2236 | 32% | −0.39R | 0.60 | -11.3 | 887.1R | −0.39R | −0.39R (702) |
| 2R · entry 50% · stop past momentum candle | on | off | 1840 | 32% | −0.39R | 0.60 | -10.4 | 733.9R | −0.38R | −0.41R (593) |
| 3R · entry 50% · stop past momentum candle | on | off | 1829 | 24% | −0.40R | 0.63 | -9.1 | 745.3R | −0.39R | −0.42R (587) |
| 2R · entry edge · stop past imbalance | off | off | 2482 | 30% | −0.48R | 0.53 | -14.5 | 1217.8R | −0.46R | −0.54R (773) |
| 3R · entry edge · stop past imbalance | off | off | 2468 | 23% | −0.49R | 0.57 | -12.5 | 1215.5R | −0.46R | −0.54R (768) |
| 2R · entry edge · stop past imbalance | on | off | 2041 | 30% | −0.49R | 0.53 | -13.4 | 1017.4R | −0.45R | −0.58R (650) |
| 3R · entry edge · stop past imbalance | on | off | 2033 | 23% | −0.49R | 0.56 | -11.7 | 1021.7R | −0.46R | −0.58R (647) |
| 3R · entry 50% · stop past imbalance | on | off | 1843 | 23% | −0.78R | 0.44 | -15.8 | 1452.3R | −0.71R | −0.90R (593) |
| 2R · entry 50% · stop past imbalance **(default)** | on | off | 1845 | 29% | −0.78R | 0.39 | -17.9 | 1464.6R | −0.70R | −0.94R (594) |
| 3R · entry 50% · stop past imbalance | off | off | 2244 | 23% | −0.78R | 0.44 | -17.5 | 1784.6R | −0.75R | −0.87R (703) |
| 2R · entry 50% · stop past imbalance **(default)** | off | off | 2247 | 29% | −0.80R | 0.38 | -20.1 | 1821.6R | −0.75R | −0.89R (704) |

### Liquidity Sweep Reversal

| Condition | Never fight BTC | Cost rule | Trades | Won | Avg per trade | PF | t | Worst drop | Older 70% | Newest 30% (trades) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3R · entry after shift · equal lows only · zone tap required | on | on | 579 | 27% | +0.02R | 1.03 | 0.3 | 51.2R | −0.01R | +0.09R (163) |
| 3R · entry after shift · equal or swing lows · zone tap required **(default)** | on | on | 851 | 27% | +0.02R | 1.02 | 0.3 | 96.5R | +0.05R | −0.05R (252) |
| 3R · entry after shift · equal lows only · zone tap required | off | on | 728 | 26% | −0.01R | 0.99 | -0.1 | 49.2R | −0.04R | +0.08R (202) |
| 3R · entry after shift · equal lows only · zone tap not required | on | on | 2238 | 26% | −0.02R | 0.98 | -0.5 | 137.7R | +0.02R | −0.09R (696) |
| 3R · entry after shift · equal or swing lows · zone tap not required | on | on | 3130 | 26% | −0.02R | 0.97 | -0.8 | 151.9R | −0.01R | −0.06R (955) |
| 3R · entry after shift · equal or swing lows · zone tap required **(default)** | off | on | 1107 | 26% | −0.03R | 0.96 | -0.5 | 121.5R | +0.00R | −0.10R (332) |
| 3R · entry after shift · equal lows only · zone tap not required | off | on | 2762 | 26% | −0.03R | 0.96 | -1.0 | 149.5R | −0.02R | −0.06R (827) |
| 3R · entry after shift · equal or swing lows · zone tap not required | off | on | 3744 | 26% | −0.04R | 0.95 | -1.3 | 234.5R | −0.01R | −0.09R (1123) |
| 3R · entry after shift · equal lows only · zone tap required | on | off | 847 | 26% | −0.08R | 0.90 | -1.3 | 122.2R | −0.13R | +0.04R (233) |
| 3R · entry after shift · equal lows only · zone tap required | off | off | 1094 | 26% | −0.09R | 0.89 | -1.7 | 135.4R | −0.13R | +0.03R (306) |
| 3R · entry retest · equal or swing lows · zone tap not required | off | on | 1624 | 23% | −0.11R | 0.87 | -2.3 | 227.5R | −0.10R | −0.14R (444) |
| 3R · entry after shift · equal lows only · zone tap not required | on | off | 3409 | 25% | −0.12R | 0.86 | -4.1 | 436.2R | −0.11R | −0.14R (1062) |
| 3R · entry after shift · equal or swing lows · zone tap required **(default)** | on | off | 1318 | 25% | −0.13R | 0.85 | -2.6 | 260.0R | −0.11R | −0.17R (400) |
| 3R · entry retest · equal or swing lows · zone tap required | on | on | 325 | 23% | −0.13R | 0.85 | -1.3 | 56.3R | −0.13R | −0.11R (92) |
| 3R · entry retest · equal or swing lows · zone tap not required | on | on | 1192 | 23% | −0.14R | 0.84 | -2.6 | 186.8R | −0.13R | −0.14R (334) |
| 3R · entry after shift · equal lows only · zone tap not required | off | off | 4306 | 25% | −0.14R | 0.84 | -5.2 | 623.8R | −0.14R | −0.14R (1331) |
| 3R · entry after shift · equal or swing lows · zone tap required **(default)** | off | off | 1727 | 25% | −0.14R | 0.83 | -3.4 | 325.2R | −0.12R | −0.18R (533) |
| 3R · entry after shift · equal or swing lows · zone tap not required | on | off | 4841 | 25% | −0.14R | 0.83 | -5.8 | 777.4R | −0.13R | −0.17R (1530) |
| 3R · entry after shift · equal or swing lows · zone tap not required | off | off | 5882 | 25% | −0.15R | 0.83 | -6.6 | 957.2R | −0.14R | −0.17R (1820) |
| 3R · entry retest · equal or swing lows · zone tap required | off | on | 444 | 21% | −0.20R | 0.77 | -2.4 | 92.6R | −0.15R | −0.30R (129) |
| 3R · entry retest · equal lows only · zone tap required | on | on | 240 | 20% | −0.21R | 0.75 | -1.9 | 76.4R | −0.28R | −0.03R (71) |
| 3R · entry retest · equal lows only · zone tap required | off | on | 314 | 19% | −0.25R | 0.71 | -2.6 | 101.5R | −0.32R | −0.07R (86) |
| 3R · entry retest · equal lows only · zone tap not required | on | on | 883 | 18% | −0.26R | 0.71 | -3.9 | 230.7R | −0.21R | −0.37R (265) |
| 3R · entry retest · equal lows only · zone tap not required | off | on | 1179 | 18% | −0.26R | 0.71 | -4.5 | 306.9R | −0.26R | −0.24R (331) |
| 3R · entry retest · equal lows only · zone tap required | on | off | 465 | 23% | −0.30R | 0.70 | -3.5 | 147.9R | −0.36R | −0.13R (130) |
| 3R · entry retest · equal lows only · zone tap required | off | off | 625 | 21% | −0.36R | 0.64 | -5.0 | 229.2R | −0.42R | −0.21R (175) |
| 3R · entry retest · equal or swing lows · zone tap required | on | off | 801 | 23% | −0.40R | 0.62 | -6.1 | 321.6R | −0.39R | −0.40R (238) |
| 3R · entry retest · equal or swing lows · zone tap required | off | off | 1088 | 22% | −0.44R | 0.59 | -7.8 | 479.2R | −0.43R | −0.46R (338) |
| 3R · entry retest · equal or swing lows · zone tap not required | off | off | 5466 | 21% | −0.88R | 0.40 | -26.6 | 4808.4R | −0.86R | −0.92R (1669) |
| 3R · entry retest · equal or swing lows · zone tap not required | on | off | 4030 | 21% | −0.91R | 0.39 | -23.5 | 3662.6R | −0.89R | −0.95R (1223) |
| 3R · entry retest · equal lows only · zone tap not required | off | off | 3260 | 19% | −0.94R | 0.38 | -16.8 | 3056.6R | −0.96R | −0.87R (979) |
| 3R · entry retest · equal lows only · zone tap not required | on | off | 2375 | 19% | −0.98R | 0.36 | -14.1 | 2328.3R | −1.01R | −0.92R (739) |

## 3. The honest check: choose on old data, judge on new data

For each strategy and timeframe, the condition with the best average on the **older 70%** (at least 30 trades, all 8 coins pooled) is picked. The last column is what that pick did on the **newest 30%**, which the pick never saw. If picking worked, the last column stays positive.

| Strategy | Timeframe | Picked on old data | Old 70% | New 30% (trades) |
| --- | --- | --- | --- | --- |
| Trend Pullback | 5m | 3R · full pivot · BTC rule off · cost rule off | −0.40R | −0.50R (179) |
| Trend Pullback | 15m | 3R · refined zone · BTC rule on · cost rule on | +0.24R | +0.48R (23) |
| Trend Pullback | 1h | 3R · refined zone · BTC rule off · cost rule on | +0.11R | −0.30R (112) |
| Trend Pullback | 4h | 3R · full pivot · BTC rule on · cost rule on | +0.37R | −0.00R (54) |
| Trend Pullback | 1d | 3R · full pivot · BTC rule on · cost rule on | +0.02R | +0.32R (15) |
| Breakout & Retest | 5m | 3R · entry edge · stop past momentum candle · BTC rule on · cost rule on | −0.03R | +0.05R (14) |
| Breakout & Retest | 15m | 2R · entry 50% · stop past momentum candle · BTC rule off · cost rule on | −0.05R | −0.81R (20) |
| Breakout & Retest | 1h | 2R · entry 50% · stop past momentum candle · BTC rule on · cost rule on | +0.02R | −0.15R (97) |
| Breakout & Retest | 4h | 2R · entry edge · stop past momentum candle · BTC rule off · cost rule on | −0.09R | −0.23R (85) |
| Breakout & Retest | 1d | 2R · entry 50% · stop past imbalance · BTC rule off · cost rule off | +0.35R | −0.82R (13) |
| Liquidity Sweep Reversal | 5m | 3R · entry retest · equal or swing lows · zone tap required · BTC rule off · cost rule on | +0.86R | −0.80R (13) |
| Liquidity Sweep Reversal | 15m | 3R · entry after shift · equal lows only · zone tap not required · BTC rule on · cost rule on | +0.04R | −0.21R (183) |
| Liquidity Sweep Reversal | 1h | 3R · entry after shift · equal or swing lows · zone tap required · BTC rule on · cost rule on | +0.28R | −0.03R (82) |
| Liquidity Sweep Reversal | 4h | 3R · entry retest · equal lows only · zone tap required · BTC rule on · cost rule on | +0.26R | −0.37R (18) |
| Liquidity Sweep Reversal | 1d | 3R · entry after shift · equal or swing lows · zone tap not required · BTC rule off · cost rule on | +0.36R | −0.49R (46) |

All picks together on the newest 30%: **−0.26R per trade** over 954 trades.

## 4. What each choice does

Average R per trade with each choice, everything else pooled (all coins, timeframes and other choices).

| Strategy | Choice | Option | Trades | Avg per trade | Newest 30% |
| --- | --- | --- | --- | --- | --- |
| Trend Pullback | Never fight BTC (altcoins) | on | 10344 | −0.19R | −0.28R |
| Trend Pullback | Never fight BTC (altcoins) | off | 12597 | −0.19R | −0.28R |
| Trend Pullback | Cost rule | on | 6777 | −0.02R | −0.24R |
| Trend Pullback | Cost rule | off | 17804 | −0.27R | −0.31R |
| Trend Pullback | Timeframe | 5m | 6265 | −0.52R | −0.54R |
| Trend Pullback | Timeframe | 15m | 6053 | −0.25R | −0.25R |
| Trend Pullback | Timeframe | 1h | 7053 | −0.05R | −0.21R |
| Trend Pullback | Timeframe | 4h | 4174 | +0.10R | −0.16R |
| Trend Pullback | Timeframe | 1d | 1036 | −0.20R | +0.02R |
| Trend Pullback | Rule choice 1 | 2R | 12338 | −0.22R | −0.31R |
| Trend Pullback | Rule choice 1 | 3R | 12243 | −0.19R | −0.28R |
| Trend Pullback | Rule choice 2 | full pivot | 9487 | −0.17R | −0.28R |
| Trend Pullback | Rule choice 2 | refined zone | 15094 | −0.22R | −0.30R |
| Breakout & Retest | Never fight BTC (altcoins) | on | 18041 | −0.37R | −0.45R |
| Breakout & Retest | Never fight BTC (altcoins) | off | 22327 | −0.37R | −0.42R |
| Breakout & Retest | Cost rule | on | 11470 | −0.17R | −0.26R |
| Breakout & Retest | Cost rule | off | 31895 | −0.47R | −0.52R |
| Breakout & Retest | Timeframe | 5m | 10502 | −0.88R | −0.94R |
| Breakout & Retest | Timeframe | 15m | 10250 | −0.37R | −0.54R |
| Breakout & Retest | Timeframe | 1h | 13149 | −0.14R | −0.15R |
| Breakout & Retest | Timeframe | 4h | 7934 | −0.22R | −0.27R |
| Breakout & Retest | Timeframe | 1d | 1530 | −0.11R | −0.44R |
| Breakout & Retest | Rule choice 1 | 2R | 21756 | −0.38R | −0.45R |
| Breakout & Retest | Rule choice 1 | 3R | 21609 | −0.40R | −0.47R |
| Breakout & Retest | Rule choice 2 | entry edge | 23714 | −0.31R | −0.38R |
| Breakout & Retest | Rule choice 2 | entry 50% | 19651 | −0.48R | −0.56R |
| Breakout & Retest | Rule choice 3 | stop past imbalance | 20683 | −0.51R | −0.62R |
| Breakout & Retest | Rule choice 3 | stop past momentum candle | 22682 | −0.28R | −0.31R |
| Liquidity Sweep Reversal | Never fight BTC (altcoins) | on | 23346 | −0.28R | −0.29R |
| Liquidity Sweep Reversal | Never fight BTC (altcoins) | off | 31172 | −0.30R | −0.31R |
| Liquidity Sweep Reversal | Cost rule | on | 20122 | −0.08R | −0.11R |
| Liquidity Sweep Reversal | Cost rule | off | 38574 | −0.42R | −0.42R |
| Liquidity Sweep Reversal | Timeframe | 5m | 16004 | −0.66R | −0.64R |
| Liquidity Sweep Reversal | Timeframe | 15m | 16094 | −0.25R | −0.30R |
| Liquidity Sweep Reversal | Timeframe | 1h | 17002 | −0.13R | −0.12R |
| Liquidity Sweep Reversal | Timeframe | 4h | 8121 | −0.08R | −0.05R |
| Liquidity Sweep Reversal | Timeframe | 1d | 1475 | −0.15R | −0.60R |
| Liquidity Sweep Reversal | Rule choice 1 | 3R | 58696 | −0.30R | −0.32R |
| Liquidity Sweep Reversal | Rule choice 2 | entry after shift | 36154 | −0.09R | −0.11R |
| Liquidity Sweep Reversal | Rule choice 2 | entry retest | 22542 | −0.64R | −0.65R |
| Liquidity Sweep Reversal | Rule choice 3 | equal or swing lows | 35055 | −0.31R | −0.34R |
| Liquidity Sweep Reversal | Rule choice 3 | equal lows only | 23641 | −0.29R | −0.28R |
| Liquidity Sweep Reversal | Rule choice 4 | zone tap required | 11667 | −0.17R | −0.15R |
| Liquidity Sweep Reversal | Rule choice 4 | zone tap not required | 47029 | −0.34R | −0.36R |

## 5. Per coin (default settings, all timeframes)

| Strategy | BTC | ETH | SOL | BNB | XRP | DOGE | AVAX | LINK |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Trend Pullback | +0.50R (69) | −0.04R (86) | −0.03R (101) | −0.07R (72) | −0.16R (80) | −0.20R (102) | +0.13R (98) | −0.09R (95) |
| Breakout & Retest | −0.25R (44) | −0.35R (54) | −0.01R (48) | +0.18R (36) | −0.27R (41) | −0.06R (60) | −0.29R (61) | −0.14R (55) |
| Liquidity Sweep Reversal | +0.22R (121) | −0.06R (100) | −0.15R (124) | +0.32R (78) | −0.04R (90) | +0.09R (105) | −0.09R (107) | −0.06R (126) |
