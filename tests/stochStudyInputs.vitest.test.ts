import { describe, expect, test } from 'vitest';

import { buildTradingViewStudyDescriptor } from '@/components/widgets/shared/TradingViewChart/indicatorStudyConfig';
import { IndicatorEnum } from '@/types';

/**
 * The "Stochastic (Custom)" chart study's inputs are in_0 %K Length,
 * in_1 %K Smoothing, in_2 %D Smoothing (customIndicators.js). The bot's
 * Smooth K / Smooth D must land on the matching input, as the bot engine
 * applies them (ksmooth = stochSmoothK, dsmooth = stochSmoothD).
 */
describe('Stoch chart study inputs (spec 178 §1)', () => {
  test('Length 14, Smooth K 1, Smooth D 3 → Stoch 14 1 3', () => {
    const d = buildTradingViewStudyDescriptor({
      type: IndicatorEnum.stoch,
      length: 14,
      stochSmoothK: 1,
      stochSmoothD: 3,
    } as never);
    expect(d?.name).toBe('Stochastic (Custom)');
    expect(d?.inputs).toMatchObject({ in_0: 14, in_1: 1, in_2: 3 });
  });

  test('unset smoothing falls back to the study defaults (K 1, D 3)', () => {
    const d = buildTradingViewStudyDescriptor({
      type: IndicatorEnum.stoch,
      length: 14,
    } as never);
    expect(d?.inputs).toMatchObject({ in_0: 14, in_1: 1, in_2: 3 });
  });
});
