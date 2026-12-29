/** The part of a grid bot its closed value is computed from. */
export interface ClosedGridInput {
  status?: string | undefined;
  settings?:
    | {
        futures?: boolean | undefined;
        profitCurrency?: string | undefined;
        strategy?: string | undefined;
      }
    | undefined;
  initialBalances?: { base: number; quote: number } | undefined;
  currentBalances?: { base: number; quote: number } | undefined;
  initialPrice?: number | undefined;
  usdRate?: number | undefined;
  lastPrice?: number | undefined;
  lastUsdRate?: number | undefined;
  profit?:
    | {
        total?: number | undefined;
        totalUsd?: number | undefined;
        freeTotal?: number | undefined;
        freeTotalUsd?: number | undefined;
      }
    | undefined;
}

export interface ClosedGridValue {
  valueUsd: number;
  /** Final balances, profit included. */
  base: number;
  quote: number;
  /** The value equals initial value + booked profit, so nothing is unrealized. */
  matchesBooked: boolean;
}

/** Below this share of the final value the held side is only dust. */
const DUST_SHARE = 0.005;
/** Booked and held results this close (share of the initial value) differ only
 *  by the closing fee and the USD rate each profit was booked at. */
const BOOKED_TOLERANCE = 0.01;

/**
 * What a finished spot grid ended with, at its last price.
 *
 * Closing by selling moves the proceeds into `currentBalances` AND books the
 * inventory result into `profit.total`. Only grid profit (`freeTotal`) sits
 * outside the balances, so adding `total` counts the closing result twice.
 *
 * Undefined when the bot is not a finished spot grid or lacks the figures.
 */
export const closedGridValue = (
  bot: ClosedGridInput,
  fallbackUsdRate?: number
): ClosedGridValue | undefined => {
  const price = bot.lastPrice;
  const usdRate = bot.lastUsdRate || fallbackUsdRate;
  const held = bot.currentBalances;
  if (
    (bot.status !== 'closed' && bot.status !== 'archive') ||
    bot.settings?.futures ||
    !held ||
    !price ||
    !usdRate
  ) {
    return undefined;
  }

  const profitInBase = bot.settings?.profitCurrency === 'base';
  const isShort = bot.settings?.strategy === 'SHORT';
  const heldQuote = held.base * price + held.quote;
  const inventoryQuote = isShort ? held.quote : held.base * price;
  const nothingHeld = Math.abs(inventoryQuote) <= heldQuote * DUST_SHARE;

  const initialQuote =
    bot.initialBalances && bot.initialPrice
      ? bot.initialBalances.base * bot.initialPrice + bot.initialBalances.quote
      : undefined;

  const total = bot.profit?.total ?? 0;
  let free = bot.profit?.freeTotal || total;
  if (
    !bot.profit?.freeTotal &&
    nothingHeld &&
    bot.initialBalances &&
    bot.initialPrice &&
    initialQuote !== undefined
  ) {
    // No separate grid profit: `total` is either the closing result, which the
    // balances already hold, or grid profit from before the two were split.
    const closingResult = profitInBase
      ? heldQuote / price - initialQuote / bot.initialPrice
      : heldQuote - initialQuote;
    if (Math.abs(total - closingResult) < Math.abs(total) / 2) free = 0;
  }

  const base = held.base + (profitInBase ? free : 0);
  const quote = held.quote + (profitInBase ? 0 : free);
  const valueUsd = (base * price + quote) * usdRate;

  const bookedUsd = bot.profit?.totalUsd;
  if (nothingHeld && initialQuote && bot.usdRate && bookedUsd !== undefined) {
    const initialUsd = initialQuote * bot.usdRate;
    const bookedValue = initialUsd + bookedUsd;
    if (Math.abs(bookedValue - valueUsd) <= initialUsd * BOOKED_TOLERANCE) {
      // Both figures book the closing result, only the USD one after its fee.
      const profitToQuote = profitInBase ? price : 1;
      const closingGross = total - free;
      const freeUsd = free
        ? (bot.profit?.freeTotalUsd ?? free * profitToQuote * usdRate)
        : 0;
      const closingNet = (bookedUsd - freeUsd) / (usdRate * profitToQuote);
      const feeQuote = (closingGross - closingNet) * profitToQuote;
      const fee =
        closingGross !== 0 &&
        feeQuote > 0 &&
        feeQuote <= initialQuote * BOOKED_TOLERANCE
          ? feeQuote
          : 0;
      return {
        valueUsd: bookedValue,
        base: isShort ? base - fee / price : base,
        quote: isShort ? quote : quote - fee,
        matchesBooked: true,
      };
    }
  }
  return { valueUsd, base, quote, matchesBooked: false };
};
