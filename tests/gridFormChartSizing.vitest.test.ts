import { describe, expect, it } from 'vitest';

import { GRID_FORM_DEFAULTS } from '@/contexts/bots/form/formDefaults';
import { ExchangeEnum, type DCAGrid } from '@/types';
import {
  createGridBotOrders,
  defaultContext,
} from '@/utils/bots/dca/example-orders-core';
import { createExampleOrdersStore } from '@/utils/bots/dca/example-orders';

/**
 * Spec 188. The grid bot form's chart is fed by ExampleOrdersStore, which
 * recalculates with no params (no initialPrice). The preview must still be
 * sized from the Investment, anchored at the live price — legacy BotHelper
 * sets `initPrice = latestPrice` for the form preview.
 */

const symbol = {
  pair: 'SOL-USD',
  exchange: ExchangeEnum.coinbase,
  baseAsset: { name: 'SOL', minAmount: 0.00000001, maxAmount: 1e9, step: 0.00000001 },
  quoteAsset: { name: 'USD', minAmount: 1 },
  priceAssetPrecision: 2,
  maxOrders: 500,
};

const gridSettings = (budget: number) => ({
  ...GRID_FORM_DEFAULTS,
  lowPrice: 53.98,
  topPrice: 65.98,
  levels: 10,
  budget,
  gridType: 'arithmetic',
  profitCurrency: 'base',
  orderFixedIn: 'base',
  useStartPrice: false,
  startPrice: '',
  futures: false,
  coinm: false,
  useOrderInAdvance: false,
});

const ctx = (budget: number) =>
  ({
    ...defaultContext,
    botType: 'grid',
    gridSettings: gridSettings(budget),
    symbol,
    inputLatestPrice: 60.5,
    userFee: 0.006,
    errors: {},
  }) as unknown as typeof defaultContext;

const quoteValue = (orders: DCAGrid[]) =>
  orders.reduce((acc, o) => acc + o.qty * o.price, 0);

describe('grid form chart sizing without an initialPrice param (spec 188)', () => {
  it('§1 per-level size follows the Investment', () => {
    const small = createGridBotOrders(undefined, ctx(800));
    const big = createGridBotOrders(undefined, ctx(2000));
    expect(small.length).toBeGreaterThan(0);
    expect(big[0].qty).toBeGreaterThan(small[0].qty * 2);
  });

  it('§1 matches the preview anchored explicitly at the live price', () => {
    const implicit = createGridBotOrders(undefined, ctx(1350));
    const explicit = createGridBotOrders({ initialPrice: 60.5 }, ctx(1350));
    expect(implicit.map((o) => [o.side, o.price, o.qty])).toEqual(
      explicit.map((o) => [o.side, o.price, o.qty])
    );
    // uses (about) the whole investment, not the exchange minimum
    expect(quoteValue(implicit)).toBeGreaterThan(1350 * 0.9);
  });

  it('§1 the store (what the chart renders) sizes from the Investment', async () => {
    const store = createExampleOrdersStore();
    let seen: DCAGrid[] = [];
    store.subscribe((orders) => {
      seen = orders;
    });
    store.setContext(ctx(1350));
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.length).toBeGreaterThan(0);
    expect(quoteValue(seen)).toBeGreaterThan(1350 * 0.9);
  });
});
