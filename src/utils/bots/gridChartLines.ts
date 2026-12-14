/**
 * The named price lines a grid bot's card chart draws: the grid's range, its
 * take profit / stop loss when they trigger at a price, and the open order
 * on each side of the price (a grid can have hundreds of levels; drawing them
 * all fills the chart).
 */

/** In tag priority order (see {@link labelledLines}). */
export type GridLineKind =
  | 'tp'
  | 'sl'
  | 'sell'
  | 'buy'
  | 'top'
  | 'low'
  | 'trailUp'
  | 'trailDown';

export interface GridChartLine {
  kind: GridLineKind;
  /** Short name drawn on the line. */
  name: string;
  price: number;
}

/** The grid settings the lines come from. */
export interface GridLineSettings {
  topPrice?: number | string | null;
  lowPrice?: number | string | null;
  tpSl?: boolean | null;
  tpSlCondition?: string | null;
  tpTopPrice?: number | string | null;
  sl?: boolean | null;
  slCondition?: string | null;
  slLowPrice?: number | string | null;
  /** Main-app spec 430: the limits a trailing grid moves to. */
  trailingUp?: boolean | null;
  trailingUpLimit?: number | string | null;
  trailingDown?: boolean | null;
  trailingDownLimit?: number | string | null;
}

/** An open order, as much of it as the lines need. */
export interface GridLineOrder {
  side?: string | null;
  price?: number | string | null;
}

const NAMES: Record<GridLineKind, string> = {
  tp: 'TP',
  sl: 'SL',
  top: 'TOP',
  low: 'LOW',
  sell: 'SELL',
  buy: 'BUY',
  trailUp: 'TRAIL ↑',
  trailDown: 'TRAIL ↓',
};

function positive(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The lines for one grid bot, most important first (the order tags are
 * placed in). TP / SL only when the bot closes at a price
 * (`priceReached`); a "value changed" TP / SL has no fixed price. The open
 * orders give the next buy (the highest buy) and the next sell (the lowest
 * sell).
 */
export function gridChartLines({
  settings,
  openOrders = [],
}: {
  settings: GridLineSettings;
  openOrders?: readonly GridLineOrder[];
}): GridChartLine[] {
  const out: GridChartLine[] = [];
  const add = (kind: GridLineKind, price: number | null) => {
    if (price !== null) out.push({ kind, name: NAMES[kind], price });
  };
  if (settings.tpSl && settings.tpSlCondition === 'priceReached') {
    add('tp', positive(settings.tpTopPrice));
  }
  if (settings.sl && settings.slCondition === 'priceReached') {
    add('sl', positive(settings.slLowPrice));
  }

  let sell: number | null = null;
  let buy: number | null = null;
  for (const o of openOrders) {
    const price = positive(o.price);
    if (price === null) continue;
    const side = String(o.side ?? '').toUpperCase();
    if (side === 'SELL' && (sell === null || price < sell)) sell = price;
    if (side === 'BUY' && (buy === null || price > buy)) buy = price;
  }
  add('sell', sell);
  add('buy', buy);
  add('top', positive(settings.topPrice));
  add('low', positive(settings.lowPrice));
  if (settings.trailingUp) add('trailUp', positive(settings.trailingUpLimit));
  if (settings.trailingDown)
    add('trailDown', positive(settings.trailingDownLimit));
  return out;
}

/**
 * Which lines get a name and price tag, in the order `lines` lists them
 * (most important first): a tag is left off when it would sit within
 * `minGap` (a fraction of the axis) of one already placed. The line itself is
 * still drawn. A tag (name above the line, price pill on it) is ~20 px tall
 * and the card's plot ~75 px, hence the default.
 */
export function labelledLines(
  lines: readonly GridChartLine[],
  toAxis: (price: number) => number,
  axisSpan: number,
  minGap = 0.27
): Set<GridLineKind> {
  const placed: number[] = [];
  const out = new Set<GridLineKind>();
  if (!(axisSpan > 0)) return out;
  for (const l of lines) {
    const y = toAxis(l.price);
    if (placed.some((p) => Math.abs(p - y) < axisSpan * minGap)) continue;
    placed.push(y);
    out.add(l.kind);
  }
  return out;
}
