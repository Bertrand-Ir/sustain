import type { BacktestCell, MetricsLite, StrategyMeta, StrategyView, Timeframe } from '../../shared/types';
import { EDGE_RULES, qualifies } from '../../shared/edge';
import { useStore } from './store';

/** Strategy colours, in registration order (validated for colour-blind separation in both themes). */
const PALETTE = ['--s-1', '--s-2', '--s-3', '--s-4', '--s-5', '--s-6'];

export interface StrategyStyle {
  name: string;
  short: string;
  color: string;
  meta?: StrategyMeta;
}

export function styleOf(metas: StrategyMeta[] | undefined, id: string): StrategyStyle {
  const i = metas?.findIndex((m) => m.id === id) ?? -1;
  const meta = i >= 0 ? metas![i] : undefined;
  return { name: meta?.name ?? id, short: meta?.short ?? id.slice(0, 2).toUpperCase(), color: `var(${PALETTE[Math.max(0, i) % PALETTE.length]})`, meta };
}

export const useStrategyStyle = (id: string) =>
  styleOf(
    useStore((s) => s.meta?.strategies),
    id,
  );

/** The timeframes a strategy runs on (its own markets), in the app's order. */
export const tfsOf = (s: Pick<StrategyView, 'scenarios'>, all: Timeframe[]) => all.filter((tf) => s.scenarios.some((x) => x.timeframe === tf));

/** Every timeframe some strategy runs on (the Charts page). */
export const tfsOfAll = (ss: Pick<StrategyView, 'scenarios'>[], all: Timeframe[]) => all.filter((tf) => ss.some((s) => s.scenarios.some((x) => x.timeframe === tf)));

export const useStrategy = (id: string | null): StrategyView | undefined => useStore((s) => s.snap?.strategies.find((x) => x.id === id));

/** Resolve a CSS custom property to a concrete colour (canvas charts need real values). */
export const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/* ---------------- plain-language judgements ---------------- */

export const EDGE_MIN_TRADES = EDGE_RULES.minTrades;

export type Judgement = { key: 'none' | 'few' | 'edge' | 'inconsistent' | 'marginal' | 'negative'; label: string; tone: '' | 'info' | 'up' | 'warn' | 'down' };

/** What a backtest (or a live record) says about one market, in words anyone can read. Same rules the engine trades by. */
export function judge(m: (Pick<MetricsLite, 'trades' | 'expectancyR' | 'profitFactor'> & Partial<Pick<BacktestCell, 'test' | 'train'>>) | null | undefined): Judgement {
  if (!m) return { key: 'none', label: 'Not tested yet', tone: '' };
  // a backtest is judged on the unseen part, exactly as the engine decides what trades
  if (m.test) {
    if (qualifies(m)) return { key: 'edge', label: 'Edge', tone: 'up' };
    if (m.test.trades < EDGE_RULES.minTestTrades) return { key: 'few', label: `Only ${m.test.trades} unseen trade${m.test.trades === 1 ? '' : 's'}`, tone: 'info' };
    if (m.test.expectancyR > 0) return { key: m.expectancyR > 0 ? 'marginal' : 'inconsistent', label: 'Not proven', tone: 'warn' };
    return { key: 'negative', label: m.expectancyR > 0 ? 'Fails unseen data' : 'Loses money', tone: 'down' };
  }
  // a live record: same bar, on the trades it has
  if (m.trades < EDGE_RULES.minTestTrades) return { key: 'few', label: m.trades ? `Only ${m.trades} trade${m.trades > 1 ? 's' : ''}` : 'No trades', tone: 'info' };
  if (m.expectancyR > EDGE_RULES.minTestExpectancyR && m.profitFactor >= EDGE_RULES.minTestProfitFactor) return { key: 'edge', label: 'Edge', tone: 'up' };
  if (m.expectancyR > 0) return { key: 'marginal', label: 'Marginal', tone: 'warn' };
  return { key: 'negative', label: 'Loses money', tone: 'down' };
}

export const hasEdge = (c: BacktestCell | null) => qualifies(c);
