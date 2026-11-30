/**
 * Hedge DCA bot — list page.
 *
 * Wraps the data in the same `WidgetContainer` / `Widget` shell that the
 * regular `/bot` (Trading Bots) page uses, so the page chrome looks
 * consistent. The DataTable's built-in card↔table toggle handles the
 * view switching; cards are rendered with `HedgeBotCard`, which mirrors
 * the regular `BotCard`'s visual language. Backed by `useHedgeDcaBots`
 * which is store-driven and updates live via `socketIntegration`.
 *
 * Routes: `/hedge/bot`.
 */
import { PendingLiveValue } from '@/components/ui/pending-live-value';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { dcaBotProfitUsdForReporting } from '@/utils/bots/reportingProfit';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, Bot, Plus } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import { motion } from 'framer-motion';

import {
  BotDetailsDrawer,
  type HedgeDrawerContext,
} from '@/components/bots/BotDetailsDrawer';
import { HedgeBotCard } from '@/components/bots/HedgeBotCard';
import { PremiumUpgrade } from '@/components/license/PremiumUpgrade';
import MainLayout from '@/components/layout/MainLayout';
import { useLicense } from '@/lib/license';
import WidgetContainer from '@/components/layout/WidgetContainer';
import {
  ExchangeChip,
  ProfitAndPerc,
  ProfitLossPercChip,
  StatusChip,
} from '@/components/ui/chip';
import { DataTable } from '@/components/ui/data-table/data-table';
import { DualArcProgressGauge } from '@/components/ui/DualArcProgressGauge';
import EmptyState from '@/components/ui/empty-state';
import { HedgeBotActionsCell } from './HedgeBotActionsCell';
import { toBotRef } from '@/features/bots/actions/botRef';
import { useBulkBotRunner } from '@/hooks/useBulkBotRunner';
import { Button } from '@/components/ui/button';
import { MotionButton } from '@/components/ui/MotionWrapper';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Widget from '@/components/ui/widget';
import OpenOrdersWidget from '@/components/widgets/shared/OpenOrdersWidget';
import BotListStatsBoxes from '@/components/ui/BotListStatsBoxes';
import { computeBotListStats, type BotForStats } from '@/hooks/useBotListStats';
import { useUIStore } from '@/stores/uiStore';
import { useHedgeDcaDeals } from '@/hooks/useHedgeDeals';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import { useHedgeDcaBots } from '@/hooks/useHedgeDcaBots';
import { useExchangesFromContext } from '@/contexts/ExchangeDataContext';
import { getLocalPrices } from '@/helper/price';
import { useHedgeUnPnlMap } from '@/utils/bots/hedge/useHedgeUnPnlMap';
import { useBotListPaging } from '@/hooks/useBotListPaging';
import {
  CANONICAL_DCA_STATUSES,
  isPartialList,
} from '@/lib/botList/botListWindow';
import {
  BOT_LIST_PARTIAL_TOOLTIP,
  HEDGE_BOT_SERVER_FIELDS,
} from '@/lib/botList/botListServerFields';
import { withServerFields } from '@/components/ui/data-table/serverSide';
import { PartialCount } from '@/components/ui/large-account';
import { computeHedgeUnPnl } from '@/utils/bots/hedge/computeHedgeUnPnl';
import { useHedgeLegUnrealized } from '@/hooks/useHedgeLegUnrealized';
import {
  hedgeLegUnrealized,
  sumKnown,
} from '@/utils/bots/hedge/hedgeUnrealized';
import { NoLiveValue } from '@/components/ui/no-live-value';
import type { DrawerBot } from '@/types/bots/drawer';
import {
  BotTypesEnum,
  DCADealStatusEnum,
  StrategyEnum,
  type DCABot,
  type HedgeBot,
} from '@/types';
import { transformDcaBotToBot } from '@/types/dcaBot';
import { useShareContext } from '@/hooks/useShareContext';
import { useDrawerBot } from '@/hooks/useDrawerBot';
import { useBotModeGuard } from '@/hooks/bots/base/useBotModeGuard';
import { useAuthStore } from '@/stores/authStore';
import { useIsReadOnly } from '@/lib/demoMode';
import { BOT_METRIC_DESCRIPTIONS } from '@/lib/botMetricDescriptions';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';

const HEDGE_BOTS_WIDGET_MOTION = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: {
    duration: 0.4,
    delay: 0.3,
    ease: [0.25, 0.1, 0.25, 1] as [number, number, number, number],
  },
};

const HEDGE_BOTS_HEADER_MOTION = {
  initial: { opacity: 0, x: -20 },
  animate: { opacity: 1, x: 0 },
  transition: { duration: 0.3, delay: 0.5 },
};

const HEDGE_BOTS_TABLE_MOTION = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, delay: 0.6 },
};

const HEDGE_CARD_VIEW_BREAKPOINTS = {
  default: 1,
  480: 1,
  600: 2,
  900: 3,
  1200: 4,
};

// Hedge wrapper has no name of its own — surface whichever leg has one so
// the user can tell their bots apart in the list (and pick it in the Name
// filter).
const hedgeBotName = (row: HedgeBot): string => {
  const long = row.bots?.find(
    (b) => b.settings?.strategy === StrategyEnum.long
  );
  const short = row.bots?.find(
    (b) => b.settings?.strategy === StrategyEnum.short
  );
  return long?.settings?.name || short?.settings?.name || 'Hedge bot';
};

