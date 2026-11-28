import { Activity, Ban, Circle, CircleCheck, CircleDot, Layers, Pause, Play, Plus, Radar, Settings2, Target, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { BotView, ChecklistItem, LogEvent, Overlays } from '../../shared/types';
import { BotEditor } from '../components/BotEditor';
import { CandleChart } from '../components/chart/CandleChart';
import { AllHidden, HideButton, Pane, Split } from '../components/Layout';
import { useVisible } from '../lib/layout';
import type { OverlayLayers } from '../components/chart/overlayPrimitive';
import { Confirm, Empty, StatusPill, StrategyTag, Switch, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { base, dateTime, duration, money, pf, price, signedMoney, signedPct, signedR, time, tone } from '../lib/format';
import { readiness } from '../lib/readiness';
import { act, useStore } from '../lib/store';
import { useTrades } from '../lib/useTrades';

export function Terminal() {
  const snap = useStore((s) => s.snap);
  const botId = useStore((s) => s.botId);
  const selectBot = useStore((s) => s.selectBot);
  const [editor, setEditor] = useState<'new' | 'edit' | null>(null);
  const bot = snap?.bots.find((b) => b.config.id === botId) ?? snap?.bots[0];
  const showBots = useVisible('bots');
  const showChart = useVisible('chart');
  const showActivity = useVisible('activity');
  const showDetails = useVisible('details');

  if (!snap) return <TerminalSkeleton />;

  return (
    <div className="terminal">
      {showBots && (
        <div className="bot-strip">
          {snap.bots.map((b) => (
            <BotChip key={b.config.id} bot={b} active={b.config.id === bot?.config.id} onClick={() => selectBot(b.config.id)} />
          ))}
          <button className="bot-chip add" onClick={() => setEditor('new')}>
            <Plus size={15} />
            Deploy bot
          </button>
          <HideButton id="bots" className="strip-hide" />
        </div>
      )}
      {bot ? (
        showChart || showActivity || showDetails ? (
          <Split id="main" className="fill">
            {(showChart || showActivity) && (
              <Pane id="left" minSize={320}>
                <Split id="left" orientation="vertical">
                  {showChart && (
                    <Pane id="chart" minSize={160} mobileHeight="62dvh">
                      <ChartPanel bot={bot} />
                    </Pane>
                  )}
                  {showActivity && (
                    <Pane id="activity" defaultSize={236} minSize={110} mobileHeight="420px">
                      <BottomPanel bot={bot} />
                    </Pane>
                  )}
                </Split>
              </Pane>
            )}
            {showDetails && (
              <Pane id="details" defaultSize={320} minSize={240} maxSize="60%">
                <BotPanel bot={bot} onEdit={() => setEditor('edit')} />
              </Pane>
            )}
          </Split>
        ) : (
          <AllHidden />
        )
      ) : (
        <div className="panel" style={{ flex: 1 }}>
          <Empty icon={<Radar size={18} />} title="No bots deployed">
            Deploy a strategy to start analysing the market on your demo account.
            <div style={{ marginTop: 12 }}>
              <button className="btn primary" onClick={() => setEditor('new')}>
                <Plus size={15} /> Deploy bot
              </button>
            </div>
          </Empty>
        </div>
      )}
      {editor && <BotEditor bot={editor === 'edit' ? bot : undefined} onClose={() => setEditor(null)} />}
    </div>
  );
}

function BotChip({ bot, active, onClick }: { bot: BotView; active: boolean; onClick: () => void }) {
  const ret = bot.config.allocation ? ((bot.state.equity - bot.config.allocation) / bot.config.allocation) * 100 : 0;
  const s = bot.state.status;
  const dotColor = s === 'in-position' ? 'var(--up)' : s === 'armed' ? 'var(--brand)' : s === 'paused' ? 'var(--text-3)' : s === 'halted' ? 'var(--warn)' : s === 'error' ? 'var(--down)' : 'var(--info)';
  return (
    <button className={`bot-chip ${active ? 'on' : ''}`} onClick={onClick}>
      <StrategyTag id={bot.config.strategyId} size={20} />
      <span className="ellipsis" style={{ maxWidth: 170, fontWeight: 500 }}>
        {bot.config.name}
      </span>
      <span className="faint" style={{ fontSize: 11.5 }}>
        {base(bot.config.symbol)} · {bot.config.timeframe}
      </span>
      <span className={`num ${tone(ret)}`} style={{ fontSize: 12, fontWeight: 600 }}>
        {signedPct(ret)}
      </span>
      <span className={s === 'watching' || s === 'warming' ? 'pulse' : ''} style={{ width: 7, height: 7, borderRadius: 4, background: dotColor }} title={bot.state.statusText} />
    </button>
  );
}

const LAYER_LABELS: { key: keyof OverlayLayers; label: string }[] = [
  { key: 'structure', label: 'Structure' },
  { key: 'zones', label: 'Zones' },
  { key: 'liquidity', label: 'Liquidity' },
  { key: 'trades', label: 'Trades' },
];

function useAnalysis(bot: BotView) {
  const [data, setData] = useState<{ overlays: Overlays; checklist: ChecklistItem[]; warming: boolean } | null>(null);
  const id = bot.config.id;
  const stamp = bot.state.lastCandleAt;
  const status = bot.state.status;
  useEffect(() => {
    let alive = true;
    api
      .analysis(id)
      .then((d) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, stamp, status, bot.config.params]);
  useEffect(() => setData(null), [id]);
  return data;
}

function ChartPanel({ bot }: { bot: BotView }) {
  const analysis = useAnalysis(bot);
  const { trades } = useTrades();
  const [layers, setLayers] = useState<OverlayLayers>(() => JSON.parse(localStorage.getItem('sustain.layers') ?? 'null') ?? { structure: true, zones: true, liquidity: true, trades: true });
  const [last, setLast] = useState<number | null>(null);
  useEffect(() => localStorage.setItem('sustain.layers', JSON.stringify(layers)), [layers]);
  useEffect(() => setLast(null), [bot.config.id]);
  const botTrades = useMemo(() => trades.filter((t) => t.botId === bot.config.id), [trades, bot.config.id]);
  const p = last ?? bot.state.lastPrice;

  return (
    <section className="panel chart-panel">
      <div className="chart-head">
        <div className="row" style={{ gap: 10 }}>
          <span className="symbol">
            {base(bot.config.symbol)}
            <span className="faint">/USDT</span>
          </span>
          <span className="pill outline">{bot.config.timeframe}</span>
          <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>
            {price(p)}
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
        <CandleChart symbol={bot.config.symbol} tf={bot.config.timeframe} overlays={analysis?.overlays} position={bot.state.position} pending={bot.state.pending} trades={botTrades} layers={layers} onLastPrice={setLast} />
        <ChartKey />
      </div>
    </section>
  );
}

function ChartKey() {
  return (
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
  );
}

function BotPanel({ bot, onEdit }: { bot: BotView; onEdit: () => void }) {
  const meta = useStore((s) => s.meta);
  const snap = useStore((s) => s.snap)!;
  const go = useStore((s) => s.go);
  const [confirm, setConfirm] = useState<'close' | null>(null);
  const sMeta = meta?.strategies.find((s) => s.id === bot.config.strategyId);
  const st = bot.state;
  const m = st.metrics;
  const bt = bot.backtest;
  const ready = readiness(bot, snap.account.createdAt);
  const ret = bot.config.allocation ? ((st.equity - bot.config.allocation) / bot.config.allocation) * 100 : 0;

  return (
    <aside className="panel bot-panel">
      <div className="panel-head" style={{ alignItems: 'flex-start', paddingTop: 12, paddingBottom: 12 }}>
        <StrategyTag id={bot.config.strategyId} size={30} />
        <div className="grow">
          <div className="ellipsis" style={{ fontWeight: 600, fontSize: 14 }}>
            {bot.config.name}
          </div>
          <div className="faint" style={{ fontSize: 12 }}>
            {sMeta?.name} · {base(bot.config.symbol)} {bot.config.timeframe}
          </div>
        </div>
        <button className="icon-btn sm" onClick={onEdit} aria-label="Configure bot" data-tip="Configure" data-tip-pos="bottom">
          <Settings2 size={15} />
        </button>
        <HideButton id="details" />
      </div>

      <div className="scroll grow" style={{ padding: 14 }}>
        <div className="row between" style={{ marginBottom: 12 }}>
          <StatusPill status={st.status} />
          <label className="row" style={{ gap: 8, fontSize: 12, color: 'var(--text-2)', cursor: 'pointer' }}>
            {bot.config.enabled ? <Play size={13} /> : <Pause size={13} />}
            {bot.config.enabled ? 'Trading' : 'Paused'}
            <Switch on={bot.config.enabled} onChange={(v) => act(() => api.updateBot(bot.config.id, { enabled: v }), v ? 'Bot resumed' : 'Bot paused')} label="Bot trading" />
          </label>
        </div>
        <div className="status-text">{st.statusText}</div>

        <div className="balance-block">
          <div>
            <div className="faint" style={{ fontSize: 11.5 }}>
              Bot equity
            </div>
            <div className="num" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {money(st.equity)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className={`num ${tone(ret)}`} style={{ fontWeight: 600 }}>
              {signedPct(ret)}
            </div>
            <div className="faint num" style={{ fontSize: 11.5 }}>
              of {money(bot.config.allocation, 0)} allocated
            </div>
          </div>
        </div>

        <div className="section-label" style={{ marginTop: 18 }}>
          <Target size={12} />
          Entry checklist
        </div>
        <Checklist items={st.checklist} warming={st.status === 'warming'} />

        {(st.position || st.pending) && (
          <>
            <div className="section-label" style={{ marginTop: 18 }}>
              <CircleDot size={12} />
              {st.position ? 'Open position' : 'Resting order'}
            </div>
            <TradeTicket bot={bot} onClose={() => setConfirm('close')} />
          </>
        )}

        <div className="section-label" style={{ marginTop: 18 }}>
          <Activity size={12} />
          Live vs backtest
        </div>
        <div className="vs-table">
          <div className="vs-row head">
            <span />
            <span>Live</span>
            <span>Backtest</span>
          </div>
          <VsRow label="Trades" live={String(m.trades)} bt={bt ? String(bt.metrics.trades) : '—'} />
          <VsRow label="Win rate" live={m.trades ? `${(m.winRate * 100).toFixed(0)}%` : '—'} bt={bt ? `${(bt.metrics.winRate * 100).toFixed(0)}%` : '—'} />
          <VsRow label="Expectancy" live={m.trades ? signedR(m.expectancyR) : '—'} bt={bt ? signedR(bt.metrics.expectancyR) : '—'} liveTone={tone(m.expectancyR)} btTone={bt ? tone(bt.metrics.expectancyR) : ''} />
          <VsRow label="Profit factor" live={m.trades ? pf(m.profitFactor) : '—'} bt={bt ? pf(bt.metrics.profitFactor) : '—'} />
          <VsRow label="Max drawdown" live={`${m.maxDrawdownPct.toFixed(1)}%`} bt={bt ? `${bt.metrics.maxDrawdownPct.toFixed(1)}%` : '—'} />
        </div>
        {bt?.running && (
          <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
            Backtest running…
          </div>
        )}

        <button className="readiness-card" onClick={() => go('arena')}>
          <div className="row between">
            <span style={{ fontWeight: 600, fontSize: 12.5 }}>Go-live readiness</span>
            <span className={`pill ${ready.verdict.tone}`}>{ready.verdict.label}</span>
          </div>
          <div className="bar" style={{ marginTop: 10 }}>
            {ready.criteria.map((c) => (
              <span key={c.key} style={{ flex: 1, background: c.pass ? 'var(--up)' : 'var(--border-strong)' }} />
            ))}
          </div>
          <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
            {ready.passed} of {ready.criteria.length} gates passed
          </div>
        </button>
      </div>
      {confirm === 'close' && (
        <Confirm
          title="Close position at market?"
          message="Manual closes are logged in the journal as discretionary exits. The strategy's edge is only measurable if you let it run."
          confirm="Close position"
          danger
          onConfirm={() => act(() => api.closePosition(bot.config.id), 'Position closed')}
          onClose={() => setConfirm(null)}
        />
      )}
    </aside>
  );
}

function VsRow({ label, live, bt, liveTone, btTone }: { label: string; live: string; bt: string; liveTone?: string; btTone?: string }) {
  return (
    <div className="vs-row">
      <span className="muted">{label}</span>
      <span className={`num ${liveTone ?? ''}`}>{live}</span>
      <span className={`num ${btTone ?? ''}`}>{bt}</span>
    </div>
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

function TradeTicket({ bot, onClose }: { bot: BotView; onClose: () => void }) {
  const st = bot.state;
  const p = st.position;
  const o = st.pending;
  const src = p ?? o!;
  const long = src.side === 'long';
  const risk = Math.abs(src.entry - src.sl);
  const lastPrice = st.lastPrice ?? src.entry;
  const progressR = p ? ((lastPrice - p.entry) * (long ? 1 : -1)) / risk : 0;
  return (
    <div className="ticket">
      <div className="row between">
        <span className={`pill ${long ? 'up' : 'down'}`}>{long ? 'Long' : 'Short'}</span>
        {p ? (
          <span className={`num ${tone(st.unrealized)}`} style={{ fontWeight: 600 }}>
            {signedMoney(st.unrealized)} <span style={{ fontWeight: 500 }}>({signedR(progressR)})</span>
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
            <span className="faint">Size</span>
            <span>
              {p.qty.toPrecision(4)} {base(bot.config.symbol)}
            </span>
            <span className="faint">At risk</span>
            <span>{money(p.riskAmount)}</span>
            <span className="faint">Open for</span>
            <span>{duration(Date.now() - p.openedAt)}</span>
          </>
        )}
      </div>
      {p && <RProgress r={progressR} target={Math.abs(p.tp - p.entry) / risk || 1} />}
      <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
        {src.reason}
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        {p ? (
          <button className="btn sm danger block" onClick={onClose}>
            <X size={13} /> Close at market
          </button>
        ) : (
          <button className="btn sm block" onClick={() => act(() => api.cancelOrder(bot.config.id), 'Order cancelled')}>
            <Ban size={13} /> Cancel order
          </button>
        )}
      </div>
    </div>
  );
}

/** Where price sits between stop (−1R) and target (+nR). */
function RProgress({ r, target }: { r: number; target: number }) {
  const span = 1 + target;
  const pos = Math.max(0, Math.min(1, (r + 1) / span));
  const zero = 1 / span;
  return (
    <div className="r-progress" aria-label={`Trade at ${r.toFixed(2)}R`}>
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
  );
}

type BottomTab = 'activity' | 'positions' | 'history';

function BottomPanel({ bot }: { bot: BotView }) {
  const snap = useStore((s) => s.snap)!;
  const selectBot = useStore((s) => s.selectBot);
  const [tab, setTab] = useState<BottomTab>('activity');
  const [scope, setScope] = useState<'bot' | 'all'>('bot');
  const { trades } = useTrades();
  const open = snap.bots.filter((b) => b.state.position || b.state.pending);
  const log = (scope === 'bot' ? snap.log.filter((l) => l.botId === bot.config.id || l.botId === null) : snap.log).slice().reverse();
  const hist = (scope === 'bot' ? trades.filter((t) => t.botId === bot.config.id) : trades).slice().sort((a, b) => b.closedAt - a.closedAt);
  const botName = (id: string | null) => snap.bots.find((b) => b.config.id === id)?.config.name ?? 'System';

  return (
    <section className="panel bottom-panel">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'activity', label: 'Bot activity' },
          { value: 'positions', label: 'Positions & orders', count: open.length },
          { value: 'history', label: 'Trade history', count: hist.length },
        ]}
        right={
          <>
            {tab !== 'positions' && (
              <div className="seg">
                <button className={scope === 'bot' ? 'on' : ''} onClick={() => setScope('bot')}>
                  This bot
                </button>
                <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
                  All bots
                </button>
              </div>
            )}
            <HideButton id="activity" />
          </>
        }
      />
      <div className="scroll grow">
        {tab === 'activity' &&
          (log.length ? (
            <ul className="log">
              {log.map((l) => (
                <LogRow key={l.id} l={l} name={scope === 'all' ? botName(l.botId) : undefined} />
              ))}
            </ul>
          ) : (
            <Empty icon={<Activity size={18} />} title="Quiet for now">
              The bot narrates every decision here: structure breaks, zones, sweeps, orders and exits.
            </Empty>
          ))}
        {tab === 'positions' &&
          (open.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Bot</th>
                  <th>Market</th>
                  <th>Type</th>
                  <th>Side</th>
                  <th className="r">Entry</th>
                  <th className="r">Stop</th>
                  <th className="r">Target</th>
                  <th className="r">Mark</th>
                  <th className="r">P&L</th>
                </tr>
              </thead>
              <tbody>
                {open.map((b) => {
                  const s = b.state.position ?? b.state.pending!;
                  return (
                    <tr key={b.config.id} className="clickable" onClick={() => selectBot(b.config.id)}>
                      <td>
                        <span className="row">
                          <StrategyTag id={b.config.strategyId} size={18} />
                          {b.config.name}
                        </span>
                      </td>
                      <td>
                        {base(b.config.symbol)} · {b.config.timeframe}
                      </td>
                      <td className="muted">{b.state.position ? 'Position' : 'Limit order'}</td>
                      <td className={s.side === 'long' ? 'up' : 'down'}>{s.side === 'long' ? 'Long' : 'Short'}</td>
                      <td className="r">{price(s.entry)}</td>
                      <td className="r down">{price(s.sl)}</td>
                      <td className="r up">{price(s.tp)}</td>
                      <td className="r">{price(b.state.lastPrice)}</td>
                      <td className={`r ${tone(b.state.unrealized)}`}>{b.state.position ? signedMoney(b.state.unrealized) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Target size={18} />} title="No open positions">
              Bots only enter when every item on their checklist lines up. No FOMO, no guessing.
            </Empty>
          ))}
        {tab === 'history' &&
          (hist.length ? (
            <table className="table">
              <thead>
                <tr>
                  {scope === 'all' && <th>Bot</th>}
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
                {hist.map((t) => (
                  <tr key={t.id}>
                    {scope === 'all' && <td>{botName(t.botId)}</td>}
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
              Closed trades land here and in the journal, ready for review.
            </Empty>
          ))}
      </div>
    </section>
  );
}

const LEVEL_STYLE: Record<LogEvent['level'], string> = {
  info: 'var(--text-3)',
  signal: 'var(--brand)',
  trade: 'var(--info)',
  win: 'var(--up)',
  loss: 'var(--down)',
  warn: 'var(--warn)',
};

function LogRow({ l, name }: { l: LogEvent; name?: string }) {
  return (
    <li>
      <span className="mono faint">{time(l.t)}</span>
      <span className="lvl" style={{ background: LEVEL_STYLE[l.level] }} />
      {name && <span className="who">{name}</span>}
      <span className="msg">{l.message}</span>
    </li>
  );
}

function TerminalSkeleton() {
  return (
    <div className="terminal">
      <div className="bot-strip">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton" style={{ width: 220, height: 36 }} />
        ))}
      </div>
      <div className="panel" style={{ flex: 1 }}>
        <div className="skeleton" style={{ margin: 16, height: 'calc(100% - 32px)' }} />
      </div>
    </div>
  );
}
