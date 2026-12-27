import { test, expect } from '@playwright/test';

import { candleAxis } from '@/utils/trades/candleAxis';

/**
 * Card chart x-axis: a stock token has no candles while its market is closed.
 * Those hours must not leave holes between candles or before "now", and a
 * short history must sit on the right instead of stretching.
 */

const H = 60 * 60 * 1000;
const D = 24 * H;
const T0 = Date.UTC(2026, 11, 14);
const run = (n: number, from = T0) =>
  Array.from({ length: n }, (_, i) => from + i * D);

test('a closed market takes no room between candles', () => {
  const opens = [...run(3), ...run(3, T0 + 6 * D)];
  const axis = candleAxis(opens, D, T0 + 9 * D);
  opens.forEach((t, i) => expect(axis.toX(t)).toBeCloseTo(i, 2));
});

test('time order survives inside a gap, before the first and after the last', () => {
  const opens = [...run(3), ...run(3, T0 + 6 * D)];
  const axis = candleAxis(opens, D, T0 + 12 * D);
  const xs = [-2, -1, 0, 2.5, 3, 4, 5, 6, 8.5, 9, 10, 12].map((d) =>
    axis.toX(T0 + d * D)
  );
  for (let i = 1; i < xs.length; i += 1) {
    expect(xs[i]).toBeGreaterThan(xs[i - 1]);
  }
  expect(xs[xs.length - 1]).toBeLessThanOrEqual(axis.domain[1]);
});

test('few candles sit on the right; many fill the width', () => {
  expect(candleAxis(run(5), D, T0 + 5 * D).domain).toEqual([-15, 5]);
  expect(candleAxis(run(60), D, T0 + 60 * D).domain).toEqual([0, 60]);
  expect(candleAxis([], D, T0).domain).toEqual([-20, 0]);
});

test('the last tick is live, or the last candle when the market is closed', () => {
  const last = (now: number) => {
    const axis = candleAxis(run(20), D, now);
    return axis.tickTime(axis.ticks[axis.ticks.length - 1]);
  };
  expect(last(T0 + 20 * D)).toBeNull();
  expect(last(T0 + 23 * D)).toBe(T0 + 19 * D);
});

test('ticks are distinct and inside the candles for any count', () => {
  for (let n = 1; n <= 122; n += 1) {
    for (const now of [T0 + n * D, T0 + (n + 5) * D]) {
      const { ticks } = candleAxis(run(n), D, now);
      expect(new Set(ticks).size).toBe(ticks.length);
      expect(ticks.length).toBeGreaterThan(0);
      ticks.forEach((t, i) => {
        expect(t).toBeLessThanOrEqual(n);
        expect(t).toBeGreaterThan(i ? ticks[i - 1] : 0);
      });
    }
  }
});
