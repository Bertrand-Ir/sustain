import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import type { Trade } from '../../shared/types';
import { api } from './api';
import { useStore } from './store';

const useTradeStore = create<{ trades: Trade[]; key: string; loaded: boolean }>(() => ({ trades: [], key: '', loaded: false }));

/** Live trades of every strategy, refreshed whenever a trade count changes. */
export function useTrades() {
  const key = useStore((s) => (s.snap ? s.snap.strategies.map((x) => `${x.id}:${x.live.trades}`).join('|') : ''));
  const trades = useTradeStore((s) => s.trades);
  const loaded = useTradeStore((s) => s.loaded);
  const refresh = useCallback(async () => {
    const t = await api.trades();
    useTradeStore.setState({ trades: t, loaded: true });
  }, []);
  useEffect(() => {
    if (useTradeStore.getState().key === key && useTradeStore.getState().loaded) return;
    useTradeStore.setState({ key });
    void refresh();
  }, [key, refresh]);
  const patch = (t: Trade) => useTradeStore.setState({ trades: useTradeStore.getState().trades.map((x) => (x.id === t.id ? t : x)) });
  return { trades, loaded, refresh, patch };
}
