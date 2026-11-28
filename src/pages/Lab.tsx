import { FlaskConical, Play, Rocket } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { BacktestResult, Candle, ParamValues, StrategyId, Timeframe, Trade } from '../../shared/types';
import { TF_MS } from '../../shared/types';
import { BotEditor } from '../components/BotEditor';
import { CandleChart } from '../components/chart/CandleChart';
import { EquityChart } from '../components/chart/EquityChart';
import { AllHidden, HideButton, Pane, Split } from '../components/Layout';
import { ParamFields } from '../components/ParamFields';
import { Empty, Field, Segmented, Stat, StrategyTag, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { base, date, dateTime, duration, money, pf, price, signedMoney, signedPct, signedR, tone } from '../lib/format';
import { useVisible } from '../lib/layout';
import { act, useStore } from '../lib/store';

const PERIODS = [1000, 3000, 6000, 10000];

export function Lab() {
  const meta = useStore((s) => s.meta);
  const [strategyId, setStrategyId] = useState<StrategyId>('trend-pullback');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [tf, setTf] = useState<Timeframe>('1h');
  const [candles, setCandles] = useState(3000);
  const [capital, setCapital] = useState(10000);
  const sMeta = meta?.strategies.find((s) => s.id === strategyId);
  const [params, setParams] = useState<ParamValues>({});
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [deploy, setDeploy] = useState(false);
  const showExp = useVisible('experiment');
  const showSummary = useVisible('summary');
  const showResults = useVisible('results');

  useEffect(() => {
    if (sMeta) setParams(sMeta.defaults);
  }, [sMeta]);

  if (!meta || !sMeta) return null;

  const run = async () => {
    setRunning(true);
    const r = await act(() => api.backtest({ strategyId, symbol, timeframe: tf, params, candles, capital }));
    setRunning(false);
    if (r) setResult(r);
  };

  const span = candles * TF_MS[tf];
  const spanLabel = span >= 86_400_000 * 2 ? `≈ ${Math.round(span / 86_400_000)} days` : `≈ ${Math.round(span / 3_600_000)} hours`;

  return (
    <div className="lab">
      {showExp || showSummary || showResults ? (
        <Split id="main" className="fill">
          {showExp && (
            <Pane id="experiment" defaultSize={340} minSize={260} maxSize="60%">
              <aside className="panel lab-config">
                <div className="panel-head">
                  <FlaskConical size={15} className="faint" />
                  <h2>Experiment</h2>
                  <div className="actions">
                    <HideButton id="experiment" />
                  </div>
                </div>
                <div className="scroll grow" style={{ padding: 14 }}>
                  <div className="stack" style={{ gap: 16 }}>
                    <Field label="Strategy">
                      <div className="stack" style={{ gap: 6 }}>
                        {meta.strategies.map((s) => (
                          <button key={s.id} className={`strategy-row ${s.id === strategyId ? 'on' : ''}`} onClick={() => setStrategyId(s.id)}>
                            <StrategyTag id={s.id} size={22} />
                            <span className="grow" style={{ textAlign: 'left' }}>
                              <div style={{ fontWeight: 500 }}>{s.name}</div>
                              <div className="faint ellipsis" style={{ fontSize: 11.5 }}>
                                {s.market}
                              </div>
                            </span>
                          </button>
                        ))}
                      </div>
                    </Field>
                    <div className="grid-2">
                      <Field label="Market">
                        <select className="select" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                          {meta.symbols.map((s) => (
                            <option key={s} value={s}>
                              {base(s)} / USDT
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Capital">
                        <div className="input-affix pre">
                          <span className="affix">$</span>
                          <input className="input num" type="number" value={capital} min={100} onChange={(e) => setCapital(Math.max(100, Number(e.target.value) || 0))} />
                        </div>
                      </Field>
                    </div>
                    <Field label="Timeframe">
                      <Segmented value={tf} onChange={setTf} options={meta.timeframes.map((t) => ({ value: t, label: t }))} />
                    </Field>
                    <Field label="History" hint={`${candles.toLocaleString()} candles ${spanLabel}`}>
                      <Segmented value={String(candles)} onChange={(v) => setCandles(Number(v))} options={PERIODS.map((p) => ({ value: String(p), label: p >= 1000 ? `${p / 1000}k` : String(p) }))} />
                    </Field>
                    <div className="divider" style={{ margin: '2px 0' }} />
                    <ParamFields meta={sMeta} values={params} onChange={setParams} compact narrow />
                  </div>
                </div>
                <div style={{ padding: 14, borderTop: '1px solid var(--border)' }}>
                  <button className="btn primary lg block" onClick={run} disabled={running}>
                    <Play size={15} />
                    {running ? 'Replaying candles…' : 'Run backtest'}
                  </button>
                  <div className="faint" style={{ fontSize: 11.5, marginTop: 8, textAlign: 'center' }}>
                    Same engine as live bots · maker/taker fees & stop slippage included
                  </div>
                </div>
              </aside>
            </Pane>
          )}
          {(showSummary || showResults) && (
            <Pane id="right" minSize={360}>
              {result ? (
                <Results result={result} onDeploy={() => setDeploy(true)} showSummary={showSummary} showResults={showResults} />
              ) : (
                <section className="panel" style={{ height: '100%' }}>
                  <Empty icon={<FlaskConical size={18} />} title={running ? 'Replaying history…' : 'Test before you trust'}>
                    Pick a strategy, market and timeframe, then replay it candle-by-candle through the exact code the live bots run. Signals can only fill on the next candle — no lookahead.
                  </Empty>
                </section>
              )}
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}
      {deploy && result && <BotEditor preset={{ strategyId: result.strategyId, symbol: result.symbol, timeframe: result.timeframe, params: result.params }} onClose={() => setDeploy(false)} />}
    </div>
  );
}

function Results({ result, onDeploy, showSummary, showResults }: { result: BacktestResult; onDeploy: () => void; showSummary: boolean; showResults: boolean }) {
  const m = result.metrics;
  const meta = useStore((s) => s.meta)!;
  const [tab, setTab] = useState<'equity' | 'chart' | 'trades'>('equity');
  const [focus, setFocus] = useState<Trade | null>(null);
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const name = meta.strategies.find((s) => s.id === result.strategyId)?.name;

  useEffect(() => {
    setCandles(null);
    setFocus(null);
  }, [result]);

  useEffect(() => {
    if (tab !== 'chart' || candles) return;
    const n = Math.min(5000, result.candles);
    api
      .candles(result.symbol, result.timeframe, n, result.to + TF_MS[result.timeframe])
      .then(setCandles)
      .catch(() => setCandles([]));
  }, [tab, candles, result]);

  const equity = useMemo(() => [{ id: 'eq', name: 'Equity', color: 'var(--brand)', points: result.equity.map((p) => ({ t: p.t, v: p.equity })) }], [result]);
  const dd = useMemo(() => {
    let peak = result.startingCapital;
    return [{ id: 'dd', name: 'Drawdown', color: 'var(--down)', points: result.equity.map((p) => ((peak = Math.max(peak, p.equity)), { t: p.t, v: -((peak - p.equity) / peak) * 100 })) }];
  }, [result]);

  return (
    <Split id="results" orientation="vertical">
      {showSummary && (
        <Pane id="summary" defaultSize={168} minSize={60}>
          <div className="lab-summary">
            <div className="lab-title">
              <StrategyTag id={result.strategyId} size={26} />
              <div className="grow">
                <div style={{ fontWeight: 600, fontSize: 14 }}>
                  {name} · {base(result.symbol)} {result.timeframe}
                </div>
                <div className="faint" style={{ fontSize: 12 }}>
                  {date(result.from)} → {date(result.to)} · {result.candles.toLocaleString()} candles · {result.durationMs} ms
                </div>
              </div>
              <span className={`pill ${m.trades < 30 ? 'info' : m.expectancyR > 0.1 && m.profitFactor >= 1.3 ? 'up' : m.expectancyR > 0 ? 'warn' : 'down'}`}>
                {m.trades < 30 ? `Small sample · ${m.trades} trades` : m.expectancyR > 0.1 && m.profitFactor >= 1.3 ? 'Promising' : m.expectancyR > 0 ? 'Marginal' : 'No edge'}
              </span>
              <button className="btn primary sm" onClick={onDeploy}>
                <Rocket size={14} /> Deploy as bot
              </button>
              <HideButton id="summary" />
            </div>

            <div className="stats" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
              <Stat label="Net P&L" value={signedMoney(m.netPnl, 0)} tone={tone(m.netPnl)} sub={signedPct(m.returnPct)} />
              <Stat label="Expectancy" value={signedR(m.expectancyR)} tone={tone(m.expectancyR)} sub="per trade, after fees" />
              <Stat label="Win rate" value={`${(m.winRate * 100).toFixed(1)}%`} sub={`${m.wins}W · ${m.losses}L`} />
              <Stat label="Profit factor" value={pf(m.profitFactor)} sub={`Best ${signedR(m.bestR, 1)} · worst ${signedR(m.worstR, 1)}`} />
              <Stat label="Max drawdown" value={`${m.maxDrawdownPct.toFixed(1)}%`} sub={`Losing streak ${m.longestLosingStreak}`} />
              <Stat label="Fees" value={money(m.fees, 0)} sub={m.trades ? `${money(m.fees / m.trades)} per trade` : '—'} />
            </div>
          </div>
        </Pane>
      )}

      {showResults && (
        <Pane id="detail" minSize={200} mobileHeight="480px">
          <section className="panel lab-detail">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'equity', label: 'Equity & drawdown' },
                { value: 'chart', label: 'Trades on chart' },
                { value: 'trades', label: 'Trade list', count: result.trades.length },
              ]}
              right={<HideButton id="results" />}
            />
            <div className="grow" style={{ minHeight: 0, position: 'relative' }}>
              {tab === 'equity' &&
                (result.trades.length ? (
                  <div className="eq-stack">
                    <Split id="equity" orientation="vertical" inner>
                      <Pane id="equity" minSize={100} className="eq-pane">
                        <EquityChart series={equity} mode="usd" baseline={result.startingCapital} height="100%" />
                      </Pane>
                      <Pane id="drawdown" defaultSize="28%" minSize={70} className="eq-pane">
                        <div className="faint" style={{ fontSize: 11.5, padding: '2px 0' }}>
                          Drawdown from peak
                        </div>
                        <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
                          <EquityChart series={dd} mode="pct" height="100%" />
                        </div>
                      </Pane>
                    </Split>
                  </div>
                ) : (
                  <Empty icon={<FlaskConical size={18} />} title="No trades triggered">
                    Every rule must line up before the strategy enters. Try more history, another timeframe, or loosen a logic setting.
                  </Empty>
                ))}
              {tab === 'chart' && (
                <div style={{ position: 'absolute', inset: 0 }}>
                  {candles ? (
                    <CandleChart
                      symbol={result.symbol}
                      tf={result.timeframe}
                      candles={candles}
                      trades={result.trades}
                      focus={focus ? { from: focus.openedAt, to: focus.closedAt } : undefined}
                      layers={{ structure: false, zones: false, liquidity: false, trades: true }}
                    />
                  ) : (
                    <div className="skeleton" style={{ position: 'absolute', inset: 16 }} />
                  )}
                </div>
              )}
              {tab === 'trades' && (
                <div className="scroll" style={{ position: 'absolute', inset: 0 }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Opened</th>
                        <th>Side</th>
                        <th className="r">Entry</th>
                        <th className="r">Stop</th>
                        <th className="r">Target</th>
                        <th className="r">Exit</th>
                        <th className="r">Held</th>
                        <th className="r">Fees</th>
                        <th className="r">R</th>
                        <th className="r">P&L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.trades.map((t, i) => (
                        <tr
                          key={t.id}
                          className="clickable"
                          onClick={() => {
                            setFocus(t);
                            setTab('chart');
                          }}
                          title="Show on chart"
                        >
                          <td className="faint">{i + 1}</td>
                          <td className="muted">{dateTime(t.openedAt)}</td>
                          <td className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
                          <td className="r">{price(t.entry)}</td>
                          <td className="r">{price(t.sl)}</td>
                          <td className="r">{price(t.tp)}</td>
                          <td className="r">{price(t.exit)}</td>
                          <td className="r muted">{duration(t.closedAt - t.openedAt)}</td>
                          <td className="r muted">{money(t.fees)}</td>
                          <td className={`r ${tone(t.r)}`}>{signedR(t.r)}</td>
                          <td className={`r ${tone(t.pnl)}`}>{signedMoney(t.pnl)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </Pane>
      )}
    </Split>
  );
}
