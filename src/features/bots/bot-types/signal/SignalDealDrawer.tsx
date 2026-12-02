/**
 * Opens one Signal Bot deal in the shared deal detail drawer — the same
 * `TradeDetailDrawer` the Trading page and the deals widgets open, fed by the
 * canonical deal→trade transform with live prices and fees.
 */
import React from 'react';

import { TradeDetailDrawer } from '@/components/trades/TradeDetailDrawer';
import { useDealFees } from '@/hooks/useLiveDealPnl';
import { useLatestPrices } from '@/hooks/useLatestPrices';
import { BotTypesEnum, type DCADeals } from '@/types';
import type { DrawerBot } from '@/types/bots/drawer';
import { transformDealToTrade } from '@/types/dcaDeal';

export const SignalDealDrawer: React.FC<{
  deal: DCADeals;
  onClose: () => void;
}> = ({ deal, onClose }) => {
  const prices = useLatestPrices();
  const dealList = React.useMemo(() => [deal], [deal]);
  const fees = useDealFees(dealList);
  const trade = React.useMemo(() => {
    // A Signal leg runs on the DCA engine; no hedge `type` so the row keeps
    // its "Signal" label.
    const bot = {
      type: BotTypesEnum.dca,
      name: deal.botName ?? '',
    } as unknown as DrawerBot;
    if (prices.length > 0 && fees.length > 0) {
      const live = transformDealToTrade(deal, fees, prices, bot);
      if (live.unrealizedProfit !== undefined) return live;
    }
    return transformDealToTrade(deal, [], [], bot);
  }, [deal, fees, prices]);

  return (
    <TradeDetailDrawer open={true} onClose={onClose} trade={trade}>
      <div />
    </TradeDetailDrawer>
  );
};

export default SignalDealDrawer;
