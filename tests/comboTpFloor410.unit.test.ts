import { test, expect } from '@playwright/test';

import {
  comboTpEffectiveLeverage,
  comboTpFloorUnchanged,
  comboTpMinPerc,
  comboTpPriceMove,
  comboTpValue,
} from '@/utils/bots/combo/tpFloor';

/** Spec 410: combo take profit price-move floor (tpPerc / leverage >= 0.3). */
test.describe('spec 410 combo TP floor', () => {
  test('min take profit follows the leverage table', () => {
    expect(comboTpMinPerc(1)).toBe(0.3);
    expect(comboTpMinPerc(3)).toBe(0.9);
    expect(comboTpMinPerc(5)).toBe(1.5);
    expect(comboTpMinPerc(10)).toBe(3);
  });

  test('spot and inherited margin count as 1x', () => {
    expect(comboTpEffectiveLeverage({ futures: false, leverage: 10 })).toBe(1);
    expect(
      comboTpEffectiveLeverage({ futures: true, marginType: 'inherit', leverage: 10 })
    ).toBe(1);
    expect(
      comboTpEffectiveLeverage({ futures: true, marginType: 'cross', leverage: '5' })
    ).toBe(5);
  });

  test('value is tp% of the margin (position / leverage), as the engine', () => {
    // $100 position at 20x = $5 margin; 6% of it = $0.30 = a 0.3% move on $100.
    expect(comboTpValue(6, 100, 20)).toBeCloseTo(0.3, 10);
    expect(comboTpValue(1, 100, 1)).toBeCloseTo(1, 10);
  });

  test('price move', () => {
    expect(comboTpPriceMove(1, 5)).toBe(0.2);
  });

  test('a saved value below the floor is not flagged until it changes', () => {
    expect(comboTpFloorUnchanged({ tp: 1, lev: 10 }, 1, 10)).toBe(true);
    expect(comboTpFloorUnchanged({ tp: 1, lev: 10 }, 2, 10)).toBe(false);
    expect(comboTpFloorUnchanged({ tp: 1, lev: 5 }, 1, 10)).toBe(false);
    expect(comboTpFloorUnchanged(null, 1, 10)).toBe(false);
  });
});
