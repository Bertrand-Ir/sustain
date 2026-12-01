import { Activity, Ban, Circle, CircleCheck, CircleDot, Layers, Radar, Target, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ChecklistItem, LogEvent, ScenarioView, StrategyView, Timeframe } from '../../../shared/types';
import { CandleChart } from '../../components/chart/CandleChart';
import type { OverlayLayers } from '../../components/chart/overlayPrimitive';
import { AllHidden, HideButton, Pane, Split } from '../../components/Layout';
import { Confirm, Empty, Segmented, StatusPill, Tabs } from '../../components/ui';
import { api, type Analysis } from '../../lib/api';
import { base, dateTime, duration, money, pf, price, signedMoney, signedR, time, tone } from '../../lib/format';
import { useVisible } from '../../lib/layout';
import { act, useStore } from '../../lib/store';
import { tfsOf } from '../../lib/strategy';
import { useTrades } from '../../lib/useTrades';

export function LiveTab({ s }: { s: StrategyView }) {
  const meta = useStore((x) => x.meta)!;
  const picked = useStore((x) => x.market[s.id]);
  const setMarket = useStore((x) => x.setMarket);
  const m = s.scenarios.find((x) => picked && x.symbol === picked.symbol && x.timeframe === picked.tf) ?? s.scenarios.find((x) => x.position) ?? s.scenarios[0];
  const pick = (symbol: string, tf: Timeframe) => setMarket(s.id, { symbol, tf });
  const showPicker = useVisible('markets');
  const showChart = useVisible('chart');
  const showActivity = useVisible('activity');
  const showDetails = useVisible('details');
  const analysis = useAnalysis(m);

  return (
    <div className="live">
      {showPicker && <MarketPicker s={s} m={m} symbols={meta.symbols} timeframes={tfsOf(s, meta.timeframes)} onPick={pick} />}
      {showChart || showActivity || showDetails ? (
        <Split id="main" className="fill">
          {(showChart || showActivity) && (
            <Pane id="left" minSize={320}>
              <Split id="left" orientation="vertical">
                {showChart && (
                  <Pane id="chart" minSize={160} mobileHeight="58dvh">
                    <ChartPanel s={s} m={m} analysis={analysis} />
                  </Pane>
                )}
                {showActivity && (
                  <Pane id="activity" defaultSize={230} minSize={110} mobileHeight="420px">
                    <BottomPanel s={s} m={m} notes={analysis?.notes ?? []} onPick={pick} />
                  </Pane>
                )}
              </Split>
            </Pane>
          )}
          {showDetails && (
            <Pane id="details" defaultSize={320} minSize={250} maxSize="60%">
              <DetailsPanel s={s} m={m} checklist={analysis?.checklist ?? []} warming={!analysis || analysis.warming} />
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}
    </div>
  );
}

function useAnalysis(m: ScenarioView) {
  const [data, setData] = useState<Analysis | null>(null);
  const stamp = `${m.status}|${m.position?.openedAt}|${m.pending?.id}|${m.live.trades}`;
  useEffect(() => setData(null), [m.id]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .analysis(m.id)
        .then((d) => alive && setData(d))
        .catch(() => {});
    load();
    // structure updates on every candle close; refresh at least once a minute
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [m.id, stamp]);
  return data;
}

function MarketPicker({ s, m, symbols, timeframes, onPick }: { s: StrategyView; m: ScenarioView; symbols: string[]; timeframes: Timeframe[]; onPick: (symbol: string, tf: Timeframe) => void }) {
  const active = s.scenarios.filter((x) => x.position || x.pending);
  return (
    <div className="mpick">
      <div className="mpick-coins" role="tablist" aria-label="Coin">
        {symbols.map((sym) => {
          const open = s.scenarios.some((x) => x.symbol === sym && x.position);
          return (
            <button key={sym} role="tab" aria-selected={m.symbol === sym} className={`coin ${m.symbol === sym ? 'on' : ''}`} onClick={() => onPick(sym, m.timeframe)}>
              {base(sym)}
              {open && <span className="dot live" />}
            </button>
          );
        })}
      </div>
      <Segmented value={m.timeframe} onChange={(tf) => onPick(m.symbol, tf)} options={timeframes.map((tf) => ({ value: tf, label: tf }))} />
      {active.length > 0 && (
        <div className="mpick-active">
          <span className="faint">Active:</span>
          {active.slice(0, 6).map((x) => (
            <button key={x.id} className={`chip-mini ${x.position ? (x.position.side === 'long' ? 'up' : 'down') : ''}`} onClick={() => onPick(x.symbol, x.timeframe)}>
              {base(x.symbol)} {x.timeframe}
            </button>
          ))}
        </div>
      )}
      <HideButton id="markets" className="strip-hide" />
    </div>
  );
}

const LAYER_LABELS: { key: keyof OverlayLayers; label: string }[] = [
  { key: 'structure', label: 'Structure' },
  { key: 'zones', label: 'Zones' },
  { key: 'liquidity', label: 'Liquidity' },
  { key: 'trades', label: 'Trades' },
];

function ChartPanel({ s, m, analysis }: { s: StrategyView; m: ScenarioView; analysis: Analysis | null }) {
  const { trades } = useTrades();
  const [layers, setLayers] = useState<OverlayLayers>(() => JSON.parse(localStorage.getItem('sustain.layers') ?? 'null') ?? { structure: true, zones: true, liquidity: true, trades: true });
  const [last, setLast] = useState<number | null>(null);
  useEffect(() => localStorage.setItem('sustain.layers', JSON.stringify(layers)), [layers]);
  useEffect(() => setLast(null), [m.id]);
  const mine = useMemo(() => trades.filter((t) => t.scenarioId === m.id), [trades, m.id]);
  void s;
  return (
    <section className="panel chart-panel">
      <div className="chart-head">
        <div className="row" style={{ gap: 10 }}>
          <span className="symbol">
            {base(m.symbol)}
            <span className="faint">/USDT</span>
          </span>
          <span className="pill outline">{m.timeframe}</span>
          <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>
            {price(last ?? m.lastPrice)}
          </span>
        </div>
        <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
          <Layers size={14} className="faint" />
          <div className="seg">
            {LAYER_LABELS.map((l) => (
              <button key={l.key} className={layers[l.key] ? 'on' : ''} onClick={() => setLayers({ ...layers, [l.key]: !layers[l.key] })} aria-pressed={layers[l.key]}>
                {l.label}
              </button>
            ))}
          </div>
          <HideButton id="chart" />
        </div>
      </div>
      <div className="chart-body">
        <CandleChart symbol={m.symbol} tf={m.timeframe} overlays={analysis?.overlays} position={m.position} pending={m.pending} trades={mine} layers={layers} onLastPrice={setLast} />
        <div className="chart-key">
          <span>
            <i style={{ background: 'var(--up)', opacity: 0.5 }} />
            Demand
          </span>
          <span>
            <i style={{ background: 'var(--down)', opacity: 0.5 }} />
            Supply
          </span>
          <span>
            <i style={{ background: 'var(--info)', opacity: 0.5 }} />
            Imbalance
          </span>
          <span>
            <i style={{ background: 'var(--brand)', height: 2 }} />
            Shift
          </span>
          <span>
            <i style={{ borderTop: '1px dashed var(--down)', background: 'none', height: 0 }} />
            Liquidity
          </span>
        </div>
      </div>
    </section>
  );
}

function DetailsPanel({ s, m, checklist, warming }: { s: StrategyView; m: ScenarioView; checklist: ChecklistItem[]; warming: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const b = m.backtest;
  const row = (k: string, live: string, bt: string, lt = '', btt = '') => (
    <div className="vs-row">
      <span className="muted">{k}</span>
      <span className={`num ${lt}`}>{live}</span>
      <span className={`num ${btt}`}>{bt}</span>
    </div>
  );
  return (
    <aside className="panel bot-panel">
      <div className="panel-head">
        <h2>
          {base(m.symbol)} {m.timeframe}
        </h2>
        <StatusPill status={m.status} />
        <div className="actions">
          <HideButton id="details" />
        </div>
      </div>
      <div className="scroll grow" style={{ padding: 14 }}>
        <div className="status-text">{m.statusText}</div>
        <div className="balance-block">
          <div>
            <div className="faint" style={{ fontSize: 11.5 }}>
              This market's share
            </div>
            <div className="num" style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {money(m.equity)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className={`num ${tone(m.live.netPnl)}`} style={{ fontWeight: 600 }}>
              {signedMoney(m.live.netPnl)}
            </div>
            <div className="faint num" style={{ fontSize: 11.5 }}>
              of {money(m.capital)} · {s.scenarios.length} markets share {money(s.capital, 0)}
            </div>
          </div>
        </div>

        <div className="section-label" style={{ marginTop: 18 }}>
          <Target size={12} />
          Entry checklist
        </div>
        <Checklist items={checklist} warming={warming} />

        {(m.position || m.pending) && (
          <>
            <div className="section-label" style={{ marginTop: 18 }}>
              <CircleDot size={12} />
              {m.position ? 'Open position' : 'Resting order'}
            </div>
            <Ticket m={m} onClose={() => setConfirm(true)} />
          </>
        )}

        <div className="section-label" style={{ marginTop: 18 }}>
          <Activity size={12} />
          This market: live vs backtest
        </div>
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
        </div>
      </div>
      {confirm && (
        <Confirm
          title="Close position at market?"
          message="Manual closes are logged in the journal as discretionary exits. The strategy's edge can only be measured if you let it run."
          confirm="Close position"
          danger
          onConfirm={() => act(() => api.closePosition(m.id), 'Position closed')}
          onClose={() => setConfirm(false)}
        />
      )}
    </aside>
  );
}

export function Checklist({ items, warming }: { items: ChecklistItem[]; warming?: boolean }) {
  if (warming || !items.length)
    return (
      <div className="stack" style={{ gap: 8 }}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton" style={{ height: 18 }} />
        ))}
      </div>
    );
  const firstOpen = items.findIndex((i) => !i.done);
  return (
    <ol className="checklist">
      {items.map((it, i) => (
        <li key={it.key} className={it.done ? 'done' : i === firstOpen ? 'next' : ''}>
          <span className="ck">{it.done ? <CircleCheck size={16} /> : i === firstOpen ? <CircleDot size={16} /> : <Circle size={16} />}</span>
          <div className="grow">
            <div className="lbl">{it.label}</div>
            {it.detail && <div className="det num">{it.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Ticket({ m, onClose }: { m: ScenarioView; onClose: () => void }) {
  const p = m.position;
  const o = m.pending;
  const src = p ?? o!;
  const long = src.side === 'long';
  const risk = Math.abs(src.entry - src.sl);
  const lastPrice = m.lastPrice ?? src.entry;
  const progressR = p ? ((lastPrice - p.entry) * (long ? 1 : -1)) / risk : 0;
  const target = Math.abs(src.tp - src.entry) / risk || 1;
  const span = 1 + target;
  const pos = Math.max(0, Math.min(1, (progressR + 1) / span));
  const zero = 1 / span;
  return (
    <div className="ticket">
      <div className="row between">
        <span className={`pill ${long ? 'up' : 'down'}`}>{long ? 'Long' : 'Short'}</span>
        {p ? (
          <span className={`num ${tone(m.unrealized)}`} style={{ fontWeight: 600 }}>
            {signedMoney(m.unrealized)} <span style={{ fontWeight: 500 }}>({signedR(progressR)})</span>
          </span>
        ) : (
          <span className="faint" style={{ fontSize: 11.5 }}>
            Expires {dateTime(o!.expiresAt)}
          </span>
        )}
      </div>
      <div className="ticket-grid num">
        <span className="faint">Entry</span>
        <span>{price(src.entry)}</span>
        <span className="faint">Stop</span>
        <span className="down">{price(src.sl)}</span>
        <span className="faint">Target</span>
        <span className="up">{price(src.tp)}</span>
        {p && (
          <>
            <span className="faint">At risk</span>
            <span>{money(p.riskAmount)}</span>
            <span className="faint">Open for</span>
            <span>{duration(Date.now() - p.openedAt)}</span>
          </>
        )}
      </div>
      {p && (
        <div className="r-progress" aria-label={`Trade at ${progressR.toFixed(2)}R`}>
          <div className="track">
            <span className="risk" style={{ width: `${zero * 100}%` }} />
            <span className="reward" style={{ left: `${zero * 100}%`, right: 0 }} />
            <span className="marker" style={{ left: `${pos * 100}%` }} />
          </div>
          <div className="row between faint num" style={{ fontSize: 10.5, marginTop: 4 }}>
            <span>−1R</span>
            <span>0</span>
            <span>+{target.toFixed(1)}R</span>
          </div>
        </div>
      )}
      <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
        {src.reason}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {p ? (
          <button className="btn sm danger block" onClick={onClose}>
            <X size={13} /> Close at market
          </button>
        ) : (
          <button className="btn sm block" onClick={() => act(() => api.cancelOrder(m.id), 'Order cancelled')}>
            <Ban size={13} /> Cancel order
          </button>
        )}
      </div>
    </div>
  );
}

type BottomTab = 'activity' | 'positions' | 'history';

const LEVEL_STYLE: Record<LogEvent['level'], string> = {
  info: 'var(--text-3)',
  signal: 'var(--brand)',
  trade: 'var(--info)',
  win: 'var(--up)',
  loss: 'var(--down)',
  warn: 'var(--warn)',
};

function BottomPanel({ s, m, notes, onPick }: { s: StrategyView; m: ScenarioView; notes: LogEvent[]; onPick: (symbol: string, tf: Timeframe) => void }) {
  const log = useStore((x) => x.snap?.log ?? []);
  const [tab, setTab] = useState<BottomTab>('activity');
  const [scope, setScope] = useState<'market' | 'all'>('market');
  const { trades } = useTrades();
  const open = s.scenarios.filter((x) => x.position || x.pending);
  const events =
    scope === 'market'
      ? notes
      : log
          .filter((l) => l.strategyId === s.id)
          .slice()
          .reverse();
  const mine = trades.filter((t) => t.strategyId === s.id && (scope === 'all' || t.scenarioId === m.id)).sort((a, b) => b.closedAt - a.closedAt);
  const label = (id: string | null) => {
    const x = s.scenarios.find((y) => y.id === id);
    return x ? `${base(x.symbol)} ${x.timeframe}` : '';
  };

  return (
    <section className="panel bottom-panel">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'activity', label: 'Activity' },
          { value: 'positions', label: 'Positions & orders', count: open.length },
          { value: 'history', label: 'Trade history', count: mine.length },
        ]}
        right={
          <>
            {tab !== 'positions' && (
              <Segmented
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'market', label: `${base(m.symbol)} ${m.timeframe}` },
                  { value: 'all', label: 'All markets' },
                ]}
              />
            )}
            <HideButton id="activity" />
          </>
        }
      />
      <div className="scroll grow">
        {tab === 'activity' &&
          (events.length ? (
            <ul className="log">
              {events.map((l) => (
                <li key={l.id}>
                  <span className="mono faint">{time(l.t)}</span>
                  <span className="lvl" style={{ background: LEVEL_STYLE[l.level] }} />
                  {scope === 'all' && l.scenarioId && <span className="who">{label(l.scenarioId)}</span>}
                  <span className="msg">{l.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={<Activity size={18} />} title="Quiet for now">
              The strategy narrates what it sees here: structure breaks, zones, sweeps, orders and exits.
            </Empty>
          ))}
        {tab === 'positions' &&
          (open.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Type</th>
                  <th>Side</th>
                  <th className="r">Entry</th>
                  <th className="r">Stop</th>
                  <th className="r">Target</th>
                  <th className="r">Price</th>
                  <th className="r">P&L</th>
                </tr>
              </thead>
              <tbody>
                {open.map((x) => {
                  const o = x.position ?? x.pending!;
                  return (
                    <tr key={x.id} className={`clickable ${x.id === m.id ? 'selected' : ''}`} onClick={() => onPick(x.symbol, x.timeframe)}>
                      <td>
                        <b>{base(x.symbol)}</b> <span className="faint">{x.timeframe}</span>
                      </td>
                      <td className="muted">{x.position ? 'Position' : 'Limit order'}</td>
                      <td className={o.side === 'long' ? 'up' : 'down'}>{o.side === 'long' ? 'Long' : 'Short'}</td>
                      <td className="r">{price(o.entry)}</td>
                      <td className="r down">{price(o.sl)}</td>
                      <td className="r up">{price(o.tp)}</td>
                      <td className="r">{price(x.lastPrice)}</td>
                      <td className={`r ${tone(x.unrealized)}`}>{x.position ? signedMoney(x.unrealized) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Radar size={18} />} title="No open positions">
              It only enters when every item on its checklist lines up. No FOMO, no guessing.
            </Empty>
          ))}
        {tab === 'history' &&
          (mine.length ? (
            <table className="table">
              <thead>
                <tr>
                  {scope === 'all' && <th>Market</th>}
                  <th>Closed</th>
                  <th>Side</th>
                  <th className="r">Entry</th>
                  <th className="r">Exit</th>
                  <th>Exit</th>
                  <th className="r">Held</th>
                  <th className="r">R</th>
                  <th className="r">P&L</th>
                </tr>
              </thead>
              <tbody>
                {mine.map((t) => (
                  <tr key={t.id}>
                    {scope === 'all' && (
                      <td>
                        <b>{base(t.symbol)}</b> <span className="faint">{t.timeframe}</span>
                      </td>
                    )}
                    <td className="muted">{dateTime(t.closedAt)}</td>
                    <td className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
                    <td className="r">{price(t.entry)}</td>
                    <td className="r">{price(t.exit)}</td>
                    <td className="muted">{t.exitReason === 'tp' ? 'Target' : t.exitReason === 'sl' ? 'Stop' : 'Manual'}</td>
                    <td className="r muted">{duration(t.closedAt - t.openedAt)}</td>
                    <td className={`r ${tone(t.r)}`}>{signedR(t.r)}</td>
                    <td className={`r ${tone(t.pnl)}`}>{signedMoney(t.pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Activity size={18} />} title="No closed trades yet">
              Closed trades land here and in the Journal tab, ready for review.
            </Empty>
          ))}
      </div>
    </section>
  );
}
