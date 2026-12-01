import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ScenarioView, StrategyView, Timeframe } from '../../shared/types';
import { CandleChart, type BookEntry } from '../components/chart/CandleChart';
import { AllHidden, HideButton, Pane, Split } from '../components/Layout';
import { Segmented, StrategyTag, Switch } from '../components/ui';
import { base, price, signedMoney, signedR, tone } from '../lib/format';
import { useVisible } from '../lib/layout';
import { useStore } from '../lib/store';
import { styleOf, tfsOfAll } from '../lib/strategy';
import { useIsMobile } from '../lib/useMedia';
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

/** Choose a coin, jumping to the timeframe its trades are on unless the current one has some. */
function pickCoin(sym: string, selected: { symbol: string; tf: Timeframe }, timeframes: Timeframe[], open: Map<string, Open[]>) {
  const items = timeframes.flatMap((tf) => open.get(`${sym}:${tf}`) ?? []);
  const onCurrent = items.some((x) => x.sc.timeframe === selected.tf);
  const target = items.find((x) => x.sc.position) ?? items[0];
  return { symbol: sym, tf: !onCurrent && target ? target.sc.timeframe : selected.tf };
}

type Pick = { symbol: string; tf: Timeframe };
interface CoinProps {
  symbols: string[];
  timeframes: Timeframe[];
  selected: Pick;
  open: Map<string, Open[]>;
  onSelect: (m: Pick) => void;
}

