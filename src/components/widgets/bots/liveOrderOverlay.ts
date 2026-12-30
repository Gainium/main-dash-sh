import type { ChartOrderLine, OrderData } from '@/types';

const levelKey = (price: number, side: string) =>
  `${side.toLowerCase()}@${price}`;

/**
 * Overlay a grid bot's live open orders on the preview ladder. A level that
 * already has a live order (same price and side) is drawn once, as the live
 * order; levels without one keep their preview line, so the ladder still
 * fills in as orders are placed. While the form has unsaved ladder changes the
 * live orders belong to the old settings, so only the preview is drawn.
 */
export const mergeLiveOrderLines = (
  preview: ChartOrderLine[],
  live: ChartOrderLine[],
  ladderEdited: boolean
): ChartOrderLine[] => {
  if (ladderEdited || !live.length) return preview;
  const taken = new Set(live.map((l) => levelKey(l.price, l.side)));
  return [
    ...preview.filter((l) => !taken.has(levelKey(l.price, l.side))),
    ...live,
  ];
};

const LIVE_ORDER_STATUSES = new Set(['NEW', 'PARTIALLY_FILLED']);

/**
 * A bot's stored open orders as live chart lines. Only orders still resting
 * on the exchange are drawn; a filled order is history, not a live level.
 */
export const toLiveOrderLines = (
  record: Record<string, OrderData>
): ChartOrderLine[] => {
  const lines: ChartOrderLine[] = [];
  for (const order of Object.values(record)) {
    if (!LIVE_ORDER_STATUSES.has(String(order.status))) continue;
    const price = parseFloat(String(order.price));
    const qty = parseFloat(String(order.origQty));
    const side = String(order.side).toLowerCase();
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty)) {
      continue;
    }
    lines.push({
      price,
      side,
      qty,
      label: side === 'buy' ? 'Buy' : 'Sell',
      noLabel: false,
      isDraggable: false,
      lineStyle: 'solid',
    });
  }
  return lines;
};
