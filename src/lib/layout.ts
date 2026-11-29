import { create } from 'zustand';
import type { LayoutStorage } from 'react-resizable-panels';
import { useStore } from './store';

/** Hideable sections per page. Pages without an entry have no Layout menu. Order = order in the menu. */
export const PANELS: Record<string, { id: string; label: string }[]> = {
  charts: [
    { id: 'chart', label: 'Chart' },
    { id: 'markets', label: 'Market list' },
  ],
  'strategy-live': [
    { id: 'markets', label: 'Market picker' },
    { id: 'chart', label: 'Chart' },
    { id: 'activity', label: 'Activity, positions & history' },
    { id: 'details', label: 'Market details' },
  ],
  'strategy-backtest': [
    { id: 'experiment', label: 'Backtest settings' },
    { id: 'summary', label: 'Result summary' },
    { id: 'results', label: 'Charts & trade list' },
  ],
  'strategy-journal': [
    { id: 'trades', label: 'Trade list' },
    { id: 'review', label: 'Trade review' },
  ],
  settings: [
    { id: 'appearance', label: 'Appearance' },
    { id: 'install', label: 'Install app' },
    { id: 'rules', label: 'Risk rules' },
    { id: 'account', label: 'Demo account' },
    { id: 'about', label: 'About' },
  ],
};

export const PAGE_TITLES: Record<string, string> = {
  charts: 'Charts',
  'strategy-live': 'Live',
  'strategy-backtest': 'Backtest',
  'strategy-journal': 'Journal',
  settings: 'Settings',
};

const HIDDEN_KEY = 'sustain.hidden';
const SIZE_PREFIX = 'sustain.layout.';
const MOBILE_PREFIX = 'sustain.mh.';

/** Panel sizes are saved under our own prefix so "Reset layout" can find and clear them. */
export const layoutStorage: LayoutStorage = {
  getItem: (k) => localStorage.getItem(SIZE_PREFIX + k),
  setItem: (k, v) => localStorage.setItem(SIZE_PREFIX + k, v),
};

export const mobileHeightKey = (page: string, id: string) => `${MOBILE_PREFIX}${page}.${id}`;

/** The current page, e.g. "strategy-live" or "settings". */
export const usePage = () => useStore((s) => (s.route === 'strategy' ? `strategy-${s.tab}` : s.route));

interface LayoutState {
  hidden: Record<string, boolean>;
  /** Bumped on reset so resizable groups remount with their default sizes. */
  version: number;
  setHidden: (page: string, id: string, hidden: boolean) => void;
  reset: (page: string) => void;
}

const readHidden = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

export const useLayout = create<LayoutState>((set, get) => ({
  hidden: readHidden(),
  version: 0,
  setHidden: (page, id, h) => {
    const hidden = { ...get().hidden };
    if (h) hidden[`${page}.${id}`] = true;
    else delete hidden[`${page}.${id}`];
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    set({ hidden });
  },
  reset: (page) => {
    const hidden = Object.fromEntries(Object.entries(get().hidden).filter(([k]) => !k.startsWith(`${page}.`)));
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    for (const k of Object.keys(localStorage)) {
      if ((k.startsWith(SIZE_PREFIX) && k.includes(`sx-${page}-`)) || k.startsWith(`${MOBILE_PREFIX}${page}.`)) localStorage.removeItem(k);
    }
    set({ hidden, version: get().version + 1 });
  },
}));

/** Is this section of the current page visible? */
export function useVisible(id: string) {
  const page = usePage();
  return !useLayout((s) => s.hidden[`${page}.${id}`]);
}

export function useHiddenCount(page: string) {
  return useLayout((s) => (PANELS[page] ?? []).filter((p) => s.hidden[`${page}.${p.id}`]).length);
}
