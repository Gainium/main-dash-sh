import type { ExchangeInUser } from '@/types/exchange.types';
import { isLiveHyperliquid } from '@/utils/hyperliquidRenewal';

/** "0.045%" from Hyperliquid's tenths of a basis point (45). */
export const builderFeePercent = (fee: number): string =>
  `${+(fee / 1000).toFixed(4)}%`;

/** Does Hyperliquid refuse this connection's orders for its builder fee? */
export const builderFeeLow = (e?: ExchangeInUser | null): boolean =>
  !!e &&
  isLiveHyperliquid(e.provider) &&
  !!e.affiliate &&
  e.builderFee?.state === 'low';

/**
 * Resolve `?builderFee=` to a connection: an exact uuid, or `hyperliquid` for
 * the first connection whose approval is low.
 */
export const findBuilderFeeTarget = (
  param: string | null | undefined,
  all: ExchangeInUser[]
): ExchangeInUser | null => {
  if (!param) return null;
  const live = all.filter((e) => isLiveHyperliquid(e.provider));
  const exact = live.find((e) => e.uuid === param);
  if (exact) return exact;
  if (param !== 'hyperliquid') return null;
  return live.find(builderFeeLow) ?? null;
};

/** Hyperliquid's refusal of an order whose builder fee is not approved. */
export const isHyperliquidBuilderFeeRejection = (message?: string | null) =>
  /builder fee has not been approved/i.test(`${message ?? ''}`);

/** The system notice subType written by the backend re-check (spec 432). */
export const HYPERLIQUID_BUILDER_FEE_NOTICE_SUBTYPE = 'Hyperliquid builder fee';
