import { test, expect } from '@playwright/test';

import type { OrderData } from '@/types';
import { buildDealChartRows, groupFills } from '@/utils/trades/dealChartSeries';

/**
 * Deal-card sparkline: fill markers must sit at the time and price the orders
 * really filled, not on the next candle's close, and a busy grid must collapse
 * to one marker per candle and side.
 */

const H = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1);

const order = (
  side: 'BUY' | 'SELL',
  ts: number,
  price: number,
  qty = 1
): OrderData =>
  ({
    side,
    status: 'FILLED',
    updateTime: ts,
    price: String(price),
    executedQty: String(qty),
  }) as unknown as OrderData;

const candles = [0, 1, 2, 3].map((i) => ({
  ts: T0 + i * H,
  price: 100 + i * 10, // closes 100, 110, 120, 130
  time: String(i),
}));

const build = (
  orders: OrderData[],
  extra: Partial<Parameters<typeof buildDealChartRows>[0]> = {}
) =>
  buildDealChartRows({
    priceData: candles,
    orders,
    isLong: true,
    intervalMs: H,
    windowStart: T0,
    entryPrice: 0,
    tpPrice: null,
    formatTime: String,
    ...extra,
  });

test('a fill sits at its own price and time, between candles', () => {
  const rows = build([order('BUY', T0 + 1.5 * H, 104)]);
  const marker = rows.find((r) => r.buyMarker !== null);
  expect(marker?.buyMarker).toBe(104);
  expect(marker?.ts).toBe(T0 + 1.5 * H);
  expect(marker?.price).toBeNull();
  // Candle rows are untouched and still in time order.
  expect(rows.map((r) => r.ts)).toEqual(
    [...rows.map((r) => r.ts)].sort((a, b) => a - b)
  );
});

test('fills in one candle collapse to one marker per side, qty-weighted', () => {
  const groups = groupFills(
    [
      { ts: T0 + 0.1 * H, price: 100, qty: 1 },
      { ts: T0 + 0.3 * H, price: 106, qty: 2 },
      { ts: T0 + 1.2 * H, price: 120, qty: 1 },
    ],
    H,
    T0
  );
  expect(groups).toHaveLength(2);
  expect(groups[0].count).toBe(2);
  expect(groups[0].price).toBeCloseTo(104, 9);
  expect(groups[1].count).toBe(1);

  const rows = build([
    order('BUY', T0 + 0.2 * H, 101),
    order('BUY', T0 + 0.4 * H, 103),
    order('SELL', T0 + 0.6 * H, 107),
  ]);
  expect(rows.filter((r) => r.buy)).toHaveLength(1);
  expect(rows.filter((r) => r.sell)).toHaveLength(1);
});

test('fills before the window are not drawn but still move the TP', () => {
  const rows = build(
    [order('BUY', T0 - 5 * H, 200), order('BUY', T0 + 0.5 * H, 100)],
    { entryPrice: 150, tpPrice: 165 }
  );
  expect(rows.filter((r) => r.buy)).toHaveLength(1);
  // First candle: only the out-of-window fill (avg 200) → TP 200 × 1.1.
  expect(rows[0].tp).toBeCloseTo(220, 6);
  // After the in-window fill the average is 150 → the real TP.
  expect(rows[rows.length - 1].tp).toBeCloseTo(165, 6);
});

test('every row has a unique ts', () => {
  const rows = build([order('BUY', T0 + H, 105), order('SELL', T0 + H, 115)]);
  const ts = rows.map((r) => r.ts);
  expect(new Set(ts).size).toBe(ts.length);
});
