import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const usePwa = create<{ prompt: BeforeInstallPromptEvent | null; installed: boolean; update: (() => void) | null }>(() => ({
  prompt: null,
  installed: window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
  update: null,
}));

export const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

export async function install() {
  const p = usePwa.getState().prompt;
  if (!p) return false;
  await p.prompt();
  const { outcome } = await p.userChoice;
  usePwa.setState({ prompt: null, installed: outcome === 'accepted' });
  return outcome === 'accepted';
}

export function registerPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwa.setState({ prompt: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => usePwa.setState({ installed: true, prompt: null }));

  // Only in production builds: the dev server's module graph must never be cached.
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) usePwa.setState({ update: () => location.reload() });
        });
      });
      setInterval(() => reg.update(), 60 * 60_000);
    } catch {
      /* PWA is progressive: the app works without it */
    }
  });
}
