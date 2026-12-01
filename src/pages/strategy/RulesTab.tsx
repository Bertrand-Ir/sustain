import { BookOpen, RotateCcw, Save, SlidersHorizontal, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ParamValues, StrategyView } from '../../../shared/types';
import { ParamFields } from '../../components/ParamFields';
import { Confirm, Switch } from '../../components/ui';
import { api } from '../../lib/api';
import { date, money } from '../../lib/format';
import { act, useStore } from '../../lib/store';
import { tfsOf, useStrategyStyle } from '../../lib/strategy';

export function RulesTab({ s }: { s: StrategyView }) {
  const style = useStrategyStyle(s.id);
  const meta = style.meta!;
  const gridTfs = tfsOf(s, useStore((x) => x.meta?.timeframes ?? []));
  const symbols = useStore((x) => x.meta?.symbols ?? []);
  const maxCost = useStore((x) => x.snap?.account.rules.maxCostPctOfRisk ?? 15);
  const [params, setParams] = useState<ParamValues>(s.params);
  const [confirm, setConfirm] = useState<'save' | 'reset' | null>(null);
  const key = JSON.stringify(s.params);
  useEffect(() => setParams(s.params), [key]);
  const dirty = JSON.stringify(params) !== key;

  return (
    <div className="rules-tab">
      <section className="panel">
        <div className="panel-head">
          <BookOpen size={15} className="faint" />
          <h2>How {style.name} trades</h2>
        </div>
        <div className="panel-body stack" style={{ gap: 16 }}>
          <div>
            <div className="section-label">Built for</div>
            <div style={{ fontSize: 13 }}>{meta.market}</div>
          </div>
          <div>
            <div className="section-label">Rules, in order</div>
            <ol className="steps">
              {meta.rules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ol>
          </div>
          <div>
            <div className="section-label">Always</div>
            <ul className="rules">
              <li>
                <b>A stop loss and a take profit on every trade</b>
                <span className="muted">Entries are limit orders placed only after every rule lines up on a closed candle. No chasing.</span>
              </li>
              <li>
                <b>Fees can't eat the edge</b>
                <span className="muted">A setup is skipped when its stop is so tight that fees and slippage would take more than {maxCost}% of the risk.</span>
              </li>
              <li>
                <b>Same code live and in backtests</b>
                <span className="muted">A signal on one candle can only fill from the next one, so backtests can’t peek into the future.</span>
              </li>
              <li>
                <b>Every coin × every timeframe</b>
                <span className="muted">
                  {symbols.length} coins × {gridTfs.join(', ')} = {s.scenarios.length} markets, each with its own isolated slice of the account.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <div className="stack" style={{ gap: 'var(--gap)' }}>
        <section className="panel">
          <div className="panel-head">
            <SlidersHorizontal size={15} className="faint" />
            <h2>Settings</h2>
            <span className="sub">Apply to all {s.scenarios.length} markets</span>
          </div>
          <div className="panel-body">
            <ParamFields meta={meta} values={params} onChange={setParams} />
          </div>
          <div className="modal-foot" style={{ borderRadius: '0 0 var(--r-md) var(--r-md)' }}>
            <span className="faint" style={{ fontSize: 12, marginRight: 'auto' }}>
              {dirty ? 'Unsaved changes. Try them on the Backtest tab first.' : 'Saved settings are used live and in every backtest.'}
            </span>
            <button className="btn" disabled={!dirty} onClick={() => setParams(s.params)}>
              Discard
            </button>
            <button className="btn primary" disabled={!dirty} onClick={() => setConfirm('save')}>
              <Save size={14} /> Save
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <Wallet size={15} className="faint" />
            <h2>Paper account</h2>
          </div>
          <div className="panel-body stack" style={{ gap: 14 }}>
            <div className="acct">
              <div>
                <span className="faint">Started with</span>
                <b className="num">{money(s.capital, 0)}</b>
                <span className="faint">{date(s.createdAt)}</span>
              </div>
              <div>
                <span className="faint">Per market</span>
                <b className="num">{money(s.capital / s.scenarios.length)}</b>
                <span className="faint">isolated · {s.scenarios.length} markets</span>
              </div>
              <div>
                <span className="faint">Now</span>
                <b className="num">{money(s.equity)}</b>
                <span className="faint">{s.openPositions} open</span>
              </div>
            </div>
            <label className="row between" style={{ fontSize: 12.5 }}>
              <span>
                <b>{s.enabled ? 'Trading' : 'Paused'}</b>
                <span className="muted"> · {s.enabled ? 'takes new trades on every market' : 'keeps analysing, takes no new trades'}</span>
              </span>
              <Switch on={s.enabled} onChange={(v) => act(() => api.updateStrategy(s.id, { enabled: v }), v ? 'Resumed' : 'Paused')} label="Strategy trading" />
            </label>
            <div className="divider" style={{ margin: 0 }} />
            <div className="row between" style={{ gap: 12, flexWrap: 'wrap' }}>
              <span className="muted" style={{ fontSize: 12 }}>
                Start this strategy over with a fresh {money(s.capital, 0)}. Its live trades and journal notes are deleted.
              </span>
              <button className="btn danger" onClick={() => setConfirm('reset')}>
                <RotateCcw size={14} /> Reset
              </button>
            </div>
          </div>
        </section>
      </div>

      {confirm === 'save' && (
        <Confirm
          title={`Save settings for ${style.name}?`}
          message={`All ${s.scenarios.length} markets use them for new trades straight away, and every market is backtested again (a few minutes). Open positions keep their stop and target.`}
          confirm="Save settings"
          onConfirm={() => act(() => api.updateStrategy(s.id, { params }), 'Settings saved')}
          onClose={() => setConfirm(null)}
        />
      )}
      {confirm === 'reset' && (
        <Confirm
          title={`Reset ${style.name}?`}
          message={`Open positions are dropped, its ${s.live.trades} live trades and their journal notes are deleted, and it starts again with ${money(s.capital, 0)}. Backtests are kept. This can’t be undone.`}
          confirm="Reset strategy"
          danger
          onConfirm={() => act(() => api.resetStrategy(s.id), `${style.name} reset`)}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
