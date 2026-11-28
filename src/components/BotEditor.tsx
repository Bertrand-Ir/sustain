import { Check, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BotView, ParamValues, StrategyId, Timeframe } from '../../shared/types';
import { api } from '../lib/api';
import { base, money } from '../lib/format';
import { act, useStore } from '../lib/store';
import { STRATEGY_STYLE } from '../lib/strategy';
import { ParamFields } from './ParamFields';
import { Field, Modal, Segmented, StrategyTag } from './ui';

interface Props {
  bot?: BotView; // edit mode when provided
  preset?: { strategyId: StrategyId; symbol: string; timeframe: Timeframe; params: ParamValues };
  onClose: () => void;
}

export function BotEditor({ bot, preset, onClose }: Props) {
  const meta = useStore((s) => s.meta);
  const snap = useStore((s) => s.snap);
  const selectBot = useStore((s) => s.selectBot);
  const editing = !!bot;
  const [strategyId, setStrategyId] = useState<StrategyId>(bot?.config.strategyId ?? preset?.strategyId ?? 'trend-pullback');
  const [symbol, setSymbol] = useState(bot?.config.symbol ?? preset?.symbol ?? 'BTCUSDT');
  const [timeframe, setTimeframe] = useState<Timeframe>(bot?.config.timeframe ?? preset?.timeframe ?? '15m');
  const [name, setName] = useState(bot?.config.name ?? '');
  const sMeta = meta?.strategies.find((s) => s.id === strategyId);
  const [params, setParams] = useState<ParamValues>(bot?.config.params ?? preset?.params ?? sMeta?.defaults ?? {});
  const pool = snap?.account.pool ?? 0;
  const maxAlloc = Math.floor(pool + (bot?.config.allocation ?? 0));
  const [allocation, setAllocation] = useState<number>(bot?.config.allocation ?? Math.min(maxAlloc, Math.floor((snap?.account.startingBalance ?? 10000) * 0.1)));
  const [busy, setBusy] = useState(false);
  const inPosition = !!bot?.state.position;

  const riskDollars = useMemo(() => (allocation * Number(params.riskPct ?? 1)) / 100, [allocation, params.riskPct]);

  if (!meta || !sMeta) return null;

  const pickStrategy = (id: StrategyId) => {
    setStrategyId(id);
    setParams(meta.strategies.find((s) => s.id === id)!.defaults);
  };

  const submit = async () => {
    setBusy(true);
    if (editing && bot) {
      const changedMarket = symbol !== bot.config.symbol || timeframe !== bot.config.timeframe;
      const changedParams = JSON.stringify(params) !== JSON.stringify(bot.config.params);
      const ok = await act(async () => {
        if (name !== bot.config.name || changedMarket || changedParams)
          await api.updateBot(bot.config.id, { name, ...(changedMarket ? { symbol, timeframe } : {}), ...(changedParams ? { params } : {}) });
        if (allocation !== bot.config.allocation) await api.allocate(bot.config.id, allocation);
        return true;
      }, 'Bot updated');
      setBusy(false);
      if (ok) onClose();
    } else {
      const created = await act(() => api.createBot({ strategyId, symbol, timeframe, allocation, name: name || undefined, params }), 'Bot deployed to the arena');
      setBusy(false);
      if (created) {
        selectBot(created.id);
        onClose();
      }
    }
  };

  const chips = [0.1, 0.25, 0.5, 1];

  return (
    <Modal
      title={editing ? `Configure ${bot!.config.name}` : 'Deploy a bot'}
      subtitle={editing ? 'Changes to market or logic restart the bot and re-run its backtest.' : 'Each bot runs one strategy on one market with its own isolated slice of the demo account.'}
      onClose={onClose}
      footer={
        <>
          <span className="row faint" style={{ marginRight: 'auto', fontSize: 12 }}>
            <ShieldCheck size={14} />
            Every trade carries a stop & target · isolated margin
          </span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || allocation <= 0 || allocation > maxAlloc} onClick={submit}>
            {editing ? 'Save changes' : `Deploy with ${money(allocation, 0)}`}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        {!editing && (
          <div>
            <div className="section-label">Strategy</div>
            <div className="strategy-picker">
              {meta.strategies.map((s) => (
                <button key={s.id} type="button" className={`strategy-card ${s.id === strategyId ? 'on' : ''}`} onClick={() => pickStrategy(s.id)}>
                  <div className="row" style={{ gap: 8 }}>
                    <StrategyTag id={s.id} />
                    <b>{s.name}</b>
                    {s.id === strategyId && <Check size={15} className="brand" style={{ marginLeft: 'auto' }} />}
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                    {s.tagline}
                  </div>
                  <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
                    {s.market}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid-2">
          <Field label="Market" hint={inPosition ? 'Close the position to change market.' : undefined}>
            <select className="select" value={symbol} disabled={inPosition} onChange={(e) => setSymbol(e.target.value)}>
              {meta.symbols.map((s) => (
                <option key={s} value={s}>
                  {base(s)} / USDT
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name">
            <input className="input" placeholder={`${STRATEGY_STYLE[strategyId].name} · ${base(symbol)}`} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Field label="Timeframe" hint="Lower timeframes trade more, but fees take a larger share of each R.">
          <Segmented value={timeframe} options={meta.timeframes.map((t) => ({ value: t, label: t }))} onChange={(v) => !inPosition && setTimeframe(v)} />
        </Field>

        <div>
          <div className="row between" style={{ marginBottom: 6 }}>
            <span className="field-label">Capital from demo account</span>
            <span className="faint num" style={{ fontSize: 12 }}>
              Available {money(maxAlloc, 0)}
            </span>
          </div>
          <div className="alloc-input">
            <div className="input-affix pre" style={{ width: 150 }}>
              <span className="affix">$</span>
              <input className="input num" type="number" min={0} max={maxAlloc} value={allocation} onChange={(e) => setAllocation(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
            </div>
            <input className="range grow" type="range" min={0} max={Math.max(1, maxAlloc)} step={50} value={Math.min(allocation, maxAlloc)} onChange={(e) => setAllocation(Number(e.target.value))} />
            <div className="row" style={{ gap: 4 }}>
              {chips.map((c) => (
                <button key={c} type="button" className="btn sm ghost" onClick={() => setAllocation(Math.floor(maxAlloc * c))}>
                  {c === 1 ? 'Max' : `${c * 100}%`}
                </button>
              ))}
            </div>
          </div>
          <div className="hint faint" style={{ fontSize: 11.5, marginTop: 6 }}>
            At {Number(params.riskPct ?? 1)}% risk this bot loses about <b className="num">{money(riskDollars)}</b> when a stop is hit and makes about{' '}
            <b className="num">{money(riskDollars * Number(params.rr ?? 2))}</b> at target.
            {allocation > maxAlloc && <span className="down"> Exceeds available capital.</span>}
          </div>
        </div>

        <div>
          <div className="section-label">Risk & parameters</div>
          <ParamFields meta={sMeta} values={params} onChange={setParams} compact />
        </div>
      </div>
    </Modal>
  );
}
