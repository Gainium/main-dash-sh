import { describe, expect, it } from 'vitest';

import { mergeLiveOrderLines } from '@/components/widgets/bots/liveOrderOverlay';
import { GRID_FORM_DEFAULTS } from '@/contexts/bots/form/formDefaults';
import { ExchangeEnum, type ChartOrderLine, type DCAGrid } from '@/types';
import {
  createGridBotOrders,
  defaultContext,
  gridEditAnchorPrice,
} from '@/utils/bots/dca/example-orders-core';
import { createExampleOrdersStore } from '@/utils/bots/dca/example-orders';
import { math } from '@/utils/math';

/**
 * Spec 195. On an existing grid bot the engine sizes every level from the
 * bot's stored start price (initialPriceStart), not from the live price; the
 * edit-page preview must do the same. The create form keeps the live-price
 * anchor (spec 188).
 */

const symbol = {
  pair: 'LINK-USD',
  exchange: ExchangeEnum.coinbase,
  baseAsset: { name: 'LINK', minAmount: 0.01, maxAmount: 1e9, step: 0.01 },
  quoteAsset: { name: 'USD', minAmount: 1 },
  priceAssetPrecision: 3,
  maxOrders: 500,
};

const gridSettings = {
  ...GRID_FORM_DEFAULTS,
  lowPrice: 6.988,
  topPrice: 8.188,
  levels: 30,
  budget: 4495,
  gridType: 'arithmetic',
  profitCurrency: 'quote',
  orderFixedIn: 'base',
  updatedBudget: true,
  useStartPrice: false,
  startPrice: '',
  sellDisplacement: 0,
  feeOrder: false,
  futures: false,
  coinm: false,
  ordersInAdvance: 6,
  useOrderInAdvance: false,
};

const START = 7.496;
const LIVE = 7.75;
const ANCHOR = { startPrice: START, initialPrice: START, lowPrice: 6.988, topPrice: 8.188 };

const ctx = (extra: Record<string, unknown> = {}) =>
  ({
    ...defaultContext,
    botType: 'grid',
    gridSettings,
    symbol,
    inputLatestPrice: LIVE,
    userFee: 0.0004,
    errors: {},
    ...extra,
  }) as unknown as typeof defaultContext;

const shape = (orders: DCAGrid[]) => orders.map((o) => [o.side, o.price, o.qty]);

describe('grid edit preview anchor (spec 195)', () => {
  it('§1.1 an existing bot is sized from its start price, like the engine', () => {
    const anchored = createGridBotOrders(undefined, ctx({ gridEditAnchor: ANCHOR }));
    const explicit = createGridBotOrders({ initialPrice: START }, ctx());
    expect(anchored.length).toBe(30);
    expect(shape(anchored)).toEqual(shape(explicit));
    // engine placed 20.31 (sells) / 20.32 (buys) on this bot
    for (const o of anchored) {
      expect(o.qty).toBeGreaterThanOrEqual(20.31);
      expect(o.qty).toBeLessThanOrEqual(20.32);
    }
  });

  it('§1.1 the store (what the chart renders) uses the start price', async () => {
    const store = createExampleOrdersStore();
    let seen: DCAGrid[] = [];
    store.subscribe((orders) => {
      seen = orders;
    });
    store.setContext(ctx({ gridEditAnchor: ANCHOR }));
    await new Promise((r) => setTimeout(r, 0));
    expect(shape(seen)).toEqual(
      shape(createGridBotOrders({ initialPrice: START }, ctx()))
    );
  });

  it('§1.1 a budget edit keeps the start-price anchor', () => {
    const edited = { ...gridSettings, budget: 6000 };
    const anchored = createGridBotOrders(
      undefined,
      ctx({ gridSettings: edited, gridEditAnchor: ANCHOR })
    );
    const explicit = createGridBotOrders(
      { initialPrice: START },
      ctx({ gridSettings: edited })
    );
    expect(shape(anchored)).toEqual(shape(explicit));
  });

  it('§1.5 a range edit that excludes the saved price re-bases on the live price', () => {
    expect(gridEditAnchorPrice(ANCHOR, 7.6, 8.4)).toBeUndefined();
    expect(gridEditAnchorPrice(ANCHOR, 7.0, 8.4)).toBe(START);
    expect(gridEditAnchorPrice(ANCHOR, 6.988, 8.188)).toBe(START);
    expect(gridEditAnchorPrice(undefined, 6.988, 8.188)).toBeUndefined();
    const moved = { ...gridSettings, lowPrice: 7.6, topPrice: 8.4 };
    expect(
      shape(createGridBotOrders(undefined, ctx({ gridSettings: moved, gridEditAnchor: ANCHOR })))
    ).toEqual(shape(createGridBotOrders({ initialPrice: LIVE }, ctx({ gridSettings: moved }))));
  });

  it('§1.2 with no start price the preview stays anchored at the live price', () => {
    const create = createGridBotOrders(undefined, ctx());
    const live = createGridBotOrders({ initialPrice: LIVE }, ctx());
    expect(shape(create)).toEqual(shape(live));
    expect(shape(create)).not.toEqual(
      shape(createGridBotOrders({ initialPrice: START }, ctx()))
    );
  });
});

