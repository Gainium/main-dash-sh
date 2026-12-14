/**
 * Runner note: Vitest file. Run from the parent:
 * `npx vitest run core/tests/tradingPairsMissingProvider.vitest.test.ts`.
 */

/**
 * The pair list is saved in the browser and reused for 45–75 minutes. A list
 * saved before a venue's pairs were published has no pairs for it, so a bot
 * form on that venue cannot resolve the selected pair: the quote asset is
 * unknown and the available balance reads 0 although the account is funded.
 * A saved list missing a connected venue is therefore re-fetched once it is a
 * couple of minutes old.
 */
import { describe, expect, it } from 'vitest';
import {
  PAIRS_MISSING_PROVIDER_RECHECK_MS,
  isMissingProviderRecheckDue,
  providersMissingPairs,
} from '@/stores/tradingPairsDataStore';

const pair = { pair: 'BTCUSDT' };
const saved = {
  binance: { BTCUSDT: pair },
  hyperliquid: { 'BTC-USDC': pair },
  aster: {},
};

describe('providersMissingPairs', () => {
  it('lists connected venues the saved list has no pairs for', () => {
    expect(
      providersMissingPairs(saved, ['binance', 'aster', 'asterUsdm'])
    ).toEqual(['aster', 'asterUsdm']);
  });

  it('matches venue names case-insensitively and ignores duplicates', () => {
    expect(
      providersMissingPairs(saved, ['BINANCE', 'hyperliquid', 'hyperliquid'])
    ).toEqual([]);
    expect(providersMissingPairs(saved, ['asterUsdm', 'asterUsdm'])).toEqual([
      'asterUsdm',
    ]);
  });

  it('ignores empty provider names', () => {
    expect(providersMissingPairs(saved, [''])).toEqual([]);
  });
});

describe('isMissingProviderRecheckDue', () => {
  const now = 10 * 60 * 60 * 1000;

  it('is due when a connected venue is missing and the list is old enough', () => {
    expect(
      isMissingProviderRecheckDue(
        now - PAIRS_MISSING_PROVIDER_RECHECK_MS,
        now,
        saved,
        ['binance', 'aster']
      )
    ).toBe(true);
  });

  it('waits while the list is younger than the recheck floor', () => {
    expect(
      isMissingProviderRecheckDue(now - 1000, now, saved, ['aster'])
    ).toBe(false);
  });

  it('is not due when every connected venue has pairs', () => {
    expect(
      isMissingProviderRecheckDue(0, now, saved, ['binance', 'hyperliquid'])
    ).toBe(false);
  });
});
