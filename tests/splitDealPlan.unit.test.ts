import { test, expect } from '@playwright/test';

import {
  applySplitEdit,
  equalSplit,
  splitRowProblems,
  splitTotals,
  togglePin,
  toSplitPieces,
  tpReachedRows,
  type SplitContext,
} from '@/components/deals/splitDealPlan';

/**
 * Split deal: whatever the person edits, the deals together keep the
 * position's quantity and cost. Each case below would otherwise create deals
 * that claim coins the account does not hold, or leave some unmanaged.
 */
const ctx: SplitContext = {
  totalQty: 1000,
  avgPrice: 1500,
  step: 0.0001,
  minQty: 0.01,
};

test.describe('split deal plan', () => {
  test('equal split keeps both totals', () => {
    const pieces = equalSplit(3, ctx);
    expect(pieces.map((p) => p.qty)).toEqual([333.3333, 333.3333, 333.3334]);
    expect(splitTotals(pieces, ctx).whole).toBe(true);
  });

  test('editing one of two sets the other', () => {
    const { pieces, error } = applySplitEdit(
      equalSplit(2, ctx),
      1,
      'qty',
      1,
      ctx,
    );
    expect(error).toBeNull();
    expect(pieces[0]?.qty).toBeCloseTo(999, 9);
    const again = applySplitEdit(pieces, 1, 'avgPrice', 500, ctx);
    expect(again.error).toBeNull();
    expect(again.pieces[1]?.avgPrice).toBe(500);
    expect(again.pieces[0]?.avgPrice).toBeCloseTo((1_500_000 - 500) / 999, 9);
    expect(splitTotals(again.pieces, ctx).whole).toBe(true);
  });

  test('% and quantity are the same value', () => {
    const byPct = applySplitEdit(equalSplit(2, ctx), 0, 'pct', 25, ctx);
    const byQty = applySplitEdit(equalSplit(2, ctx), 0, 'qty', 250, ctx);
    expect(byPct.pieces).toEqual(byQty.pieces);
    expect(byPct.pieces[1]?.qty).toBeCloseTo(750, 9);
  });

  test('rows not pinned share the rest in proportion', () => {
    let pieces = equalSplit(4, ctx);
    pieces = applySplitEdit(pieces, 0, 'qty', 400, ctx).pieces;
    expect(pieces.slice(1).map((p) => p.qty)).toEqual([200, 200, 200]);
    pieces = applySplitEdit(pieces, 1, 'avgPrice', 1200, ctx).pieces;
    expect(pieces[0]?.qty).toBe(400);
    expect(pieces[2]?.avgPrice).toBeCloseTo(pieces[3]?.avgPrice, 9);
    expect(splitTotals(pieces, ctx).whole).toBe(true);
  });

  test('with every row pinned, the oldest pin gives way', () => {
    let pieces = equalSplit(2, ctx);
    pieces = togglePin(pieces, 0);
    const { pieces: next, error } = applySplitEdit(pieces, 1, 'qty', 100, ctx);
    expect(error).toBeNull();
    expect(next[0]?.pin).toBe(0);
    expect(next[0]?.qty).toBeCloseTo(900, 9);
  });

  test('refuses edits that leave the others nothing or a price of zero', () => {
    const start = equalSplit(2, ctx);
    const tooBig = applySplitEdit(start, 0, 'qty', 999.995, ctx);
    expect(tooBig.error).toMatch(/too large/);
    expect(tooBig.pieces).toBe(start);
    const tooDear = applySplitEdit(start, 0, 'avgPrice', 3000, ctx);
    expect(tooDear.error).toMatch(/average too high/);
    expect(applySplitEdit(start, 0, 'pct', 100, ctx).error).toMatch(
      /below 100/,
    );
    expect(applySplitEdit(start, 0, 'qty', 0, ctx).error).toMatch(/above zero/);
  });

  test('shares add up to one and carry each average', () => {
    const { pieces } = applySplitEdit(equalSplit(2, ctx), 1, 'qty', 1, ctx);
    const out = toSplitPieces(pieces);
    expect(out.reduce((s, p) => s + p.share, 0)).toBeCloseTo(1, 12);
    expect(out[1]).toEqual({ share: 0.001, avgPrice: 1500 });
  });

  test('flags rows under the pair minimums', () => {
    const pieces = [
      { qty: 999.995, avgPrice: 1500, pin: 0 },
      { qty: 0.005, avgPrice: 1500, pin: 1 },
    ];
    const problems = splitRowProblems(
      pieces,
      { minQty: 0.01, minNotional: 5, price: 500 },
      'ETH',
      'USDT',
    );
    expect(problems[0]).toBeNull();
    expect(problems[1]).toMatch(/minimum of 0.01 ETH/);
  });

  test('finds copied take profits already reached', () => {
    const pieces = [
      { qty: 999, avgPrice: 1501, pin: 0 },
      { qty: 1, avgPrice: 480, pin: 1 },
    ];
    expect(tpReachedRows(pieces, 2, true, 500)).toEqual([1]);
    expect(tpReachedRows(pieces, 2, false, 500)).toEqual([0]);
    expect(tpReachedRows(pieces, null, true, 500)).toEqual([]);
  });
});
