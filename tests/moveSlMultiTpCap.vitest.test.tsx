import { describe, expect, it } from 'vitest';
import {
  resolveMoveSlTpCap,
  validateMoveSlConfiguration,
} from '@/utils/bots/dca/stop-loss-behaviours';

const validate = (tpPerc: number | null, trigger: string) =>
  validateMoveSlConfiguration({
    moveSlEnabled: true,
    trigger,
    value: '0.15',
    tpPerc,
    minTrigger: 0.1,
    formattedMinTrigger: '0.10',
  });

describe('Move SL trigger cap with multiple take-profit targets', () => {
  it('uses the highest target, ignoring a stale single tpPerc', () => {
    const multiTp = [
      { target: '1', amount: '50', uuid: 'a' },
      { target: '3', amount: '50', uuid: 'b' },
    ];
    const cap = resolveMoveSlTpCap('0.5', true, multiTp);
    expect(cap).toBe(3);
    expect(validate(cap, '0.8').trigger).toBeUndefined();
    expect(validate(cap, '3.5').trigger).toMatch(/exceed the take profit/);
  });

  it('has no cap when targets carry no % (price-only)', () => {
    expect(resolveMoveSlTpCap('0.5', true, [{ target: '' }])).toBeNull();
    expect(validate(null, '50').trigger).toBeUndefined();
  });

  it('keeps the single-TP cap when multiple targets are off', () => {
    expect(resolveMoveSlTpCap('0.5', false, [{ target: '3' }])).toBe(0.5);
    expect(validate(0.5, '0.8').trigger).toMatch(/exceed the take profit/);
  });
});
