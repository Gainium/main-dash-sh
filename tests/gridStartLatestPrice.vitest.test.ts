import { test, expect } from 'vitest';

import {
  findGridStartLatestPrice,
  gridStartBuyAmount,
} from '@/features/bots/shared/runtime/dialogs/gridStartPrices';
import { resolveStoredPairSymbol } from '@/utils/pairs';
import type { ExchangeEnum, Prices } from '@/types';

/**
 * The grid Start dialog reads the live price from the ticker feed, which keys
 * dashed-symbol venues by their native symbol (`SOL-USD`). A new bot's form
 * stores the separator-stripped key (`SOLUSD`), so an exact match missed and
 * the preview ran at price 0.
 */
const feed: Prices = [
  { symbol: 'SOL-USD', price: 58.06, exchange: 'coinbase' as ExchangeEnum },
  { symbol: 'SOL-USDC', price: 58.05, exchange: 'coinbase' as ExchangeEnum },
  { symbol: 'SOL-USDT', price: 58.09, exchange: 'okx' as ExchangeEnum },
  { symbol: 'SOL-USDT', price: 58.07, exchange: 'kucoin' as ExchangeEnum },
  { symbol: 'SOLUSDT', price: 58.1, exchange: 'binance' as ExchangeEnum },
];

const meta = (pair: string, base: string, quote: string) => ({
  pair,
  baseAsset: { name: base },
  quoteAsset: { name: quote },
});

// §1 — /grid/new: the form stores what the pair picker writes.
for (const [exchange, native, base, quote, price] of [
  ['coinbase', 'SOL-USD', 'SOL', 'USD', 58.06],
  ['okx', 'SOL-USDT', 'SOL', 'USDT', 58.09],
  ['kucoin', 'SOL-USDT', 'SOL', 'USDT', 58.07],
] as const) {
  test(`§1 /grid/new on ${exchange}: stored ${native} key finds the live price`, () => {
    const stored = resolveStoredPairSymbol(native, meta(native, base, quote));
    expect(stored).toBe(native.replace('-', ''));
    expect(findGridStartLatestPrice(feed, exchange, [native, stored])).toBe(
      price
    );
    // No metadata yet (first render): the stored key alone still resolves.
    expect(findGridStartLatestPrice(feed, exchange, [stored])).toBe(price);
  });
}

// §1.1 — edit page: the stored bot pair is the native symbol.
test('§1.1 edit page: native SOL-USD still matches', () => {
  expect(findGridStartLatestPrice(feed, 'coinbase', ['SOL-USD'])).toBe(58.06);
});

test('§1 scoped to the exchange and to the exact pair', () => {
  expect(findGridStartLatestPrice(feed, 'binance', ['SOLUSDT'])).toBe(58.1);
  expect(findGridStartLatestPrice(feed, 'coinbase', ['SOLUSDC'])).toBe(58.05);
  expect(findGridStartLatestPrice(feed, 'bybit', ['SOLUSDT'])).toBe(0);
  expect(findGridStartLatestPrice([], 'coinbase', ['SOLUSD'])).toBe(0);
});

// §1.2 — fail safe: never forward an amount computed at price 0.
test('§1.2 no buyAmount without a live price', () => {
  expect(gridStartBuyAmount(0, false, 88.81, 0)).toBeUndefined();
  expect(gridStartBuyAmount(0, true, 0, 5000)).toBeUndefined();
  expect(gridStartBuyAmount(58.06, false, 1.5, 87.09)).toBe(1.5);
  expect(gridStartBuyAmount(58.06, true, 1.5, 87.09)).toBe(87.09);
});
