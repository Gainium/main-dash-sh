import { expect, test } from '@playwright/test';

import { layoutPnlRange, roiAtPrice } from '@/utils/trades/pnlRangeLevels';

/**
 * Worst/Best bar: TP and SL are drawn to scale when they fit without squeezing
 * the swing; otherwise they point past the ends until the to-scale view opens.
 * The bar is never cut.
 */

test('levels close to the swing are drawn to scale at rest', () => {
  const l = layoutPnlRange({
    worst: -1,
    best: 1,
    current: 0.2,
    levels: [{ name: 'TP', roi: 1.5 }],
    expanded: false,
  });
  expect(l?.toScale).toBe(true);
  expect(l?.canExpand).toBe(false);
  expect(l?.levels[0].pos).toBeCloseTo(100);
});

test('a far level points past the end until expanded', () => {
  const base = {
    worst: -0.2,
    best: 0.1,
    current: -0.1,
    levels: [
      { name: 'TP' as const, roi: 3 },
      { name: 'SL' as const, roi: -8 },
    ],
  };
  const rest = layoutPnlRange({ ...base, expanded: false });
  expect(rest?.toScale).toBe(false);
  expect(rest?.canExpand).toBe(true);
  expect(rest?.levels.map((l) => l.beyond)).toEqual(['right', 'left']);
  expect([rest?.min, rest?.max]).toEqual([-0.2, 0.1]);

  const open = layoutPnlRange({ ...base, expanded: true });
  expect(open?.toScale).toBe(true);
  expect([open?.min, open?.max]).toEqual([-8, 3]);
  expect(open?.levels.map((l) => l.pos)).toEqual([100, 0]);
});

test('P/L at a price moves from the live P/L by the position', () => {
  // Long 0.01 BTC, 500 basis, now at 47 600 and +0.5 %.
  const at = (price: number, isLong = true) =>
    roiAtPrice({
      price,
      current: 47_600,
      currentRoi: 0.5,
      positionSize: 0.01,
      basis: 500,
      isLong,
    });
  expect(at(47_600)).toBeCloseTo(0.5);
  expect(at(49_100)).toBeCloseTo(0.5 + 3);
  expect(at(49_100, false)).toBeCloseTo(0.5 - 3);
  expect(
    roiAtPrice({
      price: 1,
      current: 1,
      currentRoi: 0,
      positionSize: 0,
      basis: 1,
      isLong: true,
    })
  ).toBeNull();
});

test('a deal with no swing yet shows its levels to scale', () => {
  const l = layoutPnlRange({
    worst: 0,
    best: 0,
    current: 0,
    levels: [{ name: 'TP', roi: 1.5 }],
    expanded: false,
  });
  expect(l?.toScale).toBe(true);
  expect(l?.canExpand).toBe(false);
  expect(l?.levels[0].pos).toBeCloseTo(100);
});
