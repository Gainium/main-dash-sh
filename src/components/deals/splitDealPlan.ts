/**
 * Split deal (main-app spec 447): the numbers behind the Split deal dialog.
 *
 * One open terminal deal becomes 2 to 10 deals. Two totals never change: the
 * quantity the deal holds and its cost (quantity x average price). Each row
 * has a quantity (or the same value as a % of the position) and an average
 * price. A row the person edits is pinned; the rows that are not pinned share
 * what is left, the quantity in proportion to their current sizes and the
 * cost at one common average. Pure functions, no React.
 */

export const SPLIT_MIN_DEALS = 2;
export const SPLIT_MAX_DEALS = 10;

export interface SplitPiece {
  qty: number;
  avgPrice: number;
  /** 0 when the row follows the others; otherwise the order it was pinned in. */
  pin: number;
}

export interface SplitContext {
  /** Base the deal holds. */
  totalQty: number;
  /** The deal's average price. */
  avgPrice: number;
  /** Lot step of the pair; 0 when unknown. */
  step: number;
  /** Smallest quantity a deal may hold (the pair's minimum); 0 when unknown. */
  minQty: number;
}

export type SplitField = 'qty' | 'pct' | 'avgPrice';

export interface SplitEditResult {
  pieces: SplitPiece[];
  /** Why the edit was refused; the pieces are then unchanged. */
  error: string | null;
}

const roundToStep = (value: number, step: number): number => {
  if (!(step > 0)) return value;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return Number((Math.round(value / step) * step).toFixed(decimals));
};

/** n rows of equal quantity at the deal's average; the last takes the rounding. */
export function equalSplit(n: number, ctx: SplitContext): SplitPiece[] {
  const count = Math.min(SPLIT_MAX_DEALS, Math.max(SPLIT_MIN_DEALS, n));
  const pieces: SplitPiece[] = [];
  let left = ctx.totalQty;
  for (let i = 0; i < count; i++) {
    const qty =
      i < count - 1 ? roundToStep(ctx.totalQty / count, ctx.step) : left;
    left -= qty;
    pieces.push({ qty, avgPrice: ctx.avgPrice, pin: 0 });
  }
  return pieces;
}

/**
 * Applies one edit and rebalances the rows that are not pinned. The edited row
 * becomes the most recently pinned. When every row is pinned, the row pinned
 * first (other than this one) is released to take up the difference.
 */
export function applySplitEdit(
  current: SplitPiece[],
  index: number,
  field: SplitField,
  value: number,
  ctx: SplitContext,
): SplitEditResult {
  const unchanged = (error: string): SplitEditResult => ({
    pieces: current,
    error,
  });
  const label = `Deal ${index + 1}`;
  if (!Number.isFinite(value) || !(value > 0)) {
    return unchanged(`${label}: enter a number above zero`);
  }
  if (field === 'pct' && value >= 100) {
    return unchanged(`${label}: enter a % below 100`);
  }
  const pieces = current.map((piece) => ({ ...piece }));
  const edited = pieces[index];
  if (!edited) return unchanged(`${label} does not exist`);

  if (field === 'avgPrice') {
    edited.avgPrice = value;
  } else {
    const qty = field === 'pct' ? (ctx.totalQty * value) / 100 : value;
    edited.qty = roundToStep(qty, ctx.step);
    if (!(edited.qty > 0)) {
      return unchanged(`${label}: below one lot step`);
    }
  }
  edited.pin = Math.max(0, ...pieces.map((p) => p.pin)) + 1;

  const others = pieces.map((_, i) => i).filter((i) => i !== index);
  let free = others.filter((i) => pieces[i]?.pin === 0);
  if (free.length === 0) {
    const oldest = [...others].sort(
      (a, b) => (pieces[a]?.pin ?? 0) - (pieces[b]?.pin ?? 0),
    )[0];
    const released = oldest === undefined ? undefined : pieces[oldest];
    if (oldest === undefined || !released) {
      return unchanged(`${label} cannot change alone`);
    }
    released.pin = 0;
    free = [oldest];
  }

  const pinned = pieces.filter((p) => p.pin > 0);
  const restQty = ctx.totalQty - pinned.reduce((s, p) => s + p.qty, 0);
  const restCost =
    ctx.totalQty * ctx.avgPrice -
    pinned.reduce((s, p) => s + p.qty * p.avgPrice, 0);
  const minEach = Math.max(ctx.minQty, ctx.step, 0);
  if (!(restQty > 0) || restQty < minEach * free.length - 1e-12) {
    return unchanged(
      `${label}: too large, the other deals need ${
        minEach > 0 ? `at least ${minEach} each` : 'some of the position'
      }`,
    );
  }
  if (!(restCost > 0)) {
    return unchanged(
      `${label}: average too high, the other deals would need a price of zero or less`,
    );
  }

  const before = (i: number) => current[i]?.qty ?? 0;
  const oldFree = free.reduce((s, i) => s + before(i), 0);
  let left = restQty;
  free.forEach((i, j) => {
    const piece = pieces[i];
    if (!piece) return;
    const qty =
      j < free.length - 1
        ? roundToStep(
            oldFree > 0
              ? (restQty * before(i)) / oldFree
              : restQty / free.length,
            ctx.step,
          )
        : left;
    left -= qty;
    piece.qty = qty;
    piece.avgPrice = restCost / restQty;
  });
  return { pieces, error: null };
}

