/**
 * The draft as the field keeps it: a decimal comma becomes a point, and
 * anything that cannot be part of a number is dropped.
 */
export const normalizeDecimalDraft = (raw: string): string =>
  raw.replace(/,/g, '.').replace(/[^0-9.-]/g, '');
