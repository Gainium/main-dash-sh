import type { ChartOrderLine } from '@/types';

const levelKey = (price: number, side: string) =>
  `${side.toLowerCase()}@${price}`;

/**
 * Overlay a grid bot's live open orders on the preview ladder. A level that
 * already has a live order (same price and side) is drawn once, as the live
 * order; levels without one keep their preview line, so the ladder still
 * fills in as orders are placed.
 */
export const mergeLiveOrderLines = (
  preview: ChartOrderLine[],
  live: ChartOrderLine[]
): ChartOrderLine[] => {
  if (!live.length) return preview;
  const taken = new Set(live.map((l) => levelKey(l.price, l.side)));
  return [
    ...preview.filter((l) => !taken.has(levelKey(l.price, l.side))),
    ...live,
  ];
};