/** Phones: the coin is chosen from the chart's title. The menu shows exactly the PC coin list. */
function CoinSelect(props: CoinProps) {
  const { selected } = props;
  const [show, setShow] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const positions = [...props.open.values()].flat().filter((x) => x.sc.position).length;
  useEffect(() => {
    if (!show) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setShow(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setShow(false);
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [show]);
  return (
    <div className="coin-select" ref={root}>
      <button className="coin-select-btn" onClick={() => setShow(!show)} aria-haspopup="listbox" aria-expanded={show} aria-label="Choose coin">
        <span className="symbol">
          {base(selected.symbol)}
          <span className="faint">/USDT</span>
        </span>
        <ChevronDown size={16} style={{ transform: show ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
        {positions > 0 && !show && <span className="dot live" aria-label={`${positions} open trades`} />}
      </button>
      {show && (
        <div className="coin-menu" role="listbox" aria-label="Coins">
          <div className="coin-menu-head">
            <b>Coins</b>
            <span className="faint num">{positions ? `${positions} open trade${positions > 1 ? 's' : ''}` : 'no open trades'}</span>
          </div>
          <CoinRows
            {...props}
            onSelect={(m) => {
              props.onSelect(m);
              setShow(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

export function Charts() {
  const meta = useStore((s) => s.meta);
  const snap = useStore((s) => s.snap);
  const m = useStore((s) => s.chartMarket);
  const setMarket = useStore((s) => s.setChartMarket);
  const showChart = useVisible('chart');
  const showList = useVisible('markets');
  const open = useOpenByMarket();
  const mobile = useIsMobile();

  if (!meta || !snap) return <div className="skeleton" style={{ height: '100%' }} />;
  const tfs = tfsOfAll(snap.strategies, meta.timeframes);
  const market = { symbol: meta.symbols.includes(m.symbol) ? m.symbol : meta.symbols[0], tf: tfs.includes(m.tf) ? m.tf : tfs[0] };

  if (mobile)
    return (
      <div className="charts charts-phone">
        <ChartPanel
          symbol={market.symbol}
          tf={market.tf}
          timeframes={tfs}
          open={open.get(`${market.symbol}:${market.tf}`) ?? []}
          onTf={(tf) => setMarket({ ...market, tf })}
          title={<CoinSelect symbols={meta.symbols} timeframes={tfs} selected={market} open={open} onSelect={setMarket} />}
        />
      </div>
    );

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
              <CoinList symbols={meta.symbols} timeframes={tfs} selected={market} open={open} onSelect={setMarket} />
            </Pane>
          )}
        </Split>
      ) : (
        <AllHidden />
      )}
    </div>
  );
}

function ChartPanel({ symbol, tf, timeframes, open, onTf, title }: { symbol: string; tf: Timeframe; timeframes: Timeframe[]; open: Open[]; onTf: (tf: Timeframe) => void; title?: ReactNode }) {
  const metas = useStore((s) => s.meta?.strategies);
  const openStrategy = useStore((s) => s.openStrategy);
  const { trades } = useTrades();
  const [history, setHistory] = useState(() => localStorage.getItem('sustain.chart.history') !== 'off');
  const [last, setLast] = useState<number | null>(null);
  // the last price belongs to one market: forget it when the coin or timeframe changes
  useEffect(() => setLast(null), [symbol, tf]);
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
          {title ?? (
            <span className="symbol">
              {base(symbol)}
              <span className="faint">/USDT</span>
            </span>
          )}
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
          {!title && <HideButton id="chart" />}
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
          <span className="faint">{title ? 'No open trades or orders here. Tap the coin name to see which coins have some.' : 'No open trades or orders here. Coins with trades show them, with their timeframe, in the coin list.'}</span>
        )}
      </div>

      <div className="chart-body">
        <CandleChart symbol={symbol} tf={tf} book={book} trades={history ? closed : []} tradeTag={(t) => styleOf(metas, t.strategyId).short} layers={{ structure: false, zones: false, liquidity: false, trades: true }} onLastPrice={setLast} />
      </div>
    </section>
  );
}

/** One row per coin: price, plus every open trade or order with its strategy and timeframe. */
function CoinRows({ symbols, timeframes, selected, open, onSelect }: CoinProps) {
  const metas = useStore((s) => s.meta?.strategies);
  const strategies = useStore((s) => s.snap?.strategies ?? []);
  const priceOf = (sym: string) => {
    for (const st of strategies) for (const sc of st.scenarios) if (sc.symbol === sym && sc.lastPrice) return sc.lastPrice;
    return null;
  };
  const itemsOf = (sym: string) => timeframes.flatMap((tf) => open.get(`${sym}:${tf}`) ?? []);
  // picking a coin jumps to the timeframe its trades are on, unless the current one has some
  const pick = (sym: string) => onSelect(pickCoin(sym, selected, timeframes, open));
  return (
    <ul className="coins">
      {symbols.map((sym) => {
        const items = itemsOf(sym);
        return (
          <li key={sym}>
            <button className={`coin-row ${selected.symbol === sym ? 'on' : ''}`} onClick={() => pick(sym)} role="option" aria-selected={selected.symbol === sym}>
              <span className="coin-main">
                <b>{base(sym)}</b>
                <span className="faint">/USDT</span>
                <span className="num coin-price">{price(priceOf(sym))}</span>
              </span>
              {items.length > 0 && (
                <span className="coin-open">
                  {items.map(({ strategy, sc }) => {
                    const p = sc.position;
                    const side = (p ?? sc.pending!).side;
                    return (
                      <span key={strategy.id + sc.timeframe} className="coin-open-item" title={`${styleOf(metas, strategy.id).name} on ${sc.timeframe}`}>
                        <StrategyTag id={strategy.id} size={16} />
                        <span className={p ? (side === 'long' ? 'up' : 'down') : 'faint'}>{p ? (side === 'long' ? 'Long' : 'Short') : 'Order'}</span>
                        <span className="faint">{sc.timeframe}</span>
                      </span>
                    );
                  })}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function CoinList(props: CoinProps) {
  const positions = [...props.open.values()].flat().filter((x) => x.sc.position).length;
  return (
    <aside className="panel market-list">
      <div className="panel-head">
        <h2>Coins</h2>
        <span className="sub num">{positions ? `${positions} open trade${positions > 1 ? 's' : ''}` : 'no open trades'}</span>
        <div className="actions">
          <HideButton id="markets" />
        </div>
      </div>
      <div className="scroll grow">
        <CoinRows {...props} />
      </div>
    </aside>
  );
}
