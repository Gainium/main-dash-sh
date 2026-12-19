/**
 * Take profit in both currencies: the share of a spot DCA deal's net profit
 * that is kept in the base asset, taken with one closing order.
 *
 * `parseProfitSplit`, `activeProfitSplit` and `profitSplitKeep` are the same as
 * the engine's (main-app `core/src/bot/dca/profitSplit.ts`). Keep them alike, or
 * the amounts shown here are not the ones the deal closes with.
 */

import { IS_CLOUD } from "@/config/mode";

/**
 * The backend knows `profitSplitBase`. Cloud only until the self-hosted backend
 * pins a version that has it (an older one rejects the whole bot query).
 */
export const PROFIT_SPLIT_BACKEND = IS_CLOUD;

export const PROFIT_SPLIT_MIN = 1;
export const PROFIT_SPLIT_MAX = 99;
export const PROFIT_SPLIT_DEFAULT = 50;

export const PROFIT_SPLIT_MULTI_TP_ERROR =
  "Use a single take profit target with Both";

type SplitSettings = {
  profitSplitBase?: string | number | null | undefined;
  profitCurrency?: string | null | undefined;
  strategy?: string | null | undefined;
  futures?: boolean | null | undefined;
  type?: string | null | undefined;
  useMultiTp?: boolean | null | undefined;
  multiTp?: unknown[] | null | undefined;
};

/** The stored percentage, or undefined when it is unset or out of range. */
export const parseProfitSplit = (
  value: string | number | null | undefined,
): number | undefined => {
  if (value === null || value === undefined || value === "") return;
  const v = +value;
  return Number.isFinite(v) && v >= PROFIT_SPLIT_MIN && v <= PROFIT_SPLIT_MAX
    ? v
    : undefined;
};

/**
 * The share in force for a deal with these settings. The profit currency must
 * be the one the deal was opened from (quote for a long, base for a short): it
 * stays the currency the deal's total is counted in.
 */
export const activeProfitSplit = (
  settings: SplitSettings,
): number | undefined => {
  const share = parseProfitSplit(settings.profitSplitBase);
  if (
    share === undefined ||
    settings.futures ||
    settings.type === "terminal" ||
    (settings.useMultiTp && (settings.multiTp?.length ?? 0) > 1)
  ) {
    return;
  }
  const own = settings.strategy === "SHORT" ? "base" : "quote";
  return (settings.profitCurrency ?? "quote") === own ? share : undefined;
};

const positive = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export type ProfitSplitInput = {
  long: boolean;
  /** Percent of the net profit kept in base, 1-99. */
  share: number;
  /** Coins the deal bought (long) or sold (short), gross. */
  entryQty: number;
  avgPrice: number;
  /** Parts of the deal already closed: take profits, reduce funds. */
  closes?: { qty: number; price: number }[];
  /** Price of the close being sized, or of the one that just filled. */
  price: number;
  /** Worst fee rate of the pair. */
  fee: number;
  /** Lot step of the base asset. */
  step: number;
};

/**
 * Coins of profit to keep in base at this price, a whole number of lot steps.
 *
 * The gain is what is left in base once the capital and both fees are covered:
 * a losing close has none, and a gain below one step cannot be split. Earlier
 * partial closes count at their own price, so re-sizing a partly filled take
 * profit asks for the same coins again instead of splitting the rest twice.
 */
