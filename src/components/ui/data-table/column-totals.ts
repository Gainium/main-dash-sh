export type AggregationType = 'sum' | 'average' | 'min' | 'max' | 'count';

/** What a column's footer shows: an aggregation, or nothing (`none`). */
export type TotalsChoice = AggregationType | 'none';

/** Per-table custom-state key (see `useTableCustomState`). */
export const TOTALS_CHOICES_KEY = 'totalsAggregations';

/** The totals row shows while at least one visible totals column is not `none`. */
export const isTotalsRowShown = (
  visibleTotalsColumnIds: readonly string[],
  choices: Readonly<Record<string, TotalsChoice>>
): boolean => visibleTotalsColumnIds.some((id) => choices[id] !== 'none');

/** Whether a column's total is on (anything but `none`; unset = its default). */
export const isColumnTotalOn = (
  choices: Readonly<Record<string, TotalsChoice>>,
  columnId: string
): boolean => choices[columnId] !== 'none';

/**
 * The Σ toggle in the Columns menu: an on total becomes `none`; an off one goes
 * back to the column's default aggregation (the key is dropped).
 */
export const toggleColumnTotal = (
  choices: Readonly<Record<string, TotalsChoice>>,
  columnId: string
): Record<string, TotalsChoice> =>
  isColumnTotalOn(choices, columnId)
    ? { ...choices, [columnId]: 'none' }
    : Object.fromEntries(
        Object.entries(choices).filter(([id]) => id !== columnId)
      );

/**
 * A column's footer figure over its rows. Rows without a value are left out;
 * when there are rows and none has one, there is no figure (`undefined`)
 * rather than 0.
 */
export const aggregateColumnValues = (
  raw: readonly unknown[],
  type: AggregationType
): { value: number | undefined; covered: number; count: number } => {
  const values = raw.filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );
  const counts = { covered: values.length, count: raw.length };
  if (values.length === 0) {
    return { value: raw.length > 0 ? undefined : 0, ...counts };
  }
  const sum = values.reduce((acc, v) => acc + v, 0);
  const value =
    type === 'average'
      ? sum / values.length
      : type === 'min'
        ? Math.min(...values)
        : type === 'max'
          ? Math.max(...values)
          : type === 'count'
            ? values.length
            : sum;
  return { value, ...counts };
};
