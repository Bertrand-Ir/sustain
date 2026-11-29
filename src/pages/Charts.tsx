import { CandlestickChart, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ScenarioView, StrategyView, Timeframe } from '../../shared/types';
import { CandleChart, type BookEntry } from '../components/chart/CandleChart';
import { AllHidden, HideButton, Pane, Split } from '../components/Layout';
import { Empty, Segmented, StrategyTag, Switch } from '../components/ui';
import { base, price, signedMoney, signedR, tone } from '../lib/format';
import { useVisible } from '../lib/layout';
import { useStore } from '../lib/store';
import { styleOf } from '../lib/strategy';
import { useTrades } from '../lib/useTrades';

/** One strategy's open position or order on one market. */
interface Open {
  strategy: StrategyView;
  sc: ScenarioView;
}

/** Every strategy's open trades and orders, grouped by market id "SYMBOL:tf". */
function useOpenByMarket() {
  const strategies = useStore((s) => s.snap?.strategies);
  return useMemo(() => {
    const map = new Map<string, Open[]>();
    for (const st of strategies ?? [])
      for (const sc of st.scenarios) {
        if (!sc.position && !sc.pending) continue;
        const k = `${sc.symbol}:${sc.timeframe}`;
        map.set(k, [...(map.get(k) ?? []), { strategy: st, sc }]);
      }
    return map;
  }, [strategies]);
}

