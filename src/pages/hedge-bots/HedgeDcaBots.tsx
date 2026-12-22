/**
 * Hedge DCA bot — list page. Also the Signal Bot list page (spec 347): a
 * Signal Bot is a hedge DCA container of kind `signal`, so `/signal` renders
 * this same page with `variant="signal"` — same header, stats, Bots/Deals
 * toggle, table/cards, filters, bulk actions and drawer — with the Signal
 * columns (one exchange, last signal, unread problems, a side that is down)
 * in the standard slots.
 *
 * Wraps the data in the same `WidgetContainer` / `Widget` shell that the
 * regular `/bot` (Trading Bots) page uses, so the page chrome looks
 * consistent. The DataTable's built-in card↔table toggle handles the
 * view switching; cards are rendered with `HedgeBotCard`, which mirrors
 * the regular `BotCard`'s visual language. Backed by `useHedgeDcaBots`
 * which is store-driven and updates live via `socketIntegration`.
 *
 * Routes: `/hedge/bot`, `/signal` (variant `signal`).
 */
import { PendingLiveValue } from '@/components/ui/pending-live-value';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { dcaBotProfitUsdForReporting } from '@/utils/bots/reportingProfit';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { Slot } from '@/lib/extensions';
import { BOT_METRIC_DESCRIPTIONS } from '@/lib/botMetricDescriptions';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import CoinPair from '@/components/widgets/shared/CoinPair';
import { useSignalBots } from '@/hooks/useSignalBots';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import {
  SignalLastSignal,
  SignalUnreadBadge,
} from '@/features/bots/bot-types/signal/SignalLastSignal';
import { SignalLegProblemChip } from '@/features/bots/bot-types/signal/SignalStatusBadge';
import { SIGNAL_TOOLTIPS } from '@/features/bots/bot-types/signal/signalTooltips';
import type { SignalListBot } from '@/types/signalBot';

/** Totals-row footer for a P&L percentage column: green/red, hidden in privacy mode. */
const renderPnlPercFooter = (value: number, privacyMode: boolean) => (
  <span
    className={
      privacyMode
        ? 'text-sm text-muted-foreground font-bold'
        : value >= 0
          ? 'text-sm text-success font-bold'
          : 'text-sm text-destructive font-bold'
    }
  >
    {privacyMode ? '***' : `${value.toFixed(2)}%`}
  </span>
);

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

/** Which list this page renders: hedge DCA bots, or Signal Bots (spec 347). */
export type HedgeDcaListVariant = 'hedge' | 'signal';

