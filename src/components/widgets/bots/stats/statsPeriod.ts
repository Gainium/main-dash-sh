/**
 * The period of the bot Stats tab. Calendar periods are kept as calendar DAYS
 * and only turned into instants for the account's time zone, so a period means
 * the same days as every other date on the dashboard. A week starts on Monday.
 */

import type { PeriodValue } from '@/components/ui/PeriodDatePicker';
import { getTzDateKey, getTzDayBounds } from '@/utils/timeUtils';

export type CalendarUnit = 'day' | 'week' | 'month' | 'year';

/** A calendar day as the UTC midnight of its date; holds no instant. */
type CalendarDay = number;

export type StatsPeriod =
  | { kind: 'lifetime' }
  | { kind: 'since' }
  | {
      kind: CalendarUnit | 'custom';
      /** First and last day, both included. */
      first: CalendarDay;
      last: CalendarDay;
    };

export type DatedPeriod = Extract<StatsPeriod, { first: CalendarDay }>;

export interface PeriodBounds {
  from: number;
  to: number;
}

const DAY_MS = 86_400_000;

export const isDated = (p: StatsPeriod): p is DatedPeriod => 'first' in p;

const dayOf = (ms: number, timeZone: string): CalendarDay =>
  Date.parse(`${getTzDateKey(new Date(ms), timeZone)}T00:00:00Z`);

const spanAround = (
  unit: CalendarUnit,
  day: CalendarDay
): { first: CalendarDay; last: CalendarDay } => {
  const d = new Date(day);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  switch (unit) {
    case 'day':
      return { first: day, last: day };
    case 'week': {
      const first = day - ((d.getUTCDay() + 6) % 7) * DAY_MS;
      return { first, last: first + 6 * DAY_MS };
    }
    case 'month':
      return { first: Date.UTC(y, m, 1), last: Date.UTC(y, m + 1, 0) };
    case 'year':
      return { first: Date.UTC(y, 0, 1), last: Date.UTC(y, 11, 31) };
  }
};

/** The day / week / month / year that `now` falls in. */
export const calendarPeriod = (
  unit: CalendarUnit,
  now: number,
  timeZone: string
): DatedPeriod => ({ kind: unit, ...spanAround(unit, dayOf(now, timeZone)) });

/** The picker hands out browser-local dates; only their Y/M/D counts. */
export const customPeriod = ({ from, to }: PeriodValue): DatedPeriod => ({
  kind: 'custom',
  first: Date.UTC(from.getFullYear(), from.getMonth(), from.getDate()),
  last: Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()),
});

const pickerDate = (day: CalendarDay): Date => {
  const d = new Date(day);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/** An instant's account-zone day, as the picker's browser-local date. */
export const pickerDayOf = (ms: number, timeZone: string): Date =>
  pickerDate(dayOf(ms, timeZone));

export const pickerValue = (p: DatedPeriod): PeriodValue => ({
  from: pickerDate(p.first),
  to: pickerDate(p.last),
});

const isStepped = (p: StatsPeriod): boolean =>
  p.kind === 'week' || p.kind === 'month' || p.kind === 'year';

/** The adjacent week / month / year; other periods do not step. */
export const stepPeriod = (p: DatedPeriod, by: 1 | -1): DatedPeriod =>
  isStepped(p)
    ? {
        kind: p.kind,
        ...spanAround(
          p.kind as CalendarUnit,
          by === 1 ? p.last + DAY_MS : p.first - DAY_MS
        ),
      }
    : p;

/** The period in epoch ms, both ends included. */
export const periodBounds = (
  p: StatsPeriod,
  timeZone: string
): PeriodBounds | null => {
  if (!isDated(p)) return null;
  const bounds = (day: CalendarDay) => {
    const d = new Date(day);
    return getTzDayBounds(
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      timeZone
    );
  };
  const first = bounds(p.first);
  const last = bounds(p.last);
  return first && last ? { from: first.start, to: last.end } : null;
};

export interface PeriodLimits {
  /** The bot's creation, null when unknown. */
  created: number | null;
  now: number;
  timeZone: string;
}

/** Whether the adjacent period has started and did not end before the bot. */
export const canStep = (
  p: StatsPeriod,
  by: 1 | -1,
  { created, now, timeZone }: PeriodLimits
): boolean => {
  if (!isDated(p) || !isStepped(p)) return false;
  const b = periodBounds(stepPeriod(p, by), timeZone);
  if (!b) return false;
  return by === 1 ? b.from <= now : created === null || b.to >= created;
};

export const periodLabel = (p: DatedPeriod, locale?: string): string => {
  const fmt = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  switch (p.kind) {
    case 'month':
      return fmt({ month: 'long', year: 'numeric' }).format(p.first);
    case 'year':
      return fmt({ year: 'numeric' }).format(p.first);
    default:
      return fmt({
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).formatRange(p.first, p.last);
  }
};

/** Days of the period the bot existed for, up to now. */
export const elapsedDays = (
  { from, to }: PeriodBounds,
  created: number | null,
  now: number
): number =>
  Math.max(0, Math.min(to + 1, now) - Math.max(from, created ?? from)) / DAY_MS;
