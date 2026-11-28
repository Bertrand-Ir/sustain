import type { MetricsLite } from '../../shared/types';

export interface Criterion {
  key: string;
  label: string;
  help: string;
  target: string;
  value: string;
  pass: boolean;
  progress: number; // 0..1
}

export type Verdict = { key: 'collecting' | 'no-edge' | 'forming' | 'ready'; label: string; tone: 'info' | 'down' | 'warn' | 'up' };

export const SAMPLE_TARGET = 100;

/**
 * "Is this an edge?" — the playbook turned into measurable gates: 100 trades, positive
 * expectancy, profit factor, contained drawdown, the backtest agreeing, and 30 days on demo.
 */
export function readiness(live: MetricsLite, backtest: Pick<MetricsLite, 'trades' | 'expectancyR'> | null, since: number): { criteria: Criterion[]; passed: number; verdict: Verdict } {
  const m = live;
  const bt = backtest;
  const days = Math.max(0, (Date.now() - since) / 86_400_000);
  const r = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}R`;
  const criteria: Criterion[] = [
    { key: 'sample', label: 'Enough trades', help: 'A result is luck until there are enough trades behind it.', target: `${SAMPLE_TARGET}`, value: `${m.trades}`, pass: m.trades >= SAMPLE_TARGET, progress: Math.min(1, m.trades / SAMPLE_TARGET) },
    {
      key: 'exp',
      label: 'Makes money per trade',
      help: 'Average result per trade, after fees. Above +0.10R is a real edge.',
      target: '> +0.10R',
      value: m.trades ? r(m.expectancyR) : '—',
      pass: m.trades > 0 && m.expectancyR > 0.1,
      progress: m.trades ? Math.max(0, Math.min(1, (m.expectancyR + 0.5) / 0.6)) : 0,
    },
    {
      key: 'pf',
      label: 'Wins outweigh losses',
      help: 'Profit factor: money won ÷ money lost.',
      target: '≥ 1.30',
      value: m.trades ? (m.profitFactor >= 99 ? '∞' : m.profitFactor.toFixed(2)) : '—',
      pass: m.trades > 0 && m.profitFactor >= 1.3,
      progress: Math.min(1, m.profitFactor / 1.3),
    },
    {
      key: 'dd',
      label: 'Losses stay small',
      help: 'Biggest drop from a peak.',
      target: '≤ 15%',
      value: m.trades ? `${m.maxDrawdownPct.toFixed(1)}%` : '—',
      pass: m.trades > 0 && m.maxDrawdownPct <= 15,
      progress: m.trades ? Math.max(0, 1 - Math.max(0, m.maxDrawdownPct - 15) / 15) : 0,
    },
    {
      key: 'bt',
      label: 'History agrees',
      help: 'The backtest on past data also makes money.',
      target: '> 0R',
      value: bt && bt.trades ? r(bt.expectancyR) : '—',
      pass: !!bt && bt.trades >= 10 && bt.expectancyR > 0,
      progress: bt ? Math.max(0, Math.min(1, (bt.expectancyR + 0.5) / 0.5)) : 0,
    },
    { key: 'days', label: 'Time on demo', help: 'At least a month of live paper trading.', target: '30 days', value: `${Math.floor(days)}d`, pass: days >= 30, progress: Math.min(1, days / 30) },
  ];
  const passed = criteria.filter((c) => c.pass).length;
  let verdict: Verdict;
  if (passed === criteria.length) verdict = { key: 'ready', label: 'Ready for small live', tone: 'up' };
  else if (m.trades < 20) verdict = { key: 'collecting', label: `Collecting data · ${m.trades}/${SAMPLE_TARGET}`, tone: 'info' };
  else if (m.expectancyR <= 0) verdict = { key: 'no-edge', label: 'No edge yet', tone: 'down' };
  else verdict = { key: 'forming', label: 'Edge forming', tone: 'warn' };
  return { criteria, passed, verdict };
}
