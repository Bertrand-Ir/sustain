import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LockScreen } from './components/LockScreen';
import { RateLimitBanner, Sidebar, Toasts, TopBar, UpdateBanner } from './components/Shell';
import { registerPwa } from './lib/pwa';
import { boot, useStore } from './lib/store';
import { Charts } from './pages/Charts';
import { Settings } from './pages/Settings';
import { Strategies } from './pages/Strategies';
import { StrategyPage } from './pages/strategy/StrategyPage';
import './styles.css';
import './pages.css';
import './strategy.css';
import './responsive.css';

function App() {
  const route = useStore((s) => s.route);
  const locked = useStore((s) => s.locked);
  if (locked) return <LockScreen />;
  return (
    <div className="app">
      <Sidebar />
      <TopBar />
      <main className={`main route-${route}`}>
        {route === 'strategies' && <Strategies />}
        {route === 'strategy' && <StrategyPage />}
        {route === 'charts' && <Charts />}
        {route === 'settings' && <Settings />}
      </main>
      <Toasts />
      <UpdateBanner />
      <RateLimitBanner />
    </div>
  );
}

registerPwa();
boot();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
