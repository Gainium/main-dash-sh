/**
 * Runner note: Vitest. Run from the parent:
 * `npx vitest run core/tests/statsPeriod.vitest.test.ts`.
 *
 * Calendar periods of the bot Stats tab (spec 219 §1-§3, §5).
 */
import { describe, expect, it } from 'vitest';

import {
  calendarPeriod,
  canStep,
  customPeriod,
  elapsedDays,
  periodBounds,
  periodLabel,
  stepPeriod,
} from '@/components/widgets/bots/stats/statsPeriod';

const TZ = 'Europe/Madrid';
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number | undefined) => new Date(ms ?? NaN).toISOString();
// Thu 31 Dec 2026, 17:00 in Madrid.
const NOW = at('2026-12-31T16:00:00Z');

const boundsOf = (p: Parameters<typeof periodBounds>[0], tz = TZ) => {
  const b = periodBounds(p, tz);
  return [iso(b?.from), iso(b?.to)];
};

describe('calendar periods', () => {
  it('§3 today is the account zone day, both ends included', () => {
    // 23:30 UTC on the 30th is already the 31st in Madrid.
    const p = calendarPeriod('day', at('2026-12-30T23:30:00Z'), TZ);
    expect(boundsOf(p)).toEqual([
      '2026-12-30T23:00:00.000Z',
      '2026-12-31T22:59:59.999Z',
    ]);
  });

  it('§3 a week starts on Monday, also on a Sunday', () => {
    const p = calendarPeriod('week', at('2026-12-27T12:00:00Z'), 'UTC');
    expect(boundsOf(p, 'UTC')).toEqual([
      '2026-12-21T00:00:00.000Z',
      '2026-12-27T23:59:59.999Z',
    ]);
  });

  it('§2 steps months across a year end and names the year', () => {
    const dec = calendarPeriod('month', NOW, TZ);
    const nov = stepPeriod(dec, -1);
    expect(periodLabel(nov, 'en-US')).toBe('November 2026');
    expect(periodLabel(stepPeriod(dec, 1), 'en-US')).toBe('January 2027');
    expect(periodLabel(calendarPeriod('year', NOW, TZ), 'en-US')).toBe('2026');
    expect(periodLabel(calendarPeriod('week', NOW, TZ), 'en-US')).toContain(
      '2027'
    );
  });

  it('§3 consecutive periods leave no gap across a clock change', () => {
    for (const unit of ['week', 'month', 'year'] as const) {
      let p = calendarPeriod(unit, NOW, TZ);
      for (let i = 0; i < 60; i += 1) {
        const before = stepPeriod(p, -1);
        expect((periodBounds(before, TZ)?.to ?? 0) + 1).toBe(
          periodBounds(p, TZ)?.from
        );
        p = before;
      }
    }
  });

  it('§2 next stops at the current period, previous at the creation', () => {
    const dec = calendarPeriod('month', NOW, TZ);
    const nov = stepPeriod(dec, -1);
    const created = at('2026-11-20T10:00:00Z');
    const limits = { created, now: NOW, timeZone: TZ };
    expect(canStep(dec, 1, limits)).toBe(false);
    expect(canStep(dec, -1, limits)).toBe(true);
    expect(canStep(nov, 1, limits)).toBe(true);
    expect(canStep(nov, -1, limits)).toBe(false);
    expect(canStep(nov, -1, { ...limits, created: null })).toBe(true);
    // Only week, month and year step.
    expect(canStep(calendarPeriod('day', NOW, TZ), -1, limits)).toBe(false);
  });

  it('§3 a custom range reads the picked dates as account days', () => {
    const p = customPeriod({
      from: new Date(2026, 10, 3),
      to: new Date(2026, 10, 5, 23, 59, 59, 999),
    });
    expect(boundsOf(p)).toEqual([
      '2026-11-02T23:00:00.000Z',
      '2026-11-05T22:59:59.999Z',
    ]);
  });

  it('§5 elapsed days are clipped to the creation and to now', () => {
    const DAY = 86_400_000;
    const b = { from: 0, to: 30 * DAY - 1 };
    expect(elapsedDays(b, null, 100 * DAY)).toBeCloseTo(30, 5);
    expect(elapsedDays(b, 20 * DAY, 100 * DAY)).toBeCloseTo(10, 5);
    expect(elapsedDays(b, null, 6 * DAY)).toBeCloseTo(6, 5);
    expect(elapsedDays(b, 40 * DAY, 100 * DAY)).toBe(0);
  });
});
