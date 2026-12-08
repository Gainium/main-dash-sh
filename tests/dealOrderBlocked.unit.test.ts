import { test, expect } from '@playwright/test';

import {
  activeDealOrderBlock,
  dealOrderBlockedSummary,
  dealOrderBlockedTitle,
} from '@/lib/utils/dealOrderBlocked';
import type { DealOrderBlock } from '@/types';

/**
 * An open deal whose order the exchange keeps refusing is the deal the bot's
 * error is about. Before this, a multi-pair bot showed an error while every
 * deal read as healthy, and nothing said which one was short of funds.
 */
test.describe('dealOrderBlocked', () => {
  const block: DealOrderBlock = {
    reason:
      'Not enough balance (QNTUSDT, deal d1) Order id: CMB-GR-1, side: buy, price - 108.37',
    subType: 'Not enough balance',
    orderType: 'grid',
    side: 'BUY',
    price: 108.37,
    attempts: 3,
  };

  test('names the refused order', () => {
    expect(dealOrderBlockedTitle(block)).toBe(
      'Exchange refuses the grid buy at 108.37'
    );
    expect(
      dealOrderBlockedTitle({ ...block, orderType: 'take profit', side: 'SELL', price: undefined })
    ).toBe('Exchange refuses the take profit sell');
  });

  test('summary carries the bot message and says it retries', () => {
    const s = dealOrderBlockedSummary(block);
    expect(s).toContain('grid buy at 108.37');
    expect(s).toContain('QNTUSDT, deal d1');
    expect(s).toContain('3 attempts');
    expect(s).toContain('keeps retrying');
    expect(dealOrderBlockedSummary({})).toBe('');
  });

  test('only an open deal shows it', () => {
    expect(activeDealOrderBlock({ status: 'open', orderBlocked: block })).toBe(block);
    expect(activeDealOrderBlock({ status: 'closed', orderBlocked: block })).toBeUndefined();
    expect(activeDealOrderBlock({ status: 'open' })).toBeUndefined();
  });
});
