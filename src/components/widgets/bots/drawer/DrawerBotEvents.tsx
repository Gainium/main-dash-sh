import type { DrawerBot } from '@/types/bots/drawer';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useBotEvents, type BotEvent } from '../../../../hooks/useBotEvents';
import { type EventIconKey } from '../../../../lib/botEventTaxonomy';
import { useDealOrders } from '../../../../hooks/useDealOrders';
import {
  botEventToActivity,
  closingOrderSlById,
} from '../../../../lib/activityEvents';
import {
  BOT_EVENT_TYPE_OPTIONS,
  botEventsToCsv,
  buildBotEventsQuery,
  extractOrderId,
  pairOptionsFromBot,
  parseBotEventTypes,
  type BotEventFilters,
  type BotEventType,
} from '../../../../lib/botEventFilters';
import { GraphQLClient, getGraphQLConfig } from '../../../../lib/api';
import { botQueries } from '../../../../lib/api/GraphQLQueries-bot-queries';
import { useShareContext } from '../../../../hooks/useShareContext';
import { useAuthStore } from '../../../../stores/authStore';
import { useUIStore } from '../../../../stores/uiStore';
/* import { useComboBots } from '../../../../hooks/useComboBots';
import { useDcaBots } from '../../../../hooks/useDcaBots';
import { useGridBots } from '../../../../hooks/useGridBots';
import { useHedgeComboBots } from '../../../../hooks/useHedgeComboBots';
import { useHedgeDcaBots } from '../../../../hooks/useHedgeDcaBots'; */
import { toast } from '../../../../lib/toast';
import {
  EventDetailsPre,
  EventFeed,
  type EventFeedOption,
  type EventFeedQuery,
  type EventFeedRow,
} from './EventFeed';
import { DrawerSection } from './DrawerSection';
import { BotTypesEnum } from '../../../../types';
import { Alert, AlertDescription } from '../../../ui/alert';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle,
  Info,
  Layers,
  Plus,
  Power,
  RefreshCw,
  Settings,
  Share2,
  Trash2,
  TrendingUp,
  Webhook,
} from 'lucide-react';

// Maps the taxonomy's semantic icon key to a concrete lucide icon. Keeping the
// mapping here (not in the taxonomy module) keeps that module JSX/dependency
// free and testable in isolation.
const ICON_BY_KEY: Record<
  EventIconKey,
  React.ComponentType<{ className?: string }>
> = {
  buy: ArrowUp,
  sell: ArrowDown,
  filled: CheckCircle,
  placed: Plus,
  cancelled: Ban,
  error: AlertCircle,
  warning: AlertTriangle,
  dealOpen: TrendingUp,
  dealClose: CheckCircle,
  takeProfit: TrendingUp,
  stopLoss: ArrowDown,
  statusStarted: Power,
  statusStopped: Power,
  settings: Settings,
  share: Share2,
  restart: RefreshCw,
  delete: Trash2,
  webhook: Webhook,
  manualBuy: ArrowUp,
  merge: Layers,
  reset: RefreshCw,
  info: Info,
};

const formatEventMetadata = (metadata: BotEvent['metadata']): string => {
  if (!metadata) {
    return '{}';
  }

  if (typeof metadata === 'string') {
    try {
      return JSON.stringify(JSON.parse(metadata), null, 2);
    } catch (_error) {
      return metadata;
    }
  }

  return JSON.stringify(metadata, null, 2);
};

export interface DrawerBotEventsProps {
  widgetId: string;
  botId?: string;
  bot?: DrawerBot;
  /**
   * Deal drawer mode: only this deal's events, plus (with `symbol`) untagged
   * pair-wide events such as "market is closed" since the deal opened.
   * `botId` is then the deal's own bot and `bot` may be absent.
   */
  deal?: { id: string; symbol?: string; from?: number };
  /** Bot type when no `bot` is passed (deal mode). */
  botType?: BotTypesEnum;
}

// Event interface removed - not needed without real events

