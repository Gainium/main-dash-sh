export type AggregationType = 'sum' | 'average' | 'min' | 'max' | 'count';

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
