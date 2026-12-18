import React, { useMemo } from 'react';
import { useClosedTrades } from '@/hooks/useClosedTrades';
import type { LiveDealPnl } from '@/hooks/useLiveDealPnl';
import { buildTradeItems } from '@/lib/utils/buildTradeItems';
import { transformTradeItemToOpenTrade } from '@/lib/utils/tradeItemToOpenTrade';
import { useUIStore } from '@/stores/uiStore';
import OpenOrdersWidget from '../shared/OpenOrdersWidget';
import { WidgetWrapper, type WidgetMenuActions } from '../WidgetWrapper';
import { getWidgetMetadata } from './index';

export interface RecentClosedDealsProps {
  widgetId: string;
  isEditable?: boolean;
  isCollapsible?: boolean;
  onCollapse?: (widgetId: string, collapsed: boolean) => void;
  menuActions?: WidgetMenuActions;
}

// Closed deals carry no unrealized P&L, so no live prices are needed.
const NO_LIVE_PNL = new Map<string, LiveDealPnl>();

// A dashboard tile is narrow: open on what says how each deal ended. Users can
// switch any other column back on from the Columns menu.
const HIDDEN_COLUMNS = [
  'strategy',
  'status',
  'exchange',
  'unrealizedProfit',
  'unrealizedProfitPercentage',
  'realizedProfitPercentage',
  'netPnl',
  // No id of its own: the table keys it by its header.
  'Net P&L, %',
  'avgPrice',
  'initialPrice',
  'cost',
  'value',
  'positionValue',
  'size',
  'createdTime',
  'orders',
  'progress',
  'drawdown',
  'runUp',
  'timeInLoss',
  'timeInProfit',
  'workingTime',
  'initialBalances',
  'currentBalances',
  'closePrice',
  'gridProfitUsd',
  'gridProfitPercentage',
  'transactionsTotal',
  'updateTime',
  'takeProfitConfig',
  'stopLossConfig',
  'notes',
  'id',
];
const DEFAULT_COLUMN_VISIBILITY: Record<string, boolean> = Object.fromEntries(
  HIDDEN_COLUMNS.map((c) => [c, false])
);

/**
 * The Trading page's Closed trades list as a dashboard widget: closed deals of
 * every kind and stopped grid bots, newest close first, paged on the server.
 */
const RecentClosedDeals: React.FC<RecentClosedDealsProps> = ({
  widgetId,
  isEditable,
  isCollapsible = true,
  onCollapse,
  menuActions,
}) => {
  const privacyMode = useUIStore((s) => s.privacyMode);
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);
  const tradingMode = useUIStore((s) => s.tradingMode);
  const paperContext = tradingMode === 'demo' ? true : !isLiveTrading;

  // OpenOrdersWidget names its table `${widgetId}-trades`; the server query
  // reads that table's saved page size and sort.
  const listId = `recent-closed-deals-${widgetId}`;
  const closed = useClosedTrades({
    enabled: true,
    paperContext,
    tableId: `${listId}-trades`,
  });

  const rawDeals = useMemo(
    () => [...closed.dca, ...closed.terminal, ...(closed.signal ?? [])],
    [closed.dca, closed.terminal, closed.signal]
  );

  const trades = useMemo(() => {
    const items = buildTradeItems({
      dcaDeals: [...closed.dca, ...(closed.signal ?? [])],
      comboDeals: closed.combo,
      terminalDeals: closed.terminal,
      gridBots: closed.grid,
      liveDealPnl: NO_LIVE_PNL,
    });
    // The server page's order across the kinds (newest close first).
    const rank = new Map(
      closed.order.map((o, i) => [o.kind === 'grid' ? `grid-${o.id}` : o.id, i])
    );
    return items
      .filter((t) => rank.has(t.id))
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
      .map(transformTradeItemToOpenTrade);
  }, [
    closed.dca,
    closed.signal,
    closed.combo,
    closed.terminal,
    closed.grid,
    closed.order,
  ]);

  const metadata = useMemo(
    () => ({ ...getWidgetMetadata('recent-closed-deals'), id: widgetId }),
    [widgetId]
  );

  return (
    <WidgetWrapper
      metadata={metadata}
      isEditable={isEditable ?? false}
      isCollapsible={isCollapsible}
      {...(onCollapse && { onCollapse })}
      {...(menuActions && { menuActions })}
    >
      <div className="w-full h-full flex flex-col">
        <OpenOrdersWidget
          widgetId={listId}
          showClosedTrades
          serverPaging={closed.serverPaging}
          rawDeals={rawDeals}
          externalLoading={closed.isLoading}
          data={{ trades }}
          emptyMessage="No closed deals yet"
          enableCardView
          defaultView="table"
          defaultColumnVisibility={DEFAULT_COLUMN_VISIBILITY}
          privacyMode={privacyMode}
        />
      </div>
    </WidgetWrapper>
  );
};

export default React.memo(RecentClosedDeals);
