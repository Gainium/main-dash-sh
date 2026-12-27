/** Fewest candle slots across the card chart. A shorter history keeps this
 *  candle width and sits on the right, next to "now". */
const MIN_SLOTS = 20;

/** Share of a slot kept for moments with no candle (a closed market), so they
 *  stay in time order without taking visible room. */
const GAP_SHARE = 0.001;

export interface CandleAxis {
  /** Time → axis position. Candle `i` fills the slot from `i` to `i + 1`. */
  toX: (ts: number) => number;
  domain: [number, number];
  /** Tick positions; {@link CandleAxis.tickTime} names the moment of each. */
  ticks: number[];
  /** The moment a tick stands for; null = the live end of the axis. */
  tickTime: (x: number) => number | null;
}

/**
 * The card chart's x-axis: one equal slot per candle that exists, as on a
 * trading chart. On a plain time axis a stock token's nights, weekends and
 * holidays leave holes between the candles and an empty stretch before "now".
 */
export function candleAxis(
  /** Open times of the shown candles, ascending. */
  opens: readonly number[],
  intervalMs: number,
  now: number
): CandleAxis {
  const n = opens.length;
  const slots = Math.max(n, MIN_SLOTS);

  const toX = (ts: number): number => {
    if (n === 0) return 0;
    if (ts < opens[0]) {
      const before = opens[0] - ts;
      return (-GAP_SHARE * before) / (before + intervalMs);
    }
    // The last candle opened at or before `ts`.
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (opens[mid] <= ts) lo = mid;
      else hi = mid - 1;
    }
    const into = ts - opens[lo];
    if (into <= intervalMs) return lo + (into / intervalMs) * (1 - GAP_SHARE);
    const past = into - intervalMs;
    return lo + 1 - GAP_SHARE + (GAP_SHARE * past) / (past + intervalMs);
  };

  // Up to 5 ticks, fewer when the candles fill only part of the width. The
  // last one is the live end, or the last candle when the market is closed.
  const closed = n > 0 && now - opens[n - 1] > 2 * intervalMs;
  const steps = Math.min(n, Math.max(1, Math.round((4 * n) / slots)));
  const ticks: number[] = [];
  for (let i = 0; i < steps; i += 1) {
    ticks.push(Math.floor((i * n) / steps) + 0.5);
  }
  if (!closed) ticks.push(n);
  else if (n > 0 && ticks[ticks.length - 1] !== n - 0.5) ticks.push(n - 0.5);

  return {
    toX,
    domain: [n - slots, n],
    ticks,
    tickTime: (x) => (x >= n ? null : opens[Math.max(0, Math.floor(x))]),
  };
}
