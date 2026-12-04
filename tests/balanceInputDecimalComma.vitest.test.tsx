/**
 * Runner note: `.vitest.test.tsx` because it renders a component in jsdom.
 * Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/balanceInputDecimalComma.vitest.test.tsx`.
 *
 * Spec 2288-bis §1: an amount typed with a decimal comma reaches the consumer
 * as that number. A `type="number"` field never hands the comma to JS (jsdom,
 * like Firefox, sanitizes "50,5" to ""), so the funds dialog read 0 and kept
 * its confirm button disabled.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { BalanceInput } from '../src/components/ui/balance-input';
import { normalizeDecimalDraft } from '../src/components/ui/decimal-draft';

// jsdom has no ResizeObserver; the field measures its own width with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(cleanup);

const renderField = (availableBalance: number) => {
  const onChange = vi.fn();
  const { container } = render(
    <BalanceInput
      value={0}
      onChange={onChange}
      availableBalance={availableBalance}
      currency="USDT"
    />
  );
  const input = container.querySelector('input') as HTMLInputElement;
  return { input, onChange };
};

describe('BalanceInput decimal comma (spec §1)', () => {
  it('commits "50,5" as 50.5', () => {
    const { input, onChange } = renderField(1000);
    fireEvent.change(input, { target: { value: '50,5' } });
    expect(onChange).toHaveBeenLastCalledWith(50.5);
    expect(input.value).toBe('50.5');
  });

  it('commits a typed amount above a zero balance (futures margin is not the spot wallet)', () => {
    const { input, onChange } = renderField(0);
    fireEvent.change(input, { target: { value: '100,25' } });
    expect(onChange).toHaveBeenLastCalledWith(100.25);
  });

  it('still commits a point decimal and clears to 0', () => {
    const { input, onChange } = renderField(1000);
    fireEvent.change(input, { target: { value: '12.5' } });
    expect(onChange).toHaveBeenLastCalledWith(12.5);
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(0);
  });
});

describe('normalizeDecimalDraft (spec §1)', () => {
  it.each([
    ['50,5', '50.5'],
    ['0,001', '0.001'],
    ['12.5', '12.5'],
    ['1 000', '1000'],
    ['abc', ''],
  ])('%s -> %s', (raw, expected) => {
    expect(normalizeDecimalDraft(raw)).toBe(expected);
  });
});
