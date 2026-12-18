import type { DrawerBot } from '@/types/bots/drawer';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useBotEvents, type BotEvent } from '../../../../hooks/useBotEvents';
import { type EventIconKey } from '../../../../lib/botEventTaxonomy';
import { botEventToActivity } from '../../../../lib/activityEvents';
import {
  BOT_EVENT_TYPE_OPTIONS,
  EMPTY_BOT_EVENT_FILTERS,
  botEventsToCsv,
  buildBotEventsQuery,
  countActiveBotEventFilters,
  extractOrderId,
  pairOptionsFromBot,
  parseBotEventTypes,
  type BotEventFilters,
} from '../../../../lib/botEventFilters';
import { GraphQLClient, getGraphQLConfig } from '../../../../lib/api';
import { botQueries } from '../../../../lib/api/GraphQLQueries-bot-queries';
import { useShareContext } from '../../../../hooks/useShareContext';
import { useAuthStore } from '../../../../stores/authStore';
import { useUIStore } from '../../../../stores/uiStore';
import { BotEventsFilterBar } from './BotEventsFilterBar';
/* import { useComboBots } from '../../../../hooks/useComboBots';
import { useDcaBots } from '../../../../hooks/useDcaBots';
import { useGridBots } from '../../../../hooks/useGridBots';
import { useHedgeComboBots } from '../../../../hooks/useHedgeComboBots';
import { useHedgeDcaBots } from '../../../../hooks/useHedgeDcaBots'; */
import { toast } from '../../../../lib/toast';
import {
  EventDetailsPre,
  EventFeed,
  EventFeedCount,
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
  // events" uses it). Read once for the initial state, then consumed by the
  // effect below.
  const linkedType = searchParams.get('eventsType');
  const [filters, setFilters] = useState<BotEventFilters>(() => {
    const linkedTypes = parseBotEventTypes(linkedType);
    return linkedTypes
      ? { ...EMPTY_BOT_EVENT_FILTERS, types: linkedTypes }
      : EMPTY_BOT_EVENT_FILTERS;
  });
  const updateFilters = useCallback(
    (patch: Partial<BotEventFilters>) =>
      setFilters((prev) => ({ ...prev, ...patch })),
    []
  );
  // Apply a deep link that arrives while already mounted, then drop the param
  // so a later reload or tab switch doesn't re-impose it over the user's own
  // filter choices.
  useEffect(() => {
    if (!linkedType) return;
    const linkedTypes = parseBotEventTypes(linkedType);
    if (linkedTypes) {
      setFilters({ ...EMPTY_BOT_EVENT_FILTERS, types: linkedTypes });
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
  // const [selectedEvent, setSelectedEvent] = useState<BotEvent | null>(null);

  // Determine bot type from prop
  const botType = botProp?.type || botTypeProp || 'dca';
  // Grid bots have no deals, so "Deals" is not a type they can filter on —
  // nor is it a useful one inside a single deal.
  const isGrid = botType === 'grid';
  const hideDealsType = isGrid || !!deal;

  // Get bot data
  /* const { bots: dcaBots, isLoading: dcaLoading } = useDcaBots({
    terminal: false,
    paperContext: false,
    all: true,
  });

  const { bots: gridBots, isLoading: gridLoading } = useGridBots({
    paperContext: false,
  });

  const { bots: comboBots, isLoading: comboLoading } = useComboBots({
    paperContext: false,
  });

  const { bots: hedgeDcaBots, isLoading: hedgeDcaLoading } = useHedgeDcaBots({
    terminal: false,
    paperContext: false,
  });

  const { bots: hedgeComboBots, isLoading: hedgeComboLoading } =
    useHedgeComboBots({
      terminal: false,
      paperContext: false,
    }); */

  // Use prop bot if available, otherwise find from fetched data
  const bot = botProp; /* ||
    (botType === 'grid'
      ? gridBots.find((b) => b._id === actualBotId)
      : botType === 'combo'
        ? comboBots.find((b) => b._id === actualBotId)
        : botType === 'hedgeDca'
          ? hedgeDcaBots.find((b) => b._id === actualBotId)
          : botType === 'hedgeCombo'
            ? hedgeComboBots.find((b) => b._id === actualBotId)
            : dcaBots.find((b) => b._id === actualBotId)) */

  /* const botsLoading =
    dcaLoading ||
    gridLoading ||
    comboLoading ||
    hedgeDcaLoading ||
    hedgeComboLoading; */

  // Determine bot type from bot data
  const botTypeEnum = useMemo(
    () => bot?.type ?? botTypeProp,
    [bot, botTypeProp]
  );

  // Server-side paging: fetch a handful and let "Load more" grow the page
  // size. Reset whenever the filters change.
  const PAGE_SIZE = 10;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Debounce the search box so each keystroke doesn't hit the backend.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(filters.search.trim());
    }, 300);
    return () => clearTimeout(handle);
  }, [filters.search]);

  // The query follows the debounced search, never the raw keystrokes.
  const { types, symbol, from, to } = filters;
  const queryFilters = useMemo<BotEventFilters>(
    () => ({ types, symbol, from, to, search: debouncedSearch }),
    [types, symbol, from, to, debouncedSearch]
  );
  const {
    category,
    filterModel,
    types: typesUnion,
  } = useMemo(() => buildBotEventsQuery(queryFilters), [queryFilters]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [queryFilters]);

  // A deal has one pair, so its feed has no pair picker.
  const pairOptions = useMemo(
    () => (deal ? [] : pairOptionsFromBot(bot)),
    [bot, deal]
  );
  const typeOptions = useMemo(
    () =>
      hideDealsType
        ? BOT_EVENT_TYPE_OPTIONS.filter((o) => o.value !== 'deals')
        : BOT_EVENT_TYPE_OPTIONS,
    [hideDealsType]
  );
  const isFiltered =
    !!debouncedSearch || countActiveBotEventFilters(queryFilters) > 0;

  // Get bot events from backend — filtered + paginated server-side.
  const {
    events,
    total: backendTotal,
    hasValidResponse,
    isLoading: eventsLoading,
    isError: eventsError,
    refetch,
  } = useBotEvents(actualBotId || '', botTypeEnum, {
    pageSize: visibleCount,
    ...(category ? { category } : {}),
    ...(filterModel ? { filterModel } : {}),
    ...(typesUnion ? { types: typesUnion } : {}),
    ...(deal ? { deal } : {}),
  });

  const handleLoadMore = useCallback(() => {
    setVisibleCount((current) => current + PAGE_SIZE);
  }, []);

  // CSV export of the whole filtered set (not just the loaded page). Events
  // expire after 30 days, so the set is bounded; the cap guards a very chatty
  // bot from one huge response.
  const EXPORT_CAP = 5000;
  const { shareId } = useShareContext();
  const tokens = useAuthStore((st) => st.tokens);
  const isLiveTrading = useUIStore((st) => st.isLiveTrading);
  const [isExporting, setIsExporting] = useState(false);
  const handleExport = useCallback(async () => {
    if (!actualBotId) return;
    setIsExporting(true);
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
      const blob = new Blob([botEventsToCsv(rows)], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute(
        'download',
        `${deal ? `deal-events-${deal.id}` : `bot-events-${actualBotId}`}-${new Date().toISOString().slice(0, 10)}.csv`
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
    } finally {
      setIsExporting(false);
    }
  }, [
    actualBotId,
    category,
    filterModel,
    typesUnion,
    botTypeEnum,
    deal,
    tokens,
    isLiveTrading,
  ]);

  // State for refresh animation
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Handle refresh with animation
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await refetch();
      // Add a small delay to show completion animation
      setTimeout(() => {
        setIsRefreshing(false);
      }, 500);
    } catch (_error) {
      setIsRefreshing(false);
    }
  }, [refetch]);

  // Reset refreshing state when loading changes
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;

    if (!eventsLoading && isRefreshing) {
      // Add a small delay to show completion
      timer = setTimeout(() => {
        setIsRefreshing(false);
      }, 300);
    }

    return () => {
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [eventsLoading, isRefreshing]);

  // Events as feed rows. All title/label/variant/icon derivation is
  // delegated to the canonical taxonomy (keyed on the backend event name).
  const feedRows = useMemo<EventFeedRow[]>(
    () =>
      events.map((event) => {
        const activity = botEventToActivity(event);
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
    [events, deal]
  );

  if (/* botsLoading || */ eventsLoading) {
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
      <div className="@container w-full h-full flex flex-col">
        <BotEventsFilterBar
          filters={filters}
          pairOptions={pairOptions}
          typeOptions={typeOptions}
          onChange={updateFilters}
          onRefresh={handleRefresh}
          isRefreshing={eventsLoading || isRefreshing}
          {...(shareId ? {} : { onExport: handleExport, isExporting })}
        />
        <EventFeedCount
          total={backendTotal}
          isFiltered={isFiltered}
          singular="event"
          plural="events"
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <EventFeed
            rows={feedRows}
            total={backendTotal}
            isLoading={eventsLoading}
            isFiltered={isFiltered}
            onLoadMore={handleLoadMore}
            tableId={deal ? 'deal-event-feed' : 'bot-event-feed'}
          />
        </div>
      </div>
    </DrawerSection>
  );
};

export default DrawerBotEvents;
