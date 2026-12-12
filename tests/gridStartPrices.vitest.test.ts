import { test, expect } from 'vitest';

import { resolveGridStartPrices } from '@/features/bots/shared/runtime/dialogs/gridStartPrices';
import {
  createGridBotOrders,
  getEstimateGridBalance,
} from '@/utils/bots/dca/example-orders-core';

/**
 * The grid Start dialog previews orders for a saved bot. A bot that was never
 * started is stored with `initialPrice: 0`; `??` kept that 0 as the grid
 * anchor, so the preview put every level above the price and sized each
 * order at the exchange minimum instead of splitting the investment.
 */
const symbol = {
  pair: 'SOL-USD',
  exchange: 'coinbase',
  baseAsset: { minAmount: 0.00000001, maxAmount: 1e9, step: 0.00000001, name: 'SOL' },
  quoteAsset: { minAmount: 1, name: 'USD' },
  maxOrders: 500,
  priceAssetPrecision: 2,
};
const gridSettings = {
  pair: 'SOL-USD',
  lowPrice: 53.98,
  topPrice: 65.98,
  levels: 10,
  budget: 1350,
  gridType: 'arithmetic',
  sellDisplacement: 0,
  useStartPrice: false,
  startPrice: '',
  profitCurrency: 'base',
  orderFixedIn: 'base',
  futures: false,
  coinm: false,
  feeOrder: false,
  updatedBudget: true,
  useOrderInAdvance: false,
  ordersInAdvance: 6,
  strategy: 'LONG',
  futuresStrategy: 'NEUTRAL',
};
const preview = (initialPrice: number, latestPrice: number) =>
  createGridBotOrders(
    { all: false, nosplice: false, withoutErrorCheck: true, initialPrice } as never,
    { gridSettings, symbol, inputLatestPrice: latestPrice, errors: {}, userFee: 0.006 } as never
  ) || [];

test('a stored initialPrice of 0 falls back to the live price', () => {
  expect(resolveGridStartPrices(gridSettings, 0, 57.51)).toEqual({ lp: 57.51, startPrice: 57.51 });
  expect(resolveGridStartPrices(gridSettings, undefined, 57.51)).toEqual({ lp: 57.51, startPrice: 57.51 });
  expect(resolveGridStartPrices(gridSettings, null, 57.51)).toEqual({ lp: 57.51, startPrice: 57.51 });
});

test('a real stored initialPrice still anchors the grid', () => {
  expect(resolveGridStartPrices(gridSettings, 60, 57.51)).toEqual({ lp: 57.51, startPrice: 60 });
});

test('a custom start price wins over both', () => {
  const s = { useStartPrice: true, startPrice: '55' };
  expect(resolveGridStartPrices(s, 60, 57.51)).toEqual({ lp: 55, startPrice: 55 });
  expect(resolveGridStartPrices({ useStartPrice: true, startPrice: '0' }, 0, 57.51)).toEqual({ lp: 57.51, startPrice: 57.51 });
  expect(resolveGridStartPrices({ useStartPrice: false, startPrice: '55' }, 0, 57.51)).toEqual({ lp: 57.51, startPrice: 57.51 });
});

test('never-started bot: the preview splits the investment, not minimum-size orders', () => {
  const { startPrice } = resolveGridStartPrices(gridSettings, 0, 57.51);
  const orders = preview(startPrice, 57.51);
  expect(orders.filter((o) => o.side === 'BUY')).toHaveLength(3);
  expect(orders.filter((o) => o.side === 'SELL')).toHaveLength(7);
  const quoteValue = orders.reduce((acc, o) => acc + o.qty * o.price, 0);
  expect(quoteValue).toBeGreaterThan(1300);
  expect(quoteValue).toBeLessThan(1500);

  // An anchor of 0 used to produce exchange-minimum orders worth ~12 USD in
  // total. createGridBotOrders now falls back to the live price for it
  // (spec 188), so it previews exactly like the live-price anchor.
  const shape = (os: ReturnType<typeof preview>) => os.map((o) => [o.side, o.price, o.qty]);
  expect(shape(preview(0, 57.51))).toEqual(shape(preview(57.51, 57.51)));
});

test('required balance is sized from the preview anchor', () => {
  const orders = preview(57.51, 57.51);
  const sellQty = orders
    .filter((o) => o.side === 'SELL')
    .reduce((acc, o) => acc + o.qty, 0);
  const estimate = getEstimateGridBalance(
    orders as never,
    { ...gridSettings, name: '' } as never,
    symbol as never,
    undefined,
    false,
    57.51
  );
  // Profit in base reserves the largest sell levels, so a little above the
  // preview's sells, never the 7 exchange-minimum orders (~0.15 SOL) of a
  // grid anchored at 0.
  expect(estimate.base).toBeGreaterThanOrEqual(sellQty);
  expect(estimate.base).toBeLessThan(sellQty * 1.05);
  const buyQuote = orders
    .filter((o) => o.side === 'BUY')
    .reduce((acc, o) => acc + o.qty * o.price, 0);
  expect(estimate.quote).toBeCloseTo(buyQuote, 1);
});
