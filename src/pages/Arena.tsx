import { ArrowDown, ArrowUp, CandlestickChart, CircleCheck, CircleDashed, FlaskConical, Plus, RefreshCw, Settings2, Trash2, Trophy, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BotView } from '../../shared/types';
import { BotEditor } from '../components/BotEditor';
import { EquityChart, Sparkline, type EquitySeries } from '../components/chart/EquityChart';
import { AllHidden, HideButton, Pane, Split } from '../components/Layout';
import { Confirm, Empty, Segmented, StatusPill, StrategyTag } from '../components/ui';
import { api } from '../lib/api';
import { ago, base, money, pf, signedMoney, signedPct, signedR, tone } from '../lib/format';
import { readiness } from '../lib/readiness';
import { useVisible } from '../lib/layout';
import { act, useStore } from '../lib/store';
import { STRATEGY_STYLE } from '../lib/strategy';
import { useIsMobile } from '../lib/useMedia';

type SortKey = 'rank' | 'equity' | 'ret' | 'trades' | 'win' | 'exp' | 'pf' | 'dd' | 'btExp' | 'btRet';

export function Arena() {
  const snap = useStore((s) => s.snap);
  const go = useStore((s) => s.go);
  const [editor, setEditor] = useState<{ bot?: BotView } | null>(null);
  const [del, setDel] = useState<BotView | null>(null);
  const [curveMode, setCurveMode] = useState<'live' | 'backtest'>('backtest');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'rank', dir: -1 });
  const [selected, setSelected] = useState<string | null>(null);
  const mobile = useIsMobile();
  const showAlloc = useVisible('allocation');
  const showRace = useVisible('race');
  const showReady = useVisible('readiness');
  const showLeader = useVisible('leaderboard');

  const bots = snap?.bots ?? [];
  const ranked = useMemo(() => rank(bots), [bots]);
  const rows = useMemo(() => {
    const val = (b: BotView): number => {
      const m = b.state.metrics;
      const bt = b.backtest?.metrics;
      switch (sort.key) {
        case 'rank':
          return -(ranked.indexOf(b) + 1);
        case 'equity':
          return b.state.equity;
        case 'ret':
          return retPct(b);
        case 'trades':
          return m.trades;
        case 'win':
          return m.winRate;
        case 'exp':
          return m.expectancyR;
        case 'pf':
          return m.profitFactor;
        case 'dd':
          return -m.maxDrawdownPct;
        case 'btExp':
          return bt?.expectancyR ?? -99;
        case 'btRet':
          return bt?.returnPct ?? -99;
      }
    };
    return [...bots].sort((a, b) => (val(b) - val(a)) * (sort.dir === -1 ? 1 : -1));
  }, [bots, sort, ranked]);

  const curves: EquitySeries[] = useMemo(() => {
    const seen: Record<string, number> = {};
    return bots.map((b) => {
      const n = (seen[b.config.strategyId] = (seen[b.config.strategyId] ?? 0) + 1);
      const pts = curveMode === 'live' ? b.state.equityCurve : (b.backtest?.equity ?? []);
      const start = pts[0]?.equity ?? 1;
      return {
        id: b.config.id,
        name: `${b.config.name}${n > 1 ? '' : ''}`,
        color: STRATEGY_STYLE[b.config.strategyId].color,
        points: pts.map((p) => ({ t: p.t, v: ((p.equity - start) / start) * 100 })),
      };
    });
  }, [bots, curveMode]);

  if (!snap) return null;
  const a = snap.account;
  const leader = ranked[0];
  const sel = bots.find((b) => b.config.id === selected) ?? leader;

  const th = (key: SortKey, label: string, cls = 'r') => (
    <th className={`${cls} sortable`} onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : -1 })} aria-sort={sort.key === key ? (sort.dir === -1 ? 'descending' : 'ascending') : undefined}>
      <span className="row" style={{ gap: 3, justifyContent: cls === 'r' ? 'flex-end' : 'flex-start', display: 'inline-flex' }}>
        {label}
        {sort.key === key && (sort.dir === -1 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </span>
    </th>
  );

  return (
    <div className="arena">
      {showAlloc || showRace || (showReady && sel) || showLeader ? (
        <Split id="main" orientation="vertical" className="fill">
          {(showAlloc || showRace || (showReady && sel)) && (
            <Pane id="top" minSize={200}>
              <Split id="top">
                {(showAlloc || showRace) && (
                  <Pane id="left" minSize={320}>
                    <Split id="left" orientation="vertical">
                      {showAlloc && (
                        <Pane id="allocation" defaultSize={124} minSize={84}>
                          <section className="panel alloc-panel">
                            <div className="panel-head">
                              <Wallet size={15} className="faint" />
                              <h2>Capital allocation</h2>
                              <span className="sub num">
                                {money(a.startingBalance, 0)} demo · {money(a.pool, 0)} unallocated
                              </span>
                              <div className="actions">
                                <button className="btn primary sm" onClick={() => setEditor({})}>
                                  <Plus size={14} /> Deploy bot
                                </button>
                                <HideButton id="allocation" />
                              </div>
                            </div>
                            <div className="panel-body scroll grow">
                              <AllocationBar bots={bots} pool={a.pool} />
                            </div>
                          </section>
                        </Pane>
                      )}
                      {showRace && (
                        <Pane id="race" minSize={180} mobileHeight="340px">
                          <section className="panel curve-panel">
                            <div className="panel-head">
                              <h2>Performance race</h2>
                              <span className="sub">Return % per bot · same axis</span>
                              <div className="actions">
                                <Segmented
                                  value={curveMode}
                                  onChange={setCurveMode}
                                  options={[
                                    { value: 'live', label: 'Live (demo)' },
                                    { value: 'backtest', label: 'Backtest' },
                                  ]}
                                />
                                <HideButton id="race" />
                              </div>
                            </div>
                            <div className="panel-body" style={{ paddingTop: 10, flex: 1 }}>
                              {curves.some((c) => c.points.length > 1) ? (
                                <EquityChart series={curves} mode="pct" height="100%" />
                              ) : (
                                <Empty icon={<Trophy size={18} />} title={curveMode === 'live' ? 'The race starts with the first closed trade' : 'Backtests are running'}>
                                  {curveMode === 'live' ? 'Switch to Backtest to compare how each bot would have performed on recent history.' : 'Each bot is replayed on its last 3,000 candles.'}
                                </Empty>
                              )}
                            </div>
                          </section>
                        </Pane>
                      )}
                    </Split>
                  </Pane>
                )}
                {showReady && sel && (
                  <Pane id="readiness" defaultSize={340} minSize={260} maxSize="60%">
                    <ReadinessPanel bot={sel} />
                  </Pane>
                )}
              </Split>
            </Pane>
          )}

          {showLeader && (
            <Pane id="leaderboard" defaultSize="38%" minSize={140}>
              <section className="panel leader-panel">
                <div className="panel-head">
                  <Trophy size={15} className="faint" />
                  <h2>Leaderboard</h2>
                  <span className="sub">Ranked by live expectancy, weighted by sample size · backtest breaks ties early on</span>
                  <div className="actions">
                    <HideButton id="leaderboard" />
                  </div>
                </div>
                <div className="scroll grow">
                  {bots.length === 0 ? (
                    <Empty icon={<Trophy size={18} />} title="No bots in the arena" />
                  ) : mobile ? (
                    <ul className="leader-cards">
                      {rows.map((b) => {
                        const m = b.state.metrics;
                        const bt = b.backtest;
                        const r = readiness(b, a.createdAt);
                        const ret = retPct(b);
                        const place = ranked.indexOf(b) + 1;
                        return (
                          <li key={b.config.id} className={sel?.config.id === b.config.id ? 'on' : ''} onClick={() => setSelected(b.config.id)}>
                            <div className="row" style={{ gap: 10 }}>
                              <span className={`rank ${place === 1 ? 'first' : ''}`}>{place}</span>
                              <StrategyTag id={b.config.strategyId} size={24} />
                              <div className="grow">
                                <div className="ellipsis" style={{ fontWeight: 600 }}>
                                  {b.config.name}
                                </div>
                                <div className="faint" style={{ fontSize: 11.5 }}>
                                  {base(b.config.symbol)} · {b.config.timeframe} · {Number(b.config.params.riskPct)}% · {Number(b.config.params.rr)}R
                                </div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div className="num" style={{ fontWeight: 600 }}>
                                  {money(b.state.equity, 0)}
                                </div>
                                <div className={`num ${tone(ret)}`} style={{ fontSize: 12 }}>
                                  {signedPct(ret)}
                                </div>
                              </div>
                            </div>
                            <div className="leader-card-stats num">
                              <div>
                                <span>Live exp.</span>
                                <b className={tone(m.expectancyR)}>{m.trades ? signedR(m.expectancyR) : '—'}</b>
                              </div>
                              <div>
                                <span>Trades</span>
                                <b>{m.trades}</b>
                              </div>
                              <div>
                                <span>Win</span>
                                <b>{m.trades ? `${(m.winRate * 100).toFixed(0)}%` : '—'}</b>
                              </div>
                              <div>
                                <span>BT exp.</span>
                                <b className={bt ? tone(bt.metrics.expectancyR) : ''}>{bt && !bt.running ? signedR(bt.metrics.expectancyR) : '—'}</b>
                              </div>
                            </div>
                            <div className="row between">
                              <span className="row" style={{ gap: 6 }}>
                                <StatusPill status={b.state.status} />
                                <span className={`pill ${r.verdict.tone}`}>{r.verdict.label}</span>
                              </span>
                              <span className="row" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
                                <button className="icon-btn" aria-label="Open in terminal" onClick={() => go('terminal', b.config.id)}>
                                  <CandlestickChart size={16} />
                                </button>
                                <button className="icon-btn" aria-label="Configure" onClick={() => setEditor({ bot: b })}>
                                  <Settings2 size={16} />
                                </button>
                                <button className="icon-btn" aria-label="Remove" onClick={() => setDel(b)}>
                                  <Trash2 size={16} />
                                </button>
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <table className="table">
                      <thead>
                        <tr className="group-head">
                          <th colSpan={4} />
                          <th colSpan={6} className="r" style={{ color: 'var(--text-2)' }}>
                            Live · demo
                          </th>
                          <th colSpan={3} className="r" style={{ color: 'var(--text-2)' }}>
                            Backtest
                          </th>
                          <th colSpan={2} />
                        </tr>
                        <tr>
                          {th('rank', '#', '')}
                          <th>Bot</th>
                          <th>Status</th>
                          {th('equity', 'Equity')}
                          {th('ret', 'Return')}
                          {th('trades', 'Trades')}
                          {th('win', 'Win %')}
                          {th('exp', 'Expectancy')}
                          {th('pf', 'PF')}
                          {th('dd', 'Max DD')}
                          {th('btRet', 'Return')}
                          {th('btExp', 'Expectancy')}
                          <th className="r">Curve</th>
                          <th>Verdict</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((b) => {
                          const m = b.state.metrics;
                          const bt = b.backtest;
                          const r = readiness(b, a.createdAt);
                          const ret = retPct(b);
                          const place = ranked.indexOf(b) + 1;
                          return (
                            <tr key={b.config.id} className={`clickable ${sel?.config.id === b.config.id ? 'selected' : ''}`} onClick={() => setSelected(b.config.id)}>
                              <td>
                                <span className={`rank ${place === 1 ? 'first' : ''}`}>{place}</span>
                              </td>
                              <td>
                                <span className="row">
                                  <StrategyTag id={b.config.strategyId} size={22} />
                                  <span>
                                    <div style={{ fontWeight: 500 }}>{b.config.name}</div>
                                    <div className="faint" style={{ fontSize: 11.5 }}>
                                      {base(b.config.symbol)} · {b.config.timeframe} · {Number(b.config.params.riskPct)}% risk · {Number(b.config.params.rr)}R
                                    </div>
                                  </span>
                                </span>
                              </td>
                              <td>
                                <StatusPill status={b.state.status} />
                              </td>
                              <td className="r">{money(b.state.equity)}</td>
                              <td className={`r ${tone(ret)}`}>{signedPct(ret)}</td>
                              <td className="r">{m.trades}</td>
                              <td className="r">{m.trades ? `${(m.winRate * 100).toFixed(0)}%` : '—'}</td>
                              <td className={`r ${tone(m.expectancyR)}`}>{m.trades ? signedR(m.expectancyR) : '—'}</td>
                              <td className="r">{m.trades ? pf(m.profitFactor) : '—'}</td>
                              <td className="r">{m.trades ? `${m.maxDrawdownPct.toFixed(1)}%` : '—'}</td>
                              <td className={`r ${bt ? tone(bt.metrics.returnPct) : ''}`}>{bt && !bt.running ? signedPct(bt.metrics.returnPct) : bt?.running ? '…' : '—'}</td>
                              <td className={`r ${bt ? tone(bt.metrics.expectancyR) : ''}`}>{bt && !bt.running ? signedR(bt.metrics.expectancyR) : '—'}</td>
                              <td className="r">
                                <Sparkline points={(curveMode === 'live' ? b.state.equityCurve : (bt?.equity ?? [])).map((p) => p.equity)} width={84} height={24} />
                              </td>
                              <td>
                                <span className={`pill ${r.verdict.tone}`}>{r.verdict.label}</span>
                              </td>
                              <td className="r" onClick={(e) => e.stopPropagation()}>
                                <span className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
                                  <button className="icon-btn sm" aria-label="Open in terminal" data-tip="Terminal" data-tip-pos="bottom" onClick={() => go('terminal', b.config.id)}>
                                    <CandlestickChart size={14} />
                                  </button>
                                  <button className="icon-btn sm" aria-label="Configure" data-tip="Configure" data-tip-pos="bottom" onClick={() => setEditor({ bot: b })}>
                                    <Settings2 size={14} />
                                  </button>
                                  <button className="icon-btn sm" aria-label="Remove" data-tip="Remove" data-tip-pos="bottom" onClick={() => setDel(b)}>
                                    <Trash2 size={14} />
                                  </button>
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}

      {editor && <BotEditor bot={editor.bot} onClose={() => setEditor(null)} />}
      {del && (
        <Confirm
          title={`Remove ${del.config.name}?`}
          message={
            <>
              {del.state.position ? 'Its open position will be closed at market. ' : ''}
              {money(del.state.balance)} returns to the unallocated pool. Its closed trades stay in the journal.
            </>
          }
          confirm="Remove bot"
          danger
          onConfirm={() => act(() => api.deleteBot(del.config.id), 'Bot removed')}
          onClose={() => setDel(null)}
        />
      )}
    </div>
  );
}

const retPct = (b: BotView) => (b.config.allocation ? ((b.state.equity - b.config.allocation) / b.config.allocation) * 100 : 0);

/** Score = live expectancy shrunk toward the backtest until the live sample is large. */
function rank(bots: BotView[]) {
  const score = (b: BotView) => {
    const n = b.state.metrics.trades;
    const w = Math.min(1, n / 30);
    const bt = b.backtest?.metrics.expectancyR ?? 0;
    return w * b.state.metrics.expectancyR + (1 - w) * bt * 0.5;
  };
  return [...bots].sort((a, b) => score(b) - score(a));
}

function AllocationBar({ bots, pool }: { bots: BotView[]; pool: number }) {
  const total = bots.reduce((s, b) => s + Math.max(0, b.state.equity), 0) + pool;
  if (total <= 0) return null;
  return (
    <div>
      <div className="alloc-bar" role="img" aria-label="Capital allocation">
        {bots.map((b) => (
          <span key={b.config.id} style={{ flex: Math.max(0.001, b.state.equity / total), background: STRATEGY_STYLE[b.config.strategyId].color }} title={`${b.config.name}: ${money(b.state.equity)}`} />
        ))}
        {pool > 0 && <span style={{ flex: pool / total, background: 'var(--surface-3)' }} title={`Unallocated: ${money(pool)}`} />}
      </div>
      <div className="alloc-legend">
        {bots.map((b) => (
          <div key={b.config.id} className="alloc-item">
            <span className="swatch" style={{ background: STRATEGY_STYLE[b.config.strategyId].color }} />
            <span className="ellipsis muted" style={{ maxWidth: 180 }}>
              {b.config.name}
            </span>
            <b className="num">{money(b.state.equity, 0)}</b>
            <span className="faint num">{((b.state.equity / total) * 100).toFixed(0)}%</span>
          </div>
        ))}
        <div className="alloc-item">
          <span className="swatch" style={{ background: 'var(--surface-3)', boxShadow: 'inset 0 0 0 1px var(--border-strong)' }} />
          <span className="muted">Unallocated</span>
          <b className="num">{money(pool, 0)}</b>
          <span className="faint num">{((pool / total) * 100).toFixed(0)}%</span>
        </div>
      </div>
    </div>
  );
}

function ReadinessPanel({ bot }: { bot: BotView }) {
  const snap = useStore((s) => s.snap)!;
  const r = readiness(bot, snap.account.createdAt);
  const bt = bot.backtest;
  return (
    <section className="panel ready-panel">
      <div className="panel-head">
        <StrategyTag id={bot.config.strategyId} size={22} />
        <h2 className="ellipsis grow">{bot.config.name}</h2>
        <span className={`pill ${r.verdict.tone}`}>{r.verdict.label}</span>
        <HideButton id="readiness" />
      </div>
      <div className="panel-body scroll grow">
        <div className="section-label">Go-live gates</div>
        <ul className="gates">
          {r.criteria.map((c) => (
            <li key={c.key} className={c.pass ? 'pass' : ''}>
              <span className="ic">{c.pass ? <CircleCheck size={16} /> : <CircleDashed size={16} />}</span>
              <div className="grow">
                <div className="row between">
                  <span>{c.label}</span>
                  <span className="num">
                    <b>{c.value}</b>
                    <span className="faint"> / {c.target}</span>
                  </span>
                </div>
                <div className="bar" style={{ marginTop: 6, height: 4 }}>
                  <span style={{ width: `${c.progress * 100}%`, background: c.pass ? 'var(--up)' : 'var(--text-3)' }} />
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="divider" />
        <div className="section-label">
          <FlaskConical size={12} /> Backtest snapshot
        </div>
        {bt && !bt.running ? (
          <div className="mini-stats">
            <div>
              <div className="k">Net P&L</div>
              <div className={`v num ${tone(bt.metrics.netPnl)}`}>{signedMoney(bt.metrics.netPnl, 0)}</div>
            </div>
            <div>
              <div className="k">Trades</div>
              <div className="v num">{bt.metrics.trades}</div>
            </div>
            <div>
              <div className="k">Win rate</div>
              <div className="v num">{(bt.metrics.winRate * 100).toFixed(0)}%</div>
            </div>
            <div>
              <div className="k">Profit factor</div>
              <div className="v num">{pf(bt.metrics.profitFactor)}</div>
            </div>
            <div>
              <div className="k">Max drawdown</div>
              <div className="v num">{bt.metrics.maxDrawdownPct.toFixed(1)}%</div>
            </div>
            <div>
              <div className="k">Fees paid</div>
              <div className="v num">{money(bt.metrics.fees, 0)}</div>
            </div>
          </div>
        ) : (
          <div className="skeleton" style={{ height: 120 }} />
        )}
        <div className="row between" style={{ marginTop: 8 }}>
          <span className="faint" style={{ fontSize: 11.5 }}>
            {bt && !bt.running ? `${bt.candles.toLocaleString()} candles · ran ${ago(bt.ranAt)}` : 'Replaying history…'}
          </span>
          <button className="btn sm ghost" disabled={bt?.running} onClick={() => act(() => api.rerunBacktest(bot.config.id))}>
            <RefreshCw size={13} className={bt?.running ? 'spin' : ''} />
            Re-run
          </button>
        </div>
      </div>
    </section>
  );
}