export const profitSplitKeep = ({
  long,
  share,
  entryQty,
  avgPrice,
  closes = [],
  price,
  fee,
  step,
}: ProfitSplitInput): number => {
  if (
    !(entryQty > 0) ||
    !(avgPrice > 0) ||
    !(price > 0) ||
    !(step > 0) ||
    !(share > 0)
  ) {
    return 0;
  }
  const f = fee > 0 && fee < 1 ? fee : 0;
  const closedQty = closes.reduce((a, c) => a + positive(+c.qty), 0);
  const closedValue = closes.reduce(
    (a, c) => a + positive(+c.qty) * positive(+c.price),
    0,
  );
  const cost = entryQty * avgPrice;
  const gain = long
    ? // coins held, less what must still be sold to bring the cost back
      entryQty * (1 - f) -
      closedQty -
      (cost - closedValue * (1 - f)) / (price * (1 - f))
    : // coins the sale proceeds buy back, less what the deal sold
      ((cost * (1 - f) - closedValue) / price + closedQty) * (1 - f) - entryQty;
  if (!(gain > 0)) return 0;
  const max = Math.floor(gain / step + 1e-9);
  const steps = Math.min(Math.round((gain * share) / 100 / step), max);
  return steps > 0 ? +(steps * step).toPrecision(15) : 0;
};

/** The currency the deal's capital comes back in, so its total is counted in it. */
export const splitProfitCurrency = (
  strategy: string | null | undefined,
): "base" | "quote" => (strategy === "SHORT" ? "base" : "quote");

export type ProfitSplitPreviewInput = {
  long: boolean;
  share: number;
  /** Order size, in base when `inBase`, else in quote. */
  size: number;
  inBase: boolean;
  /** Entry price, or the current one for a deal that is not open yet. */
  price: number;
  /** Take profit as a fraction, 0.02 for 2%. */
  tp: number;
  fee: number;
  step: number;
};

export type ProfitSplitPreview = {
  /** Estimated profit kept in base and taken in quote. */
  base: number;
  quote: number;
  /** Share of the profit the rounding leaves in base, 0-100. */
  actualShare: number;
  /** Smallest order the share is worth one lot step at, in quote. */
  minSize: number;
  /** Order from which rounding moves the split by 5 points at most, in quote. */
  goodSize: number;
};

/** What a deal closing on this one order makes, after fees and rounding. */
export const previewProfitSplit = ({
  long,
  share,
  size,
  inBase,
  price,
  tp,
  fee,
  step,
}: ProfitSplitPreviewInput): ProfitSplitPreview | null => {
  if (![size, price, tp, step, share].every((v) => v > 0)) return null;
  const qty = Math.floor((inBase ? size : size / price) / step + 1e-9) * step;
  if (!(qty > 0)) return null;
  // The engine rests the take profit two fees beyond the percentage.
  const close =
    price * (1 + (long ? tp : -tp)) * (long ? 1 + 2 * fee : 1 - 2 * fee);
  const cost = qty * price;
  const gain = long
    ? qty * (1 - fee) - cost / (close * (1 - fee))
    : ((cost * (1 - fee)) / close) * (1 - fee) - qty;
  if (!(gain > 0)) return null;
  const base = profitSplitKeep({
    long,
    share,
    entryQty: qty,
    avgPrice: price,
    price: close,
    fee,
    step,
  });
  const gainPerQuote = gain / cost;
  return {
    base,
    quote: (gain - base) * close * (1 - fee),
    actualShare: (base / gain) * 100,
    minSize: step / (share / 100) / gainPerQuote,
    goodSize: (10 * step) / gainPerQuote,
  };
};

/** Rounds up to two significant digits: a size to suggest, not a measurement. */
export const suggestedSize = (value: number): string => {
  if (!(value > 0) || !Number.isFinite(value)) return "0";
  const unit = 10 ** (Math.floor(Math.log10(value)) - 1);
  return plainAmount(Math.ceil(value / unit - 1e-9) * unit);
};

/** An asset amount in plain digits, never `8.33e-9`. */
export const plainAmount = (value: number | null | undefined): string => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || Math.abs(n) < 5e-9) return "0";
  const abs = Math.abs(n);
  const decimals =
    abs >= 1
      ? 2
      : Math.min(8, Math.max(2, 3 - Math.floor(Math.log10(abs)) - 1));
  return n.toLocaleString("en-US", { maximumFractionDigits: decimals });
};