const formatPair = (bot: HedgeBot): string => {
  const first = bot.symbol?.[0]?.value;
  if (!first) return '—';
  return first.symbol ?? `${first.baseAsset}${first.quoteAsset}`;
};

// Stable wrapper component — never closes over unPnlMap so its identity
// doesn't change every price tick. Reads unPnl from the row item itself
// (the parent enriches the bots list with __unPnl / __unPnlPerc below).
// Without the stable identity, the DataTable would unmount + remount
// every card on each WS price update and the entrance animation would
// flicker.
type EnrichedHedgeBot = HedgeBot & {
  __unPnl?: number | undefined;
  __unPnlPerc?: number | undefined;
  __totalProfitUsd?: number;
  __currentCost?: number;
  __positionValue?: number | undefined;
  __maxCost?: number;
  __avgDaily?: number;
  __avgDailyPerc?: number;
  __annualizedReturn?: number;
  __legUsage?: { long?: number; short?: number };
  __legCost?: { long?: number; short?: number };
  __legMaxCost?: { long?: number; short?: number };
  __legUnPnl?: { long?: number; short?: number };
  __unPnlPending?: boolean;
  __legUnPnlPending?: { long?: boolean; short?: boolean };
  __legUnPnlPerc?: { long?: number; short?: number };
};

const HedgeDcaBotCardWrapper = ({
  item,
  index,
}: {
  item: EnrichedHedgeBot;
  index: number;
}) => {
  // Subscribe to privacyMode directly rather than closing over the page's
  // value — the wrapper's module-level identity stays stable (so cards don't
  // remount on price ticks) while still reacting when privacy is toggled.
  const privacyMode = useUIStore((s) => s.privacyMode);
  return (
  <HedgeBotCard
    item={item}
    index={index}
    botType={BotTypesEnum.hedgeDca}
    privacyMode={privacyMode}
    unPnl={item.__unPnl}
    unPnlPerc={item.__unPnlPerc}
    totalProfitUsd={item.__totalProfitUsd}
    currentCost={item.__currentCost}
    maxCost={item.__maxCost}
    avgDaily={item.__avgDaily}
    avgDailyPerc={item.__avgDailyPerc}
    annualizedReturn={item.__annualizedReturn}
    {...(item.__legUsage ? { legUsage: item.__legUsage } : {})}
    {...(item.__legCost ? { legCost: item.__legCost } : {})}
    {...(item.__legMaxCost ? { legMaxCost: item.__legMaxCost } : {})}
    {...(item.__legUnPnl ? { legUnPnl: item.__legUnPnl } : {})}
    unPnlPending={item.__unPnlPending}
    {...(item.__legUnPnlPending
      ? { legUnPnlPending: item.__legUnPnlPending }
      : {})}
    {...(item.__legUnPnlPerc ? { legUnPnlPerc: item.__legUnPnlPerc } : {})}
  />
  );
};

