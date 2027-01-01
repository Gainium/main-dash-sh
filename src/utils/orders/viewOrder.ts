import { formatOrderForDisplay } from '@/hooks/useBotOrders';
import type { OrderData } from '@/types';
import type { ViewOrder } from '@/types/bots';
import {
  baseRemainderAddFundsIds,
  getOrderTypeLabel,
} from '@/utils/mapOrderName';

/**
 * An order's value and average executed price. Once an order executes, its
 * `price` is the average fill price, so the value is the executed quantity at
 * that price. An order with nothing executed keeps its requested size.
 */
export const orderExecutionValues = (order: {
  price: number;
  quantity: number;
  executedQuantity: number;
}): { total: number; executedPrice: number } => ({
  total:
    order.price *
    (order.executedQuantity > 0 ? order.executedQuantity : order.quantity),
  executedPrice: order.price,
});

/**
 * Maps a raw `OrderData` (GraphQL / socket shape) to the `ViewOrder` shape the
 * order tables and the deal-projection hooks consume.
 *
 * Mirrors `BotDetailsDrawer.transformOrders`; shared so the deal drawer and the
 * bot page derive their orders identically instead of keeping two copies that
 * can drift.
 */
export const orderDataToViewOrder = (
  order: OrderData,
  fallbackExchange?: string,
  /** From `baseRemainderAddFundsIds` over the deal's orders. */
  baseRemainderIds?: ReadonlySet<string>
): ViewOrder => {
  const formatted = formatOrderForDisplay(order);
  const orderTypeLabel = getOrderTypeLabel(
    order.typeOrder || 'regular',
    order.sl || false,
    order.clientOrderId,
    order.reduceFundsId,
    true,
    !!order.addFundsId && !!baseRemainderIds?.has(order.addFundsId)
  );

  return {
    id: formatted.id,
    dealId: formatted.dealId,
    type: formatted.side,
    status: formatted.status,
    symbol: formatted.symbol,
    baseAsset: formatted.baseAsset,
    quoteAsset: formatted.quoteAsset,
    amount: formatted.quantity,
    price: formatted.price,
    filled: formatted.executedQuantity,
    remaining: formatted.quantity - formatted.executedQuantity,
    createTime: new Date(formatted.time).toISOString(),
    ...(formatted.updateTime && {
      updateTime: new Date(formatted.updateTime).toISOString(),
    }),
    side: formatted.side,
    exchange: formatted.exchange || fallbackExchange || 'Unknown',
    executedQuantity: formatted.executedQuantity,
    ...orderExecutionValues(formatted),
    orderType: orderTypeLabel,
    origQty: order.origQty,
    typeOrder: order.typeOrder,
    sl: order.sl,
    clientOrderId: order.clientOrderId,
    reduceFundsId: order.reduceFundsId,
    addFundsId: order.addFundsId,
    // Execution time, which chart markers are plotted on — see
    // `getOrderExecutionTime` for why neither placement time nor `updateTime`
    // is right for every order.
    time: formatted.executionTime,
    executedQty: order.executedQty,
    slippageBps: order.slippageBps,
    slippageQuote: order.slippageQuote,
    slippageSource: order.slippageSource,
    feeQuote: order.feeQuote,
    feeEstimated: order.feeEstimated,
    feeConverted: order.feeConverted,
    acBefore: order.acBefore,
    acAfter: order.acAfter,
  };
};

/**
 * Splits a deal's raw orders into the still-resting set and the terminal set
 * (filled / cancelled) — the two buckets `useDealSmartOrders` needs.
 */
export const splitDealOrders = (
  orders: OrderData[] | undefined,
  fallbackExchange?: string,
  deal?: Parameters<typeof baseRemainderAddFundsIds>[1]
): { pendingOrders: ViewOrder[]; completedOrders: ViewOrder[] } => {
  const pendingOrders: ViewOrder[] = [];
  const completedOrders: ViewOrder[] = [];
  const baseRemainderIds = baseRemainderAddFundsIds(orders ?? [], deal);
  for (const order of orders ?? []) {
    const view = orderDataToViewOrder(
      order,
      fallbackExchange,
      baseRemainderIds
    );
    const status = String(order.status || '').toUpperCase();
    if (status === 'FILLED' || status === 'CANCELED' || status === 'CANCELLED') {
      completedOrders.push(view);
    } else {
      pendingOrders.push(view);
    }
  }
  return { pendingOrders, completedOrders };
};
