import { expect, test } from '@playwright/test';

import { gridChartLines, labelledLines } from '@/utils/bots/gridChartLines';

/**
 * Grid bot card chart: the range, a price-triggered TP / SL, and the open
 * order on each side of the price.
 */

test('range plus the next buy and the next sell', () => {
  const lines = gridChartLines({
    settings: { topPrice: 120, lowPrice: '80' },
    openOrders: [
      { side: 'BUY', price: 98 },
      { side: 'BUY', price: '99' },
      { side: 'BUY', price: 97 },
      { side: 'SELL', price: 102 },
      { side: 'SELL', price: 101 },
    ],
  });
  expect(lines.map((l) => [l.kind, l.price])).toEqual([
    ['sell', 101],
    ['buy', 99],
    ['top', 120],
    ['low', 80],
  ]);
});

test('TP / SL only when they trigger at a price', () => {
  const at = gridChartLines({
    settings: {
      topPrice: 120,
      lowPrice: 80,
      tpSl: true,
      tpSlCondition: 'priceReached',
      tpTopPrice: 130,
      sl: true,
      slCondition: 'priceReached',
      slLowPrice: 70,
    },
  });
  expect(at.map((l) => l.name)).toEqual(['TP', 'SL', 'TOP', 'LOW']);

  const byValue = gridChartLines({
    settings: {
      topPrice: 120,
      lowPrice: 80,
      tpSl: true,
      tpSlCondition: 'valueChanged',
      tpTopPrice: 130,
      sl: false,
      slCondition: 'priceReached',
      slLowPrice: 70,
    },
  });
  expect(byValue.map((l) => l.name)).toEqual(['TOP', 'LOW']);
});

test('skips missing and zero prices', () => {
  const lines = gridChartLines({
    settings: { topPrice: 0, lowPrice: null },
    openOrders: [{ side: 'BUY', price: 0 }, { side: 'SELL' }],
  });
  expect(lines).toEqual([]);
});

test('a tag that would overlap one already placed is left off', () => {
  const lines = gridChartLines({
    settings: { topPrice: 120, lowPrice: 80 },
    openOrders: [
      { side: 'SELL', price: 100.5 },
      { side: 'BUY', price: 99.5 },
    ],
  });
  // Axis 75–125: buy and sell are 1 apart (2 % of the axis).
  const shown = labelledLines(lines, (p) => p, 50);
  expect([...shown]).toEqual(['sell', 'top', 'low']);
});
