import type { OrderData } from '@/types';
import type { TransformedTrade } from '@/types/dcaDeal';
import { isRoaOrder } from '@/utils/mapOrderName';

export type OrderSide = 'SELL' | 'BUY';

/** Short name drawn on a level line, from the order that set it. */
export type LevelName = 'TP' | 'SL' | 'DCA' | 'ADD' | 'REDUC' | 'GRID' | 'BASE';

/** What kind of order a level line comes from; undefined when unknown. */
export function levelName(
  order: Pick<
    OrderData,
    'typeOrder' | 'sl' | 'reduceFundsId' | 'addFundsId' | 'clientOrderId'
  >
): LevelName | undefined {
  if (order.reduceFundsId) return 'REDUC';
  if (
    order.addFundsId ||
    (order.typeOrder === 'dealRegular' &&
      order.clientOrderId &&
      isRoaOrder(order.clientOrderId))
  ) {
    return 'ADD';
  }
  if (order.sl || order.typeOrder === 'stop') return 'SL';
  switch (order.typeOrder) {
    case 'dealTP':
      return 'TP';
    case 'dealRegular':
      return 'DCA';
    case 'dealGrid':
      return 'GRID';
    case 'dealStart':
      return 'BASE';
    default:
      return undefined;
  }
}

export interface TradeLevels {
  /** Upper reference line price (nearest sell at/above current price). */
  topLine?: number;
  /** Order side that produced `topLine` — drives its colour (SELL=red, BUY=green). */
  topSide?: OrderSide;
  /** What the top line's order is (TP, DCA, GRID…). */
  topName?: LevelName;
  /** Lower reference line price (a stop, or nearest buy at/below current price). */
  bottomLine?: number;
  /** Order side that produced `bottomLine`. */
  bottomSide?: OrderSide;
  /** What the bottom line's order is (SL, DCA, TP…). */
  bottomName?: LevelName;
}

/**
 * Derives the two horizontal reference lines drawn on a trade card's
 * sparkline from the deal's open orders.
 *
 * - `topLine`: the nearest SELL at/above the current price, falling back to the
 *   lowest SELL overall. For a long this is the take-profit; for a short, a
 *   DCA (averaging) sell. Always a SELL.
 * - `bottomLine`: a stop order's price if one exists, otherwise the nearest BUY
 *   at/below the current price (falling back to the highest BUY). For a long
 *   this is a DCA (averaging) buy; for a short, the take-profit.
 *
 * Each line also reports the order **side** it came from. The card colours a
 * line by side — SELL = red, BUY = green — matching the trading-desk convention
 * (TP/SL on a long are sells, hence red; DCA buys are green) and working
 * identically for shorts.
 *
 * Pure and dependency-free (no React). Non-finite results are dropped.
 */
export function deriveTradeLevels(
  trade: TransformedTrade,
  orders: OrderData[],
  currentPrice: number | null
): TradeLevels {
  const open = orders.filter(
    (o) =>
      o.dealId === trade.id &&
      (o.status === 'NEW' || o.status === 'PARTIALLY_FILLED')
  );

  const sells = open.filter((o) => o.side === 'SELL');
  const buys = open.filter((o) => o.side === 'BUY');

  const finite = (n: number): boolean => Number.isFinite(n);
  const hasPrice = currentPrice !== null && Number.isFinite(currentPrice);

  const result: TradeLevels = {};

  // Top line: nearest SELL >= currentPrice, else lowest SELL overall.
  if (sells.length > 0) {
    const sellPrices = sells.map((o) => Number(o.price)).filter(finite);
    if (sellPrices.length > 0) {
      const above = hasPrice
        ? sellPrices.filter((p) => p >= (currentPrice as number))
        : [];
      const top =
        above.length > 0 ? Math.min(...above) : Math.min(...sellPrices);
      if (finite(top)) {
        result.topLine = top;
        result.topSide = 'SELL';
        const order = sells.find((o) => Number(o.price) === top);
        result.topName = order ? levelName(order) : undefined;
      }
    }
  }

  // Bottom line: stop order price if present, else nearest BUY <= currentPrice,
  // else highest BUY overall.
  // Detect a stop ONLY by typeOrder === 'stop'. (Using `stopPrice > 0` here is
  // too broad — regular TP/limit orders can carry a stopPrice, which would
  // hijack the bottom line and suppress the DCA buy line entirely.)
  const slOrder = open.find((o) => o.typeOrder === 'stop');
  if (slOrder) {
    const stop = Number(slOrder.stopPrice);
    const slLevel = finite(stop) && stop > 0 ? stop : Number(slOrder.price);
    if (finite(slLevel)) {
      result.bottomLine = slLevel;
      result.bottomSide = slOrder.side === 'BUY' ? 'BUY' : 'SELL';
      result.bottomName = 'SL';
    }
  } else if (buys.length > 0) {
    const buyPrices = buys.map((o) => Number(o.price)).filter(finite);
    if (buyPrices.length > 0) {
      const below = hasPrice
        ? buyPrices.filter((p) => p <= (currentPrice as number))
        : [];
      const bottom =
        below.length > 0 ? Math.max(...below) : Math.max(...buyPrices);
      if (finite(bottom)) {
        result.bottomLine = bottom;
        result.bottomSide = 'BUY';
        const order = buys.find((o) => Number(o.price) === bottom);
        result.bottomName = order ? levelName(order) : undefined;
      }
    }
  }

  return result;
}

export interface ExitLevel {
  price: number;
  side: OrderSide;
}

/**
 * The deal's open take-profit and stop-loss orders, whatever sits nearer to
 * the price (a combo's grid sells are usually closer than its TP). With
 * several of one kind (split TP), the one nearest the current price.
 */
export function deriveExitLevels(
  trade: TransformedTrade,
  orders: OrderData[],
  currentPrice: number | null
): { TP?: ExitLevel; SL?: ExitLevel } {
  const out: { TP?: ExitLevel; SL?: ExitLevel } = {};
  for (const o of orders) {
    if (o.dealId !== trade.id) continue;
    if (o.status !== 'NEW' && o.status !== 'PARTIALLY_FILLED') continue;
    const name = levelName(o);
    if (name !== 'TP' && name !== 'SL') continue;
    const stop = Number(o.stopPrice);
    const price =
      name === 'SL' && Number.isFinite(stop) && stop > 0
        ? stop
        : Number(o.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const prev = out[name];
    const dist = (p: number) =>
      currentPrice !== null ? Math.abs(p - currentPrice) : 0;
    if (!prev || dist(price) < dist(prev.price)) {
      out[name] = { price, side: o.side === 'BUY' ? 'BUY' : 'SELL' };
    }
  }
  return out;
}
