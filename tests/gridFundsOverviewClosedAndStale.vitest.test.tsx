// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * Spec 211. §1.1: the Funds Overview of a sold grid shows what it ended with.
 * §2: the panel of an open grid follows the price feed, refreshes when the tab
 * is back, and marks a price that stopped refreshing. Real price module; only
 * the ticker request is faked.
 */

// The first test also loads the whole panel, slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let tick = { price: 100, ok: true };

vi.mock('@/lib/fetchWithTimeout', () => ({
  fetchWithTimeout: vi.fn(async (url: string) => {
    if (!tick.ok) throw new Error('offline');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        status: 'OK',
        data: url.endsWith('exchange=bybit')
          ? [{ pair: 'AAAUSDT', price: tick.price }]
          : [],
      }),
    };
  }),
}));
vi.mock('@/lib/priceCache', () => ({
  getCachedPrices: async () => null,
  saveCachedPrices: async () => undefined,
}));
vi.mock('@/lib/storeUtils', () => ({
  waitForUsdRateStoreHydration: async () => 1,
}));
vi.mock('@/components/widgets/bots/drawer/DrawerSection', () => ({
  DrawerSection: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const makeBot = (over = {}) => ({
  _id: 'g',
  status: 'open',
  exchange: 'paperBybit',
  symbol: { symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT' },
  settings: { pair: 'AAAUSDT', profitCurrency: 'quote', strategy: 'LONG' },
  initialBalances: { base: 5, quote: 500 },
  initialPrice: 100,
  usdRate: 1,
  currentBalances: { base: 5, quote: 500 },
  lastPrice: 98,
  lastUsdRate: 1,
  profit: { total: 7, totalUsd: 7, freeTotal: 7, freeTotalUsd: 7 },
  ...over,
});

const mount = async (bot: unknown) => {
  const { default: Panel } =
    await import('@/components/widgets/bots/drawer/DrawerGridFundsOverview');
  render(<Panel widgetId="w" bot={bot as never} />);
  await act(() => vi.advanceTimersByTimeAsync(100));
};

/** The first "Last Price" row: its text, and whether it is dimmed. */
const lastPrice = () => {
  const row = screen.getByText('Last Price').parentElement as HTMLElement;
  return {
    text: row.textContent ?? '',
    pending: !!row.querySelector('.opacity-50'),
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  tick = { price: 100, ok: true };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('grid Funds Overview', () => {
  test('§1.1 a sold grid shows its real end balance and Net PnL', async () => {
    await mount(
      makeBot({
        status: 'closed',
        currentBalances: { base: 0, quote: 992 },
        profit: { total: -1, totalUsd: -1.7, freeTotal: 7, freeTotalUsd: 7 },
      })
    );
    expect(document.body.textContent).toContain('998.3 USDT');
    expect(document.body.textContent).toMatch(/-\$?1\.70?/);
    expect(document.body.textContent).not.toContain('991');
    expect(lastPrice()).toEqual({
      text: expect.stringContaining('98.00'),
      pending: false,
    });
  });

  test('spec 216 §3.2 a restarted grid counts its earlier runs in Net PnL', async () => {
    // An earlier run closed with 40; nothing moved since the restart.
    await mount(
      makeBot({
        profit: { total: 47, totalUsd: 47, freeTotal: 7, freeTotalUsd: 7 },
        bookedSinceBaseline: 0,
      })
    );
    expect(document.body.textContent).toContain('547 USDT');
    expect(document.body.textContent).not.toContain('507 USDT');
  });

  test('§2.1 an open grid follows the feed without a bot update', async () => {
    await mount(makeBot());
    expect(lastPrice().text).toContain('100.00');
    tick.price = 90;
    await act(() => vi.advanceTimersByTimeAsync(130_000));
    expect(lastPrice()).toEqual({
      text: expect.stringContaining('90.00'),
      pending: false,
    });
  });

  test('§2.2 coming back to the tab refreshes at once', async () => {
    await mount(makeBot());
    tick.price = 90;
    // Slept for hours: the clock moved, no timer ran.
    vi.setSystemTime(Date.now() + 5 * 3600_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(lastPrice()).toEqual({
      text: expect.stringContaining('90.00'),
      pending: false,
    });
  });

  test('§2.3 a price that stopped refreshing is marked as not live', async () => {
    await mount(makeBot());
    expect(lastPrice().pending).toBe(false);
    tick.ok = false;
    await act(() => vi.advanceTimersByTimeAsync(12 * 60_000));
    expect(lastPrice().pending).toBe(true);
  });
});
