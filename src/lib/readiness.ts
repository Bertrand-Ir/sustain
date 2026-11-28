import type { BotView } from '../../shared/types';

export interface Criterion {
  key: string;
  label: string;
  target: string;
  value: string;
  pass: boolean;
  progress: number; // 0..1
}

export type Verdict = { key: 'collecting' | 'no-edge' | 'forming' | 'ready'; label: string; tone: 'info' | 'down' | 'warn' | 'up' };

export const SAMPLE_TARGET = 100;

/**
 * "Is this an edge?" — the rules from the playbook turned into measurable gates.
 * 100 logged trades, positive expectancy, profit factor, contained drawdown,
 * the backtest agreeing with live, and at least 30 days on demo.
 */
export function readiness(bot: BotView, accountCreatedAt: number): { criteria: Criterion[]; passed: number; verdict: Verdict } {
  const m = bot.state.metrics;
  const bt = bot.backtest?.metrics;
  const days = (Date.now() - Math.min(bot.config.createdAt, Date.now())) / 86_400_000;
  void accountCreatedAt;
  const criteria: Criterion[] = [
    { key: 'sample', label: 'Sample size', target: `${SAMPLE_TARGET} trades`, value: `${m.trades}`, pass: m.trades >= SAMPLE_TARGET, progress: Math.min(1, m.trades / SAMPLE_TARGET) },
    { key: 'exp', label: 'Expectancy', target: '> +0.10R', value: `${m.expectancyR >= 0 ? '+' : ''}${m.expectancyR.toFixed(2)}R`, pass: m.trades > 0 && m.expectancyR > 0.1, progress: m.trades ? Math.max(0, Math.min(1, (m.expectancyR + 0.5) / 0.6)) : 0 },
    { key: 'pf', label: 'Profit factor', target: '≥ 1.30', value: m.trades ? (m.profitFactor >= 99 ? '∞' : m.profitFactor.toFixed(2)) : '—', pass: m.trades > 0 && m.profitFactor >= 1.3, progress: Math.min(1, m.profitFactor / 1.3) },
    { key: 'dd', label: 'Max drawdown', target: '≤ 15%', value: `${m.maxDrawdownPct.toFixed(1)}%`, pass: m.trades > 0 && m.maxDrawdownPct <= 15, progress: m.trades ? Math.max(0, 1 - Math.max(0, m.maxDrawdownPct - 15) / 15) : 0 },
    { key: 'bt', label: 'Backtest agrees', target: 'Positive expectancy', value: bt ? `${bt.expectancyR >= 0 ? '+' : ''}${bt.expectancyR.toFixed(2)}R` : '—', pass: !!bt && bt.trades >= 10 && bt.expectancyR > 0, progress: bt ? Math.max(0, Math.min(1, (bt.expectancyR + 0.5) / 0.5)) : 0 },
    { key: 'days', label: 'Time on demo', target: '30 days', value: `${Math.floor(days)}d`, pass: days >= 30, progress: Math.min(1, days / 30) },
  ];
  const passed = criteria.filter((c) => c.pass).length;
  let verdict: Verdict;
  if (passed === criteria.length) verdict = { key: 'ready', label: 'Ready for small live', tone: 'up' };
  else if (m.trades < 20) verdict = { key: 'collecting', label: `Collecting data · ${m.trades}/${SAMPLE_TARGET}`, tone: 'info' };
  else if (m.expectancyR <= 0) verdict = { key: 'no-edge', label: 'No edge yet', tone: 'down' };
  else verdict = { key: 'forming', label: 'Edge forming', tone: 'warn' };
  return { criteria, passed, verdict };
}

/** 90-day progression from the playbook. */
export function journey(createdAt: number) {
  const day = Math.max(1, Math.floor((Date.now() - createdAt) / 86_400_000) + 1);
  const phases = [
    { key: 'demo', label: 'Demo', range: 'Days 1–30', from: 1, to: 30, goal: 'Prove the edge on paper. Log every trade.' },
    { key: 'small', label: 'Small live', range: 'Days 30–60', from: 31, to: 60, goal: 'Same rules, tiny real size. Execution over profit.' },
    { key: 'scale', label: 'Scale slowly', range: 'Days 60–90', from: 61, to: 90, goal: 'Increase size only while metrics hold.' },
  ];
  const current = phases.findIndex((p) => day >= p.from && day <= p.to);
  return { day, phases, current: current === -1 ? 2 : current };
}
