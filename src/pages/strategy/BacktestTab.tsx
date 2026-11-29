import { Check, FlaskConical, Play, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { BacktestResult, Candle, ParamValues, StrategyView, Timeframe, Trade } from '../../../shared/types';
import { TF_MS } from '../../../shared/types';
import { CandleChart } from '../../components/chart/CandleChart';
import { EquityChart } from '../../components/chart/EquityChart';
import { AllHidden, HideButton, Pane, Split } from '../../components/Layout';
import { ParamFields } from '../../components/ParamFields';
import { Confirm, Empty, Field, Segmented, Stat, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { base, date, dateTime, duration, money, pf, price, signedMoney, signedPct, signedR, tone } from '../../lib/format';
import { useVisible } from '../../lib/layout';
import { act, useStore } from '../../lib/store';
import { judge, useStrategyStyle } from '../../lib/strategy';

const PERIODS = [1000, 3000, 6000, 10000];

export function BacktestTab({ s }: { s: StrategyView }) {
  const meta = useStore((x) => x.meta)!;
  const preset = useStore((x) => x.backtestPreset);
  const style = useStrategyStyle(s.id);
  const sMeta = style.meta!;
  const [symbol, setSymbol] = useState(preset?.symbol ?? 'BTCUSDT');
  const [tf, setTf] = useState<Timeframe>(preset?.tf ?? '1h');
  const [candles, setCandles] = useState(3000);
  const [params, setParams] = useState<ParamValues>(s.params);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const showExp = useVisible('experiment');
  const showSummary = useVisible('summary');
  const showResults = useVisible('results');

  // arriving from the Markets tab with a market to test
  useEffect(() => {
    if (!preset) return;
    setSymbol(preset.symbol);
    setTf(preset.tf);
    const tuned = s.scenarios.find((x) => x.symbol === preset.symbol && x.timeframe === preset.tf)?.backtest?.params;
    if (tuned) setParams({ ...tuned, riskPct: s.params.riskPct, leverage: s.params.leverage });
    useStore.setState({ backtestPreset: null });
  }, [preset]);

  const dirty = JSON.stringify(params) !== JSON.stringify(s.params);
  const run = async () => {
    setRunning(true);
    const r = await act(() => api.backtest({ strategyId: s.id, symbol, timeframe: tf, params, candles, capital: 100 }));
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
                  <h2>Test {style.name}</h2>
                  <div className="actions">
                    <HideButton id="experiment" />
                  </div>
                </div>
                <div className="scroll grow" style={{ padding: 14 }}>
                  <div className="stack" style={{ gap: 16 }}>
                    <div className="grid-2">
                      <Field label="Coin">
                        <select className="select" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                          {meta.symbols.map((x) => (
                            <option key={x} value={x}>
                              {base(x)} / USDT
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="History" hint={spanLabel}>
                        <select className="select" value={candles} onChange={(e) => setCandles(Number(e.target.value))}>
                          {PERIODS.map((p) => (
                            <option key={p} value={p}>
                              {p.toLocaleString()} candles
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <Field label="Timeframe">
                      <Segmented value={tf} onChange={setTf} options={meta.timeframes.map((t) => ({ value: t, label: t }))} />
                    </Field>
                    <div className="divider" style={{ margin: '2px 0' }} />
                    <div className="row between">
                      <span className="section-label" style={{ margin: 0 }}>
                        Settings
                      </span>
                      {dirty ? (
                        <button className="btn sm ghost" onClick={() => setParams(s.params)}>
                          <RotateCcw size={12} /> Use current
                        </button>
                      ) : (
                        <span className="faint" style={{ fontSize: 11.5 }}>
                          Same as live
                        </span>
                      )}
                    </div>
                    <ParamFields meta={sMeta} values={params} onChange={setParams} compact narrow />
                  </div>
                </div>
                <div style={{ padding: 14, borderTop: '1px solid var(--border)' }}>
                  <button className="btn primary lg block" onClick={run} disabled={running}>
                    <Play size={15} />
                    {running ? 'Replaying candles…' : 'Run backtest'}
                  </button>
                  <div className="faint" style={{ fontSize: 11.5, marginTop: 8, textAlign: 'center' }}>
                    Same code as live · fees and stop slippage included · no lookahead
                  </div>
                </div>
              </aside>
            </Pane>
          )}
          {(showSummary || showResults) && (
            <Pane id="right" minSize={360}>
              {result ? (
                <Results s={s} result={result} showSummary={showSummary} showResults={showResults} />
              ) : (
                <section className="panel" style={{ height: '100%' }}>
                  <Empty icon={<FlaskConical size={18} />} title={running ? 'Replaying history…' : 'Try an idea before trusting it'}>
                    Pick a coin, timeframe and settings, then replay {style.name} candle by candle through the exact code that trades live. If a setting does better, apply it to the strategy in one click.
                    <br />
                    <br />
                    The automatic backtests of all {s.scenarios.length} markets are on the Markets tab.
                  </Empty>
                </section>
              )}
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}
    </div>
  );
}

function Results({ s, result, showSummary, showResults }: { s: StrategyView; result: BacktestResult; showSummary: boolean; showResults: boolean }) {
  const m = result.metrics;
  const style = useStrategyStyle(s.id);
  const [tab, setTab] = useState<'equity' | 'chart' | 'trades'>('equity');
  const [focus, setFocus] = useState<Trade | null>(null);
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [apply, setApply] = useState(false);
  const differs = JSON.stringify(result.params) !== JSON.stringify(s.params);
  const j = judge(m);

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
    <>
      <Split id="results" orientation="vertical">
        {showSummary && (
          <Pane id="summary" defaultSize={168} minSize={60}>
            <div className="lab-summary">
              <div className="lab-title">
                <div className="grow">
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {base(result.symbol)} {result.timeframe} · {differs ? 'custom settings' : 'live settings'}
                  </div>
                  <div className="faint" style={{ fontSize: 12 }}>
                    {date(result.from)} → {date(result.to)} · {result.candles.toLocaleString()} candles · {result.durationMs} ms
                  </div>
                </div>
                <span className={`pill ${j.tone}`}>{j.label}</span>
                {differs && (
                  <button className="btn primary sm" onClick={() => setApply(true)}>
                    <Check size={14} /> Use these settings
                  </button>
                )}
                <HideButton id="summary" />
              </div>
              <div className="stats" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
                <Stat label="Net result" value={signedMoney(m.netPnl)} tone={tone(m.netPnl)} sub={`${signedPct(m.returnPct)} of $100`} />
                <Stat label="Avg per trade" value={signedR(m.expectancyR)} tone={tone(m.expectancyR)} sub="after fees" />
                <Stat label="Won" value={`${(m.winRate * 100).toFixed(1)}%`} sub={`${m.wins} won · ${m.losses} lost`} />
                <Stat label="Profit factor" value={pf(m.profitFactor)} sub={`Best ${signedR(m.bestR, 1)} · worst ${signedR(m.worstR, 1)}`} />
                <Stat label="Biggest drop" value={`${m.maxDrawdownPct.toFixed(1)}%`} sub={`${m.longestLosingStreak} losses in a row`} />
                <Stat label="Fees" value={money(m.fees)} sub={m.trades ? `${money(m.fees / m.trades)} per trade` : '—'} />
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
                            Drop from peak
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
                          <th className="r">R</th>
                          <th className="r">P&L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.trades.map((t, i) => (
                          <tr
                            key={t.id}
                            className="clickable"
                            title="Show on chart"
                            onClick={() => {
                              setFocus(t);
                              setTab('chart');
                            }}
                          >
                            <td className="faint">{i + 1}</td>
                            <td className="muted">{dateTime(t.openedAt)}</td>
                            <td className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
                            <td className="r">{price(t.entry)}</td>
                            <td className="r">{price(t.sl)}</td>
                            <td className="r">{price(t.tp)}</td>
                            <td className="r">{price(t.exit)}</td>
                            <td className="r muted">{duration(t.closedAt - t.openedAt)}</td>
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
      {apply && (
        <Confirm
          title={`Use these settings for ${style.name}?`}
          message={`All ${s.scenarios.length} markets switch to these settings for new trades, and every market is backtested again. Open positions keep their stop and target.`}
          confirm="Apply settings"
          onConfirm={() => act(() => api.updateStrategy(s.id, { params: result.params }), 'Settings applied')}
          onClose={() => setApply(false)}
        />
      )}
    </>
  );
}
