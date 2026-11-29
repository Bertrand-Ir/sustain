import type { ScenarioView, Timeframe } from '../../shared/types';
import { base, signedPct, signedR } from '../lib/format';
import { EDGE_RULES } from '../../shared/edge';
import { EDGE_MIN_TRADES } from '../lib/strategy';

export type GridSource = 'backtest' | 'unseen' | 'live';
export type GridMetric = 'exp' | 'ret' | 'win' | 'trades';

export const METRICS: { value: GridMetric; label: string; help: string }[] = [
  { value: 'exp', label: 'Avg per trade', help: 'Expectancy: the average result of one trade in R (1R = the amount risked). Above 0 makes money.' },
  { value: 'ret', label: 'Return', help: 'How much that market’s slice of the $100 grew or shrank.' },
  { value: 'win', label: 'Win rate', help: 'Share of trades that hit the target. With a 3R target, about 25% is break-even.' },
  { value: 'trades', label: 'Trades', help: 'How many trades the strategy took on that market.' },
];

type Stats = { trades: number; expectancyR: number; returnPct: number; winRate: number } | null;

export const statsOf = (s: ScenarioView, source: GridSource): Stats => (source === 'live' ? s.live : source === 'unseen' ? (s.backtest?.test ?? null) : s.backtest);

/** Discrete colour steps (no gradients): diverging for money metrics, sequential for counts. */
const DIVERGING: Record<'exp' | 'ret', number[]> = { exp: [-0.3, -0.1, 0.1, 0.3], ret: [-10, -2, 2, 10] };
const SEQUENTIAL: Record<'win' | 'trades', number[]> = { win: [0.2, 0.3, 0.4, 0.5], trades: [5, 15, 40, 100] };

export function cellClass(st: Stats, metric: GridMetric, minTrades: number = EDGE_MIN_TRADES): string {
  if (!st) return 'h-none';
  if (metric === 'trades') return `h-s${bin(st.trades, SEQUENTIAL.trades)}`;
  if (st.trades < minTrades) return 'h-low';
  if (metric === 'win') return `h-s${bin(st.winRate, SEQUENTIAL.win)}`;
  const v = metric === 'exp' ? st.expectancyR : st.returnPct;
  return ['h-d2', 'h-d1', 'h-0', 'h-u1', 'h-u2'][bin(v, DIVERGING[metric])];
}

const bin = (v: number, edges: number[]) => edges.filter((e) => v >= e).length;

export function cellText(st: Stats, metric: GridMetric): string {
  if (!st) return '·';
  if (metric === 'trades') return String(st.trades);
  if (!st.trades) return '—';
  if (metric === 'exp') return signedR(st.expectancyR);
  if (metric === 'ret') return signedPct(st.returnPct, 1);
  return `${Math.round(st.winRate * 100)}%`;
}

