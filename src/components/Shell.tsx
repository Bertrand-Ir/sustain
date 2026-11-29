import { CandlestickChart, CircleAlert, CircleCheck, Info, LayoutList, Moon, Power, RefreshCw, Settings2, Sun, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { money, signedMoney, signedPct, tone } from '../lib/format';
import { usePwa } from '../lib/pwa';
import { act, useStore } from '../lib/store';
import { styleOf } from '../lib/strategy';
import { LayoutMenu } from './Layout';
import { LogoMark } from './Logo';
import { Confirm } from './ui';

export function Sidebar() {
  const route = useStore((s) => s.route);
  const go = useStore((s) => s.go);
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const onStrategies = route === 'strategies' || route === 'strategy';
  return (
    <nav className="sidebar" aria-label="Main">
      <button className="logo-btn" onClick={() => go('charts')} aria-label="Sustain home">
        <LogoMark size={30} />
      </button>
      <button className={`nav-btn ${route === 'charts' ? 'active' : ''}`} onClick={() => go('charts')} data-tip="Charts" aria-label="Charts" aria-current={route === 'charts' ? 'page' : undefined}>
        <CandlestickChart size={19} strokeWidth={1.8} />
        <span className="nav-label">Charts</span>
      </button>
      <button className={`nav-btn ${onStrategies ? 'active' : ''}`} onClick={() => go('strategies')} data-tip="Strategies" aria-label="Strategies" aria-current={onStrategies ? 'page' : undefined}>
        <LayoutList size={19} strokeWidth={1.8} />
        <span className="nav-label">Strategies</span>
      </button>
      <div className="spacer" />
      <button className="nav-btn hide-xs" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label="Toggle theme">
        {theme === 'dark' ? <Sun size={18} strokeWidth={1.8} /> : <Moon size={18} strokeWidth={1.8} />}
      </button>
      <button className={`nav-btn ${route === 'settings' ? 'active' : ''}`} onClick={() => go('settings')} data-tip="Settings" aria-label="Settings" aria-current={route === 'settings' ? 'page' : undefined}>
        <Settings2 size={19} strokeWidth={1.8} />
        <span className="nav-label">Settings</span>
      </button>
    </nav>
  );
}

export function TopBar() {
  const route = useStore((s) => s.route);
  const strategyId = useStore((s) => s.strategyId);
  const metas = useStore((s) => s.meta?.strategies);
  const snap = useStore((s) => s.snap);
  const socket = useStore((s) => s.socket);
  const [confirmStop, setConfirmStop] = useState(false);
  const a = snap?.account;
  const totalPnl = a ? a.equity - a.startingBalance : 0;
  const live = socket === 'open' && snap?.feed.connected;
  const running = a?.engineRunning ?? false;
  const title = route === 'settings' ? 'Settings' : route === 'charts' ? 'Charts' : route === 'strategy' && strategyId ? styleOf(metas, strategyId).name : 'Strategies';

  return (
    <header className="topbar">
      <div className="title">
        <span className="show-xs">
          <LogoMark size={26} />
        </span>
        <h1 className="hide-xs ellipsis">{title}</h1>
        <span className="pill demo">DEMO</span>
      </div>
      {a && (
        <div className="kpis">
          <div className="kpi">
            <span className="k">Equity</span>
            <span className="v num">{money(a.equity)}</span>
          </div>
          <div className="kpi">
            <span className="k">Total P&L</span>
            <span className={`v num ${tone(totalPnl)}`}>
              {signedMoney(totalPnl)}{' '}
              <span className="hide-xs" style={{ fontWeight: 500, fontSize: 12 }}>
                {signedPct(a.startingBalance ? (totalPnl / a.startingBalance) * 100 : 0)}
              </span>
            </span>
          </div>
          <div className="kpi hide-xs">
            <span className="k">Today</span>
            <span className={`v num ${tone(a.dayPnl)}`}>{signedMoney(a.dayPnl)}</span>
          </div>
          <div className="kpi hide-sm">
            <span className="k">Open positions</span>
            <span className="v num">{a.openPositions}</span>
          </div>
        </div>
      )}
      <div className="right">
        <LayoutMenu />
        <span className={`pill ${live ? 'up' : socket === 'connecting' ? 'info' : 'down'}`} title={live ? `${snap?.feed.streams} live market streams` : 'Reconnecting'}>
          <span className={`dot ${live ? 'pulse' : ''}`} />
          <span className="hide-xs">{live ? 'Live data' : socket === 'connecting' ? 'Connecting' : 'Offline'}</span>
        </span>
        {a && (
          <button className={`btn sm ${running ? '' : 'primary'}`} onClick={() => (running ? setConfirmStop(true) : act(() => api.setEngine(true), 'Engine started'))} title={running ? 'Stop taking new trades' : 'Start taking trades'}>
            <Power size={14} />
            <span className="hide-xs">{running ? 'Engine on' : 'Start engine'}</span>
            {running && <span className="dot" style={{ width: 6, height: 6, borderRadius: 3, background: 'var(--up)' }} />}
          </button>
        )}
      </div>
      {confirmStop && (
        <Confirm
          title="Stop the engine?"
          message={
            <>
              Every strategy stops taking new trades and resting orders are cancelled. Analysis keeps running
              {a?.openPositions ? `, and the ${a.openPositions} open position${a.openPositions > 1 ? 's keep their' : ' keeps its'} stop and target.` : '.'}
            </>
          }
          confirm="Stop engine"
          danger
          onConfirm={() => act(() => api.setEngine(false), 'Engine stopped')}
          onClose={() => setConfirmStop(false)}
        />
      )}
    </header>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismiss);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span className={`ico ${t.tone === 'up' ? 'up' : t.tone === 'down' ? 'down' : t.tone === 'warn' ? '' : 'brand'}`}>
            {t.tone === 'up' ? <CircleCheck size={16} /> : t.tone === 'down' ? <CircleAlert size={16} /> : t.tone === 'warn' ? <TriangleAlert size={16} /> : <Info size={16} />}
          </span>
          <div className="grow">
            <div className="t">{t.title}</div>
            {t.message && <div className="m">{t.message}</div>}
          </div>
          <button className="icon-btn sm" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Binance asked the server to slow down: say so calmly, and when it ends. */
export function RateLimitBanner() {
  const until = useStore((s) => s.snap?.feed.restPausedUntil ?? null);
  if (!until || until < Date.now()) return null;
  const at = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="rate-banner" role="status">
      <TriangleAlert size={14} />
      <span>
        Binance asked us to slow down. New charts and backtests load again at <b>{at}</b>. Live prices and open trades are not affected.
      </span>
    </div>
  );
}

/** Shown when a new version of the app has been downloaded by the service worker. */
export function UpdateBanner() {
  const update = usePwa((s) => s.update);
  if (!update) return null;
  return (
    <div className="update-banner" role="status">
      <RefreshCw size={14} />
      <span>A new version of Sustain is ready.</span>
      <button className="btn sm primary" onClick={update}>
        Reload
      </button>
    </div>
  );
}