export function Charts() {
  const meta = useStore((s) => s.meta);
  const snap = useStore((s) => s.snap);
  const m = useStore((s) => s.chartMarket);
  const setMarket = useStore((s) => s.setChartMarket);
  const showChart = useVisible('chart');
  const showList = useVisible('markets');
  const open = useOpenByMarket();

  if (!meta || !snap) return <div className="skeleton" style={{ height: '100%' }} />;
  const tfs = meta.gridTimeframes;
  const market = { symbol: meta.symbols.includes(m.symbol) ? m.symbol : meta.symbols[0], tf: tfs.includes(m.tf) ? m.tf : tfs[0] };

  return (
    <div className="charts">
      {showChart || showList ? (
        <Split id="main" className="fill">
          {showChart && (
            <Pane id="chart" minSize={420} mobileHeight="64dvh">
              <ChartPanel symbol={market.symbol} tf={market.tf} timeframes={tfs} open={open.get(`${market.symbol}:${market.tf}`) ?? []} onTf={(tf) => setMarket({ ...market, tf })} />
            </Pane>
          )}
          {showList && (
            <Pane id="markets" defaultSize={312} minSize={250} maxSize="45%">
              <MarketList symbols={meta.symbols} timeframes={tfs} selected={market} open={open} onSelect={setMarket} />
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}
    </div>
  );
}

function ChartPanel({ symbol, tf, timeframes, open, onTf }: { symbol: string; tf: Timeframe; timeframes: Timeframe[]; open: Open[]; onTf: (tf: Timeframe) => void }) {
  const metas = useStore((s) => s.meta?.strategies);
  const openStrategy = useStore((s) => s.openStrategy);
  const { trades } = useTrades();
  const [history, setHistory] = useState(() => localStorage.getItem('sustain.chart.history') !== 'off');
  const [last, setLast] = useState<number | null>(null);
  const closed = useMemo(() => trades.filter((t) => t.symbol === symbol && t.timeframe === tf).slice(-60), [trades, symbol, tf]);
  const book: BookEntry[] = open.map(({ strategy, sc }) => {
    const st = styleOf(metas, strategy.id);
    return { key: strategy.id, tag: st.short, color: st.color, position: sc.position, pending: sc.position ? null : sc.pending };
  });
  const lastPrice = last ?? open.find((o) => o.sc.lastPrice)?.sc.lastPrice ?? null;

  return (
    <section className="panel chart-panel charts-chart">
      <div className="chart-head">
        <div className="row" style={{ gap: 10 }}>
          <span className="symbol">
            {base(symbol)}
            <span className="faint">/USDT</span>
          </span>
          <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>
            {price(lastPrice)}
          </span>
        </div>
        <div className="row" style={{ gap: 10, marginLeft: 'auto' }}>
          <Segmented value={tf} onChange={onTf} options={timeframes.map((t) => ({ value: t, label: t }))} />
          <label className="row hide-xs" style={{ gap: 8, fontSize: 12, color: 'var(--text-2)', cursor: 'pointer' }}>
            Closed trades
            <Switch
              on={history}
              onChange={(v) => {
                setHistory(v);
                localStorage.setItem('sustain.chart.history', v ? 'on' : 'off');
              }}
              label="Show closed trades"
            />
          </label>
          <HideButton id="chart" />
        </div>
      </div>

      <div className="open-strip">
        {open.length ? (
          open.map(({ strategy, sc }) => {
            const st = styleOf(metas, strategy.id);
            const p = sc.position;
            const o = p ?? sc.pending!;
            const r = p && p.riskAmount ? sc.unrealized / p.riskAmount : 0;
            return (
              <button key={strategy.id} className="open-chip" onClick={() => openStrategy(strategy.id, 'live', { symbol, tf })} title={`Open ${st.name} on ${base(symbol)} ${tf}`}>
                <StrategyTag id={strategy.id} size={20} />
                <span className="open-name">{st.name}</span>
                <span className={`pill ${o.side === 'long' ? 'up' : 'down'}`}>{p ? (o.side === 'long' ? 'Long' : 'Short') : `Limit ${o.side}`}</span>
                <span className="num faint">@ {price(o.entry)}</span>
                {p && (
                  <span className={`num ${tone(sc.unrealized)}`} style={{ fontWeight: 600 }}>
                    {signedMoney(sc.unrealized)} · {signedR(r)}
                  </span>
                )}
              </button>
            );
          })
        ) : (
          <span className="faint">No open trades or orders on this market. Markets that have some are marked in the market list.</span>
        )}
      </div>

      <div className="chart-body">
        <CandleChart symbol={symbol} tf={tf} book={book} trades={history ? closed : []} tradeTag={(t) => styleOf(metas, t.strategyId).short} layers={{ structure: false, zones: false, liquidity: false, trades: true }} onLastPrice={setLast} />
      </div>
    </section>
  );
}

function MarketList({ symbols, timeframes, selected, open, onSelect }: { symbols: string[]; timeframes: Timeframe[]; selected: { symbol: string; tf: Timeframe }; open: Map<string, Open[]>; onSelect: (m: { symbol: string; tf: Timeframe }) => void }) {
  const metas = useStore((s) => s.meta?.strategies);
  const strategies = useStore((s) => s.snap?.strategies ?? []);
  const [filter, setFilter] = useState<'all' | 'open'>('all');
  const [query, setQuery] = useState('');
  const priceOf = (sym: string) => {
    for (const st of strategies) for (const sc of st.scenarios) if (sc.symbol === sym && sc.lastPrice) return sc.lastPrice;
    return null;
  };
  const marks = (sym: string, tf: Timeframe) =>
    (open.get(`${sym}:${tf}`) ?? []).map(({ strategy, sc }) => (
      <i
        key={strategy.id}
        className={`mark ${sc.position ? 'pos' : 'ord'}`}
        style={{ ['--c' as string]: styleOf(metas, strategy.id).color }}
        title={`${styleOf(metas, strategy.id).name}: ${sc.position ? `${sc.position.side} position` : `limit ${sc.pending!.side}`}`}
      />
    ));
  const shown = symbols.filter((s) => base(s).toLowerCase().includes(query.trim().toLowerCase()));
  const active = [...open.entries()].sort((a, b) => b[1].filter((x) => x.sc.position).length - a[1].filter((x) => x.sc.position).length);
  const positions = [...open.values()].flat().filter((x) => x.sc.position).length;

  return (
    <aside className="panel market-list">
      <div className="panel-head">
        <h2>Markets</h2>
        <span className="sub num">{positions ? `${positions} open trade${positions > 1 ? 's' : ''}` : 'no open trades'}</span>
        <div className="actions">
          <HideButton id="markets" />
        </div>
      </div>
      <div className="ml-tools">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All markets' },
            { value: 'open', label: `With trades${open.size ? ` · ${open.size}` : ''}` },
          ]}
        />
        {filter === 'all' && (
          <div className="input-affix pre ml-search">
            <span className="affix">
              <Search size={13} />
            </span>
            <input className="input" placeholder="Coin" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search coin" />
          </div>
        )}
      </div>

      <div className="scroll grow">
        {filter === 'all' ? (
          <ul className="ml">
            {shown.map((sym) => {
              const n = timeframes.reduce((a, tf) => a + (open.get(`${sym}:${tf}`)?.filter((x) => x.sc.position).length ?? 0), 0);
              return (
                <li key={sym} className={selected.symbol === sym ? 'on' : ''}>
                  <button className="ml-coin" onClick={() => onSelect({ symbol: sym, tf: selected.tf })}>
                    <b>{base(sym)}</b>
                    <span className="faint">/USDT</span>
                    <span className="num ml-price">{price(priceOf(sym))}</span>
                    {n > 0 && <span className="chip-mini up">{n} open</span>}
                  </button>
                  <div className="ml-tfs">
                    {timeframes.map((tf) => (
                      <button key={tf} className={`ml-tf ${selected.symbol === sym && selected.tf === tf ? 'on' : ''}`} onClick={() => onSelect({ symbol: sym, tf })} aria-label={`${base(sym)} ${tf}`}>
                        <span>{tf}</span>
                        <span className="marks">{marks(sym, tf)}</span>
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : active.length ? (
          <ul className="ml-active">
            {active.map(([k, items]) => {
              const [sym, tf] = k.split(':') as [string, Timeframe];
              return (
                <li key={k}>
                  <button className={selected.symbol === sym && selected.tf === tf ? 'on' : ''} onClick={() => onSelect({ symbol: sym, tf })}>
                    <span className="row between">
                      <b>
                        {base(sym)} <span className="faint">{tf}</span>
                      </b>
                      <span className="num faint">{price(items[0].sc.lastPrice)}</span>
                    </span>
                    {items.map(({ strategy, sc }) => {
                      const p = sc.position;
                      const o = p ?? sc.pending!;
                      return (
                        <span key={strategy.id} className="ml-active-row">
                          <StrategyTag id={strategy.id} size={18} />
                          <span className="grow ellipsis">{styleOf(metas, strategy.id).name}</span>
                          <span className={o.side === 'long' ? 'up' : 'down'}>{p ? (o.side === 'long' ? 'Long' : 'Short') : `Limit ${o.side}`}</span>
                          {p && <span className={`num ${tone(sc.unrealized)}`}>{signedMoney(sc.unrealized)}</span>}
                        </span>
                      );
                    })}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty icon={<CandlestickChart size={18} />} title="No open trades">
            Strategies only enter on markets that passed their backtest, when every rule lines up.
          </Empty>
        )}
      </div>

      <div className="ml-legend">
        <span>
          <i className="mark pos" style={{ ['--c' as string]: 'var(--text-2)' }} /> Open trade
        </span>
        <span>
          <i className="mark ord" style={{ ['--c' as string]: 'var(--text-2)' }} /> Order waiting
        </span>
        {(metas ?? []).map((s) => (
          <span key={s.id}>
            <i className="mark pos" style={{ ['--c' as string]: styleOf(metas, s.id).color }} /> {s.short}
          </span>
        ))}
      </div>
    </aside>
  );
}