const LIST_VARIANTS = {
  hedge: {
    title: 'Hedge DCA Bots',
    basePath: '/hedge/bot',
    tableId: 'hedge-dca-bots',
    dealsWidgetId: 'hedge-dca-bot-deals',
    loading: 'Loading hedge bots…',
    noMatch: 'No hedge DCA bots match your filters.',
    emptyTitle: 'No hedge DCA bots yet',
    emptyArchivedTitle: 'No archived hedge DCA bots',
    emptyDescription:
      'Hedge DCA bots pair a long and short DCA position to profit from volatility while staying market-neutral. Create one to get started.',
    createLabel: 'Create hedge DCA bot',
    sharedTitle: 'Shared hedge bot',
  },
  signal: {
    title: 'Signal Bots',
    basePath: '/signal',
    tableId: 'signal-bots',
    dealsWidgetId: 'signal-bot-deals',
    loading: 'Loading Signal Bots…',
    noMatch: 'No Signal Bots match your filters.',
    emptyTitle: 'No Signal Bots yet',
    emptyArchivedTitle: 'No archived Signal Bots',
    emptyDescription: undefined,
    createLabel: 'New Signal Bot',
    sharedTitle: 'Shared Signal Bot',
  },
} as const;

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
type EnrichedHedgeBot = HedgeBot &
  Partial<Omit<SignalListBot, keyof HedgeBot>> & {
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

// Same card, Signal Bot variant (stable module-level identity, see above).
const SignalBotCardWrapper = ({
  item,
  index,
}: {
  item: EnrichedHedgeBot;
  index: number;
}) => {
  const privacyMode = useUIStore((s) => s.privacyMode);
  return (
    <HedgeBotCard
      item={item}
      index={index}
      botType={BotTypesEnum.hedgeDca}
      signal={item as SignalListBot}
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

const signalLegExchange = (row: HedgeBot) => {
  const leg =
    row.bots?.find((b) => b.settings?.strategy === StrategyEnum.long) ??
    row.bots?.[0];
  return leg;
};

const HedgeDcaBots = () => <HedgeDcaBotsList variant="hedge" />;

export const HedgeDcaBotsList = ({
  variant = 'hedge',
}: {
  variant?: HedgeDcaListVariant;
}) => {
  const isSignal = variant === 'signal';
  const copy = LIST_VARIANTS[variant];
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
  // (Signal Bots are not answered by the hedge DCA lookup the guard probes.)
  useBotModeGuard(selectedBotId ?? undefined, BotTypesEnum.hedgeDca, {
    enabled: !!selectedBotId && !isSignal,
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
  const hedgeList = useHedgeDcaBots(
    hedgeBotsFilter as Parameters<typeof useHedgeDcaBots>[0],
    !isSignal
  );
  const signalList = useSignalBots({
    archived: showArchived,
    enabled: isSignal,
  });
  const {
    bots: canonicalBots,
    isLoading,
    total: canonicalTotal,
    data: canonicalResponse,
  } = isSignal
    ? {
        bots: signalList.bots as HedgeBot[],
        isLoading: signalList.isLoading,
        total: signalList.total,
        data: signalList.data,
      }
    : hedgeList;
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
      // The Signal Bot list is never capped (no server paging fallback).
      isPartial: !isSignal && isPartialList(canonicalLoaded, canonicalTotal),
      loadedCount: canonicalLoaded,
    },
    statuses: showArchived ? ['archive'] : CANONICAL_DCA_STATUSES,
    fields: HEDGE_BOT_SERVER_FIELDS,
    tableId: copy.tableId,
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
  const legUnrealized = useHedgeLegUnrealized(false, true, isSignal);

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

  // A Signal Bot is stored as a hedge DCA container, so a link built from its
  // hedge type (a bot notification, an old bookmark) lands here: send it to
  // the Signal Bot page.
  const signalLookup = useSignalBots({
    enabled: !isSignal && !!selectedBotId && drawerBot.notFound,
  });
  const isSignalBotId =
    !isSignal &&
    !!selectedBotId &&
    signalLookup.bots.some((b) => b._id === selectedBotId);
  useEffect(() => {
    if (isSignalBotId && selectedBotId) {
      navigate(`/signal/view/${selectedBotId}`, { replace: true });
    }
  }, [isSignalBotId, selectedBotId, navigate]);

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
    (botId: string) => navigate(`${copy.basePath}/view/${botId}`),
    [navigate, copy.basePath]
  );
  const handleCloseDrawer = useCallback(
    () => navigate(copy.basePath),
    [navigate, copy.basePath]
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
    ...(isSignal ? { signal: true } : {}),
  });

  const hedgeDealsAsOpenTrades = useMemo(
    // Leg deals keep the plain 'DCA' type for display; `hedge` makes the deal
    // actions treat them as hedge deals.
    () =>
      hedgeDealsForTab.map((deal) => ({
        ...dcaDealToOpenTrade(deal),
        hedge: true,
      })),
    // (A Signal Bot deal maps to type 'Signal' in dcaDealToOpenTrade.)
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
        cell: ({ row }) => {
          const value = row.original.symbol?.[0]?.value;
          if (!value) return <span className="text-muted-foreground">—</span>;
          const symbols = (row.original.symbol ?? [])
            .map((s) => s.value?.symbol)
            .filter((s): s is string => !!s);
          return (
            <CoinPair
              baseAsset={value.baseAsset}
              quoteAsset={value.quoteAsset}
              symbols={symbols}
              maxDisplay={3}
              iconSize="sm"
              showText
              layout="horizontal"
            />
          );
        },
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
        cell: ({ getValue, row }) => (
          <span className="flex min-w-0 items-center gap-xs">
            <span className="truncate" title={getValue() as string}>
              {getValue() as string}
            </span>
            {isSignal ? (
              <SignalUnreadBadge count={row.original.unreadProblems} />
            ) : null}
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
          <span className="flex items-center gap-xs">
            <StatusChip
              status={getValue() as string}
              size="sm"
              botId={row.original._id}
            />
            {isSignal ? <SignalLegProblemChip bot={row.original} /> : null}
          </span>
        ),
      },
      ...(isSignal
        ? ([
      {
        id: 'exchange',
        header: 'Exchange',
        meta: {
          filterType: 'array' as const,
          description: SIGNAL_TOOLTIPS.exchange,
        },
        accessorFn: (row) => signalLegExchange(row)?.exchange ?? '',
        cell: ({ row }) => {
          const leg = signalLegExchange(row.original);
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
        id: 'lastSignal',
        header: () => (
          <span className="inline-flex items-center gap-1">
            Last signal
            <Tooltip tooltip={SIGNAL_TOOLTIPS.lastSignal}>
              <InfoIcon />
            </Tooltip>
          </span>
        ),
        meta: {
          filterType: 'date' as const,
          description: SIGNAL_TOOLTIPS.lastSignal,
        },
        accessorFn: (row) => row.lastSignal?.at ?? undefined,
        sortUndefined: 'last',
        cell: ({ row }) => (
          <SignalLastSignal last={row.original.lastSignal} showSymbol />
        ),
      },
          ] as ColumnDef<EnrichedHedgeBot>[])
        : ([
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
          ] as ColumnDef<EnrichedHedgeBot>[])),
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
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          // Total deals across legs (the cell's "/ all" figure), as on the
          // DCA and Combo lists; the accessor is the active count for sorting.
          totalsValueFn: (row: EnrichedHedgeBot) =>
            (row.bots ?? []).reduce(
              (acc, l) => acc + (l.dealsInBot?.all ?? 0),
              0
            ),
        },
        footerValue: (value: number) => (
          <span className="text-sm font-bold">{Math.round(value)}</span>
        ),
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
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
        },
        footerValue: (value: number) => (
          <span className="text-sm font-bold">{`${value.toFixed(0)}%`}</span>
        ),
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
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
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
    [privacyMode, accountTimeZone, formatUsd, isSignal]
  );
  // Server mode only honours sorts/filters with a server field.
  const serverColumns = useMemo(
    () => withServerFields(columns, HEDGE_BOT_SERVER_FIELDS),
    [columns]
  );

  if (!isPremium && !isSignal) {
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
      <MainLayout pageTitle={copy.sharedTitle} activePage={copy.basePath}>
        {drawerPrimaryBot && selectedHedgeBot && hedgeDrawerContext ? (
          <BotDetailsDrawer
            type={BotTypesEnum.hedgeDca}
            bot={drawerPrimaryBot}
            parentBotId={selectedHedgeBot._id}
            hedge={hedgeDrawerContext}
            {...(isSignal
              ? { signal: selectedHedgeBot as unknown as SignalListBot }
              : {})}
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
    <MainLayout pageTitle={copy.title} activePage={copy.basePath}>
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
                    <h2 className="text-xl font-semibold">{copy.title}</h2>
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
                          onClick={() => navigate(`${copy.basePath}/new`)}
                        >
                          <Plus className="h-4 w-4" />
                          New
                        </MotionButton>
                      )}
                    </div>
                  </div>
                  <div className="flex w-full items-center gap-xs sm:hidden mt-2">
                    <BotListStatsBoxes
                      stats={botListStats}
                      privacyMode={privacyMode}
                      isLoading={isLoading}
                      className="min-w-0 flex-1"
                    />
                    <Slot name="bots.list.actions" />
                  </div>

                  {/* Large screens: title, stats and button on a single row */}
                  <div className="hidden sm:grid sm:grid-cols-[auto_1fr_auto] sm:items-center w-full">
                    <h2 className="text-xl font-semibold">{copy.title}</h2>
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
                      <Slot name="bots.list.actions" />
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
                          onClick={() => navigate(`${copy.basePath}/new`)}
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
                      tableId={copy.tableId}
                      columns={serverColumns}
                      serverSide={botListPaging.serverSide}
                      data={enrichedBots}
                      getRowId={(row) => row._id}
                      bulkActions={bulk.bulkActions}
                      enableGlobalFilter
                      enableColumnFilters
                      enableQuickFilterBar
                      quickFilterBarStorageKey={`${copy.tableId}-filters`}
                      enableColumnVisibility
                      defaultColumnVisibility={{ botId: false, positionValue: false }}
                      enableSorting
                      enableCardView
                      defaultView="cards"
                      cardComponent={
                        isSignal
                          ? SignalBotCardWrapper
                          : HedgeDcaBotCardWrapper
                      }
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
                        isLoading ? copy.loading : copy.noMatch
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
                                ? copy.emptyArchivedTitle
                                : copy.emptyTitle
                            }
                            description={
                              showArchived
                                ? 'Bots you archive move here. Un-archive one to bring it back to your active list.'
                                : copy.emptyDescription
                            }
                            action={
                              showArchived
                                ? {
                                    label: 'Back to active bots',
                                    onClick: () =>
                                      setShowArchived((prev) => !prev),
                                  }
                                : {
                                    label: copy.createLabel,
                                    onClick: () =>
                                      navigate(`${copy.basePath}/new`),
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
                    widgetId={copy.dealsWidgetId}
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
                {...(isSignal
                  ? { signal: selectedHedgeBot as unknown as SignalListBot }
                  : {})}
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
