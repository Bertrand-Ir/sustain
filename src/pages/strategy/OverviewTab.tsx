import { ArrowRight, CircleCheck, CircleDashed, Lightbulb, LineChart, Target, TrendingDown, TrendingUp } from 'lucide-react';
import type { ScenarioView, StrategyView } from '../../../shared/types';
import { EquityChart } from '../../components/chart/EquityChart';
import { Empty } from '../../components/ui';
import { ago, base, date, money, pf, signedMoney, signedPct, signedR, tone } from '../../lib/format';
import { readiness, SAMPLE_TARGET } from '../../lib/readiness';
import { useStore } from '../../lib/store';
import { EDGE_MIN_TRADES, hasEdge, judge, useStrategyStyle } from '../../lib/strategy';

export function OverviewTab({ s }: { s: StrategyView }) {
  const style = useStrategyStyle(s.id);
  const open = useStore((x) => x.openStrategy);
  const ready = readiness(s.live, s.backtest, s.createdAt);
  const bt = s.backtest;
  const tested = s.scenarios.filter((x) => x.backtest);
  const ranked = tested.filter((x) => x.backtest!.trades >= EDGE_MIN_TRADES).sort((a, b) => b.backtest!.expectancyR - a.backtest!.expectancyR);
  const best = ranked.filter((x) => hasEdge(x.backtest)).slice(0, 5);
  const worst = ranked
    .slice(-3)
    .reverse()
    .filter((x) => x.backtest!.expectancyR < 0);
  const losing = tested.filter((x) => judge(x.backtest).key === 'negative').length;
  const live = s.scenarios.filter((x) => x.approved);
  const tried = Math.max(1, ...s.scenarios.map((x) => x.backtest?.variants ?? 0));
  const days = Math.max(0, Math.floor((Date.now() - s.createdAt) / 86_400_000));
  const missingTrades = Math.max(0, SAMPLE_TARGET - s.live.trades);
  const missingDays = Math.max(0, 30 - days);

  return (
    <div className="ov">
      <section className="panel ov-summary">
        <div className="panel-head">
          <Lightbulb size={15} className="faint" />
          <h2>In plain words</h2>
          <span className={`pill ${ready.verdict.tone}`} style={{ marginLeft: 'auto' }}>
            {ready.verdict.label}
          </span>
        </div>
        <ul className="plain">
          <li>
            <b>On past data:</b>{' '}
            {bt.marketsTested ? (
              <>
                {style.name} was tested on {bt.marketsTested} markets, trying up to {tried} setting combinations on each. With the best settings per market it took {bt.trades.toLocaleString()} trades, averaging{' '}
                <span className={tone(bt.expectancyR)}>{signedR(bt.expectancyR)}</span> each. It shows a real edge on <b>{bt.marketsWithEdge}</b> market{bt.marketsWithEdge === 1 ? '' : 's'} and loses money on {losing}.
                {bt.running && ` Still testing (${bt.done}/${bt.total}).`}
              </>
            ) : (
              'backtests are running in the background; results appear here within a few minutes.'
            )}
          </li>
          <li>
            <b>Live on paper:</b>{' '}
            {s.approvedMarkets ? (
              <>
                it trades only the <b>{s.approvedMarkets}</b> market{s.approvedMarkets > 1 ? 's' : ''} that passed the backtest
                {live.length ? `: ${live.map((x) => `${base(x.symbol)} ${x.timeframe}`).join(', ')}` : ''}. The {money(s.capital, 0)} is spread over them; the other markets are only watched.{' '}
              </>
            ) : (
              <>{bt.running ? 'it starts trading as soon as a market passes its backtest. ' : 'no market passed the backtest, so it is not trading. It keeps watching and re-tests every market daily. '}</>
            )}
            {s.live.trades ? (
              <>
                Since {date(s.createdAt)} it has taken {s.live.trades} trade{s.live.trades > 1 ? 's' : ''}, averaging <span className={tone(s.live.expectancyR)}>{signedR(s.live.expectancyR)}</span>, and the {money(s.capital, 0)} is now{' '}
                <b>{money(s.equity)}</b>.
              </>
            ) : (
              s.approvedMarkets > 0 && 'No live trades yet: it only enters when every rule lines up.'
            )}
          </li>
          <li>
            <b>Next step:</b>{' '}
            {ready.verdict.key === 'ready'
              ? 'every go-live check passes. Start small with real money on its best markets only.'
              : ready.verdict.key === 'no-edge'
                ? 'live results are negative so far. Check the Markets tab for coins and timeframes where it does work, or adjust the rules.'
                : `keep collecting evidence: ${missingTrades ? `${missingTrades} more trade${missingTrades > 1 ? 's' : ''}` : ''}${missingTrades && missingDays ? ' and ' : ''}${missingDays ? `${missingDays} more day${missingDays > 1 ? 's' : ''}` : ''} before deciding about live money.`}
          </li>
        </ul>
      </section>

      <section className="panel ov-compare">
        <div className="panel-head">
          <Target size={15} className="faint" />
          <h2>Live vs backtest</h2>
          <span className="sub">All {s.scenarios.length} markets combined</span>
        </div>
        <div className="cmp">
          <div className="cmp-row head">
            <span />
            <span>Live (paper)</span>
            <span>Backtest</span>
          </div>
          <CmpRow label="Trades" help="More trades = more trustworthy numbers." live={String(s.live.trades)} bt={bt.marketsTested ? bt.trades.toLocaleString() : '—'} />
          <CmpRow label="Won" help="Share of trades that reached the target." live={s.live.trades ? `${Math.round(s.live.winRate * 100)}%` : '—'} bt={bt.marketsTested ? `${Math.round(bt.winRate * 100)}%` : '—'} />
          <CmpRow
            label="Average per trade"
            help="The key number. In R: 1R is what each trade risks. Above +0.10R is an edge."
            live={s.live.trades ? signedR(s.live.expectancyR) : '—'}
            bt={bt.marketsTested ? signedR(bt.expectancyR) : '—'}
            liveTone={tone(s.live.expectancyR)}
            btTone={tone(bt.expectancyR)}
          />
          <CmpRow label="Profit factor" help="Money won ÷ money lost. Above 1.3 is healthy." live={s.live.trades ? pf(s.live.profitFactor) : '—'} bt={bt.marketsTested ? pf(bt.profitFactor) : '—'} />
          <CmpRow label="Biggest drop" help="Largest fall from a peak of the paper account." live={s.live.trades ? `${s.live.maxDrawdownPct.toFixed(1)}%` : '—'} bt="—" />
          <CmpRow label="Net result" help="After fees and slippage." live={signedMoney(s.live.netPnl)} bt={bt.marketsTested ? `edge ${bt.marketsWithEdge}/${bt.total}` : '—'} liveTone={tone(s.live.netPnl)} />
        </div>
        {bt.ranAt && <div className="faint cmp-foot">Backtests refreshed {ago(bt.ranAt)} · updated daily and after every settings change</div>}
      </section>

      <section className="panel ov-gates">
        <div className="panel-head">
          <CircleCheck size={15} className="faint" />
          <h2>Ready for real money?</h2>
          <span className="sub num">
            {ready.passed}/{ready.criteria.length} checks
          </span>
        </div>
        <div className="panel-body">
          <ul className="gates">
            {ready.criteria.map((c) => (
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
                  <div className="faint" style={{ fontSize: 11.5 }}>
                    {c.help}
                  </div>
                  <div className="bar" style={{ marginTop: 6, height: 4 }}>
                    <span style={{ width: `${c.progress * 100}%`, background: c.pass ? 'var(--up)' : 'var(--text-3)' }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="panel ov-equity">
        <div className="panel-head">
          <LineChart size={15} className="faint" />
          <h2>Paper account</h2>
          <span className="sub">
            {money(s.capital, 0)} on {date(s.createdAt)} → {money(s.equity)}
          </span>
        </div>
        <div className="panel-body grow" style={{ minHeight: 240, position: 'relative' }}>
          {s.equityCurve.length > 2 ? (
            <EquityChart series={[{ id: 'eq', name: 'Equity', color: style.color, points: s.equityCurve.map((p) => ({ t: p.t, v: p.equity })) }]} mode="usd" baseline={s.capital} height="100%" />
          ) : (
            <Empty icon={<LineChart size={18} />} title="The curve starts with the first closed trade">
              Every closed trade on any of the {s.scenarios.length} markets moves this line.
            </Empty>
          )}
        </div>
      </section>

      <section className="panel ov-best">
        <div className="panel-head">
          <TrendingUp size={15} className="faint" />
          <h2>Where it works</h2>
          <button className="btn sm ghost" style={{ marginLeft: 'auto' }} onClick={() => open(s.id, 'markets')}>
            All markets <ArrowRight size={13} />
          </button>
        </div>
        <div className="panel-body stack" style={{ gap: 14 }}>
          {best.length ? (
            <MarketList items={best} onOpen={(x) => open(s.id, 'markets', { symbol: x.symbol, tf: x.timeframe })} />
          ) : (
            <span className="faint" style={{ fontSize: 12.5 }}>
              {bt.marketsTested ? `No market passes the backtest yet (≥ ${EDGE_MIN_TRADES} trades, > +0.10R per trade, profit factor ≥ 1.3, and profitable in both older and recent history).` : 'Waiting for backtests…'}
            </span>
          )}
          {worst.length > 0 && (
            <>
              <div className="section-label" style={{ marginBottom: -6 }}>
                <TrendingDown size={12} /> Avoid
              </div>
              <MarketList items={worst} onOpen={(x) => open(s.id, 'markets', { symbol: x.symbol, tf: x.timeframe })} />
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function CmpRow({ label, help, live, bt, liveTone, btTone }: { label: string; help: string; live: string; bt: string; liveTone?: string; btTone?: string }) {
  return (
    <div className="cmp-row">
      <span>
        <span className="cmp-label">{label}</span>
        <span className="cmp-help">{help}</span>
      </span>
      <span className={`num ${liveTone ?? ''}`}>{live}</span>
      <span className={`num ${btTone ?? ''}`}>{bt}</span>
    </div>
  );
}

function MarketList({ items, onOpen }: { items: ScenarioView[]; onOpen: (s: ScenarioView) => void }) {
  return (
    <ul className="mlist">
      {items.map((x) => (
        <li key={x.id}>
          <button onClick={() => onOpen(x)}>
            <b>{base(x.symbol)}</b>
            <span className="pill outline">{x.timeframe}</span>
            <span className={`num ${tone(x.backtest!.expectancyR)}`}>{signedR(x.backtest!.expectancyR)}</span>
            <span className="faint num">
              {x.backtest!.trades} trades · {signedPct(x.backtest!.returnPct, 1)}
            </span>
            <span className="faint num grow" style={{ textAlign: 'right' }}>
              live {x.live.trades ? signedR(x.live.expectancyR) : '—'}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
