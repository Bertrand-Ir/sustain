import type { EquityPoint, Metrics, Trade } from '../../shared/types.js';

export function computeMetrics(trades: Pick<Trade, 'pnl' | 'r' | 'fees' | 'closedAt'>[], startingCapital: number): Metrics {
  const n = trades.length;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
  const grossLoss = -losses.reduce((a, t) => a + t.pnl, 0);
  const netPnl = grossWin - grossLoss;
  const rs = trades.map((t) => t.r);
  const meanR = n ? rs.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(rs.reduce((a, r) => a + (r - meanR) ** 2, 0) / (n - 1)) : 0;

  let peak = startingCapital;
  let eq = startingCapital;
  let maxDd = 0;
  let streak = 0;
  let worstStreak = 0;
  for (const t of [...trades].sort((a, b) => a.closedAt - b.closedAt)) {
    eq += t.pnl;
    peak = Math.max(peak, eq);
    if (peak > 0) maxDd = Math.max(maxDd, (peak - eq) / peak);
    if (t.pnl <= 0) worstStreak = Math.max(worstStreak, ++streak);
    else streak = 0;
  }

  return {
    trades: n,
    wins: wins.length,
    losses: losses.length,
    winRate: n ? wins.length / n : 0,
    netPnl,
    returnPct: startingCapital > 0 ? (netPnl / startingCapital) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0,
    expectancyR: meanR,
    avgWinR: wins.length ? wins.reduce((a, t) => a + t.r, 0) / wins.length : 0,
    avgLossR: losses.length ? losses.reduce((a, t) => a + t.r, 0) / losses.length : 0,
    maxDrawdownPct: maxDd * 100,
    sharpe: sd > 0 ? meanR / sd : 0,
    bestR: n ? Math.max(...rs) : 0,
    worstR: n ? Math.min(...rs) : 0,
    longestLosingStreak: worstStreak,
    fees: trades.reduce((a, t) => a + t.fees, 0),
  };
}

export function equityCurve(trades: Pick<Trade, 'pnl' | 'closedAt'>[], startingCapital: number, startT: number): EquityPoint[] {
  const pts: EquityPoint[] = [{ t: startT, equity: startingCapital }];
  let eq = startingCapital;
  for (const t of [...trades].sort((a, b) => a.closedAt - b.closedAt)) {
    eq += t.pnl;
    pts.push({ t: t.closedAt, equity: eq });
  }
  return pts;
}

export function emptyMetrics(): Metrics {
  return computeMetrics([], 0);
}
