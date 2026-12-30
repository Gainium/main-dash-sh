import { describe, expect, test, vi } from 'vitest';

import { transformGridBotToBot, type GridBot } from '@/types/gridBot';
import { closedGridValue } from '@/utils/bots/grid/closed-value';

/**
 * Spec 216: a restarted spot grid does not show an earlier run's profit as an
 * open loss.
 */

/** First run: 5 of grid profit, closed with 40. Restarted at 10 on 200. */
const makeBot = (over: Record<string, unknown> = {}, settings = {}): GridBot =>
  ({
    _id: 'g',
    status: 'open',
    exchange: 'paperBybit',
    symbol: { symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT' },
    settings: {
      pair: 'AAAUSDT',
      name: 'g',
      profitCurrency: 'quote',
      strategy: 'LONG',
      futures: false,
      budget: 200,
      ...settings,
    },
    initialBalances: { base: 10, quote: 100 },
    initialPrice: 10,
    usdRate: 1,
    currentBalances: { base: 10, quote: 100 },
    lastPrice: 12,
    lastUsdRate: 1,
    profit: { total: 45, totalUsd: 45, freeTotal: 5, freeTotalUsd: 5 },
    bookedSinceBaseline: 0,
    stats: {},
    workingShift: [],
    ...over,
  }) as unknown as GridBot;

const at = (price: number) =>
  [
    { symbol: 'AAAUSDT', price, exchange: 'paperBybit' },
    { symbol: 'USDTUSD', price: 1, exchange: 'all' },
  ] as never;

describe('restarted spot grid', () => {
  test('§1.1 Unrealized is the gain on the coins held; Net adds Realized', () => {
    const r = transformGridBotToBot(makeBot(), at(12));
    expect(r.unrealizedPnlUsd).toBe(20);
    expect(r.valueChangeUsdNumber).toBe(65);
  });

  test('§1.1 nothing moved since the restart: nothing unrealized', () => {
    expect(transformGridBotToBot(makeBot(), at(10)).unrealizedPnlUsd).toBe(0);
  });

  test('§3.1 a starting coin sold since the restart is counted once', () => {
    // One coin bought at 10 sold at 12: 2 booked, 9 coins left.
    const r = transformGridBotToBot(
      makeBot({
        currentBalances: { base: 9, quote: 112 },
        profit: { total: 47, totalUsd: 47, freeTotal: 5, freeTotalUsd: 5 },
        bookedSinceBaseline: 2,
      }),
      at(12)
    );
    expect(r.unrealizedPnlUsd).toBe(18);
    expect(r.valueChangeUsdNumber).toBe(65);
  });

  test('§3.1 profit in the base coin is priced', () => {
    const r = transformGridBotToBot(
      makeBot(
        { profit: { total: 4, totalUsd: 40, freeTotal: 1, freeTotalUsd: 10 } },
        { profitCurrency: 'base' }
      ),
      at(10)
    );
    expect(r.valueChangeUsdNumber).toBe(40);
    expect(r.unrealizedPnlUsd).toBe(0);
  });

  test('§3.2 closed again: the earlier result stays, nothing is unrealized', () => {
    // Second run sold 10 coins at 12: 20 more, no fee.
    const v = closedGridValue(
      makeBot({
        status: 'closed',
        currentBalances: { base: 0, quote: 220 },
        profit: { total: 65, totalUsd: 65, freeTotal: 5, freeTotalUsd: 5 },
        bookedSinceBaseline: 20,
      }) as never
    );
    expect(v?.valueUsd).toBe(265);
    expect(v?.matchesBooked).toBe(true);
    expect(v?.quote).toBeCloseTo(265, 6);
  });

  test('§3.2 closed again with a fee: the end balance is net of it', () => {
    const v = closedGridValue(
      makeBot({
        status: 'closed',
        currentBalances: { base: 0, quote: 220 },
        profit: { total: 64.5, totalUsd: 64.5, freeTotal: 5, freeTotalUsd: 5 },
        bookedSinceBaseline: 19.5,
      }) as never
    );
    expect(v?.valueUsd).toBeCloseTo(264.5, 6);
    expect(v?.matchesBooked).toBe(true);
  });

  test('§3.4 without the field the figures are the same as before', () => {
    // Never restarted: 5 of grid profit, one starting coin sold at 12.
    const r = transformGridBotToBot(
      makeBot({
        currentBalances: { base: 9, quote: 112 },
        profit: { total: 7, totalUsd: 7, freeTotal: 5, freeTotalUsd: 5 },
        bookedSinceBaseline: undefined,
      }),
      at(12)
    );
    expect(r.valueChangeUsdNumber).toBe(25);
    expect(r.unrealizedPnlUsd).toBe(18);
  });

  test.each([
    ['cloud', true],
    ['self-hosted', false],
  ])('§3.3 the field is requested on cloud only: %s', async (_, cloud) => {
    vi.resetModules();
    vi.doMock('../src/config/mode', async (orig) => ({
      ...(await orig<object>()),
      IS_CLOUD: cloud,
    }));
    const { botFragment } =
      await import('@/lib/api/GraphQLQueries-fragments');
    expect(botFragment.includes('bookedSinceBaseline')).toBe(cloud);
    vi.doUnmock('../src/config/mode');
  });
});