describe('grid preview lot-step alignment (spec 196)', () => {
  it('§1.1 sells match the engine (20.31), buys stay at 20.32', () => {
    const orders = createGridBotOrders(undefined, ctx({ gridEditAnchor: ANCHOR }));
    const sells = orders.filter((o) => o.side === 'SELL');
    const buys = orders.filter((o) => o.side === 'BUY');
    expect(sells.length).toBeGreaterThan(0);
    expect(buys.length).toBeGreaterThan(0);
    for (const o of sells) expect(o.qty).toBe(20.31);
    for (const o of buys) expect(o.qty).toBe(20.32);
  });

  it('§1.2 gridRemainder reads an aligned value as on the grid', () => {
    // plain remainder misreads it as almost a whole step
    expect(math.remainder(20.31, 0.01)).toBeGreaterThan(0.009);
    expect(math.gridRemainder(20.31, 0.01)).toBe(0);
    expect(math.gridRemainder(20.06, 0.01)).toBe(0);
    expect(math.gridRemainder(0.118, 0.001)).toBe(0);
    expect(math.gridRemainder(0.00000491, 1e-8)).toBe(0);
  });

  it('§1.2 a genuinely off-grid value keeps its remainder', () => {
    expect(math.gridRemainder(20.315, 0.01)).toBeCloseTo(0.005, 10);
    expect(math.gridRemainder(0.1179, 0.001)).toBeCloseTo(0.0009, 12);
    expect(math.gridRemainder(0.291, 0.01)).toBeCloseTo(0.001, 12);
  });
});

const line = (price: number, side: string, qty: number, extra = {}): ChartOrderLine => ({
  price,
  side,
  qty,
  label: side === 'buy' ? 'Buy' : 'Sell',
  noLabel: false,
  ...extra,
});

describe('live orders over the preview (spec 195)', () => {
  it('§1.3 a level with a live order is drawn once, as the live order', () => {
    const preview = [line(7.708, 'buy', 20.32), line(7.788, 'sell', 20.32)];
    const live = [line(7.708, 'buy', 20.32, { lineStyle: 'solid' })];
    const merged = mergeLiveOrderLines(preview, live, false);
    expect(merged.filter((l) => l.price === 7.708)).toHaveLength(1);
    expect(merged.find((l) => l.price === 7.708)).toBe(live[0]);
  });

  it('§1.4 levels without a live order keep their preview line', () => {
    const preview = [line(7.708, 'buy', 20.32), line(7.788, 'sell', 20.32)];
    const live = [line(7.708, 'buy', 20.32)];
    const merged = mergeLiveOrderLines(preview, live, false);
    expect(merged).toContain(preview[1]);
    expect(merged).toHaveLength(2);
  });

  it('§1.3 only the same price AND side coincide', () => {
    const preview = [line(7.708, 'sell', 20.32), line(7.71, 'buy', 20.32)];
    const live = [line(7.708, 'buy', 20.32)];
    expect(mergeLiveOrderLines(preview, live, false)).toHaveLength(3);
  });

  it('§1.4 no live orders leaves the preview untouched', () => {
    const preview = [line(7.708, 'buy', 20.32)];
    expect(mergeLiveOrderLines(preview, [], false)).toBe(preview);
  });
});
