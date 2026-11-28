import { create } from 'zustand';
import type { LayoutStorage } from 'react-resizable-panels';
import { useStore, type Route } from './store';

/** Every hideable section, per page. The order is the order shown in the Layout menu. */
export const PANELS: Record<Route, { id: string; label: string }[]> = {
  terminal: [
    { id: 'bots', label: 'Bot strip' },
    { id: 'chart', label: 'Chart' },
    { id: 'activity', label: 'Activity, positions & history' },
    { id: 'details', label: 'Bot details' },
  ],
  arena: [
    { id: 'allocation', label: 'Capital allocation' },
    { id: 'race', label: 'Performance race' },
    { id: 'readiness', label: 'Go-live readiness' },
    { id: 'leaderboard', label: 'Leaderboard' },
  ],
  lab: [
    { id: 'experiment', label: 'Experiment' },
    { id: 'summary', label: 'Result summary' },
    { id: 'results', label: 'Charts & trade list' },
  ],
  journal: [
    { id: 'journey', label: '90-day journey' },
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

const HIDDEN_KEY = 'sustain.hidden';
const SIZE_PREFIX = 'sustain.layout.';
const MOBILE_PREFIX = 'sustain.mh.';

/** Panel sizes are saved under our own prefix so "Reset layout" can find and clear them. */
export const layoutStorage: LayoutStorage = {
  getItem: (k) => localStorage.getItem(SIZE_PREFIX + k),
  setItem: (k, v) => localStorage.setItem(SIZE_PREFIX + k, v),
};

export const mobileHeightKey = (page: Route, id: string) => `${MOBILE_PREFIX}${page}.${id}`;

interface LayoutState {
  hidden: Record<string, boolean>;
  /** Bumped on reset so resizable groups remount with their default sizes. */
  version: number;
  setHidden: (page: Route, id: string, hidden: boolean) => void;
  reset: (page: Route) => void;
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
  const route = useStore((s) => s.route);
  return !useLayout((s) => s.hidden[`${route}.${id}`]);
}

export function useHiddenCount(page: Route) {
  return useLayout((s) => PANELS[page].filter((p) => s.hidden[`${page}.${p.id}`]).length);
}
