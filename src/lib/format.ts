const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (n: number, decimals: 0 | 2 = 2) => (decimals === 0 ? usd0 : usd2).format(n);

/** Signed money: +$12.40 / −$3.10 (true minus sign). */
export const signedMoney = (n: number, decimals: 0 | 2 = 2) => {
  if (Math.abs(n) < 0.005) return decimals === 0 ? '$0' : '$0.00';
  return (n > 0 ? '+' : '−') + (decimals === 0 ? usd0 : usd2).format(Math.abs(n));
};

export const pct = (n: number, d = 2) => `${n.toFixed(d)}%`;
export const signedPct = (n: number, d = 2) => (Math.abs(n) < 0.005 ? `${(0).toFixed(d)}%` : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}%`);
export const signedR = (n: number, d = 2) => (Math.abs(n) < 0.005 ? `${(0).toFixed(d)}R` : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}R`);

/** Price with precision that suits the instrument. */
export const price = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const d = n >= 1000 ? 2 : n >= 10 ? 3 : n >= 1 ? 4 : 5;
  return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
};

export const priceDecimals = (n: number) => (n >= 1000 ? 2 : n >= 10 ? 3 : n >= 1 ? 4 : 5);

export const pf = (n: number) => (n >= 99 ? '∞' : n.toFixed(2));

export const tone = (n: number) => (n > 0.0001 ? 'up' : n < -0.0001 ? 'down' : '');

export const time = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const dateTime = (t: number) =>
  new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

export const duration = (ms: number) => {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
};

export const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export const base = (symbol: string) => symbol.replace(/USDT$/, '');
