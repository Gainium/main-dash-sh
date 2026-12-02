import { describe, expect, it } from 'vitest';

import { dealEventBucket } from '@/stores/live/dealEventBucket';

describe('dealEventBucket — leg deals stay out of the DCA / Combo deal store', () => {
  it('routes plain bot deals by type', () => {
    expect(dealEventBucket({ botType: 'dca', data: {} })).toBe('dca');
    expect(dealEventBucket({ botType: 'combo', data: {} })).toBe('combo');
    expect(dealEventBucket({ botType: 'dca', data: { type: 'terminal' } })).toBe(
      'terminal'
    );
  });

  it('drops hedge and Signal Bot leg deals (parentBotId on the event or the deal)', () => {
    expect(
      dealEventBucket({ botType: 'dca', parentBotId: 'w1', data: {} })
    ).toBeNull();
    expect(
      dealEventBucket({
        botType: 'dca',
        data: { type: 'signal', parentBotId: 's1' },
      })
    ).toBeNull();
    expect(
      dealEventBucket({ botType: 'combo', parentBotId: 'w2', data: {} })
    ).toBeNull();
  });
});

describe('isLegDeal — DCA deal lists leave hedge / Signal Bot leg deals out', () => {
  it('flags leg deals', async () => {
    const { isLegDeal } = await import('@/hooks/useDcaDeals');
    expect(isLegDeal({ type: 'signal' })).toBe(true);
    expect(isLegDeal({ parentBotId: 'w1', type: 'regular' })).toBe(true);
    expect(isLegDeal({ type: 'regular' })).toBe(false);
    expect(isLegDeal({ parentBotId: null })).toBe(false);
  });
});
