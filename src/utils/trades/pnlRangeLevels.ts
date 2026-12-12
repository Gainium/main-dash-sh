/**
 * Take-profit and stop-loss on the deal card's Worst/Best P/L bar.
 *
 * The bar exists to show sizes against each other (how far the deal has
 * swung), so it is never cut. When TP and SL fit without squeezing the
 * Worst–Best stretch below {@link MIN_SWING_SHARE} of the bar, the bar is
 * drawn to scale with them. When one is further out, the bar keeps its
 * Worst–Best scale and that level shows as an arrow at its end, until the
 * user asks for the to-scale view. Pure, so it is unit-tested.
 */

export interface RangeLevel {
  name: 'TP' | 'SL';
  /** Deal P/L % if the price reached the level (same basis as the bar). */
  roi: number;
  /** The colour of the level's line on the card chart. */
  color?: string;
}

export interface PlacedLevel extends RangeLevel {
  /** 0–100 along the bar, when it is on the drawn scale. */
  pos: number | null;
  /** Which end it points past, when it is off the drawn scale. */
  beyond: 'left' | 'right' | null;
}

export interface RangeLayout {
  min: number;
  max: number;
  levels: PlacedLevel[];
  /** The bar is drawn to scale with every level. */
  toScale: boolean;
  /** Some level only fits on the to-scale view, which a tap opens. */
  canExpand: boolean;
}

/** Worst–Best keeps at least this share of the bar on the at-rest view. */
export const MIN_SWING_SHARE = 0.4;

/** P/L % at `price`, moved from the live P/L % at `current`. */
export function roiAtPrice({
  price,
  current,
  currentRoi,
  positionSize,
  basis,
  isLong,
}: {
  price: number;
  current: number;
  currentRoi: number;
  /** Position size in the base asset. */
  positionSize: number;
  /** What the bar's % is taken of (quote). */
  basis: number;
  isLong: boolean;
}): number | null {
  if (!(price > 0) || !(current > 0) || !(positionSize > 0) || !(basis > 0)) {
    return null;
  }
  const move = (price - current) * positionSize * (isLong ? 1 : -1);
  return currentRoi + (move / basis) * 100;
}

export function layoutPnlRange({
  worst,
  best,
  current,
  levels,
  expanded,
}: {
  /** Worst P/L % (≤ 0). */
  worst: number;
  /** Best P/L % (≥ 0). */
  best: number;
  current: number;
  levels: readonly RangeLevel[];
  expanded: boolean;
}): RangeLayout | null {
  const swingMin = Math.min(worst, current);
  const swingMax = Math.max(best, current);
  const valid = levels.filter((l) => Number.isFinite(l.roi));
  const fullMin = Math.min(swingMin, ...valid.map((l) => l.roi));
  const fullMax = Math.max(swingMax, ...valid.map((l) => l.roi));
  const swing = swingMax - swingMin;
  const full = fullMax - fullMin;
  if (!(full > 0)) return null;
  // No swing yet (a deal that just opened): nothing to squeeze, so draw
  // the levels to scale straight away.
  const fits = !(swing > 0) || swing / full >= MIN_SWING_SHARE;
  const toScale = fits || expanded;
  const min = toScale ? fullMin : swingMin;
  const max = toScale ? fullMax : swingMax;
  const span = max - min;
  if (!(span > 0)) return null;
  return {
    min,
    max,
    toScale,
    canExpand: !fits,
    levels: valid.map((l) => {
      if (l.roi < min) return { ...l, pos: null, beyond: 'left' };
      if (l.roi > max) return { ...l, pos: null, beyond: 'right' };
      return { ...l, pos: ((l.roi - min) / span) * 100, beyond: null };
    }),
  };
}
