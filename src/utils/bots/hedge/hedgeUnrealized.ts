import { IS_CLOUD } from '@/config/mode';

/** Sum, or undefined as soon as one part has no value. */
export const sumKnown = (
  values: ReadonlyArray<number | undefined>
): number | undefined =>
  values.reduce<number | undefined>(
    (sum, v) => (sum === undefined || v === undefined ? undefined : sum + v),
    0
  );

/**
 * A hedge leg's unrealized P&L out of its open deals' sum. On the cloud a leg
 * that holds a position but has no valued deals has no unrealized (undefined)
 * rather than $0.00.
 */
export const hedgeLegUnrealized = (
  leg:
    | {
        _id: string;
        usage?: { current?: { base?: number; quote?: number } };
      }
    | undefined,
  byLeg: ReadonlyMap<string, number>,
  unvalued: ReadonlySet<string>
): number | undefined => {
  if (!leg) return 0;
  const value = byLeg.get(leg._id);
  if (!IS_CLOUD) return value ?? 0;
  if (unvalued.has(leg._id)) return undefined;
  if (value !== undefined) return value;
  const current = leg.usage?.current;
  return (current?.base ?? 0) !== 0 || (current?.quote ?? 0) !== 0
    ? undefined
    : 0;
};
