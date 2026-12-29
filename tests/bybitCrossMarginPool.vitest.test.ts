/**
 * Bybit cross margin: BTC held as collateral funds USDT contracts. Mirrors
 * main-app-core spec 518. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/bybitCrossMarginPool.vitest.test.ts`
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useGraphQL', () => ({ useGraphQL: () => ({}) }));
vi.mock('@/lib/api/GraphQLQueries-bot-queries', () => ({ botQueries: {} }));

import {
  poolCoversQuote,
  poolSizesPercentOrders,
} from '@/hooks/bots/dca/usePooledMarginUsd';
import { BotMarginTypeEnum, ExchangeEnum } from '@/types';

const { bybitUsdm, binanceUsdm, okxLinear } = ExchangeEnum;

describe('Bybit cross margin pool (spec 518)', () => {
  it('§3.1 cross and inherit are covered for USDT and USDC', () => {
    for (const m of [BotMarginTypeEnum.cross, BotMarginTypeEnum.inherit]) {
      expect(poolCoversQuote('USDT', bybitUsdm, m)).toBe(true);
      expect(poolCoversQuote('USDC', bybitUsdm, m)).toBe(true);
    }
  });

  it('§3.2 isolated is not; other venues are unchanged', () => {
    const isolated = BotMarginTypeEnum.isolated;
    expect(poolCoversQuote('USDT', bybitUsdm, isolated)).toBe(false);
    expect(poolCoversQuote('USDT', binanceUsdm, isolated)).toBe(true);
    expect(poolCoversQuote('USDC', okxLinear, isolated)).toBe(true);
    expect(poolCoversQuote('USDT', okxLinear)).toBe(false);
  });

  it('§3.4 percent orders are sized from the USDT held on Bybit only', () => {
    expect(poolSizesPercentOrders(bybitUsdm)).toBe(false);
    expect(poolSizesPercentOrders(binanceUsdm)).toBe(true);
  });
});
