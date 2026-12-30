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
  /** Position profit booked since the starting balances were last taken, in
   *  the profit currency. Set only on a grid restarted after a close. */
  bookedSinceBaseline?: number | null | undefined;
}

/**
 * Booked profit the bot's balances do not hold, in the profit currency.
 *
 * Grid profit never enters the balances. A position result does, until the
 * grid restarts and takes new starting balances: from then on the results of
 * its earlier runs sit outside them too. The server's twin is
 * `profitOutsideBalances` in main-app.
 */
export const profitOutsideBalances = (
  bot: Pick<ClosedGridInput, 'profit' | 'bookedSinceBaseline'>
): number =>
  typeof bot.bookedSinceBaseline === 'number'
    ? (bot.profit?.total ?? 0) - bot.bookedSinceBaseline
    : bot.profit?.freeTotal || bot.profit?.total || 0;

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
 * inventory result into `profit.total`. Only the profit outside the balances
 * is added to them, so the closing result is not counted twice.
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
  const split = typeof bot.bookedSinceBaseline === 'number';
  let free = profitOutsideBalances(bot);
  if (
    !split &&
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
      const freeTotalUsd = bot.profit?.freeTotalUsd;
      // Earlier runs' results have no USD figure of their own.
      const earlierRuns = split ? free - (bot.profit?.freeTotal ?? 0) : 0;
      const freeUsd = !free
        ? 0
        : freeTotalUsd === undefined
          ? free * profitToQuote * usdRate
          : freeTotalUsd + earlierRuns * profitToQuote * usdRate;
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
