import {
  CloseConditionEnum,
  ComboTpBase,
  StrategyEnum,
  type DCABotSettings,
  type DCADeals,
} from "@/types";
import { dealStrategy } from "@/utils/deals/trailing";

/**
 * Where a combo deal's take profit closes it, as a price.
 *
 * A combo take profit is a percentage of the deal's whole P&L over its usage,
 * not a price move, and nothing rests on the exchange for it: the engine
 * solves the price that reaches the target and closes the deal there. This is
 * the same equation (`comboPriceForTarget` in the engine's
 * `bot/combo/tpSolve.ts`), fed from the deal as the dashboard holds it, so the
 * two must change together.
 */
interface ComboTpState {
  isLong: boolean;
  /** Profit is counted in the base asset (coin-margined, or spot in base). */
  profitBase: boolean;
  initialBalances: { base: number; quote: number };
  currentBalances: { base: number; quote: number };
  profit: number;
  funding: number;
  fullFee: number;
  fee: number;
  /** Usage the target is a fraction of. */
  denominator: number;
  /** Target as a fraction (5% = 0.05). */
  target: number;
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

type ComboTpDeal = Pick<
  DCADeals,
  | "initialBalances"
  | "currentBalances"
  | "profit"
  | "funding"
  | "feePaid"
  | "avgPrice"
  | "usage"
  | "settings"
  | "strategy"
>;

/** The engine's price for the target on this state; 0 when there is none. */
function solvePrice(s: ComboTpState): number {
  if (!(s.denominator > 0)) return 0;
  const mult = s.isLong ? 1 : -1;
  const qty = s.isLong
    ? s.currentBalances.base
    : s.initialBalances.base - s.currentBalances.base;
  if (!(qty > 0)) return 0;
  const quote =
    (s.isLong
      ? s.initialBalances.quote - s.currentBalances.quote
      : s.currentBalances.quote) + (s.profitBase ? 0 : s.profit * mult);
  const gap = s.target * s.denominator - s.profit - s.funding + s.fullFee;
  const price = s.profitBase
    ? quote / (qty - s.profit * mult - (gap + qty * s.fee) / mult)
    : (gap + quote * mult) / (qty * (mult - s.fee));
  return Number.isFinite(price) && price > 0 ? price : 0;
}

/**
 * The deal's inputs, or null when a fixed price does not apply: take profit
 * off, closing on something other than a percentage, or trailing (which closes
 * on a pullback after the target, so levels past it can still fill).
 */
function tpState(
  deal: ComboTpDeal,
  settings: Partial<DCABotSettings>,
  makerFee: number,
): ComboTpState | null {
  const target = num(settings.tpPerc) / 100;
  if (
    !settings.useTp ||
    settings.dealCloseCondition !== CloseConditionEnum.tp ||
    settings.trailingTp ||
    settings.useMultiTp ||
    !(target > 0)
  ) {
    return null;
  }
  return solveState(deal, settings, makerFee, target);
}

function solveState(
  deal: ComboTpDeal,
  settings: Partial<DCABotSettings>,
  makerFee: number,
  target: number,
): ComboTpState | null {
  const { initialBalances, currentBalances } = deal;
  if (!initialBalances || !currentBalances) return null;
  const isLong = dealStrategy(deal, settings) === StrategyEnum.long;
  const futures = Boolean(settings.futures);
  const coinm = Boolean(settings.coinm);
  const profitBase = futures ? coinm : settings.profitCurrency === "base";
  const avg = num(deal.avgPrice);
  const usage =
    !settings.comboTpBase || settings.comboTpBase === ComboTpBase.full
      ? deal.usage?.max
      : deal.usage?.current;
  const usageBase = num(usage?.base);
  const usageQuote = num(usage?.quote);
  const denominator = futures
    ? coinm
      ? usageBase
      : usageQuote
    : isLong
      ? profitBase
        ? avg > 0
          ? usageQuote / avg
          : 0
        : usageQuote
      : usageBase * (profitBase ? 1 : avg);
  const feeBase = num(deal.feePaid?.base);
  const feeQuote = num(deal.feePaid?.quote);
  return {
    isLong,
    profitBase,
    initialBalances: {
      base: num(initialBalances.base),
      quote: num(initialBalances.quote),
    },
    currentBalances: {
      base: num(currentBalances.base),
      quote: num(currentBalances.quote),
    },
    profit: num(deal.profit?.total),
    funding: num(deal.funding?.total),
    fullFee: profitBase
      ? feeBase + (avg > 0 ? feeQuote / avg : 0)
      : feeBase * avg + feeQuote,
    fee: makerFee,
    denominator,
    target,
  };
}

/** The price this combo deal's take profit closes at now, or 0 for none. */
export function comboTakeProfitPrice(
  deal: ComboTpDeal,
  settings: Partial<DCABotSettings>,
  makerFee = 0,
): number {
  const state = tpState(deal, settings, makerFee);
  return state ? solvePrice(state) : 0;
}

/**
 * The price this combo deal's stop loss closes at now, or 0 for none. The
 * engine solves it like the take profit, from the deal's P&L over its usage;
 * a combo has no moving, trailing, fixed-price or multiple-target stop.
 */
export function comboStopLossPrice(
  deal: ComboTpDeal,
  settings: Partial<DCABotSettings>,
  makerFee = 0,
): number {
  const perc = settings.slPerc;
  if (!settings.useSl || perc === undefined || `${perc}`.trim() === "")
    return 0;
  const state = solveState(deal, settings, makerFee, num(perc) / 100);
  return state ? solvePrice(state) : 0;
}

/**
 * The furthest price the deal can reach before take profit closes it, or null
 * when nothing bounds it.
 *
 * Every closing grid level that fills on the way shrinks the position and
 * moves the take profit price away, so cutting the grid at today's price would
 * drop levels that still fill. Walk the closing levels outwards instead, and
 * stop at the first one the take profit comes before.
 *
 * The engine books a fill's profit into both the balances and `profit`, and
 * the two cancel in the equation, so only the balances are moved here. Usage
 * is left as it is: a fill can only lower it, and a lower usage brings the
 * take profit closer, so the bound errs towards keeping a level.
 */
export function comboTakeProfitReach(
  deal: ComboTpDeal,
  settings: Partial<DCABotSettings>,
  makerFee: number,
  closingLevels: { price: number; qty: number }[],
): number | null {
  const state = tpState(deal, settings, makerFee);
  if (!state) return null;
  const mult = state.isLong ? 1 : -1;
  let price = solvePrice(state);
  if (!price) return null;
  const ordered = closingLevels
    .filter((l) => l.price > 0 && l.qty > 0)
    .sort((a, b) => (a.price - b.price) * mult);
  for (const level of ordered) {
    if ((level.price - price) * mult >= 0) break;
    state.currentBalances.base -= level.qty * mult;
    state.currentBalances.quote += level.qty * level.price * mult;
    state.fullFee +=
      level.qty * (state.profitBase ? 1 : level.price) * state.fee;
    const next = solvePrice(state);
    // The levels have sold the whole position: the grid itself ends the deal.
    if (!next) return null;
    price = next;
  }
  return price;
}