/** Coins down, timeframes across. Click a cell to select that market. */
export function MarketGrid({
  scenarios,
  symbols,
  timeframes,
  source,
  metric,
  selected,
  onSelect,
}: {
  scenarios: ScenarioView[];
  symbols: string[];
  timeframes: Timeframe[];
  source: GridSource;
  metric: GridMetric;
  selected?: string | null;
  onSelect?: (s: ScenarioView) => void;
}) {
  const at = (sym: string, tf: Timeframe) => scenarios.find((s) => s.symbol === sym && s.timeframe === tf);
  return (
    <div className="mgrid" role="grid" aria-label="Results by coin and timeframe" style={{ gridTemplateColumns: `56px repeat(${timeframes.length}, minmax(0, 1fr))` }}>
      <span className="mgrid-corner" role="columnheader" />
      {timeframes.map((tf) => (
        <span key={tf} className="mgrid-col" role="columnheader">
          {tf}
        </span>
      ))}
      {symbols.map((sym) => (
        <Row key={sym} sym={sym}>
          {timeframes.map((tf) => {
            const s = at(sym, tf);
            if (!s) return <span key={tf} className="mcell h-none" />;
            const st = statsOf(s, source);
            const open = s.position ? (s.position.side === 'long' ? '▲' : '▼') : s.pending ? '◇' : '';
            return (
              <button
                key={tf}
                role="gridcell"
                className={`mcell ${cellClass(st, metric, source === 'unseen' ? EDGE_RULES.minTestTrades : EDGE_MIN_TRADES)} ${selected === s.id ? 'on' : ''}`}
                onClick={() => onSelect?.(s)}
                aria-label={`${base(sym)} ${tf}: ${cellText(st, metric)}${st ? `, ${st.trades} trades` : ''}`}
                title={`${base(sym)} ${tf} · ${st ? `${st.trades} trades` : 'not tested yet'}${s.approved ? ' · traded live' : ''}`}
              >
                {s.approved && <span className="live-mark" aria-label="Traded live" />}
                <b className="num">{cellText(st, metric)}</b>
                {metric !== 'trades' && st && <small className="num">{st.trades}t</small>}
                {open && <i className={s.position ? (s.position.side === 'short' ? 'down' : 'up') : 'faint'}>{open}</i>}
              </button>
            );
          })}
        </Row>
      ))}
    </div>
  );
}

function Row({ sym, children }: { sym: string; children: React.ReactNode }) {
  return (
    <>
      <span className="mgrid-row" role="rowheader">
        {base(sym)}
      </span>
      {children}
    </>
  );
}

export function GridLegend({ metric, source = 'backtest' }: { metric: GridMetric; source?: GridSource }) {
  const steps =
    metric === 'exp'
      ? [
          ['h-d2', '≤ −0.3R'],
          ['h-d1', '−0.3 to −0.1R'],
          ['h-0', 'About break-even'],
          ['h-u1', '+0.1 to +0.3R'],
          ['h-u2', '≥ +0.3R'],
        ]
      : metric === 'ret'
        ? [
            ['h-d2', '≤ −10%'],
            ['h-d1', '−10 to −2%'],
            ['h-0', '−2 to +2%'],
            ['h-u1', '+2 to +10%'],
            ['h-u2', '≥ +10%'],
          ]
        : metric === 'win'
          ? [
              ['h-s0', '< 20%'],
              ['h-s1', '20–30%'],
              ['h-s2', '30–40%'],
              ['h-s3', '40–50%'],
              ['h-s4', '≥ 50%'],
            ]
          : [
              ['h-s0', '< 5'],
              ['h-s1', '5–14'],
              ['h-s2', '15–39'],
              ['h-s3', '40–99'],
              ['h-s4', '100+'],
            ];
  return (
    <div className="mlegend">
      {steps.map(([c, l]) => (
        <span key={c}>
          <i className={`mcell ${c}`} />
          {l}
        </span>
      ))}
      {metric !== 'trades' && (
        <span>
          <i className="mcell h-low" />
          Under {source === 'unseen' ? EDGE_RULES.minTestTrades : EDGE_MIN_TRADES} trades: too few to judge
        </span>
      )}
      <span>
        <i className="live-mark static" />
        Traded live (passed its backtest)
      </span>
    </div>
  );
}

/** 8×5 thumbnail of the backtest grid, for the strategy list. */
export function MiniGrid({ scenarios, symbols, timeframes }: { scenarios: ScenarioView[]; symbols: string[]; timeframes: Timeframe[] }) {
  return (
    <div className="mini-grid" style={{ gridTemplateColumns: `repeat(${timeframes.length}, 9px)` }} aria-hidden>
      {symbols.flatMap((sym) =>
        timeframes.map((tf) => {
          const s = scenarios.find((x) => x.symbol === sym && x.timeframe === tf);
          return <i key={`${sym}${tf}`} className={s ? cellClass(s.backtest, 'exp') : 'h-none'} />;
        }),
      )}
    </div>
  );
}
