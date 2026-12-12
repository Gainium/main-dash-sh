/**
 * Price-axis breaks for the deal card chart, by the same rule as the closed
 * deal chart sent to Telegram: a level far from the candles (a take-profit 3 %
 * above candles that move 0.3 %) would squeeze the candles into a thin band,
 * so an empty stretch wider than both the candle range and 20 % of the whole
 * range is cut out of the axis (at most two, the widest), keeping 8 % of the
 * visible span on either side of the content.
 *
 * The chart then plots every price through {@link brokenScale}: below a cut
 * prices are unchanged, a cut shrinks to a small gap, above it everything
 * moves down by what was cut. Pure, so it is unit-tested.
 */

/** A price range cut out of the axis. */
export interface AxisBreak {
  start: number;
  end: number;
}

/** Each cut keeps this share of the drawn range, for the zigzag. */
const BREAK_GAP_SHARE = 0.04;

export function axisBreaks(
  candleLow: number,
  candleHigh: number,
  levels: readonly number[],
  /** Share of the drawn span kept between a cut and the content beside it
   *  (8 % on the Telegram chart; more on a short card). */
  padShare = 0.08
): AxisBreak[] {
  if (!(candleHigh >= candleLow) || !(candleLow > 0)) return [];
  const blocks = [
    { lo: candleLow, hi: candleHigh },
    ...levels
      .filter((p) => Number.isFinite(p) && p > 0)
      .map((p) => ({ lo: p, hi: p })),
  ].sort((a, b) => a.lo - b.lo);
  const merged: { lo: number; hi: number }[] = [];
  for (const b of blocks) {
    const last = merged[merged.length - 1];
    if (last && b.lo <= last.hi) last.hi = Math.max(last.hi, b.hi);
    else merged.push({ ...b });
  }
  const total = merged[merged.length - 1].hi - merged[0].lo;
  if (!(total > 0)) return [];
  const gaps: AxisBreak[] = [];
  for (let i = 1; i < merged.length; i += 1) {
    gaps.push({ start: merged[i - 1].hi, end: merged[i].lo });
  }
  const minGap = Math.max(candleHigh - candleLow, total * 0.2);
  const chosen = gaps
    .filter((g) => g.end - g.start > minGap)
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, 2);
  if (!chosen.length) return [];
  const visible = total - chosen.reduce((a, g) => a + (g.end - g.start), 0);
  const pad = visible * padShare;
  return chosen
    .map((g) => ({ start: g.start + pad, end: g.end - pad }))
    .filter((g) => g.end > g.start)
    .sort((a, b) => a.start - b.start);
}

export interface BrokenScale {
  /** Price → plotted value. */
  toAxis: (price: number) => number;
  /** Plotted value → price. */
  fromAxis: (value: number) => number;
  /** The cuts in plotted values, for drawing the zigzag. */
  gaps: AxisBreak[];
}

/**
 * Maps prices onto an axis with `breaks` cut out. `visibleSpan` (the price
 * range that stays drawn) sizes each cut's gap. No breaks → identity.
 */
export function brokenScale(
  breaks: readonly AxisBreak[],
  visibleSpan: number
): BrokenScale {
  if (!breaks.length) {
    return { toAxis: (p) => p, fromAxis: (v) => v, gaps: [] };
  }
  const gap = Math.max(visibleSpan, 0) * BREAK_GAP_SHARE;
  // Each cut's start and end on the plotted axis.
  const cuts: { start: number; end: number; s: number; e: number }[] = [];
  let shift = 0;
  for (const b of breaks) {
    const start = b.start - shift;
    cuts.push({ start, end: start + gap, s: b.start, e: b.end });
    shift += b.end - b.start - gap;
  }
  const toAxis = (p: number): number => {
    let moved = 0;
    for (const c of cuts) {
      if (p <= c.s) return p - moved;
      if (p < c.e) return c.start + ((p - c.s) / (c.e - c.s)) * gap;
      moved += c.e - c.s - gap;
    }
    return p - moved;
  };
  const fromAxis = (v: number): number => {
    let moved = 0;
    for (const c of cuts) {
      if (v <= c.start) return v + moved;
      if (v < c.end) return c.s + ((v - c.start) / gap) * (c.e - c.s);
      moved += c.e - c.s - gap;
    }
    return v + moved;
  };
  return {
    toAxis,
    fromAxis,
    gaps: cuts.map((c) => ({ start: c.start, end: c.end })),
  };
}
