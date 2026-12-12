/** One UTC day of trading in one asset on one side: what the analysis reads to ask "bought on an exchange in the last
 *  75 days". Volume counts only pairs quoted in a dollar stablecoin or USD, so it is a floor, never a guess. */
export interface TradeDay {
  readonly day: string;
  readonly asset: string;
  readonly side: 'buy' | 'sell';
  readonly trades: number;
  readonly volumeUsd: number;
}

/** Accumulates fills into trade days while an adapter pages through them. */
export class TradeDayTally {
  private readonly days = new Map<string, { trades: number; volumeUsd: number }>();

  /** `usd` null: the pair is not dollar-quoted, the trade counts but adds no volume. Unknown sides are ignored. */
  add(timeMs: number, asset: string, side: string, usd: number | null): void {
    const s = side.toLowerCase();
    if ((s !== 'buy' && s !== 'sell') || !Number.isFinite(timeMs) || !asset) return;
    const key = `${new Date(timeMs).toISOString().slice(0, 10)}|${asset.toUpperCase()}|${s}`;
    const slot = this.days.get(key) ?? { trades: 0, volumeUsd: 0 };
    slot.trades += 1;
    if (usd !== null && Number.isFinite(usd)) slot.volumeUsd += usd;
    this.days.set(key, slot);
  }

  rows(): TradeDay[] {
    return [...this.days].map(([key, v]) => {
      const [day, asset, side] = key.split('|') as [string, string, 'buy' | 'sell'];
      return { day, asset, side, trades: v.trades, volumeUsd: Math.round(v.volumeUsd * 100) / 100 };
    });
  }
}
