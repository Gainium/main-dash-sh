/** Up to 8 decimals, no trailing zeros, never exponent notation. */
const size = (n: number) => n.toFixed(8).replace(/\.?0+$/, '');

/**
 * Warning text for a close Adaptive Close made smaller than intended, from the
 * sizes the backend records on the order (`acBefore` / `acAfter`) and on the
 * deal (`ac`). `null` when nothing was cut.
 *
 * Both sizes are in the order's own quantity, whichever side closes the deal,
 * so the text names no side and no asset.
 */
export function adaptiveCloseCutText(
  before: number | null | undefined,
  after: number | null | undefined
): string | null {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  const intended = before as number;
  const actual = after as number;
  if (actual >= intended || size(actual) === size(intended)) return null;
  const percent = Math.round((1 - actual / intended) * 100);
  // A partial close never reads as 0% or as the whole size.
  const cut =
    percent < 1
      ? 'less than 1%'
      : `-${actual > 0 ? Math.min(percent, 99) : percent}%`;
  return `Reduced by Adaptive Close: ${size(actual)} of ${size(intended)} (${cut})`;
}
