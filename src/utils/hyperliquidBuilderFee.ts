import type { ExchangeInUser } from '@/types/exchange.types';
import { tenthBpToPercent } from '@/constants/unlimitedTrading';
import { agentVenueOf, isLiveAgentVenue } from '@/utils/hyperliquidRenewal';

/**
 * Builder-fee re-approval (spec 432) on every builder-fee venue with a Web3
 * agent flow: Hyperliquid and Aster (spec 431). Fees are in tenths of a basis
 * point on both, as the backend stores them.
 */

/** "0.045%" from tenths of a basis point (45). */
export const builderFeePercent = (fee: number): string =>
  tenthBpToPercent(fee);

/** Does the venue refuse this connection's orders for its builder fee? */
export const builderFeeLow = (e?: ExchangeInUser | null): boolean =>
  !!e &&
  isLiveAgentVenue(e.provider) &&
  !!e.affiliate &&
  e.builderFee?.state === 'low';

/**
 * Resolve `?builderFee=` to a connection: an exact uuid, or a venue keyword
 * (`hyperliquid`, `aster`) for that venue's first connection whose approval
 * is low.
 */
export const findBuilderFeeTarget = (
  param: string | null | undefined,
  all: ExchangeInUser[]
): ExchangeInUser | null => {
  if (!param) return null;
  const live = all.filter((e) => isLiveAgentVenue(e.provider));
  const exact = live.find((e) => e.uuid === param);
  if (exact) return exact;
  if (param !== 'hyperliquid' && param !== 'aster') return null;
  return (
    live.find((e) => agentVenueOf(e.provider) === param && builderFeeLow(e)) ??
    null
  );
};

/**
 * A venue's refusal of an order whose builder fee is not approved.
 * Hyperliquid's own words; the Aster connector words Aster's the same way
 * ("Aster builder fee has not been approved …").
 */
export const isHyperliquidBuilderFeeRejection = (message?: string | null) =>
  /builder fee has not been approved/i.test(`${message ?? ''}`);

/** The system notice subType written by the backend re-check (spec 432). */
export const HYPERLIQUID_BUILDER_FEE_NOTICE_SUBTYPE = 'Hyperliquid builder fee';
