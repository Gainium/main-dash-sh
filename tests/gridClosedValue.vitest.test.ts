import { describe, expect, test } from 'vitest';

import { transformGridBotToBot, type GridBot } from '@/types/gridBot';
import { closedGridValue } from '@/utils/bots/grid/closed-value';

/**
 * Spec 211 §1.1–§1.6: a finished spot grid is worth what it really ended with.
 * The closing sale is already in the final balances, so it is not added again
 * through `profit.total`.
 */

const makeBot = (over: Record<string, unknown> = {}, settings = {}): GridBot =>
  ({
    _id: 'g',
    status: 'closed',
    exchange: 'paperBybit',
    symbol: { symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT' },
    settings: {
      pair: 'AAAUSDT',
      name: 'g',
      profitCurrency: 'quote',
      strategy: 'LONG',
      futures: false,
      budget: 1000,
      ...settings,
    },
    // 5 @ 100 + 500 = 1000. Grid profit 7, inventory result -8, fee 0.7.
    initialBalances: { base: 5, quote: 500 },
    initialPrice: 100,
    usdRate: 1,
    currentBalances: { base: 0, quote: 992 },
    lastPrice: 98,
    lastUsdRate: 1,
    profit: { total: -1, totalUsd: -1.7, freeTotal: 7, freeTotalUsd: 7 },
    workingShift: [],
    ...over,
  }) as unknown as GridBot;

const prices = [
  { symbol: 'AAAUSDT', price: 150, exchange: 'paperBybit' },
] as never;

describe('finished spot grid value', () => {
  test('§1.1 sold: the closing result counts once and the fee is included', () => {
    const r = transformGridBotToBot(makeBot(), prices);
    expect(r.value).toBe(998.3);
    expect(r.valueChangeUsdNumber).toBe(-1.7);
    expect(r.unrealizedPnlUsd).toBe(0);
    const v = closedGridValue(makeBot() as never);
    expect(v?.quote).toBeCloseTo(998.3, 6);
    expect(v?.base).toBe(0);
  });

  test('§1.1 the end balance does not shift with the USD rate', () => {
    // Started at 0.9992; the closing sale booked at 0.9988, fee 0.7 USDT.
    const v = closedGridValue(
      makeBot({
        usdRate: 0.9992,
        lastUsdRate: 0.9988,
        profit: {
          total: -1,
          totalUsd: 6.99 - 8.7 * 0.9988,
          freeTotal: 7,
          freeTotalUsd: 6.99,
        },
      }) as never
    );
    expect(v?.quote).toBeCloseTo(998.3, 6);
    expect(v?.matchesBooked).toBe(true);
  });

  test('§1.1 profit in base is priced before it joins the balances', () => {
    // 0.07 AAA grid profit; closing result -0.0 in base terms booked below.
    const bot = makeBot(
      {
        profit: {
          total: 0.07 + (992 / 98 - 10),
          totalUsd: -1.7,
          freeTotal: 0.07,
        },
      },
      { profitCurrency: 'base' }
    );
    const r = transformGridBotToBot(bot, prices);
    expect(r.value).toBe(998.3);
    expect(r.unrealizedPnlUsd).toBe(0);
  });

  test('§1.1 short: the result lands on the base side', () => {
    const v = closedGridValue(
      makeBot(
        {
          currentBalances: { base: 10.1, quote: 0 },
          lastPrice: 100,
          profit: { total: 17, totalUsd: 16, freeTotal: 7 },
        },
        { strategy: 'SHORT' }
      ) as never
    );
    expect(v?.matchesBooked).toBe(true);
    expect(v?.valueUsd).toBeCloseTo(1016, 6);
    expect(v?.quote).toBe(7);
    expect(v?.base).toBeCloseTo(10.09, 6);
  });

  test('§1.2 sold with no grid trade: total is only the closing result', () => {
    const r = transformGridBotToBot(
      makeBot({ profit: { total: -8, totalUsd: -8.7, freeTotal: 0 } }),
      prices
    );
    expect(r.value).toBe(991.3);
    expect(r.unrealizedPnlUsd).toBe(0);
  });

  test('§1.3 booked profit that disagrees with the balances is not trusted', () => {
    const r = transformGridBotToBot(
      makeBot({ profit: { total: 150, totalUsd: 150, freeTotal: 7 } }),
      prices
    );
    expect(r.value).toBe(999);
    expect(r.valueChangeUsdNumber).toBe(-1);
  });

  test('§1.4 stopped without selling: inventory at the last price + profit', () => {
    const r = transformGridBotToBot(
      makeBot({
        currentBalances: { base: 5, quote: 500 },
        profit: { total: 7, totalUsd: 7, freeTotal: 7 },
      }),
      prices
    );
    expect(r.value).toBe(997);
    expect(r.valueChangeUsdNumber).toBe(-3);
    expect(r.unrealizedPnlUsd).toBe(-10);
  });

  test('§1.5 profit from before free profit was tracked still counts', () => {
    const r = transformGridBotToBot(
      makeBot({
        status: 'archive',
        currentBalances: { base: 5, quote: 500 },
        profit: { total: 7, totalUsd: 7, freeTotal: 0 },
      }),
      prices
    );
    // Its last price, not the live 150.
    expect(r.value).toBe(997);
  });

  test('§1.6 no price list: computed, not the saved live stats', () => {
    const r = transformGridBotToBot(
      makeBot({
        liveStats: { value: 990.3, valueChange: -9.7, valueChangePerc: -0.97 },
      }),
      []
    );
    expect(r.value).toBe(998.3);
    expect(r.valueChangeUsdNumber).toBe(-1.7);
    expect(r.valueChange).toBe('-0.17');
    expect(r.unrealizedPnlUsd).toBe(0);
  });

  test('§1.7 open and futures grids are not touched', () => {
    expect(
      closedGridValue(makeBot({ status: 'open' }) as never)
    ).toBeUndefined();
    expect(
      closedGridValue(makeBot({}, { futures: true }) as never)
    ).toBeUndefined();
  });
});
