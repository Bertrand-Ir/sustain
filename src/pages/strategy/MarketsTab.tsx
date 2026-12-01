import { CandlestickChart, CircleCheck, CircleDashed, FlaskConical, Grid3x3, Info, List, RefreshCw } from 'lucide-react';
import { edgeChecks } from '../../../shared/edge';
import { useMemo, useState } from 'react';
import type { BacktestCell, ParamSpec, ParamValues, ScenarioView, StrategyView } from '../../../shared/types';
import { Sparkline } from '../../components/chart/EquityChart';
import { GridLegend, MarketGrid, METRICS, statsOf, type GridMetric, type GridSource } from '../../components/MarketGrid';
import { Segmented, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { ago, base, date, money, pf, signedMoney, signedPct, signedR, tone } from '../../lib/format';
import { readiness } from '../../lib/readiness';
import { act, useStore } from '../../lib/store';
import { EDGE_MIN_TRADES, judge, useStrategyStyle, tfsOf } from '../../lib/strategy';
import { useIsMobile } from '../../lib/useMedia';

export function MarketsTab({ s }: { s: StrategyView }) {
  const meta = useStore((x) => x.meta)!;
  const picked = useStore((x) => x.market[s.id]);
  const setMarket = useStore((x) => x.setMarket);
  const [source, setSource] = useState<GridSource>('backtest');
  const [metric, setMetric] = useState<GridMetric>('exp');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const bt = s.backtest;

  const best = useMemo(() => [...s.scenarios].filter((x) => x.backtest && x.backtest.trades >= EDGE_MIN_TRADES).sort((a, b) => b.backtest!.expectancyR - a.backtest!.expectancyR)[0], [s.scenarios]);
  const mobile = useIsMobile();
  const selected = s.scenarios.find((x) => picked && x.symbol === picked.symbol && x.timeframe === picked.tf) ?? best ?? s.scenarios[0];
  const select = (x: ScenarioView) => {
    setMarket(s.id, { symbol: x.symbol, tf: x.timeframe });
    // on phones the details sit below the grid
    if (mobile) setTimeout(() => document.querySelector('.mk-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const help = METRICS.find((m) => m.value === metric)!.help;

  return (
    <div className="mk">
      <section className="panel mk-main">
        <div className="panel-head mk-controls">
          <Segmented
            value={source}
            onChange={setSource}
            options={[
              { value: 'backtest', label: 'Backtest' },
              { value: 'unseen', label: 'Unseen data' },
              { value: 'live', label: 'Live (paper)' },
            ]}
          />
          <Segmented value={metric} onChange={setMetric} options={METRICS.map((m) => ({ value: m.value, label: m.label }))} />
          <div className="actions">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'grid', label: <Grid3x3 size={14} aria-label="Grid" /> },
                { value: 'list', label: <List size={14} aria-label="List" /> },
              ]}
            />
          </div>
        </div>
        <div className="mk-explain">
          <Info size={13} />
          <span>
            {source === 'backtest' ? (
              s.liveGate ? (
                <>Each square is the strategy on one coin and timeframe with Brad&apos;s default settings (nothing tuned), over its whole history. </>
              ) : (
                <>Each square is the strategy on one coin and timeframe with the best settings found for it, over its whole history. That flatters it: the settings were chosen on most of that history. </>
              )
            ) : source === 'unseen' ? (
              <>Only the newest 30% of each history, which the settings search never saw. This is the honest test: what still works here is likely to keep working. </>
            ) : (
              <>Each square is the strategy's live paper trading on one coin and timeframe. </>
            )}
            {help}
          </span>
        </div>
        <div className="panel-body mk-body">
          {view === 'grid' ? (
            <>
              <MarketGrid scenarios={s.scenarios} symbols={meta.symbols} timeframes={tfsOf(s, meta.timeframes)} source={source} metric={metric} selected={selected?.id} onSelect={select} />
              <GridLegend metric={metric} source={source} />
            </>
          ) : (
            <MarketTable scenarios={s.scenarios} source={source} metric={metric} selected={selected?.id} onSelect={select} />
          )}
        </div>
        <div className="mk-foot">
          <span className="faint num">{bt.running ? `Searching settings · ${bt.done}/${bt.total} markets done…` : bt.ranAt ? `Updated ${ago(bt.ranAt)} · re-checked daily, settings searched weekly` : 'Backtests are queued'}</span>
          <button className="btn sm ghost" disabled={bt.running} onClick={() => act(() => api.rerunBacktests(s.id), 'Backtests queued')}>
            <RefreshCw size={13} className={bt.running ? 'spin' : ''} /> Re-run all
          </button>
        </div>
      </section>

      {selected && <MarketDetail s={s} m={selected} />}
    </div>
  );
}

function MarketTable({ scenarios, source, metric, selected, onSelect }: { scenarios: ScenarioView[]; source: GridSource; metric: GridMetric; selected?: string; onSelect: (s: ScenarioView) => void }) {
  const key = (x: ScenarioView) => {
    const st = statsOf(x, source);
    if (!st) return -Infinity;
    return metric === 'exp' ? st.expectancyR : metric === 'ret' ? st.returnPct : metric === 'win' ? st.winRate : st.trades;
  };
  const rows = [...scenarios].sort((a, b) => key(b) - key(a));
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Market</th>
          <th className="r">Trades</th>
          <th className="r">Avg per trade</th>
          <th className="r">Won</th>
          <th className="r">Return</th>
          <th>Verdict</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((x) => {
          const st = statsOf(x, source);
          const j = judge(st && { trades: st.trades, expectancyR: st.expectancyR, profitFactor: source === 'live' ? x.live.profitFactor : (x.backtest?.profitFactor ?? 0) });
          return (
            <tr key={x.id} className={`clickable ${selected === x.id ? 'selected' : ''}`} onClick={() => onSelect(x)}>
              <td>
                <b>{base(x.symbol)}</b> <span className="faint">{x.timeframe}</span>
              </td>
              <td className="r">{st ? st.trades : '—'}</td>
              <td className={`r ${st?.trades ? tone(st.expectancyR) : ''}`}>{st?.trades ? signedR(st.expectancyR) : '—'}</td>
              <td className="r">{st?.trades ? `${Math.round(st.winRate * 100)}%` : '—'}</td>
              <td className={`r ${st?.trades ? tone(st.returnPct) : ''}`}>{st?.trades ? signedPct(st.returnPct, 1) : '—'}</td>
              <td>
                <span className={`pill ${j.tone}`}>{j.label}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What the settings search found on this market, in plain words. */
function Tuning({ s, b }: { s: StrategyView; b: BacktestCell }) {
  const meta = useStrategyStyle(s.id).meta;
  const fmtVal = (v: ParamValues[string] | undefined, spec?: ParamSpec) =>
    typeof v === 'boolean' ? (v ? 'on' : 'off') : spec?.type === 'select' ? (spec.options?.find((o) => o.value === v)?.label ?? String(v)) : spec?.key === 'rr' ? `${v}R` : String(v);
  const changed = (meta?.params ?? []).filter((p) => p.key !== 'riskPct' && p.key !== 'leverage' && b.params?.[p.key] !== undefined && b.params[p.key] !== s.params[p.key]);
  return (
    <div className="tuning">
      <div className="section-label">Settings search</div>
      <p className="faint">
        Tried {b.variants} setting combination{b.variants === 1 ? '' : 's'} on the history before {date(b.splitAt)}, then checked the best one on the {date(b.splitAt)} → {date(b.to)} stretch it never saw.
      </p>
      <div className="tuning-compare num">
        <div>
          <span className="faint">Strategy's own settings</span>
          <b className={b.baseline ? tone(b.baseline.expectancyR) : ''}>{b.baseline && b.baseline.trades ? signedR(b.baseline.expectancyR) : '—'}</b>
          <span className="faint">{b.baseline ? `${b.baseline.trades} trades` : ''}</span>
        </div>
        <div>
          <span className="faint">Best settings found</span>
          <b className={tone(b.expectancyR)}>{b.trades ? signedR(b.expectancyR) : '—'}</b>
          <span className="faint">{b.trades} trades</span>
        </div>
        <div>
          <span className="faint">On unseen data</span>
          <b className={tone(b.test.expectancyR)}>{b.test.trades ? signedR(b.test.expectancyR) : '—'}</b>
          <span className="faint">{b.test.trades} trades</span>
        </div>
      </div>
      {changed.length ? (
        <ul className="tuning-list">
          {changed.map((p) => (
            <li key={p.key}>
              <span className="muted">{p.label}</span>
              <span className="num">
                <span className="faint">{fmtVal(s.params[p.key], p)} →</span> <b>{fmtVal(b.params[p.key], p)}</b>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="faint" style={{ fontSize: 12 }}>
          The strategy's own settings were already the best here.
        </span>
      )}
    </div>
  );
}

function MarketDetail({ s, m }: { s: StrategyView; m: ScenarioView }) {
  const open = useStore((x) => x.openStrategy);
  const pooled = useStrategyStyle(s.id).meta?.liveOn;
  const b = m.backtest;
  const btJudge = judge(b);
  const liveJudge = judge(m.live.trades ? m.live : null);
  const ready = readiness(m.live, b, s.createdAt);
  const label = `${base(m.symbol)} ${m.timeframe}`;
  const row = (k: string, live: string, bt: string, lt = '', btt = '') => (
    <div className="vs-row">
      <span className="muted">{k}</span>
      <span className={`num ${lt}`}>{live}</span>
      <span className={`num ${btt}`}>{bt}</span>
    </div>
  );
  return (
    <aside className="panel mk-detail">
      <div className="panel-head">
        <h2>{label}</h2>
        <StatusPill status={m.status} />
      </div>
      <div className="panel-body scroll grow stack" style={{ gap: 16 }}>
        <div className="mk-verdicts">
          <div>
            <span className="faint">Backtest says</span>
            <span className={`pill ${btJudge.tone}`}>{btJudge.label}</span>
          </div>
          <div>
            <span className="faint">Live so far</span>
            <span className={`pill ${liveJudge.tone}`}>{m.live.trades ? liveJudge.label : 'No trades yet'}</span>
          </div>
        </div>

        <div className={`traded ${m.approved ? 'on' : ''}`}>
          <div className="row between">
            <b>{m.approved ? 'Traded live' : 'Not traded live'}</b>
            <span className="faint" style={{ fontSize: 11.5 }}>
              {pooled
                ? pooled.symbols && !pooled.symbols.includes(m.symbol)
                  ? `live only on ${pooled.symbols.map((x) => base(x)).join(' and ')}`
                  : !pooled.timeframes.includes(m.timeframe)
                    ? `live on ${pooled.timeframes.join(', ')} only`
                    : m.approved
                      ? 'backtest done'
                      : s.liveGate?.ready && !s.liveGate.pass
                        ? 'its backtest on these markets loses'
                        : 'waiting for its backtest'
                : m.approved
                  ? 'passed every backtest check'
                  : b
                    ? 'needs every check to pass'
                    : 'waiting for its backtest'}
            </span>
          </div>
          {pooled ? (
            <p className="faint" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
              {pooled.why}
              {s.liveGate?.ready && (
                <>
                  {' '}
                  Backtest of all its live markets together: <b className={s.liveGate.expectancyR > 0 ? 'up' : 'down'}>{signedR(s.liveGate.expectancyR)}</b> per trade over {s.liveGate.trades} trades
                  {s.liveGate.pass ? ', so it trades.' : ', so it is not traded.'}
                </>
              )}
            </p>
          ) : (
            <ul>
              {edgeChecks(b).map((c) => (
                <li key={c.key} className={c.pass ? 'pass' : ''}>
                  {c.pass ? <CircleCheck size={14} /> : <CircleDashed size={14} />}
                  <span className="grow">{c.label}</span>
                  <span className="num">
                    <b>{c.value}</b> <span className="faint">{c.target}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {b && !pooled && <Tuning s={s} b={b} />}

        <div className="vs-table">
          <div className="vs-row head">
            <span />
            <span>Live</span>
            <span>Backtest</span>
          </div>
          {row('Trades', String(m.live.trades), b ? String(b.trades) : '—')}
          {row('Avg per trade', m.live.trades ? signedR(m.live.expectancyR) : '—', b?.trades ? signedR(b.expectancyR) : '—', tone(m.live.expectancyR), b ? tone(b.expectancyR) : '')}
          {row('Won', m.live.trades ? `${Math.round(m.live.winRate * 100)}%` : '—', b?.trades ? `${Math.round(b.winRate * 100)}%` : '—')}
          {row('Profit factor', m.live.trades ? pf(m.live.profitFactor) : '—', b?.trades ? pf(b.profitFactor) : '—')}
          {row('Return', signedPct(m.live.returnPct, 1), b ? signedPct(b.returnPct, 1) : '—', tone(m.live.returnPct), b ? tone(b.returnPct) : '')}
          {row('Biggest drop', m.live.trades ? `${m.live.maxDrawdownPct.toFixed(1)}%` : '—', b?.trades ? `${b.maxDrawdownPct.toFixed(1)}%` : '—')}
        </div>

        {b && b.curve.length > 1 && (
          <div>
            <div className="section-label">Backtest equity</div>
            <Sparkline points={b.curve} width={280} height={56} />
            <div className="faint num" style={{ fontSize: 11.5, marginTop: 4 }}>
              {date(b.from)} → {date(b.to)} · {b.candles.toLocaleString()} candles
            </div>
          </div>
        )}

        <div>
          <div className="section-label">This market's paper account</div>
          <div className="row between num" style={{ fontSize: 12.5 }}>
            <span>
              {money(m.equity)} <span className="faint">of {money(m.capital)}</span>
            </span>
            <span className={tone(m.live.netPnl)}>{signedMoney(m.live.netPnl)}</span>
          </div>
          <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
            {m.statusText}
          </div>
        </div>

        <div className="row between" style={{ fontSize: 12.5 }}>
          <span className="muted">Go-live checks</span>
          <span className={`pill ${ready.verdict.tone}`}>
            {ready.passed}/{ready.criteria.length} · {ready.verdict.label}
          </span>
        </div>
      </div>
      <div className="mk-detail-actions">
        <button className="btn" onClick={() => open(s.id, 'live', { symbol: m.symbol, tf: m.timeframe })}>
          <CandlestickChart size={14} /> Live chart
        </button>
        <button className="btn" onClick={() => open(s.id, 'backtest', { symbol: m.symbol, tf: m.timeframe })}>
          <FlaskConical size={14} /> Backtest it
        </button>
      </div>
    </aside>
  );
}
