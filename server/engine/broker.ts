import type { Position, Setup, Side, Trade } from '../../shared/types.js';

export interface BrokerOptions {
  makerFee: number; // limit fills (entries, take profits), fraction (0.0002 = 0.02%)
  takerFee: number; // stop fills / market closes
  slippage: number; // fraction applied to stop fills
  riskPct: number;
  leverage: number;
  dailyLossLimitPct: number;
}

export type BrokerEvent =
  { type: 'filled'; position: Position } | { type: 'closed'; trade: Omit<Trade, 'id' | 'scenarioId' | 'strategyId' | 'symbol' | 'timeframe' | 'source'>; key: string } | { type: 'expired'; setup: Setup } | { type: 'halted'; dayPnl: number };

const dayKey = (t: number) => Math.floor(t / 86_400_000);

/**
 * Isolated paper sub-account for one strategy on one market. One position at a time, one resting order at a time.
 * Every position carries a stop loss and a take profit — there is no way to open one without them.
 * Fill model is deliberately conservative: when a bar touches both stop and target, the stop wins.
 */
export class PaperBroker {
  position: Position | null = null;
  pending: Setup | null = null;
  halted = false;
  dayPnl = 0;
  private day = -1;
  private dayStartBalance: number;

  constructor(
    public balance: number,
    public opts: BrokerOptions,
  ) {
    this.dayStartBalance = balance;
  }

  restore(s: { position: Position | null; pending: Setup | null; halted: boolean; dayPnl: number; day: number; dayStartBalance: number }) {
    this.position = s.position;
    this.pending = s.pending;
    // a halt only ever comes from real losses; clear any left without one
    this.halted = s.halted && s.dayPnl < 0;
    this.dayPnl = s.dayPnl;
    this.day = s.day;
    this.dayStartBalance = s.dayStartBalance;
  }

  dump() {
    return { position: this.position, pending: this.pending, halted: this.halted, dayPnl: this.dayPnl, day: this.day, dayStartBalance: this.dayStartBalance };
  }

  /** Move money in or out of this market's sub-account (only while flat). */
  setBalance(b: number) {
    this.balance = b;
    this.dayStartBalance = b;
  }

  place(setup: Setup): boolean {
    if (this.position || this.halted) return false;
    this.pending = setup;
    return true;
  }

  cancel() {
    this.pending = null;
  }

  unrealized(price: number): number {
    const p = this.position;
    if (!p) return 0;
    return (price - p.entry) * p.qty * (p.side === 'long' ? 1 : -1) - p.fees;
  }

  /**
   * Process a span of prices. For backtests that is a whole bar (o,h,l,c);
   * live it is the range traded since the previous tick.
   */
  process(t: number, open: number, high: number, low: number, close: number): BrokerEvent[] {
    const ev: BrokerEvent[] = [];
    this.rollDay(t);

    if (this.pending && t >= this.pending.expiresAt && !this.position) {
      ev.push({ type: 'expired', setup: this.pending });
      this.pending = null;
    }

    let filledNow = false;
    const s = this.pending;
    if (s && !this.position && t >= s.createdAt) {
      const hit = s.side === 'long' ? low <= s.entry : high >= s.entry;
      if (hit) {
        // limit order: gap through the level fills at the (better) open
        const price = s.side === 'long' ? Math.min(s.entry, open) : Math.max(s.entry, open);
        const pos = this.open(s, price, t);
        if (pos) {
          ev.push({ type: 'filled', position: pos });
          filledNow = true;
        }
        this.pending = null;
      }
    }

    const p = this.position;
    if (p) {
      const long = p.side === 'long';
      const stopHit = long ? low <= p.sl : high >= p.sl;
      // on the fill bar we only credit the target if the bar closed beyond it (unknown intrabar path)
      const tpHit = filledNow ? (long ? close >= p.tp : close <= p.tp) : long ? high >= p.tp : low <= p.tp;
      if (stopHit) {
        const raw = long ? Math.min(p.sl, open) : Math.max(p.sl, open);
        const px = filledNow ? p.sl : raw;
        ev.push(this.close(long ? px * (1 - this.opts.slippage) : px * (1 + this.opts.slippage), t, 'sl'));
      } else if (tpHit) {
        const px = filledNow ? p.tp : long ? Math.max(p.tp, open) : Math.min(p.tp, open);
        ev.push(this.close(px, t, 'tp'));
      }
    }

    // a market with no money (not traded) can never "lose" its daily limit
    if (!this.halted && this.opts.dailyLossLimitPct > 0 && this.dayStartBalance > 0) {
      const live = this.dayPnl + (this.position ? this.unrealized(close) : 0);
      if (live <= -(this.opts.dailyLossLimitPct / 100) * this.dayStartBalance) {
        this.halted = true;
        this.pending = null;
        ev.push({ type: 'halted', dayPnl: live });
      }
    }
    return ev;
  }

  private open(s: Setup, price: number, t: number): Position | null {
    const riskAmount = this.balance * (this.opts.riskPct / 100);
    const dist = Math.abs(price - s.sl);
    if (!(dist > 0) || riskAmount <= 0) return null;
    // the stop must still be on the correct side after a gap fill
    if ((s.side === 'long' && s.sl >= price) || (s.side === 'short' && s.sl <= price)) return null;
    let qty = riskAmount / dist;
    const maxQty = (this.balance * this.opts.leverage) / price;
    qty = Math.min(qty, maxQty);
    const fee = qty * price * this.opts.makerFee;
    this.position = {
      side: s.side,
      entry: price,
      qty,
      sl: s.sl,
      tp: s.tp,
      openedAt: t,
      setupId: s.id,
      riskAmount: qty * dist,
      fees: fee,
      reason: s.reason,
      zone: s.zone,
    };
    return this.position;
  }

  close(price: number, t: number, reason: Trade['exitReason']): BrokerEvent & { type: 'closed' } {
    const p = this.position!;
    const dir = p.side === 'long' ? 1 : -1;
    const exitFee = p.qty * price * (reason === 'tp' ? this.opts.makerFee : this.opts.takerFee);
    const fees = p.fees + exitFee;
    const pnl = (price - p.entry) * p.qty * dir - fees;
    this.balance += pnl;
    this.dayPnl += pnl;
    this.position = null;
    const r = p.riskAmount > 0 ? pnl / p.riskAmount : 0;
    return {
      type: 'closed',
      key: `${p.setupId}-${p.openedAt}`,
      trade: {
        side: p.side as Side,
        entry: p.entry,
        exit: price,
        qty: p.qty,
        sl: p.sl,
        tp: p.tp,
        openedAt: p.openedAt,
        closedAt: t,
        pnl,
        fees,
        r,
        outcome: Math.abs(r) < 0.05 ? 'breakeven' : pnl > 0 ? 'win' : 'loss',
        exitReason: reason,
        reason: p.reason,
        zone: p.zone,
      },
    };
  }

  private rollDay(t: number) {
    const d = dayKey(t);
    if (d !== this.day) {
      this.day = d;
      this.dayPnl = 0;
      this.dayStartBalance = this.balance;
      this.halted = false;
    }
  }
}