const HedgeDcaBots = () => {
  // Hedge bots are a premium-only feature.
  // The premium check fires AFTER all the data hooks so React's hook
  // count stays stable across `isPremium` transitions — the wasted
  // fetch on free-tier is negligible and avoids a Rules-of-Hooks
  // violation that would otherwise crash the page when the user's
  // license state flips.
  const { isPremium } = useLicense();
  const navigate = useNavigate();
  const params = useParams<{ id: string }>();
  const selectedBotId = params.id ?? null;

  // When opening a specific hedge bot via /hedge/bot/view/:id, keep the bot's
  // real paper/live mode authoritative over the global toggle so a refresh
  // doesn't flip to the wrong mode and make the bot vanish (community thread
  // 4893, the hedge instance of 4872).
  useBotModeGuard(selectedBotId ?? undefined, BotTypesEnum.hedgeDca, {
    enabled: !!selectedBotId,
  });

  // Archived view: the "Show Archived" toggle swaps the list query between the
  // active statuses (default) and `['archive']`. The archived query is isolated
  // from the shared Zustand store inside useHedgeDcaBots (isArchivedQuery), so
  // an active refetch can't flip this background list back to active bots.
  const [showArchived, setShowArchived] = useState(false);
  const hedgeBotsFilter = useMemo(
    () => ({ status: showArchived ? (['archive'] as const) : [] }),
    [showArchived]
  );
  const {
    bots: canonicalBots,
    isLoading,
    total: canonicalTotal,
    data: canonicalResponse,
  } = useHedgeDcaBots(hedgeBotsFilter as Parameters<typeof useHedgeDcaBots>[0]);
  const canonicalLoaded = Array.isArray(
    (canonicalResponse as { data?: unknown[] } | null)?.data
  )
    ? ((canonicalResponse as { data: unknown[] }).data.length as number)
    : canonicalBots.length;
  // Safety net: a capped hedge list pages on the server instead of being
  // silently truncated.
  const botListPaging = useBotListPaging({
    type: 'hedgeDca',
    canonical: {
      bots: canonicalBots,
      total: canonicalTotal,
      isPartial: isPartialList(canonicalLoaded, canonicalTotal),
      loadedCount: canonicalLoaded,
    },
    statuses: showArchived ? ['archive'] : CANONICAL_DCA_STATUSES,
    fields: HEDGE_BOT_SERVER_FIELDS,
    tableId: 'hedge-dca-bots',
    searchable: false,
  });
  const bots = botListPaging.bots;
  const unPnlMap = useHedgeUnPnlMap(bots, false);
  const privacyMode = useUIStore((s) => s.privacyMode);
  const { formatUsd } = useReportingCurrency();
  // Demo/read-only sessions can't create bots — gate the "New" button the
  // same way the regular bot lists do.
  const readOnly = useIsReadOnly();

  /** Unified KPI stats for the bot-list header. Sums per-leg fields up to
   * the hedge wrapper because the backend leaves `profit/dealsInBot`
   * un-aggregated on the wrapper itself.
   *
   * Capital deployed / required come from the SAME `unPnlMap` the table's
   * "Cost" and "Max cost" columns read (`currentValue` / `maxValue`), not the
   * raw `assets.used.quote`. The raw assets sum ignores `usdRate` and isn't
   * leg-direction-aware, so on hedge bots — which always carry a short leg
   * valued off its base balance — it diverged from the per-bot cost shown in
   * the table. Sourcing both from `unPnlMap` keeps the stat reconciled with
   * the column it summarizes. */
  const botListStats = useMemo(
    () =>
      computeBotListStats(
        bots.map<BotForStats>((bot) => {
          const legs = bot.bots ?? [];
          const u = unPnlMap.get(bot._id);
          return {
            status: bot.status,
            totalProfitUsd: legs.reduce(
              (sum, leg) => sum + dcaBotProfitUsdForReporting(leg),
              0
            ),
            todayProfitUsd: legs.reduce(
              (sum, leg) => sum + (leg.profitToday?.totalTodayUsd || 0),
              0
            ),
            usedQuote:
              u?.currentValue ??
              legs.reduce((sum, leg) => sum + (leg.usage?.currentUsd ?? 0), 0),
            requiredQuote: u?.maxValue ?? 0,
            activeDeals: legs.reduce(
              (sum, leg) => sum + (leg.dealsInBot?.active || 0),
              0
            ),
          };
        })
      ),
    [bots, unPnlMap]
  );
  const { data: exchangesData } = useExchangesFromContext();
  const exchanges = exchangesData?.data?.exchanges;

  // Server-accurate per-leg unrealized (the client price calc reads 0 for
  // bots on price-feed-less exchanges like Kraken futures). Overrides the
  // unrealized fields below so cards + table match the drawer.
  const legUnrealized = useHedgeLegUnrealized(false);

  const enrichedBots = useMemo<EnrichedHedgeBot[]>(
    () =>
      bots.map((bot) => {
        const u = unPnlMap.get(bot._id);
        // The hedge wrapper's `profit.totalUsd` is not aggregated by the
        // backend — only each leg holds its own realised profit. Sum
        // them here so card / table consumers don't have to repeat the
        // arithmetic and don't render 0 when only one leg has closed
        // deals.
        const totalProfitUsd = (bot.bots ?? []).reduce(
          (acc, leg) => acc + dcaBotProfitUsdForReporting(leg),
          0
        );
        // Deal-derived unrealized per leg + combined.
        const longLeg = (bot.bots ?? []).find(
          (l) => l.settings?.strategy === StrategyEnum.long
        );
        const shortLeg = (bot.bots ?? []).find(
          (l) => l.settings?.strategy === StrategyEnum.short
        );
        const longUn = hedgeLegUnrealized(
          longLeg,
          legUnrealized.byLeg,
          legUnrealized.unvalued
        );
        const shortUn = hedgeLegUnrealized(
          shortLeg,
          legUnrealized.byLeg,
          legUnrealized.unvalued
        );
        const combinedUn = sumKnown([longUn, shortUn]);
        const longPending = !!longLeg && legUnrealized.pending.has(longLeg._id);
        const shortPending =
          !!shortLeg && legUnrealized.pending.has(shortLeg._id);
        // undefined = no value, or no known cost to divide by.
        const percOf = (value: number | undefined, cost: number | undefined) =>
          value === undefined || cost === undefined
            ? undefined
            : cost
              ? (value / cost) * 100
              : 0;
        return {
          ...bot,
          __unPnl: combinedUn,
          __unPnlPerc:
            percOf(combinedUn, u?.currentValue),
          __totalProfitUsd: totalProfitUsd,
          __currentCost: u?.currentValue,
          __positionValue: u?.positionValue,
          __maxCost: u?.maxValue,
          __avgDaily: u?.avgDaily,
          __avgDailyPerc: u?.avgDailyPerc,
          __annualizedReturn: u?.annualizedReturn,
          ...(u?.legUsage ? { __legUsage: u.legUsage } : {}),
          ...(u?.legCost ? { __legCost: u.legCost } : {}),
          ...(u?.legMaxCost ? { __legMaxCost: u.legMaxCost } : {}),
          __legUnPnl: { long: longUn, short: shortUn },
          __unPnlPending: longPending || shortPending,
          __legUnPnlPending: { long: longPending, short: shortPending },
          __legUnPnlPerc: {
            long: percOf(longUn, u?.legCost?.long),
            short: percOf(shortUn, u?.legCost?.short),
          },
        };
      }),
    [bots, unPnlMap, legUnrealized]
  );

  const currentUser = useAuthStore((s) => s.user);
  const { shareId } = useShareContext();

  // Shared drawer-bot resolution: list lookup + by-id fallback (archived/share
  // bots) + sticky-through-refetch. Resolves the raw hedge wrapper; the drawer
  // context (legs/longBot/shortBot) is derived from it below.
  const drawerBot = useDrawerBot({
    selectedBotId,
    listBots: bots,
    type: BotTypesEnum.hedgeDca,
    shareId,
    listLoading: isLoading,
    getId: (b) => b._id,
    transformRaw: (raw) => raw as unknown as (typeof bots)[number],
  });
  const selectedHedgeBot = drawerBot.bot ?? null;

  // Both legs transformed via the same formula the trading-bots page uses.
  // The drawer renders them together (combined view, no leg switcher).
  const { longBot, shortBot } = useMemo(() => {
    const build = (strategy: StrategyEnum): DrawerBot | null => {
      const leg = selectedHedgeBot?.bots?.find(
        (b) => b.settings?.strategy === strategy
      );
      if (!leg) return null;
      try {
        return transformDcaBotToBot(
          leg as DCABot,
          [],
          getLocalPrices(),
          false,
          exchanges
        );
      } catch {
        return null;
      }
    };
    return {
      longBot: build(StrategyEnum.long),
      shortBot: build(StrategyEnum.short),
    };
    // unPnlMap: a new price snapshot re-prices the legs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHedgeBot, exchanges, unPnlMap]);

  const drawerPrimaryBot = longBot ?? shortBot;

  const hedgeDrawerContext = useMemo<HedgeDrawerContext | null>(() => {
    if (!selectedHedgeBot || !drawerPrimaryBot) return null;
    // Live unPnl for list bots; snapshot fallback for share-mode bots not in
    // the list (and thus absent from the price-subscribed map).
    const unPnl =
      unPnlMap.get(selectedHedgeBot._id) ??
      computeHedgeUnPnl(selectedHedgeBot, getLocalPrices(), [], false, exchanges);
    const totalProfitUsd = (selectedHedgeBot.bots ?? []).reduce(
      (acc, leg) => acc + dcaBotProfitUsdForReporting(leg),
      0
    );
    return {
      longBot,
      shortBot,
      unPnl,
      totalProfitUsd,
      isCombo: false,
      wrapperId: selectedHedgeBot._id,
      status: selectedHedgeBot.status,
      sharedSettings: selectedHedgeBot.sharedSettings,
      wrapper: selectedHedgeBot,
    };
  }, [selectedHedgeBot, drawerPrimaryBot, longBot, shortBot, unPnlMap, exchanges]);

  // Bulk toolbar (row selection): the same registry-driven bulk actions as
  // the other bot lists, acting on the hedge wrappers.
  const toBulkRef = useCallback(
    (row: EnrichedHedgeBot) => toBotRef(row, 'hedgeDca'),
    []
  );
  const bulk = useBulkBotRunner(toBulkRef);

  const handleSelectBot = useCallback(
    (botId: string) => navigate(`/hedge/bot/view/${botId}`),
    [navigate]
  );
  const handleCloseDrawer = useCallback(
    () => navigate('/hedge/bot'),
    [navigate]
  );

  // ----- Deals tab -----
  // `?view=deals` drives the page-level Bots/Deals toggle so reloads and deep
  // links land on the right view — same contract the regular `/bot` page uses.
  const [searchParams, setSearchParams] = useSearchParams();
  const pageTab: 'bots' | 'deals' =
    searchParams.get('view') === 'deals' ? 'deals' : 'bots';
  const setPageTab = useCallback(
    (tab: 'bots' | 'deals') => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (tab === 'deals') next.set('view', 'deals');
          else next.delete('view');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Drive the deal fetch by the widget's open/closed toggle (backend defaults
  // to open-only, so the Closed view is empty without this). Fetch only while
  // the Deals tab is active — the dedicated `hedgeDcaDealList` query keeps its
  // own react-query cache and never touches the shared DCA deal store, so it
  // can't be clobbered by the list page's `useDcaDeals` reconcile (which is
  // what made these deals appear then vanish).
  const [dealsStatus, setDealsStatus] = useState<'open' | 'closed'>('open');
  const { deals: hedgeDealsForTab } = useHedgeDcaDeals({
    status:
      dealsStatus === 'closed'
        ? DCADealStatusEnum.closed
        : DCADealStatusEnum.open,
    enabled: pageTab === 'deals',
  });

  const hedgeDealsAsOpenTrades = useMemo(
    // Leg deals keep the plain 'DCA' type for display; `hedge` makes the deal
    // actions treat them as hedge deals.
    () =>
      hedgeDealsForTab.map((deal) => ({
        ...dcaDealToOpenTrade(deal),
        hedge: true,
      })),
    [hedgeDealsForTab]
  );

  // Date columns bucket and render their day in the ACCOUNT's zone, the same
  // boundary the `filterType: 'date'` filter matches on — not the browser's.
  const accountTimeZone = useAccountTimeZone();
  const columns = useMemo<ColumnDef<EnrichedHedgeBot>[]>(
    () => [
      {
        id: 'pair',
        header: 'Pair',
        meta: {
          filterType: 'array' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.pair,
        },
        accessorFn: (row) => formatPair(row),
        cell: ({ getValue }) => (
          <span className="font-medium">{getValue() as string}</span>
        ),
      },
      {
        id: 'name',
        header: 'Name',
        meta: {
          filterType: 'textSelect',
          getOptionValue: (row: unknown) =>
            hedgeBotName(row as EnrichedHedgeBot),
          description: BOT_METRIC_DESCRIPTIONS.hedge.name,
        },
        accessorFn: hedgeBotName,
        cell: ({ getValue }) => (
          <span className="truncate" title={getValue() as string}>
            {getValue() as string}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: {
          filterType: 'array' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.status,
        },
        accessorFn: (row) => row.status,
        cell: ({ getValue, row }) => (
          <StatusChip
            status={getValue() as string}
            size="sm"
            botId={row.original._id}
          />
        ),
      },
      {
        id: 'longExchange',
        header: 'Long exchange',
        meta: {
          filterType: 'array' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.longExchange,
        },
        accessorFn: (row) => {
          const leg = row.bots?.find(
            (b) => b.settings?.strategy === StrategyEnum.long
          );
          return leg?.exchange ?? '';
        },
        cell: ({ row }) => {
          const leg = row.original.bots?.find(
            (b) => b.settings?.strategy === StrategyEnum.long
          );
          if (!leg?.exchangeUUID) return '—';
          return (
            <ExchangeChip
              exchangeId={leg.exchangeUUID}
              {...(leg.exchange ? { provider: leg.exchange } : {})}
              size="xs"
              chipStyle="ghost"
            />
          );
        },
      },
      {
        id: 'shortExchange',
        header: 'Short exchange',
        meta: {
          filterType: 'array' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.shortExchange,
        },
        accessorFn: (row) => {
          const leg = row.bots?.find(
            (b) => b.settings?.strategy === StrategyEnum.short
          );
          return leg?.exchange ?? '';
        },
        cell: ({ row }) => {
          const leg = row.original.bots?.find(
            (b) => b.settings?.strategy === StrategyEnum.short
          );
          if (!leg?.exchangeUUID) return '—';
          return (
            <ExchangeChip
              exchangeId={leg.exchangeUUID}
              {...(leg.exchange ? { provider: leg.exchange } : {})}
              size="xs"
              chipStyle="ghost"
            />
          );
        },
      },
      {
        id: 'deals',
        header: 'Deals',
        // accessor returns the combined active count so column sorting
        // ranks the busiest bots highest.
        accessorFn: (row) => {
          const legs = row.bots ?? [];
          return legs.reduce((acc, l) => acc + (l.dealsInBot?.active ?? 0), 0);
        },
        cell: ({ row }) => {
          const legs = row.original.bots ?? [];
          const active = legs.reduce(
            (acc, l) => acc + (l.dealsInBot?.active ?? 0),
            0
          );
          const all = legs.reduce(
            (acc, l) => acc + (l.dealsInBot?.all ?? 0),
            0
          );
          return (
            <span className="text-sm">
              <span className="font-medium">{active}</span>
              <span className="text-muted-foreground"> / {all}</span>
            </span>
          );
        },
        meta: {
          filterType: 'number' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.deals,
        },
      },
      {
        id: 'currentCost',
        header: 'Cost',
        accessorFn: (row) => row.__currentCost,
        sortUndefined: 'last',
        cell: ({ getValue }) => {
          const cost = getValue() as number | undefined;
          return (
            <span className="text-sm">
              {privacyMode ? (
                '***'
              ) : cost === undefined ? (
                <NoLiveValue waiting />
              ) : (
                formatUsd(cost)
              )}
            </span>
          );
        },
        meta: {
          totalsMayLackValues: true,
          description: BOT_METRIC_DESCRIPTIONS.hedge.currentCost,
          filterType: 'number' as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span className="text-sm font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'positionValue',
        header: 'Current value',
        accessorFn: (row) => row.__positionValue,
        sortUndefined: 'last',
        cell: ({ row }) => {
          const value = row.original.__positionValue;
          if (value === undefined) {
            return <span className="text-sm text-muted-foreground">-</span>;
          }
          return (
            <PendingLiveValue pending={row.original.__unPnlPending}>
              <span className="text-sm">
                {privacyMode ? '***' : formatUsd(value)}
              </span>
            </PendingLiveValue>
          );
        },
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.currentValue,
          filterType: 'number' as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span className="text-sm font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'maxCost',
        header: 'Max cost',
        accessorFn: (row) => row.__maxCost ?? 0,
        cell: ({ getValue }) => (
          <span className="text-sm text-muted-foreground">
            {privacyMode ? '***' : formatUsd(getValue() as number)}
          </span>
        ),
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.maxCost,
          filterType: 'number' as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span className="text-sm font-bold text-muted-foreground">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'usage',
        header: 'USAGE',
        // Combined bot usage = filled value / max value, matching the v1
        // hedge table (currentValue / maxValue * 100). Rendered as the same
        // gauge the DCA/Combo list columns use for parity across bot types.
        accessorFn: (row) => {
          const current = row.__currentCost ?? 0;
          const max = row.__maxCost ?? 0;
          return max > 0 ? (current / max) * 100 : 0;
        },
        meta: {
          filterType: 'number' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.usage,
        },
        cell: ({ row }) => {
          const current = row.original.__currentCost ?? 0;
          const max = row.original.__maxCost ?? 0;
          const usage = max > 0 ? (current / max) * 100 : 0;
          return (
            <div className="flex items-center justify-center">
              <DualArcProgressGauge
                size={40}
                outerPercentage={usage}
                innerPercentage={0}
                outerProgressColor="#10b981"
                showInnerGauge={false}
                displayMode="outer"
                centerText={`${usage.toFixed(0)}%`}
                label=""
                animate={false}
              />
            </div>
          );
        },
      },
      {
        id: 'profitTotalUsd',
        header: 'Realized PnL',
        accessorFn: (row) => row.__totalProfitUsd ?? row.profit?.totalUsd ?? 0,
        cell: ({ getValue }) => (
          <ProfitAndPerc
            value={getValue() as number}
            percentage={0}
            privacyMode={privacyMode}
            hidePercentage
            size="sm"
          />
        ),
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.realizedPnl,
          filterType: 'number', reportingUsd: true as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span
            className={
              privacyMode
                ? 'text-sm text-muted-foreground font-bold'
                : value >= 0
                  ? 'text-sm text-success font-bold'
                  : 'text-sm text-destructive font-bold'
            }
          >
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'unPnl',
        header: 'Unrealized PnL',
        // Use the deal-derived unrealized enriched onto the row (the
        // unPnlMap/client value reads 0 for price-feed-less exchanges).
        accessorFn: (row) => row.__unPnl,
        sortUndefined: 'last',
        cell: ({ row }) => (
          <ProfitAndPerc
            value={row.original.__unPnl}
            percentage={row.original.__unPnlPerc}
            privacyMode={privacyMode}
            size="sm"
            pending={row.original.__unPnlPending}
          />
        ),
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.unrealizedPnl,
          totalsMayLackValues: true,
          filterType: 'number' as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span
            className={
              privacyMode
                ? 'text-sm text-muted-foreground font-bold'
                : value >= 0
                  ? 'text-sm text-success font-bold'
                  : 'text-sm text-destructive font-bold'
            }
          >
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'netPnl',
        header: 'Net PnL',
        // Realized (the hedge wrapper's own profit) plus the long+short
        // unrealized the parent enriched onto the row — the same two figures
        // the columns beside this one show.
        accessorFn: (row) =>
          row.__unPnl === undefined
            ? undefined
            : (row.__totalProfitUsd ?? row.profit?.totalUsd ?? 0) +
              row.__unPnl,
        sortUndefined: 'last',
        cell: ({ row }) => {
          const unrealized = row.original.__unPnl;
          const net =
            unrealized === undefined
              ? undefined
              : (row.original.__totalProfitUsd ??
                  row.original.profit?.totalUsd ??
                  0) + unrealized;
          const cost = row.original.__currentCost;
          return (
            <ProfitAndPerc
              value={net}
              percentage={
                net === undefined || cost === undefined
                  ? undefined
                  : cost > 0
                    ? (net / cost) * 100
                    : 0
              }
              privacyMode={privacyMode}
              size="sm"
              pending={row.original.__unPnlPending}
            />
          );
        },
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.netPnl,
          totalsMayLackValues: true,
          filterType: 'number', reportingUsd: true as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        footerValue: (value: number) => (
          <span
            className={
              privacyMode
                ? 'text-sm text-muted-foreground font-bold'
                : value >= 0
                  ? 'text-sm text-success font-bold'
                  : 'text-sm text-destructive font-bold'
            }
          >
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'avgDaily',
        header: 'Avg daily',
        accessorFn: (row) => row.__avgDaily ?? 0,
        cell: ({ row }) => (
          <ProfitAndPerc
            value={row.original.__avgDaily ?? 0}
            percentage={row.original.__avgDailyPerc ?? 0}
            privacyMode={privacyMode}
            size="sm"
          />
        ),
        // Summing per-bot daily averages is meaningless; default to the
        // average across bots (min/max also available in the dropdown).
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.hedge.avgDaily,
          filterType: 'number' as const,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
        },
        aggregationFn: 'mean',
        footerValue: (value: number) => (
          <span
            className={
              privacyMode
                ? 'text-sm text-muted-foreground font-bold'
                : value >= 0
                  ? 'text-sm text-success font-bold'
                  : 'text-sm text-destructive font-bold'
            }
          >
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        id: 'annualized',
        header: 'Annualized',
        accessorFn: (row) => row.__annualizedReturn ?? 0,
        cell: ({ getValue }) => (
          <ProfitLossPercChip value={getValue() as number} size="sm" />
        ),
        meta: {
          filterType: 'number' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.annualizedReturn,
        },
      },
      {
        id: 'created',
        header: 'Created',
        meta: {
          filterType: 'date' as const,
          description: BOT_METRIC_DESCRIPTIONS.hedge.created,
        },
        accessorFn: (row) => row.created,
        cell: ({ getValue }) => {
          const v = getValue();
          if (!v) return '—';
          const d = new Date(v as string | number);
          return Number.isNaN(d.getTime())
            ? '—'
            : d.toLocaleDateString(undefined, { timeZone: accountTimeZone });
        },
      },
      {
        id: 'botId',
        accessorFn: (row) => row._id,
        header: 'BOT ID',
        meta: { description: BOT_METRIC_DESCRIPTIONS.hedge.botId },
        enableSorting: false,
        cell: ({ row }) => {
          const value = row.original._id;
          if (!value) return <span className="text-muted-foreground">—</span>;
          return <span className="text-xs font-mono">{value}</span>;
        },
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <HedgeBotActionsCell
            bot={row.original}
            botType={BotTypesEnum.hedgeDca}
          />
        ),
      },
    ],
    // Column defs read each row's already-enriched bot, not unPnlMap directly
    // (the unrealized values are baked into `enrichedBots`). The only reactive
    // dep is privacyMode, which the profit/PnL cells honor by masking values,
    // plus the account zone the Created cell renders its day in.
    [privacyMode, accountTimeZone, formatUsd]
  );
  // Server mode only honours sorts/filters with a server field.
  const serverColumns = useMemo(
    () => withServerFields(columns, HEDGE_BOT_SERVER_FIELDS),
    [columns]
  );

  if (!isPremium) {
    return (
      <MainLayout pageTitle="Hedge DCA Bots" activePage="/hedge/bot">
        <PremiumUpgrade
          feature="Hedge DCA bots"
          description="Hedge bots run paired long/short strategies and require a premium license."
        />
      </MainLayout>
    );
  }

  // Share-mode: render ONLY the shared bot's drawer. MainLayout flips
  // to SharedPageLayout so the chrome is already minimal.
  if (shareId) {
    const sharedOwnerId =
      (selectedHedgeBot as unknown as { userId?: string })?.userId;
    return (
      <MainLayout pageTitle="Shared hedge bot" activePage="/hedge/bot">
        {drawerPrimaryBot && selectedHedgeBot && hedgeDrawerContext ? (
          <BotDetailsDrawer
            type={BotTypesEnum.hedgeDca}
            bot={drawerPrimaryBot}
            parentBotId={selectedHedgeBot._id}
            hedge={hedgeDrawerContext}
            open
            privacyMode={privacyMode}
            onClose={handleCloseDrawer}
            viewOnly
            ownerUserId={sharedOwnerId}
            fullWidth
          >
            <div />
          </BotDetailsDrawer>
        ) : (
          <div className="flex h-[60vh] items-center justify-center text-muted-foreground">
            {drawerBot.isLoading
              ? 'Loading shared bot…'
              : 'Shared bot is not available.'}
          </div>
        )}
      </MainLayout>
    );
  }

  return (
    <MainLayout pageTitle="Hedge DCA Bots" activePage="/hedge/bot">
      <div className="flex h-full min-h-0 flex-col">
        <WidgetContainer
          layout="flex"
          verticalGap
          className="h-full min-h-0 flex-1"
        >
          <motion.div
            {...HEDGE_BOTS_WIDGET_MOTION}
            className="md:flex md:min-h-0 md:flex-1 md:flex-col"
          >
            <Widget
              className="p-sm text-card-foreground flex-1 min-h-[500px]"
              noPadding
              overflow="auto"
            >
              <Tabs
                value={pageTab}
                onValueChange={(v) => setPageTab(v as 'bots' | 'deals')}
                className="md:flex md:min-h-0 md:flex-1 md:flex-col"
              >
              <div className="flex h-full min-h-[500px] flex-col md:h-auto md:flex-1">
                <motion.div
                  className="shrink-0"
                  {...HEDGE_BOTS_HEADER_MOTION}
                >
                  {/* Small screens: title + New stacked, stats row below */}
                  <div className="flex items-center justify-between gap-xs sm:hidden">
                    <h2 className="text-xl font-semibold">Hedge DCA Bots</h2>
                    {botListPaging.partial && (
                      <PartialCount
                        shown={botListPaging.partial.shown}
                        total={botListPaging.partial.total}
                        noun="bots"
                        tooltip={BOT_LIST_PARTIAL_TOOLTIP(
                          botListPaging.partial.shown,
                          botListPaging.partial.total
                        )}
                      />
                    )}
                    <div className="flex items-center gap-xs">
                      <TabsList className="w-auto!" fullWidth={false}>
                        <TabsTrigger value="bots">Bots</TabsTrigger>
                        <TabsTrigger value="deals">Deals</TabsTrigger>
                      </TabsList>
                      {readOnly ? (
                        <span title="Creating bots is not available in demo mode">
                          <MotionButton variant="default" disabled={true}>
                            <Plus className="h-4 w-4" />
                            New
                          </MotionButton>
                        </span>
                      ) : (
                        <MotionButton
                          variant="default"
                          onClick={() => navigate('/hedge/bot/new')}
                        >
                          <Plus className="h-4 w-4" />
                          New
                        </MotionButton>
                      )}
                    </div>
                  </div>
                  <div className="w-full sm:hidden mt-2">
                    <BotListStatsBoxes
                      stats={botListStats}
                      privacyMode={privacyMode}
                      isLoading={isLoading}
                      className="w-full"
                    />
                  </div>

                  {/* Large screens: title, stats and button on a single row */}
                  <div className="hidden sm:grid sm:grid-cols-[auto_1fr_auto] sm:items-center w-full">
                    <h2 className="text-xl font-semibold">Hedge DCA Bots</h2>
                    {botListPaging.partial && (
                      <PartialCount
                        shown={botListPaging.partial.shown}
                        total={botListPaging.partial.total}
                        noun="bots"
                        tooltip={BOT_LIST_PARTIAL_TOOLTIP(
                          botListPaging.partial.shown,
                          botListPaging.partial.total
                        )}
                      />
                    )}
                    <div className="min-w-0 flex justify-end px-md">
                      <BotListStatsBoxes
                        stats={botListStats}
                        privacyMode={privacyMode}
                        isLoading={isLoading}
                      />
                    </div>
                    <div className="flex items-center gap-xs justify-end">
                      <TabsList className="w-auto!" fullWidth={false}>
                        <TabsTrigger value="bots">Bots</TabsTrigger>
                        <TabsTrigger value="deals">Deals</TabsTrigger>
                      </TabsList>
                      {readOnly ? (
                        <span title="Creating bots is not available in demo mode">
                          <MotionButton variant="default" disabled={true}>
                            <Plus className="h-4 w-4" />
                            New
                          </MotionButton>
                        </span>
                      ) : (
                        <MotionButton
                          variant="default"
                          onClick={() => navigate('/hedge/bot/new')}
                        >
                          <Plus className="h-4 w-4" />
                          New
                        </MotionButton>
                      )}
                    </div>
                  </div>
                </motion.div>

                <TabsContent
                  value="bots"
                  className="flex-1 min-h-[400px] overflow-hidden mt-0"
                >
                <motion.div
                  className="flex-1 min-h-[400px] overflow-hidden md:h-full"
                  {...HEDGE_BOTS_TABLE_MOTION}
                >
                    <DataTable
                      tableId="hedge-dca-bots"
                      columns={serverColumns}
                      serverSide={botListPaging.serverSide}
                      data={enrichedBots}
                      getRowId={(row) => row._id}
                      bulkActions={bulk.bulkActions}
                      enableGlobalFilter
                      enableColumnFilters
                      enableQuickFilterBar
                      quickFilterBarStorageKey="hedge-dca-bots-filters"
                      enableColumnVisibility
                      defaultColumnVisibility={{ botId: false, positionValue: false }}
                      enableSorting
                      enableCardView
                      defaultView="cards"
                      cardComponent={HedgeDcaBotCardWrapper}
                      cardViewBreakpoints={HEDGE_CARD_VIEW_BREAKPOINTS}
                      cardViewGap={16}
                      showPagination
                      defaultPinnedColumns={{ left: [], right: ['actions'] }}
                      className="h-full min-h-[400px]"
                      customToolbarActions={
                        <Button
                          variant={showArchived ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setShowArchived((prev) => !prev)}
                          className="h-9 gap-2 px-3"
                          title={
                            showArchived
                              ? 'Show Active Bots'
                              : 'Show Archived Bots'
                          }
                        >
                          <Archive className="h-4 w-4" />
                          <span>Archived</span>
                        </Button>
                      }
                      customToolbarActionsCompact={
                        <Button
                          variant={showArchived ? 'default' : 'ghost'}
                          size="icon"
                          onClick={() => setShowArchived((prev) => !prev)}
                          className="h-9 w-9"
                          title={
                            showArchived
                              ? 'Show Active Bots'
                              : 'Show Archived Bots'
                          }
                          aria-label={
                            showArchived
                              ? 'Show active bots'
                              : 'Show archived bots'
                          }
                        >
                          <Archive className="h-4 w-4" />
                        </Button>
                      }
                      emptyMessage={
                        isLoading
                          ? 'Loading hedge bots…'
                          : 'No hedge DCA bots match your filters.'
                      }
                      emptyContent={
                        isLoading ? undefined : (
                          <EmptyState
                            size="page"
                            icon={
                              showArchived ? (
                                <Archive className="w-6 h-6" />
                              ) : (
                                <Bot className="w-6 h-6" />
                              )
                            }
                            title={
                              showArchived
                                ? 'No archived hedge DCA bots'
                                : 'No hedge DCA bots yet'
                            }
                            description={
                              showArchived
                                ? 'Bots you archive move here. Un-archive one to bring it back to your active list.'
                                : 'Hedge DCA bots pair a long and short DCA position to profit from volatility while staying market-neutral. Create one to get started.'
                            }
                            action={
                              showArchived
                                ? {
                                    label: 'Back to active bots',
                                    onClick: () =>
                                      setShowArchived((prev) => !prev),
                                  }
                                : {
                                    label: 'Create hedge DCA bot',
                                    onClick: () => navigate('/hedge/bot/new'),
                                    icon: <Plus className="w-5 h-5" />,
                                  }
                            }
                            secondaryAction={
                              showArchived
                                ? undefined
                                : {
                                    label: 'View archived bots',
                                    onClick: () =>
                                      setShowArchived((prev) => !prev),
                                  }
                            }
                          />
                        )
                      }
                      onRowClick={(row) => handleSelectBot(row._id)}
                    />
                    {bulk.dialogs}
                </motion.div>
                </TabsContent>

                <TabsContent
                  value="deals"
                  className="flex-1 min-h-[400px] overflow-hidden mt-0"
                >
                  <OpenOrdersWidget
                    pinHeaderOnPageScroll
                    widgetId="hedge-dca-bot-deals"
                    data={{ trades: hedgeDealsAsOpenTrades }}
                    rawDeals={hedgeDealsForTab}
                    enableStatusToggle={true}
                    onStatusFilterChange={setDealsStatus}
                    privacyMode={privacyMode}
                  />
                </TabsContent>
              </div>
              </Tabs>
            </Widget>
          </motion.div>

          {drawerPrimaryBot && selectedHedgeBot && hedgeDrawerContext && (() => {
            const sharedOwnerId =
              (selectedHedgeBot as unknown as { userId?: string })?.userId;
            const viewOnly =
              !!shareId ||
              (!!currentUser && !!sharedOwnerId && sharedOwnerId !== currentUser.id);
            return (
              <BotDetailsDrawer
                type={BotTypesEnum.hedgeDca}
                bot={drawerPrimaryBot}
                parentBotId={selectedHedgeBot._id}
                hedge={hedgeDrawerContext}
                open
                privacyMode={privacyMode}
                onClose={handleCloseDrawer}
                viewOnly={viewOnly}
                ownerUserId={sharedOwnerId}
              >
                <div />
              </BotDetailsDrawer>
            );
          })()}
        </WidgetContainer>
      </div>
    </MainLayout>
  );
};

export default HedgeDcaBots;
