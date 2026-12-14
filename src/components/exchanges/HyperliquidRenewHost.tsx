import React, { Suspense, lazy } from 'react';
import { useHyperliquidRenewStore } from '@/stores/hyperliquidRenewStore';
import { useHyperliquidBuilderFeeStore } from '@/stores/hyperliquidBuilderFeeStore';

// The dialogs carry the Hyperliquid SDK (and Aster's signing); load them
// only when opened.
const HyperliquidRenewDialog = lazy(() => import('./HyperliquidRenewDialog'));
const HyperliquidBuilderFeeDialog = lazy(
  () => import('./HyperliquidBuilderFeeDialog')
);

/**
 * Mounted once in the layout: renders the API-wallet renewal dialog or the
 * builder-fee approval dialog while one is open.
 */
export const HyperliquidRenewHost: React.FC = () => {
  const renew = useHyperliquidRenewStore((s) => !!s.targetUuid);
  const builderFee = useHyperliquidBuilderFeeStore((s) => !!s.targetUuid);
  if (!renew && !builderFee) return null;
  return (
    <Suspense fallback={null}>
      {renew && <HyperliquidRenewDialog />}
      {builderFee && <HyperliquidBuilderFeeDialog />}
    </Suspense>
  );
};

export default HyperliquidRenewHost;