export const DrawerBotEvents: React.FC<DrawerBotEventsProps> = ({
  widgetId,
  botId,
  bot: botProp,
  deal,
  botType: botTypeProp,
}) => {
  const { id: paramBotId } = useParams<{ id: string }>();
  const actualBotId = botId || paramBotId;

  const [searchParams, setSearchParams] = useSearchParams();
  // `?eventsType=errors` (or a comma list, `errors,warnings`) deep-links
  // straight to a filtered view (the bot error banner's "Review the bot
  // events" uses it). The feed opens with those types; the param is then
  // dropped so a later reload doesn't re-impose it over the user's filters.
  const linkedType = searchParams.get('eventsType');
  const [linked, setLinked] = useState<{ key: number; types: string[] }>(
    () => ({ key: 0, types: parseBotEventTypes(linkedType) ?? [] })
  );
  useEffect(() => {
    if (!linkedType) return;
    const linkedTypes = parseBotEventTypes(linkedType);
    if (linkedTypes) {
      setLinked((prev) =>
        prev.types.join() === linkedTypes.join()
          ? prev
          : { key: prev.key + 1, types: linkedTypes }
      );
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('eventsType');
        return next;
      },
      { replace: true }
    );
  }, [linkedType, setSearchParams]);

  // Determine bot type from prop
  const botType = botProp?.type || botTypeProp || 'dca';
  // Grid bots have no deals, so "Deals" is not a type they can filter on —
  // nor is it a useful one inside a single deal.
  const isGrid = botType === 'grid';
  const hideDealsType = isGrid || !!deal;

  const bot = botProp;
  const botTypeEnum = useMemo(
    () => bot?.type ?? botTypeProp,
    [bot, botTypeProp]
  );

  // The feed's table reports page, search and filters; they become the
  // server query here.
  const [feedQuery, setFeedQuery] = useState<EventFeedQuery>({
    page: 0,
    pageSize: 10,
    search: '',
    types: linked.types,
    symbols: [],
  });
  const queryFilters = useMemo<BotEventFilters>(
    () => ({
      search: feedQuery.search,
      types: feedQuery.types as BotEventType[],
      symbol: feedQuery.symbols.join(','),
      from:
        feedQuery.from !== undefined
          ? new Date(feedQuery.from).toISOString()
          : '',
      to:
        feedQuery.to !== undefined ? new Date(feedQuery.to).toISOString() : '',
    }),
    [feedQuery]
  );
  const {
    category,
    filterModel,
    types: typesUnion,
  } = useMemo(() => buildBotEventsQuery(queryFilters), [queryFilters]);

  // A deal has one pair, so its feed has no pair choices.
  const pairOptions = useMemo<EventFeedOption[]>(
    () =>
      (deal ? [] : pairOptionsFromBot(bot)).map((o) => ({
        value: o.symbol,
        label: o.label,
      })),
    [bot, deal]
  );
  const typeOptions = useMemo<EventFeedOption[]>(
    () =>
      hideDealsType
        ? BOT_EVENT_TYPE_OPTIONS.filter((o) => o.value !== 'deals')
        : BOT_EVENT_TYPE_OPTIONS,
    [hideDealsType]
  );

  // Get bot events from backend — filtered + paginated server-side.
  const {
    events,
    total: backendTotal,
    hasValidResponse,
    isLoading: eventsLoading,
    isFetching: eventsFetching,
    isError: eventsError,
    refetch,
  } = useBotEvents(actualBotId || '', botTypeEnum, {
    page: feedQuery.page,
    pageSize: feedQuery.pageSize,
    ...(category ? { category } : {}),
    ...(filterModel ? { filterModel } : {}),
    ...(typesUnion ? { types: typesUnion } : {}),
    ...(deal ? { deal } : {}),
  });

  // CSV export of the whole filtered set (not just the loaded page). Events
  // expire after 30 days, so the set is bounded; the cap guards a very chatty
  // bot from one huge response.
  const EXPORT_CAP = 5000;
  const { shareId } = useShareContext();
  const tokens = useAuthStore((st) => st.tokens);
  const isLiveTrading = useUIStore((st) => st.isLiveTrading);
  const handleExport = useCallback(
    async (format: 'csv' | 'json') => {
    if (!actualBotId) return;
    try {
      const { query, variables } = botQueries.getBotEvents({
        botId: actualBotId,
        page: 0,
        pageSize: EXPORT_CAP,
        ...(category ? { category } : {}),
        ...(filterModel ? { filterModel } : {}),
        ...(typesUnion ? { types: typesUnion } : {}),
        combo: botTypeEnum === BotTypesEnum.combo,
        hedge:
          !deal &&
          (botTypeEnum === BotTypesEnum.hedgeCombo ||
            botTypeEnum === BotTypesEnum.hedgeDca),
        ...(deal
          ? {
              dealId: deal.id,
              ...(deal.symbol ? { dealSymbol: deal.symbol } : {}),
              ...(deal.from ? { dealFrom: deal.from } : {}),
            }
          : {}),
      });
      const config = getGraphQLConfig(tokens, isLiveTrading);
      const client = new GraphQLClient(
        import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000',
        config.token,
        config.paperContext
      );
      const res = await client.request<{
        getBotEvents: { status: string; data?: BotEvent[]; total?: number };
      }>(query, variables);
      const rows = res.getBotEvents?.data ?? [];
      if (res.getBotEvents?.status !== 'OK') {
        throw new Error('export failed');
      }
      const blob =
        format === 'json'
          ? new Blob([JSON.stringify(rows, null, 2)], {
              type: 'application/json;charset=utf-8;',
            })
          : new Blob([botEventsToCsv(rows)], {
              type: 'text/csv;charset=utf-8;',
            });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute(
        'download',
        `${deal ? `deal-events-${deal.id}` : `bot-events-${actualBotId}`}-${new Date().toISOString().slice(0, 10)}.${format}`
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      if ((res.getBotEvents?.total ?? 0) > rows.length) {
        toast.info(
          `Exported the newest ${rows.length.toLocaleString()} events. Narrow the time range to export the rest.`
        );
      }
    } catch (_error) {
      toast.error('Could not export events. Try again.');
    }
    },
    [
      actualBotId,
      category,
      filterModel,
      typesUnion,
      botTypeEnum,
      deal,
      tokens,
      isLiveTrading,
    ]
  );

  // Events written before their text carried the order's `sl` flag take it from
  // the deal's own orders.
  const { orders: dealOrders } = useDealOrders(
    deal ? (actualBotId ?? '') : '',
    deal?.id ?? '',
    botTypeEnum
  );
  const closingOrderSl = useMemo(
    () => closingOrderSlById(dealOrders),
    [dealOrders]
  );

  // Events as feed rows. All title/label/variant/icon derivation is
  // delegated to the canonical taxonomy (keyed on the backend event name).
  const feedRows = useMemo<EventFeedRow[]>(
    () =>
      events.map((event) => {
        const activity = botEventToActivity(event, closingOrderSl);
        const orderId = activity.orderId ?? extractOrderId(event);
        return {
          id: event._id,
          created: event.created,
          icon: ICON_BY_KEY[activity.iconKey] ?? Info,
          variant: activity.variant,
          title: activity.title,
          symbol: event.symbol,
          ...(activity.order ? { order: activity.order } : {}),
          ...(activity.pnl !== undefined ? { pnl: activity.pnl } : {}),
          description: activity.text ?? null,
          ids: [
            ...(orderId ? [{ id: orderId, label: 'Order ID' }] : []),
            ...(event.deal && !deal
              ? [{ id: event.deal, label: 'Deal ID' }]
              : []),
          ],
          ...(event.metadata
            ? {
                details: {
                  title: `Event Metadata: ${event.event}`,
                  content: (
                    <EventDetailsPre
                      text={formatEventMetadata(event.metadata)}
                    />
                  ),
                },
              }
            : {}),
        };
      }),
    [events, deal, closingOrderSl]
  );

  if (eventsLoading && events.length === 0) {
    return (
      <div className="w-full">
        <div className="text-center text-muted-foreground py-8">
          {deal ? 'Loading deal events...' : 'Loading bot events...'}
        </div>
      </div>
    );
  }

  if (!bot && !deal) {
    return (
      <div className="w-full">
        <div className="text-center text-muted-foreground py-8">
          Bot not found
        </div>
      </div>
    );
  }

  if (eventsError || !hasValidResponse) {
    return (
      <div className="w-full">
        <Alert className="border-destructive/50 text-destructive dark:border-destructive [&>svg]:text-destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {deal
              ? 'Failed to load deal events. Please try refreshing.'
              : 'Failed to load bot events. Please try refreshing.'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // DrawerSection (a headerless WidgetWrapper) is what carries the "Enter
  // fullscreen" control; without it this tab had no route into full-screen at
  // all — not the button, not the triple-tap. `bare` keeps the title off the tab
  // body (the tab bar right above already says "Events") while still naming
  // the widget in the full-screen view.
  return (
    <DrawerSection
      widgetId={widgetId}
      widgetType="drawer-bot-events"
      title={deal ? 'Deal events' : 'Events'}
      bare={!deal}
    >
      <div className="h-full w-full">
        <EventFeed
          key={linked.key}
          rows={feedRows}
          total={backendTotal}
          isFetching={eventsFetching}
          tableId={deal ? 'deal-event-feed' : 'bot-event-feed'}
          typeOptions={typeOptions}
          pairOptions={pairOptions}
          multiPair
          initialTypes={linked.types}
          onQueryChange={setFeedQuery}
          onRefresh={refetch}
          {...(shareId ? {} : { onExport: handleExport })}
        />
      </div>
    </DrawerSection>
  );
};

export default DrawerBotEvents;
