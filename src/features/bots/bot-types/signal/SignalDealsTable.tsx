/**
 * Deals of a Signal Bot: both legs merged (long + short), open and closed,
 * newest first, with the direction of each deal. Reads the hedge DCA deal list
 * (spec 347: deals reuse the hedge DCA operations). That list matches
 * `deal.botId`, which is the LEG's id, so it is scoped to the two leg ids —
 * the container id matches no deal. Without a status filter the server
 * returns active deals only, so open and closed are read separately.
 */
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { AccountDateTimeCell } from '@/components/ui/data-table/AccountDateTimeCell';
import EmptyState from '@/components/ui/empty-state';
import { useHedgeDcaDeals } from '@/hooks/useHedgeDeals';
import { DCADealStatusEnum, StrategyEnum, type DCADeals } from '@/types';
import type { SignalBot } from '@/types/signalBot';

const STATUS_LABEL: Record<string, string> = {
  [DCADealStatusEnum.open]: 'Open',
  [DCADealStatusEnum.start]: 'Starting',
  [DCADealStatusEnum.closed]: 'Closed',
  [DCADealStatusEnum.canceled]: 'Canceled',
  [DCADealStatusEnum.error]: 'Error',
};

const formatProfit = (value: number | undefined) => {
  if (value === undefined || !Number.isFinite(value)) return '';
  const fixed = Math.abs(value) >= 1 ? value.toFixed(2) : value.toPrecision(3);
  return value > 0 ? `+${fixed}` : fixed;
};

export const SignalDirectionBadge: React.FC<{ strategy?: string }> = ({
  strategy,
}) =>
  strategy === StrategyEnum.short ? (
    <Badge variant="error">Short</Badge>
  ) : (
    <Badge variant="success">Long</Badge>
  );

export const SignalDealsTable: React.FC<{ bot: SignalBot }> = ({ bot }) => {
  const legIds = React.useMemo(
    () => (bot.bots ?? []).map((leg) => leg._id).filter(Boolean),
    [bot.bots]
  );
  const enabled = legIds.length > 0;
  const open = useHedgeDcaDeals({
    botIds: legIds,
    status: DCADealStatusEnum.open,
    enabled,
  });
  const closed = useHedgeDcaDeals({
    botIds: legIds,
    status: DCADealStatusEnum.closed,
    enabled,
  });
  const isLoading = enabled && (open.isLoading || closed.isLoading);
  const rows = React.useMemo(() => {
    const byId = new Map<string, DCADeals>();
    for (const deal of [...(open.deals ?? []), ...(closed.deals ?? [])]) {
      byId.set(deal._id, deal);
    }
    return [...byId.values()].sort(
      (a, b) => (b.createTime ?? 0) - (a.createTime ?? 0)
    );
  }, [open.deals, closed.deals]);

  if (!isLoading && rows.length === 0) {
    return <EmptyState size="widget" title="No deals yet" />;
  }

  return (
    <div className="overflow-x-auto" data-testid="signal-deals-table">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground border-b border-border">
            <th className="py-xs pr-sm font-medium">Pair</th>
            <th className="py-xs pr-sm font-medium">Direction</th>
            <th className="py-xs pr-sm font-medium">Status</th>
            <th className="py-xs pr-sm font-medium">Opened</th>
            <th className="py-xs pr-sm font-medium">Closed</th>
            <th className="py-xs pr-sm font-medium text-right">Profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((deal) => {
            const profit = deal.profit?.total;
            return (
              <tr key={deal._id} className="border-b border-border/50">
                <td className="py-xs pr-sm font-medium">
                  {deal.symbol?.symbol}
                </td>
                <td className="py-xs pr-sm">
                  <SignalDirectionBadge strategy={deal.strategy} />
                </td>
                <td className="py-xs pr-sm">
                  {STATUS_LABEL[deal.status] ?? deal.status}
                </td>
                <td className="py-xs pr-sm whitespace-nowrap">
                  <AccountDateTimeCell value={deal.createTime} />
                </td>
                <td className="py-xs pr-sm whitespace-nowrap">
                  {deal.closeTime ? (
                    <AccountDateTimeCell value={deal.closeTime} />
                  ) : null}
                </td>
                <td
                  className={`py-xs pr-sm text-right tabular-nums ${
                    (profit ?? 0) > 0
                      ? 'text-profit'
                      : (profit ?? 0) < 0
                        ? 'text-loss'
                        : ''
                  }`}
                >
                  {formatProfit(profit)}
                  {profit !== undefined && deal.symbol?.quoteAsset
                    ? ` ${deal.symbol.quoteAsset}`
                    : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default SignalDealsTable;
