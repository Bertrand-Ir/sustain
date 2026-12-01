import { ChevronRight, FilePlus2, LayoutList } from 'lucide-react';
import type { StrategyView } from '../../shared/types';
import { Sparkline } from '../components/chart/EquityChart';
import { MiniGrid } from '../components/MarketGrid';
import { Empty, StrategyTag } from '../components/ui';
import { base, money, signedPct, signedR, tone } from '../lib/format';
import { readiness } from '../lib/readiness';
import { useStore } from '../lib/store';
import { hasEdge, styleOf } from '../lib/strategy';

export function Strategies() {
  const snap = useStore((s) => s.snap);
  const meta = useStore((s) => s.meta);
  const open = useStore((s) => s.openStrategy);

  if (!snap || !meta)
    return (
      <div className="strategies">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton" style={{ height: 112, borderRadius: 'var(--r-md)' }} />
        ))}
      </div>
    );

  const markets = meta.symbols.length * meta.gridTimeframes.length;
  return (
    <div className="strategies">
      <header className="page-intro">
        <h2>Strategies</h2>
        <p>
          Brad Goh&apos;s three setups, built from his rules. Each is backtested on all {meta.symbols.length} coins × {meta.gridTimeframes.length} timeframes ({markets} markets) with his default settings. Live trading follows his plan:
          Bitcoin and Ethereum, 15m to daily, each setup with its own {money(snap.account.strategyCapital, 0)}, and only if its backtest on those markets makes money. Backtests refresh daily.
        </p>
      </header>

      {snap.strategies.length ? (
        <div className="slist">
          <div className="slist-head" aria-hidden>
            <span>Strategy</span>
            <span>Paper account</span>
            <span>Live trades</span>
            <span>Backtest, {markets} markets</span>
            <span>Works best on</span>
            <span>Verdict</span>
            <span />
          </div>
          {snap.strategies.map((s) => (
            <StrategyRow key={s.id} s={s} onOpen={() => open(s.id)} />
          ))}
        </div>
      ) : (
        <div className="panel">
          <Empty icon={<LayoutList size={18} />} title="No strategies registered" />
        </div>
      )}

      <div className="add-hint">
        <FilePlus2 size={16} />
        <div>
          <b>Adding a strategy?</b> Put its file in <code>server/engine/strategies</code> and register it in <code>index.ts</code>. It appears here with its own {money(snap.account.strategyCapital, 0)} and starts trading and backtesting every market
          automatically.
        </div>
      </div>
    </div>
  );
}

function StrategyRow({ s, onOpen }: { s: StrategyView; onOpen: () => void }) {
  const meta = useStore((x) => x.meta)!;
  const st = styleOf(meta.strategies, s.id);
  const ret = s.capital ? ((s.equity - s.capital) / s.capital) * 100 : 0;
  const ready = readiness(s.live, s.backtest, s.createdAt);
  const best = s.scenarios
    .filter((x) => hasEdge(x.backtest))
    .sort((a, b) => b.backtest!.expectancyR - a.backtest!.expectancyR)
    .slice(0, 2);
  const bt = s.backtest;
  return (
    <button className="srow" onClick={onOpen} aria-label={`Open ${st.name}`}>
      <div className="srow-name">
        <StrategyTag id={s.id} size={36} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="srow-title">
            {st.name.replace(`${st.meta?.author} · `, '')}
            {st.meta?.author && <span className="author-badge">{st.meta.author}</span>}
          </div>
          <div className="srow-tag ellipsis">{st.meta?.tagline}</div>
          <div className="srow-status">
            <span className={`dot ${s.enabled && s.approvedMarkets ? 'live' : ''}`} />
            {!s.enabled
              ? 'Paused'
              : s.approvedMarkets
                ? `Trading ${s.approvedMarkets} of ${s.scenarios.length} markets`
                : s.liveGate?.ready && !s.liveGate.pass
                  ? `Not traded: backtest on its live markets ${s.liveGate.expectancyR < 0 ? 'loses' : 'is too thin'}`
                  : s.backtest.running
                    ? 'Waiting for backtests'
                    : 'No market passed its backtest'}
            {s.openPositions > 0 && <span className="chip-mini up">{s.openPositions} open</span>}
            {s.pendingOrders > 0 && (
              <span className="chip-mini">
                {s.pendingOrders} order{s.pendingOrders > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="srow-cell">
        <span className="lbl">Paper account</span>
        <b className="num big">{money(s.equity)}</b>
        <span className={`num ${tone(ret)}`}>{signedPct(ret)}</span>
        <Sparkline points={s.equityCurve.map((p) => p.equity)} width={110} height={22} />
      </div>

      <div className="srow-cell">
        <span className="lbl">Live trades</span>
        <b className="num big">{s.live.trades}</b>
        <span className={`num ${s.live.trades ? tone(s.live.expectancyR) : 'faint'}`}>{s.live.trades ? `${signedR(s.live.expectancyR)} per trade` : 'none yet'}</span>
        <span className="faint num">{s.live.trades ? `${Math.round(s.live.winRate * 100)}% won` : ' '}</span>
      </div>

      <div className="srow-cell srow-bt">
        <span className="lbl">Backtest</span>
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <MiniGrid scenarios={s.scenarios} symbols={meta.symbols} timeframes={meta.gridTimeframes} />
          <div className="stack" style={{ gap: 2 }}>
            {bt.marketsTested ? (
              <>
                <b className={`num ${tone(bt.expectancyR)}`}>{signedR(bt.expectancyR)}</b>
                <span className="faint num">per trade · {bt.trades.toLocaleString()} trades</span>
                <span className="num">
                  Edge in <b>{bt.marketsWithEdge}</b>/{bt.total}
                </span>
              </>
            ) : (
              <span className="faint">Starting…</span>
            )}
            {bt.running && (
              <span className="faint num" style={{ fontSize: 11 }}>
                Testing {bt.done}/{bt.total}…
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="srow-cell">
        <span className="lbl">Works best on</span>
        {best.length ? (
          best.map((b) => (
            <span key={b.id} className="num">
              <b>
                {base(b.symbol)} {b.timeframe}
              </b>{' '}
              <span className="up">{signedR(b.backtest!.expectancyR)}</span>
            </span>
          ))
        ) : (
          <span className="faint">{bt.marketsTested ? 'No market with an edge yet' : '—'}</span>
        )}
      </div>

      <div className="srow-cell">
        <span className="lbl">Verdict</span>
        <span className={`pill ${ready.verdict.tone}`}>{ready.verdict.label}</span>
      </div>

      <ChevronRight size={18} className="srow-go" />
    </button>
  );
}
