/**
 * Deals of a Signal Bot: both legs merged (long + short), open and closed,
 * newest first. Reads the hedge DCA deal list (spec 347: deals reuse the hedge
 * DCA operations). That list matches `deal.botId`, which is the LEG's id, so it
 * is scoped to the two leg ids — the container id matches no deal. Without a
 * status filter the server returns active deals only, so open and closed are
 * read separately.
 */
import React from 'react';

import { useHedgeDcaDeals } from '@/hooks/useHedgeDeals';
import { DCADealStatusEnum, type DCADeals } from '@/types';
import type { SignalBot } from '@/types/signalBot';

export function useSignalBotDeals(bot: {
  bots?: Pick<NonNullable<SignalBot['bots']>[number], '_id'>[] | null;
}) {
  const legIds = React.useMemo(
    () => (bot.bots ?? []).map((leg) => leg._id).filter(Boolean),
    [bot.bots]
  );
  const enabled = legIds.length > 0;
  const open = useHedgeDcaDeals({
    botIds: legIds,
    status: DCADealStatusEnum.open,
    enabled,
    signal: true,
  });
  const closed = useHedgeDcaDeals({
    botIds: legIds,
    status: DCADealStatusEnum.closed,
    enabled,
    signal: true,
  });
  const isLoading = enabled && (open.isLoading || closed.isLoading);
  const deals = React.useMemo(() => {
    const byId = new Map<string, DCADeals>();
    for (const deal of [...(open.deals ?? []), ...(closed.deals ?? [])]) {
      byId.set(deal._id, deal);
    }
    return [...byId.values()].sort(
      (a, b) => (b.createTime ?? 0) - (a.createTime ?? 0)
    );
  }, [open.deals, closed.deals]);
  return { deals, isLoading };
}
