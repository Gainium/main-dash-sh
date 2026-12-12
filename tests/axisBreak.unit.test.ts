import { expect, test } from '@playwright/test';

import { axisBreaks, brokenScale } from '@/utils/trades/axisBreak';

/**
 * Deal-card price axis: a level far from the candles is cut out (the Telegram
 * deal chart's rule) and every price maps through the cut both ways.
 */

test('cuts the empty stretch between the candles and a far TP', () => {
  // Candles 47 450–47 700, DCA just under them, TP 3 % above.
  const breaks = axisBreaks(47_450, 47_700, [47_582, 49_181]);
  expect(breaks).toHaveLength(1);
  const [b] = breaks;
  expect(b.start).toBeGreaterThan(47_700);
  expect(b.end).toBeLessThan(49_181);
});

test('leaves the axis alone when levels sit near the candles', () => {
  expect(axisBreaks(100, 110, [95, 112])).toEqual([]);
});

test('maps prices through a cut and back', () => {
  const scale = brokenScale([{ start: 120, end: 200 }], 40);
  // Below the cut: unchanged. Above: moved down by the cut minus its gap.
  expect(scale.toAxis(110)).toBe(110);
  const [gap] = scale.gaps;
  expect(scale.toAxis(210)).toBeCloseTo(210 - 80 + (gap.end - gap.start));
  // The cut keeps only a small gap: well under a tenth of the drawn span.
  expect(gap.end - gap.start).toBeLessThan(40 * 0.1);
  for (const p of [100, 119, 150, 201, 260]) {
    expect(scale.fromAxis(scale.toAxis(p))).toBeCloseTo(p);
  }
  // Order is kept.
  expect(scale.toAxis(150)).toBeGreaterThan(scale.toAxis(119));
  expect(scale.toAxis(201)).toBeGreaterThan(scale.toAxis(150));
});

test('two cuts stack', () => {
  const scale = brokenScale(
    [
      { start: 50, end: 90 },
      { start: 120, end: 200 },
    ],
    60
  );
  for (const p of [40, 70, 100, 150, 250]) {
    expect(scale.fromAxis(scale.toAxis(p))).toBeCloseTo(p);
  }
  expect(scale.gaps).toHaveLength(2);
  expect(scale.gaps[1].start).toBeGreaterThan(scale.gaps[0].end);
});
