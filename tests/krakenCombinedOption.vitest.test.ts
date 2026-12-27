/**
 * Runner note: `.vitest.test.ts`. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/krakenCombinedOption.vitest.test.ts`.
 *
 * Kraken issues separate API keys for spot and futures, so a live connection
 * cannot cover both with one key. The live picker offers the two markets
 * separately; paper, which needs no key, keeps the combined option.
 */
import { describe, expect, it } from 'vitest';

import {
  exchangeProviders,
  getExchangeConfig,
} from '../src/components/exchanges/exchangeConfig';
import { ExchangeEnum } from '../src/types/exchange.types';

const offered = (paper: boolean) =>
  exchangeProviders.filter(
    (c) =>
      c.name === 'kraken' &&
      c.isPaperExchange === paper &&
      !c.hideFromProviderList
  );

describe('Kraken options in the add-exchange picker', () => {
  it('live: spot and futures only, spot is the popular pick', () => {
    expect(offered(false).map((c) => c.id)).toEqual([
      ExchangeEnum.krakenSpot,
      ExchangeEnum.krakenUsdm,
    ]);
    expect(
      offered(false)
        .filter((c) => c.popular)
        .map((c) => c.id)
    ).toEqual([ExchangeEnum.krakenSpot]);
  });

  it('paper: the combined option stays', () => {
    expect(offered(true).map((c) => c.id)).toContain(
      ExchangeEnum.paperKrakenAll
    );
  });

  it('the hidden id still resolves for display', () => {
    expect(getExchangeConfig(ExchangeEnum.krakenAll)?.displayName).toBe(
      'Kraken SPOT & Futures'
    );
  });
});
