/**
 * Formats a price for axis ticks / pills / tooltips with a sensible, magnitude
 * aware number of decimals and thousands separators (e.g. 88,096 / 105.01 /
 * 0.2345). Avoids the noisy 8-decimal output the raw domain produced.
 */
export function formatAxisPrice(value: number): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  const decimals = abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}
