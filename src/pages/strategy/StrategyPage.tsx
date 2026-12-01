import { ArrowLeft, SearchX } from 'lucide-react';
import { Empty, StrategyTag, Switch, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { money, signedPct, signedR, tone } from '../../lib/format';
import { readiness } from '../../lib/readiness';
import { act, useStore, type StrategyTab } from '../../lib/store';
import { useStrategy, useStrategyStyle } from '../../lib/strategy';
import { useTrades } from '../../lib/useTrades';
import { BacktestTab } from './BacktestTab';
import { JournalTab } from './JournalTab';
import { LiveTab } from './LiveTab';
import { MarketsTab } from './MarketsTab';
import { OverviewTab } from './OverviewTab';
import { RulesTab } from './RulesTab';

const FIXED: StrategyTab[] = ['live', 'backtest', 'journal'];

export function StrategyPage() {
  const id = useStore((s) => s.strategyId)!;
  const tab = useStore((s) => s.tab);
  const open = useStore((s) => s.openStrategy);
  const go = useStore((s) => s.go);
  const snap = useStore((s) => s.snap);
  const s = useStrategy(id);
  const style = useStrategyStyle(id);
  const { trades } = useTrades();

  if (!snap) return <div className="skeleton" style={{ height: '100%' }} />;
  if (!s)
    return (
      <div className="panel" style={{ minHeight: 300 }}>
        <Empty icon={<SearchX size={18} />} title="Strategy not found">
          <button className="btn" style={{ marginTop: 12 }} onClick={() => go('strategies')}>
            Back to strategies
          </button>
        </Empty>
      </div>
    );

  const ret = s.capital ? ((s.equity - s.capital) / s.capital) * 100 : 0;
  const ready = readiness(s.live, s.backtest, s.createdAt);
  const toReview = trades.filter((t) => t.strategyId === id && !t.reviewed).length;

  return (
    <div className={`sp ${FIXED.includes(tab) ? 'sp-fixed' : ''}`}>
      <header className="sp-head panel">
        <div className="sp-top">
          <button className="icon-btn sp-back" onClick={() => go('strategies')} aria-label="Back to strategies" data-tip="All strategies" data-tip-pos="bottom">
            <ArrowLeft size={17} />
          </button>
          <StrategyTag id={id} size={38} />
          <div className="sp-name">
            <h1>
              {style.name.replace(`${style.meta?.author} · `, '')}
              {style.meta?.author && <span className="author-badge">{style.meta.author}</span>}
            </h1>
            <p className="ellipsis" title={style.meta?.source}>
              {style.meta?.tagline}
            </p>
          </div>
          <div className="sp-kpis">
            <div>
              <span>Paper account</span>
              <b className="num">{money(s.equity)}</b>
              <small className={`num ${tone(ret)}`}>{signedPct(ret)}</small>
            </div>
            <div>
              <span>Live</span>
              <b className="num">{s.live.trades} trades</b>
              <small className={`num ${s.live.trades ? tone(s.live.expectancyR) : 'faint'}`}>{s.live.trades ? `${signedR(s.live.expectancyR)} each` : 'none yet'}</small>
            </div>
            <div className="hide-sm">
              <span>Backtest</span>
              <b className={`num ${tone(s.backtest.expectancyR)}`}>{s.backtest.marketsTested ? `${signedR(s.backtest.expectancyR)} each` : '—'}</b>
              <small className="num faint">
                edge in {s.backtest.marketsWithEdge}/{s.backtest.total} markets
              </small>
            </div>
          </div>
          <div className="sp-actions">
            <span className={`pill ${ready.verdict.tone}`}>{ready.verdict.label}</span>
            <label className="row sp-switch">
              <span>{s.enabled ? 'Trading' : 'Paused'}</span>
              <Switch on={s.enabled} onChange={(v) => act(() => api.updateStrategy(id, { enabled: v }), v ? `${style.name} resumed` : `${style.name} paused`)} label="Strategy trading" />
            </label>
          </div>
        </div>
        <Tabs
          value={tab}
          onChange={(t) => open(id, t)}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'markets', label: 'Markets' },
            { value: 'live', label: 'Live', count: s.openPositions },
            { value: 'backtest', label: 'Backtest' },
            { value: 'journal', label: 'Journal', count: toReview },
            { value: 'rules', label: 'Rules & settings' },
          ]}
        />
      </header>
      <div className="sp-body">
        {tab === 'overview' && <OverviewTab s={s} />}
        {tab === 'markets' && <MarketsTab s={s} />}
        {tab === 'live' && <LiveTab s={s} />}
        {tab === 'backtest' && <BacktestTab s={s} />}
        {tab === 'journal' && <JournalTab s={s} />}
        {tab === 'rules' && <RulesTab s={s} />}
      </div>
    </div>
  );
}
