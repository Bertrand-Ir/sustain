import { ArrowLeft, BookOpenText, CircleCheck, Flag, NotebookPen } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Candle, Emotion, StrategyView, Trade } from '../../../shared/types';
import { TF_MS } from '../../../shared/types';
import { CandleChart } from '../../components/chart/CandleChart';
import { AllHidden, HideButton, Pane, Split } from '../../components/Layout';
import { Empty, Segmented } from '../../components/ui';
import { api } from '../../lib/api';
import { base, dateTime, duration, money, price, signedMoney, signedR, tone } from '../../lib/format';
import { useVisible } from '../../lib/layout';
import { SAMPLE_TARGET } from '../../lib/readiness';
import { act, useStore } from '../../lib/store';
import { useIsMobile } from '../../lib/useMedia';
import { useTrades } from '../../lib/useTrades';

const EMOTIONS: { value: Emotion; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'confident', label: 'Confident' },
  { value: 'anxious', label: 'Anxious' },
  { value: 'fomo', label: 'FOMO' },
  { value: 'greedy', label: 'Greedy' },
  { value: 'frustrated', label: 'Frustrated' },
  { value: 'bored', label: 'Bored' },
];

export function JournalTab({ s }: { s: StrategyView }) {
  const meta = useStore((x) => x.meta)!;
  const { trades: all, loaded, patch } = useTrades();
  const [filter, setFilter] = useState<'all' | 'todo' | 'win' | 'loss'>('all');
  const [coin, setCoin] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const mobile = useIsMobile();
  const trades = useMemo(() => all.filter((t) => t.strategyId === s.id).sort((a, b) => b.closedAt - a.closedAt), [all, s.id]);
  const list = trades.filter((t) => (coin === 'all' || t.symbol === coin) && (filter === 'todo' ? !t.reviewed : filter === 'win' ? t.pnl > 0 : filter === 'loss' ? t.pnl <= 0 : true));
  const current = trades.find((t) => t.id === selected) ?? list[0] ?? null;
  const reviewed = trades.filter((t) => t.reviewed).length;
  const days = Math.floor((Date.now() - s.createdAt) / 86_400_000);

  const vList = useVisible('trades');
  const vReview = useVisible('review');
  const detail = mobile && detailOpen && vReview;
  const showList = vList && !detail;
  const showReview = vReview && (!mobile || detail);

  return (
    <div className="journal">
      {!detail && (
        <div className="evidence panel">
          <Meter label="Trades logged" value={`${trades.length}`} of={`/ ${SAMPLE_TARGET}`} progress={trades.length / SAMPLE_TARGET} />
          <Meter label="Reviewed" value={`${trades.length ? Math.round((reviewed / trades.length) * 100) : 0}%`} of={`${reviewed} of ${trades.length}`} progress={trades.length ? reviewed / trades.length : 0} color="var(--up)" />
          <Meter label="Days on demo" value={`${days}`} of="/ 30" progress={days / 30} />
          <p className="faint hide-sm">The playbook: 100 trades with notes on how you felt, over at least 30 days, before risking real money.</p>
        </div>
      )}
      {showList || showReview ? (
        <Split id="body" className="fill">
          {showList && (
            <Pane id="trades" defaultSize={380} minSize={260} maxSize="60%">
              <section className="panel journal-list">
                <div className="panel-head">
                  <NotebookPen size={15} className="faint" />
                  <h2>Trades</h2>
                  <div className="actions">
                    <select className="select sm" value={coin} onChange={(e) => setCoin(e.target.value)} aria-label="Coin">
                      <option value="all">All coins</option>
                      {meta.symbols.map((x) => (
                        <option key={x} value={x}>
                          {base(x)}
                        </option>
                      ))}
                    </select>
                    <HideButton id="trades" />
                  </div>
                </div>
                <div className="journal-filter">
                  <Segmented
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'todo', label: `To review${trades.length - reviewed ? ` · ${trades.length - reviewed}` : ''}` },
                      { value: 'win', label: 'Wins' },
                      { value: 'loss', label: 'Losses' },
                    ]}
                  />
                </div>
                <div className="scroll grow">
                  {!loaded ? null : list.length ? (
                    <ul className="trade-list">
                      {list.map((t) => (
                        <li key={t.id}>
                          <button
                            className={current?.id === t.id ? 'on' : ''}
                            onClick={() => {
                              setSelected(t.id);
                              if (mobile && vReview) {
                                setDetailOpen(true);
                                window.scrollTo({ top: 0 });
                              }
                            }}
                          >
                            <span className={`side-dot ${t.side === 'long' ? 'up' : 'down'}`}>{t.side === 'long' ? '▲' : '▼'}</span>
                            <div className="grow" style={{ textAlign: 'left', minWidth: 0 }}>
                              <div className="row between">
                                <span style={{ fontWeight: 500 }}>
                                  {base(t.symbol)} <span className="faint">{t.timeframe}</span>
                                </span>
                                <span className={`num ${tone(t.r)}`} style={{ fontWeight: 600 }}>
                                  {signedR(t.r)}
                                </span>
                              </div>
                              <div className="row between faint" style={{ fontSize: 11.5 }}>
                                <span>
                                  {t.side === 'long' ? 'Long' : 'Short'} · {dateTime(t.closedAt)}
                                </span>
                                {t.reviewed ? <CircleCheck size={13} className="up" /> : <span className="todo-dot" title="Not reviewed" />}
                              </div>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty icon={<BookOpenText size={18} />} title={trades.length ? 'Nothing in this filter' : 'No trades yet'}>
                      {trades.length ? 'Try another filter.' : 'Every closed trade of this strategy lands here with a replay of the setup. Review each one: what did it see, and how did you feel watching it?'}
                    </Empty>
                  )}
                </div>
              </section>
            </Pane>
          )}
          {showReview && (
            <Pane id="review" minSize={360}>
              {current ? (
                <TradeReview key={current.id} trade={current} onSaved={patch} onBack={mobile ? () => setDetailOpen(false) : undefined} />
              ) : (
                <section className="panel journal-detail">
                  <div className="panel-head">
                    <Flag size={15} className="faint" />
                    <h2>Trade review</h2>
                    <div className="actions">
                      <HideButton id="review" />
                    </div>
                  </div>
                  <Empty icon={<Flag size={18} />} title="Log 100 trades">
                    One setup, 100 trades with notes before going live. Sustain captures each setup for you; you add the reflection.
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

function Meter({ label, value, of, progress, color }: { label: string; value: string; of: string; progress: number; color?: string }) {
  return (
    <div className="meter">
      <span className="faint">{label}</span>
      <span className="num">
        <b>{value}</b> <span className="faint">{of}</span>
      </span>
      <div className="bar" style={{ height: 4 }}>
        <span style={{ width: `${Math.min(1, progress) * 100}%`, background: color }} />
      </div>
    </div>
  );
}

function TradeReview({ trade, onSaved, onBack }: { trade: Trade; onSaved: (t: Trade) => void; onBack?: () => void }) {
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [note, setNote] = useState(trade.note ?? '');
  const [emotion, setEmotion] = useState<Emotion | undefined>(trade.emotion);
  const dirty = note !== (trade.note ?? '') || emotion !== trade.emotion;

  useEffect(() => {
    const tf = TF_MS[trade.timeframe];
    api
      .candles(trade.symbol, trade.timeframe, 220, Math.min(Date.now(), trade.closedAt + tf * 40))
      .then(setCandles)
      .catch(() => setCandles([]));
  }, [trade]);

  const save = async (extra?: Partial<Trade>) => {
    const t = await act(() => api.annotate(trade.id, { note, emotion, ...extra }), extra?.reviewed ? 'Marked as reviewed' : 'Journal saved');
    if (t) onSaved(t);
  };

  const zoneOverlay = trade.zone
    ? {
        swings: [],
        levels: [],
        markers: [],
        zones: [
          {
            id: 'z',
            t1: trade.zone.t1,
            t2: trade.closedAt,
            top: trade.zone.top,
            bottom: trade.zone.bottom,
            kind: trade.side === 'long' ? ('demand' as const) : ('supply' as const),
            state: 'mitigated' as const,
            label: 'Setup zone',
          },
        ],
      }
    : null;

  return (
    <section className="panel journal-detail">
      <div className="panel-head review-head">
        {onBack && (
          <button className="icon-btn sm" onClick={onBack} aria-label="Back to trades">
            <ArrowLeft size={16} />
          </button>
        )}
        <h2>
          {trade.side === 'long' ? 'Long' : 'Short'} {base(trade.symbol)} · {trade.timeframe}
        </h2>
        <span className={`pill ${trade.pnl > 0 ? 'up' : 'down'}`}>{trade.exitReason === 'tp' ? 'Target hit' : trade.exitReason === 'sl' ? 'Stopped out' : 'Closed manually'}</span>
        <div className="actions">
          <span className={`num ${tone(trade.pnl)}`} style={{ fontWeight: 600, fontSize: 14 }}>
            {signedMoney(trade.pnl)} · {signedR(trade.r)}
          </span>
          <HideButton id="review" />
        </div>
      </div>
      <Split id="review" orientation="vertical" inner>
        <Pane id="review-chart" defaultSize="46%" minSize={160} mobileHeight="52dvh">
          <div className="review-chart">
            {candles ? (
              <CandleChart
                symbol={trade.symbol}
                tf={trade.timeframe}
                candles={candles}
                trades={[trade]}
                overlays={zoneOverlay}
                focus={{ from: trade.openedAt, to: trade.closedAt }}
                layers={{ structure: false, zones: true, liquidity: false, trades: true }}
              />
            ) : (
              <div className="skeleton" style={{ position: 'absolute', inset: 12 }} />
            )}
          </div>
        </Pane>
        <Pane id="review-notes" minSize={120}>
          <div className="review-body scroll">
            <div className="review-facts num">
              <div>
                <span className="faint">Entry</span>
                {price(trade.entry)}
              </div>
              <div>
                <span className="faint">Stop</span>
                <span className="down">{price(trade.sl)}</span>
              </div>
              <div>
                <span className="faint">Target</span>
                <span className="up">{price(trade.tp)}</span>
              </div>
              <div>
                <span className="faint">Exit</span>
                {price(trade.exit)}
              </div>
              <div>
                <span className="faint">Held</span>
                {duration(trade.closedAt - trade.openedAt)}
              </div>
              <div>
                <span className="faint">Fees</span>
                {money(trade.fees)}
              </div>
            </div>
            <div className="faint" style={{ fontSize: 12, margin: '12px 0 14px' }}>
              Setup: {trade.reason}. Opened {dateTime(trade.openedAt)}, closed {dateTime(trade.closedAt)}.
            </div>
            <div className="section-label">How did you feel watching this trade?</div>
            <div className="emotions">
              {EMOTIONS.map((e) => (
                <button key={e.value} className={`chip ${emotion === e.value ? 'on' : ''}`} onClick={() => setEmotion(emotion === e.value ? undefined : e.value)}>
                  {e.label}
                </button>
              ))}
            </div>
            <div className="section-label" style={{ marginTop: 16 }}>
              Notes
            </div>
            <textarea className="input" placeholder="Did every rule line up? Would you have taken it manually? What would you do differently?" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <button className="btn" disabled={!dirty} onClick={() => save()}>
                Save notes
              </button>
              <button className={`btn ${trade.reviewed ? '' : 'primary'}`} onClick={() => save({ reviewed: !trade.reviewed })}>
                <CircleCheck size={14} />
                {trade.reviewed ? 'Reviewed' : 'Mark reviewed'}
              </button>
            </div>
          </div>
        </Pane>
      </Split>
    </section>
  );
}
