/**
 * Runner: `npx vitest run core/tests/columnTotalsChoice.vitest.test.ts`
 * from the cloud parent.
 *
 * Each totalable column has a Σ toggle in the Columns menu. The totals row
 * shows while at least one visible column has its total on; turning a total
 * back on restores the column's default aggregation.
 */
import { describe, expect, it } from 'vitest';
import {
  isColumnTotalOn,
  isTotalsRowShown,
  toggleColumnTotal,
} from '../src/components/ui/data-table/column-totals';

describe('isTotalsRowShown', () => {
  it('is hidden when no visible column can be totalled', () => {
    expect(isTotalsRowShown([], {})).toBe(false);
  });

  it('shows by default when a visible column can be totalled', () => {
    expect(isTotalsRowShown(['cost'], {})).toBe(true);
  });

  it('is hidden when every visible total is off', () => {
    expect(
      isTotalsRowShown(['cost', 'netPnl'], { cost: 'none', netPnl: 'none' })
    ).toBe(false);
  });

  it('shows while one visible total is on', () => {
    expect(
      isTotalsRowShown(['cost', 'netPnl'], { cost: 'none', netPnl: 'sum' })
    ).toBe(true);
  });

  it('ignores an off total on a hidden column', () => {
    expect(isTotalsRowShown(['netPnl'], { cost: 'none' })).toBe(true);
  });
});

describe('toggleColumnTotal (Σ in the Columns menu)', () => {
  it('turns a default-on total off', () => {
    const next = toggleColumnTotal({}, 'cost');
    expect(next).toEqual({ cost: 'none' });
    expect(isColumnTotalOn(next, 'cost')).toBe(false);
  });

  it('turns a chosen aggregation off', () => {
    expect(toggleColumnTotal({ cost: 'average' }, 'cost')).toEqual({
      cost: 'none',
    });
  });

  it('turns an off total back on at the column default, leaving others', () => {
    const next = toggleColumnTotal({ cost: 'none', netPnl: 'max' }, 'cost');
    expect(next).toEqual({ netPnl: 'max' });
    expect(isColumnTotalOn(next, 'cost')).toBe(true);
  });
});
