import { expect, it } from 'vitest';

import { pickInterval } from '@/hooks/useDealPriceHistory';

const HOUR = 60 * 60 * 1000;

// 4h used to be followed by daily, so a 13-day deal got 13 candles at most.
it('gives an always-open pair a full chart at any deal age', () => {
  for (let h = 0.5; h < 24 * 400; h *= 1.03) {
    const { ms } = pickInterval(h * HOUR);
    expect((h * HOUR) / ms).toBeGreaterThan(17);
    expect((h * HOUR) / ms).toBeLessThanOrEqual(120);
  }
});
