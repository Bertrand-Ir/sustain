import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LockScreen } from './components/LockScreen';
import { Sidebar, Toasts, TopBar, UpdateBanner } from './components/Shell';
import { registerPwa } from './lib/pwa';
import { boot, useStore } from './lib/store';
import { Arena } from './pages/Arena';
import { Journal } from './pages/Journal';
import { Lab } from './pages/Lab';
import { Settings } from './pages/Settings';
import { Terminal } from './pages/Terminal';
import './styles.css';
import './pages.css';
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
        {route === 'terminal' && <Terminal />}
        {route === 'arena' && <Arena />}
        {route === 'lab' && <Lab />}
        {route === 'journal' && <Journal />}
        {route === 'settings' && <Settings />}
      </main>
      <Toasts />
      <UpdateBanner />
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
