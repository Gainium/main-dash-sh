import { test, expect } from '@playwright/test';

import {
  COMBO_TP_TRAIL_PERC_MAX,
  EXECUTION_LIMITS,
  trailPercLimits,
} from '@/types/orderExecution';
import { resolveVariableBindingEffects } from '@/utils/bots/dca/take-profit-behaviours';

/**
 * A Combo take profit trails the deal's net profit in percentage points, and
 * that profit is on margin: at 20x a 10-point trail is about 0.5% of price.
 * Its trailing distance goes to 250 points, typed or from a global variable.
 * Every other trail keeps 0.1–10.
 */
test('Combo take profit trail allows up to 250 points; other trails stay at 10', () => {
  expect(COMBO_TP_TRAIL_PERC_MAX).toBe(250);
  expect(trailPercLimits(true)).toEqual({ min: 0.1, max: 250 });
  expect(trailPercLimits(false)).toEqual(EXECUTION_LIMITS.trailPerc);
  expect(EXECUTION_LIMITS.trailPerc.max).toBe(10);
});

test('a global variable drives a Combo trail past 10, and is still capped', () => {
  const v = (value: number) =>
    ({ value, type: 'float', name: 'trail' }) as never;
  const value = (n: number, max?: number) =>
    resolveVariableBindingEffects('trailingTpPerc', v(n), max)?.updates?.find(
      ([k]) => k === 'trailingTpPerc'
    )?.[1];
  expect(value(40, COMBO_TP_TRAIL_PERC_MAX)).toBe('40');
  expect(value(400, COMBO_TP_TRAIL_PERC_MAX)).toBe('250');
  expect(value(40)).toBe('10');
});
