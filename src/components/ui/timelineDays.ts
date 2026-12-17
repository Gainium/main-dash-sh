import type { TimelineItem } from './timeline';

/**
 * A day separator's label: "Wed, Dec 17", with the year when it isn't this
 * year's. In `timeZone` when given, else the browser's.
 */
export const timelineDayLabel = (
  at: number | string | Date,
  timeZone?: string
): string => {
  const date = new Date(at);
  const zone = timeZone ? { timeZone } : {};
  const year = (d: Date) =>
    d.toLocaleDateString('en-US', { year: 'numeric', ...zone });
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(year(date) !== year(new Date()) ? { year: 'numeric' as const } : {}),
    ...zone,
  });
};

/**
 * Builds a timeline's items from rows, putting a day separator before the
 * first row of each day. Rows keep their order: a separator goes in wherever
 * the day changes from one row to the next, so rows sorted by time get one
 * per day.
 */
export function withDaySeparators<T>(
  rows: readonly T[],
  timeOf: (row: T) => number | string | Date,
  toItem: (row: T, index: number) => TimelineItem,
  timeZone?: string
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let lastDay: string | null = null;
  rows.forEach((row, index) => {
    const day = timelineDayLabel(timeOf(row), timeZone);
    if (day !== lastDay) {
      items.push({
        id: `day-${index}-${day}`,
        title: day,
        timestamp: day,
        isDaySeparator: true,
      });
      lastDay = day;
    }
    items.push(toItem(row, index));
  });
  return items;
}