export function togglePin(pieces: SplitPiece[], index: number): SplitPiece[] {
  const next = Math.max(0, ...pieces.map((p) => p.pin)) + 1;
  return pieces.map((piece, i) =>
    i === index ? { ...piece, pin: piece.pin ? 0 : next } : piece,
  );
}

export interface SplitTotals {
  qty: number;
  cost: number;
  /** Both totals equal the deal's own. */
  whole: boolean;
}

export function splitTotals(
  pieces: SplitPiece[],
  ctx: SplitContext,
): SplitTotals {
  const qty = pieces.reduce((s, p) => s + p.qty, 0);
  const cost = pieces.reduce((s, p) => s + p.qty * p.avgPrice, 0);
  const wantCost = ctx.totalQty * ctx.avgPrice;
  return {
    qty,
    cost,
    whole:
      Math.abs(qty - ctx.totalQty) <= Math.max(ctx.step, ctx.totalQty * 1e-9) &&
      Math.abs(cost - wantCost) <= Math.max(wantCost * 1e-6, 1e-9),
  };
}

/**
 * Why each row could not be its own deal, or null: under the pair's minimum
 * quantity, or worth less than its minimum order at the current price (it
 * could never be closed).
 */
export function splitRowProblems(
  pieces: SplitPiece[],
  limits: { minQty: number; minNotional: number; price: number },
  baseAsset: string,
  quoteAsset: string,
): (string | null)[] {
  return pieces.map((piece) => {
    if (limits.minQty > 0 && piece.qty < limits.minQty) {
      return `Below the minimum of ${limits.minQty} ${baseAsset}`;
    }
    if (
      limits.minNotional > 0 &&
      limits.price > 0 &&
      piece.qty * limits.price < limits.minNotional
    ) {
      return `Worth less than the minimum order of ${limits.minNotional} ${quoteAsset}`;
    }
    return null;
  });
}

/** The take profit price a copied % take profit would have on this piece. */
export function copiedTpPrice(
  piece: SplitPiece,
  tpPerc: number,
  long: boolean,
): number {
  return piece.avgPrice * (1 + ((long ? 1 : -1) * tpPerc) / 100);
}

/** Rows whose copied % take profit is already reached at this price. */
export function tpReachedRows(
  pieces: SplitPiece[],
  tpPerc: number | null,
  long: boolean,
  price: number,
): number[] {
  if (!(tpPerc && tpPerc > 0) || !(price > 0)) return [];
  return pieces
    .map((piece, i) => {
      const tp = copiedTpPrice(piece, tpPerc, long);
      return (long ? tp <= price : tp >= price) ? i : -1;
    })
    .filter((i) => i >= 0);
}

/** What the mutation takes: each row's share of the position and its average. */
export function toSplitPieces(
  pieces: SplitPiece[],
): { share: number; avgPrice: number }[] {
  const total = pieces.reduce((s, p) => s + p.qty, 0);
  return pieces.map((piece) => ({
    share: total > 0 ? piece.qty / total : 0,
    avgPrice: piece.avgPrice,
  }));
}
