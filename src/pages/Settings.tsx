import { Download, LogOut, Moon, RotateCcw, ShieldCheck, Smartphone, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AllHidden, HideButton } from '../components/Layout';
import { Wordmark } from '../components/Logo';
import { Confirm, Field, Segmented } from '../components/ui';
import { api, getKey, setKey } from '../lib/api';
import { useLayout } from '../lib/layout';
import { install, isIos, usePwa } from '../lib/pwa';
import { date, money } from '../lib/format';
import { act, useStore } from '../lib/store';

export function Settings() {
  const snap = useStore((s) => s.snap);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const [balance, setBalance] = useState(100);
  const [confirmReset, setConfirmReset] = useState(false);
  const [limit, setLimit] = useState(3);
  const a = snap?.account;
  const pwa = usePwa();
  const hidden = useLayout((s) => s.hidden);
  const show = (id: string) => !hidden[`settings.${id}`];
  useEffect(() => {
    if (a) {
      setBalance(a.strategyCapital);
      setLimit(a.rules.dailyLossLimitPct);
    }
  }, [a?.strategyCapital, a?.rules.dailyLossLimitPct]);
  if (!a) return null;

  return (
    <div className="settings">
      {!['appearance', 'install', 'rules', 'account', 'about'].some(show) && <AllHidden />}
      {show('appearance') && (
        <section className="panel">
          <div className="panel-head">
            <h2>Appearance</h2>
            <div className="actions">
              <HideButton id="appearance" />
            </div>
          </div>
          <div className="panel-body">
            <Field label="Theme">
              <Segmented
                value={theme}
                onChange={setTheme}
                options={[
                  {
                    value: 'dark',
                    label: (
                      <>
                        <Moon size={13} /> Dark
                      </>
                    ),
                  },
                  {
                    value: 'light',
                    label: (
                      <>
                        <Sun size={13} /> Light
                      </>
                    ),
                  },
                ]}
              />
            </Field>
          </div>
        </section>
      )}

      {show('install') && (
        <section className="panel">
          <div className="panel-head">
            <Smartphone size={15} className="faint" />
            <h2>Install app</h2>
            <span className="sub">Runs full-screen from your home screen or dock</span>
            <div className="actions">
              <HideButton id="install" />
            </div>
          </div>
          <div className="panel-body row between" style={{ flexWrap: 'wrap', gap: 12 }}>
            {pwa.installed ? (
              <span className="pill up">
                <span className="dot" /> Installed on this device
              </span>
            ) : pwa.prompt ? (
              <>
                <span className="muted" style={{ fontSize: 12.5 }}>
                  Install Sustain for a full-screen terminal with its own icon.
                </span>
                <button className="btn primary" onClick={() => void install()}>
                  <Download size={14} /> Install Sustain
                </button>
              </>
            ) : (
              <span className="muted" style={{ fontSize: 12.5 }}>
                {isIos ? 'On iPhone/iPad: tap Share, then “Add to Home Screen”.' : 'Open your browser menu and choose “Install app” or “Add to Home screen”.'}
              </span>
            )}
            {getKey() && (
              <button
                className="btn ghost"
                onClick={() => {
                  setKey('');
                  location.reload();
                }}
              >
                <LogOut size={14} /> Lock this device
              </button>
            )}
          </div>
        </section>
      )}

      {show('rules') && (
        <section className="panel">
          <div className="panel-head">
            <ShieldCheck size={15} className="faint" />
            <h2>Risk rules</h2>
            <span className="sub">Enforced by the engine on every strategy and market</span>
            <div className="actions">
              <HideButton id="rules" />
            </div>
          </div>
          <div className="panel-body">
            <ul className="rules">
              <li>
                <b>Risk per trade 0.5%–2%</b>
                <span className="muted">Strategy settings outside this range are clamped.</span>
              </li>
              <li>
                <b>Leverage 1×–{a.rules.maxLeverage}×, isolated</b>
                <span className="muted">Every market trades only its own slice of its strategy’s money. One market can never touch another’s.</span>
              </li>
              <li>
                <b>Stop loss and take profit on every trade</b>
                <span className="muted">Orders cannot be created without both. Same-bar stop + target counts as a loss.</span>
              </li>
              <li>
                <b>Costs at most {a.rules.maxCostPctOfRisk}% of the risk</b>
                <span className="muted">A setup whose stop is so tight that fees and slippage would eat more than this share of each win and loss is skipped, live and in backtests.</span>
              </li>
              <li>
                <b>No FOMO entries</b>
                <span className="muted">Entries are resting limit orders that fill only after every checklist item lines up on a closed candle.</span>
              </li>
            </ul>
            <div className="divider" />
            <div className="grid-2">
              <Field label="Daily loss limit per market" hint="A market that loses this much of its share in a UTC day stops trading until midnight. 0 disables.">
                <div className="row">
                  <div className="input-affix" style={{ width: 120 }}>
                    <input className="input num" type="number" min={0} max={20} step={0.5} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
                    <span className="affix">%</span>
                  </div>
                  <button className="btn" disabled={limit === a.rules.dailyLossLimitPct} onClick={() => act(() => api.updateAccount({ dailyLossLimitPct: limit }), 'Daily loss limit updated')}>
                    Save
                  </button>
                </div>
              </Field>
              <Field label="Fees modelled" hint="Binance USDT-M futures defaults. Limit entries and targets pay maker; stops pay taker plus slippage.">
                <div className="row num" style={{ height: 32, gap: 16 }}>
                  <span>
                    <span className="faint">Maker</span> {(a.makerFee * 100).toFixed(2)}%
                  </span>
                  <span>
                    <span className="faint">Taker</span> {(a.takerFee * 100).toFixed(2)}%
                  </span>
                </div>
              </Field>
            </div>
          </div>
        </section>
      )}

      {show('account') && (
        <section className="panel">
          <div className="panel-head">
            <h2>Demo account</h2>
            <span className="sub">Opened {date(a.createdAt)}</span>
            <div className="actions">
              <HideButton id="account" />
            </div>
          </div>
          <div className="panel-body">
            <Field label="Starting money per strategy" hint="Resetting gives every strategy a fresh account with this amount, split evenly across its markets. Live trades and journal notes are deleted; backtests are kept.">
              <div className="row">
                <div className="input-affix pre" style={{ width: 160 }}>
                  <span className="affix">$</span>
                  <input className="input num" type="number" min={10} step={10} value={balance} onChange={(e) => setBalance(Number(e.target.value))} />
                </div>
                <button className="btn danger" onClick={() => setConfirmReset(true)}>
                  <RotateCcw size={14} /> Reset demo account
                </button>
              </div>
            </Field>
          </div>
        </section>
      )}

      {show('about') && (
        <section className="panel">
          <div className="panel-body row between">
            <Wordmark />
            <span className="row faint" style={{ fontSize: 12, gap: 6 }}>
              Paper trading on live Binance market data · v0.2
              <HideButton id="about" />
            </span>
          </div>
        </section>
      )}

      {confirmReset && (
        <Confirm
          title="Reset the demo account?"
          message={`All positions, live trades and journal notes are deleted, and every strategy starts again with ${money(balance, 0)}. This can’t be undone.`}
          confirm="Reset everything"
          danger
          onConfirm={() => act(() => api.reset(balance), 'Demo account reset')}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
