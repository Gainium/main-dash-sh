import { isReadOnly } from '@/lib/demoMode';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { durationTextToDays } from '@/lib/utils/durationText';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { BOT_METRIC_DESCRIPTIONS } from '@/lib/botMetricDescriptions';
import { creditsInUse } from '@/lib/botList/creditsInUse';
import { isReady as isAnalyticsReady } from '@/lib/analytics';
import { useStarredBotsStore } from '@/stores/starredBotsStore';
import {
  BotTypesEnum,
  type Bot,
  type BotStatus,
  type ExchangeInUser,
} from '@/types';
import { type ColumnDef } from '@tanstack/react-table';
import { motion } from 'framer-motion';
import { Archive, ArrowLeftRight, Grid3x3, Layers, Plus, Repeat } from 'lucide-react';
import EmptyState from '../components/ui/empty-state';
import FeatureEmptyState from '../components/ui/feature-empty-state';
import { Slot } from '@/lib/extensions';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useParams } from 'react-router-dom';
/* import { toDrawerBot } from '../adapters/bots/drawer'; */
import { BotCard } from '../components/bots/BotCard';
import { GridTrailingChip } from '../components/bots/GridTrailingChip';
import { Skeleton } from '@/components/ui/skeleton';
import { BotDetailsDrawer } from '../components/bots/BotDetailsDrawer';
import MainLayout from '../components/layout/MainLayout';
import WidgetContainer from '../components/layout/WidgetContainer';
import BotsSkeleton from '../components/ui/BotsPageSkeleton';
import { Button } from '../components/ui/button';
import {
  ExchangeChip,
  ProfitAndPerc,
  ProfitLossPercChip,
  StatusChip,
} from '../components/ui/chip';
import { DataTable } from '../components/ui/data-table/data-table';

import { MotionButton } from '../components/ui/MotionWrapper';
import BotListStatsBoxes from '../components/ui/BotListStatsBoxes';
import Widget from '../components/ui/widget';
import CoinPair from '../components/widgets/shared/CoinPair';
import StaleIndicator from '../components/widgets/shared/StaleIndicator';
import { CARD_VIEW_COLUMNS } from '../config/responsive';
import { useBotModeGuard } from '../hooks/bots/base/useBotModeGuard';
import { useCacheKey } from '../hooks/useCacheKey';
import { useCacheStatus } from '../hooks/useCacheStatus';
import { useGridBots, useGridBotStats } from '../hooks/useGridBots';
import { logger } from '../lib/loggerInstance';
import { useGridBotStore } from '../stores/botWidgetsStoreFactory';
import { useUIStore } from '../stores/uiStore';
/* import type { BotStatus } from '../types'; */
/* import type { DrawerBot } from '../types/bots/drawer'; */
import { useExchangesFromContext } from '@/contexts/ExchangeDataContext';
import getLatestPrices, { getLocalPrices } from '@/helper/price';
import { gridPnlBasisLabel, transformGridBotToBot } from '../types/gridBot';
import { BotNameCell } from '@/components/bots/BotNameCell';
import { BotTableActions } from '@/components/bots/BotTableActions';
import { toBotRef } from '@/features/bots/actions/botRef';
import { useBulkBotRunner } from '@/hooks/useBulkBotRunner';
import { useShareContext } from '../hooks/useShareContext';
import { useDrawerBot } from '../hooks/useDrawerBot';
import { useBotListPaging } from '../hooks/useBotListPaging';
import { CANONICAL_GRID_STATUSES } from '../lib/botList/botListWindow';
import {
  BOT_LIST_PARTIAL_TOOLTIP,
  GRID_BOT_SERVER_FIELDS,
} from '../lib/botList/botListServerFields';
import { withServerFields } from '../components/ui/data-table/serverSide';
import { PartialCount } from '../components/ui/large-account';
import { useAuthStore } from '../stores/authStore';

/** Totals-row footer for a P&L percentage column: green/red, hidden in privacy mode. */
const renderPnlPercFooter = (value: number, privacyMode: boolean) => (
  <span
    className={
      privacyMode
        ? 'text-muted-foreground font-bold'
        : value >= 0
          ? 'text-success font-bold'
          : 'text-destructive font-bold'
    }
  >
    {privacyMode ? '***' : `${value.toFixed(2)}%`}
  </span>
);

const GRID_BOT_TYPE_ID = 'grid';

type ProfitabilityFilter = 'all' | 'profitable' | 'losing';
type GridActiveFilters = {
  status: string[];
  exchange: string[];
  profitability: ProfitabilityFilter;
};

const GridBots: React.FC = () => {
  const params = useParams<{ id?: string }>();
  const selectedBot = params.id ?? null;
  const privacyMode = useUIStore((state) => state.privacyMode);
  const { formatUsd, currency } = useReportingCurrency();

  // When opening a specific bot via /grid/view/:id, keep the bot's real
  // paper/live mode authoritative over the global toggle so a refresh doesn't
  // flip the drawer to the wrong mode (and the bot vanishes). Thread 4872.
  useBotModeGuard(selectedBot ?? undefined, BotTypesEnum.grid, {
    enabled: !!selectedBot,
  });

  // Check if in demo mode (read-only)
  const readOnly = isReadOnly();


  const [showArchived, setShowArchived] = useState(false);
  const [activeFilters] = useState<GridActiveFilters>({
    status: [],
    exchange: [],
    profitability: 'all',
  });
  const navigate = useNavigate();

  // Manage widget layout
  const { initializeDefaultWidgets } = useGridBotStore();

  useEffect(() => {
    initializeDefaultWidgets({ botTypeId: GRID_BOT_TYPE_ID, mode: 'create' });
  }, [initializeDefaultWidgets]);

  // Get real Grid bot data with filtering options
  // Only get active grid bots (not closed/error)
  /* const filterOptions = {
    status: ['open', 'range', 'monitoring'] as BotStatus[],
  }; */
  const options: { status: BotStatus[] } = useMemo(
    () => ({
      status: showArchived ? ['archive'] : [],
    }),
    [showArchived]
  );
  const {
    bots: canonicalGridBots,
    isLoading: botsLoading,
    isError: botsError,
    total: canonicalTotal,
    isPartial: canonicalPartial,
    loadedCount: canonicalLoaded,
  } = useGridBots(options);

  // A list the server capped pages on the server (sorted and searched there);
  // one that fits in what is loaded stays client-side, with no requests.
  const botListPaging = useBotListPaging({
    type: 'grid',
    tableId: 'grid-bots',
    canonical: {
      bots: canonicalGridBots,
      total: canonicalTotal,
      isPartial: canonicalPartial,
      loadedCount: canonicalLoaded,
    },
    statuses: showArchived ? ['archive'] : CANONICAL_GRID_STATUSES,
    fields: GRID_BOT_SERVER_FIELDS,
  });
  const gridBots = botListPaging.bots;

  // Share-link path: see TradingBots.tsx
  const currentUser = useAuthStore((s) => s.user);
  const { shareId } = useShareContext();

  const { botListStats, isLoading: statsLoading } =
    useGridBotStats(/* filterOptions */);

  const [currentPrices, setCurrentPrices] = useState(() => getLocalPrices());
  const { data: exchangesData } = useExchangesFromContext();
  const [userExchanges, setUserExchanges] = useState<ExchangeInUser[]>([]);
  const memoizedUserExchanges = useMemo(() => userExchanges, [userExchanges]);

  useEffect(() => {
    if (exchangesData?.data) {
      const exchanges = exchangesData.data.exchanges || [];
      setUserExchanges(exchanges);
    }
  }, [exchangesData]);

  const lastPriceUpdateRef = useRef(0);
  const lastAcceptedPricesLengthRef = useRef(0);
  const PRICE_UPDATE_THROTTLE_MS = 10000; // Increased to 10 seconds for better stability

  useEffect(() => {
    // Subscribe to price updates
    const unsubscribe = getLatestPrices((result) => {
      if (result.status === 'OK' && result.data) {
        const now = Date.now();
        const timeSinceLastUpdate = now - lastPriceUpdateRef.current;

        // The price helper invokes this callback twice on subscribe: once
        // with IDB-cached prices (often empty/stale on a fresh session),
        // then ~100ms later with the live `/tickers` fetch. The 10s throttle
        // was rejecting that second update, leaving the page on the empty
        // cache for up to a 60s helper interval — which broke the unPnL
        // formula in transformDcaBotToBot for bots without server-side
        // liveStats. Always accept when our snapshot is empty or when the
        // new payload is materially larger than what we have.
        const shouldBypassThrottle =
          result.data.length > 0 &&
          (lastAcceptedPricesLengthRef.current === 0 ||
            result.data.length > lastAcceptedPricesLengthRef.current * 1.1);

        if (
          shouldBypassThrottle ||
          timeSinceLastUpdate > PRICE_UPDATE_THROTTLE_MS
        ) {
          setCurrentPrices(result.data);
          lastPriceUpdateRef.current = now;
          lastAcceptedPricesLengthRef.current = result.data.length;
        }
      }
    }, false); // false = don't load binance US

    return unsubscribe;
  }, []);

  const memoizedPrices = useMemo(() => currentPrices, [currentPrices]);

  const [stableDependencies, setStableDependencies] = useState(() => ({
    prices: memoizedPrices,
    exchanges: memoizedUserExchanges,
    lastUpdated: Date.now(),
  }));

  useEffect(() => {
    const timer = setTimeout(() => {
      // Only update if there are actual changes
      if (
        stableDependencies.prices !== memoizedPrices ||
        stableDependencies.exchanges !== memoizedUserExchanges
      ) {
        setStableDependencies({
          prices: memoizedPrices,
          exchanges: memoizedUserExchanges,
          lastUpdated: Date.now(),
        });
      }
    }, 1500); // Increased debounce time to 1.5 seconds for better stability

    return () => clearTimeout(timer);
  }, [
    memoizedPrices,
    memoizedUserExchanges,
    stableDependencies.prices,
    stableDependencies.exchanges,
  ]);
  // Transform Grid bots to the format expected by the UI
  const transformedBots = useMemo(() => {
    if (import.meta.env.DEV) {
      logger.debug('[GridBots] Grid bots received:', {
        count: gridBots.length,
        sample: gridBots.slice(0, 3),
      });
    }

    const transformed = gridBots.map((gridBot: Bot) => {
      try {
        const result = transformGridBotToBot(
          gridBot,
          stableDependencies.prices,
          stableDependencies.exchanges
        );
        return result;
      } catch (error) {
        if (import.meta.env.DEV) {
          logger.error('[GridBots] Error transforming bot:', {
            botId: gridBot._id,
            error,
          });
        }
        throw error;
      }
    });

    if (import.meta.env.DEV) {
      logger.debug('[GridBots] Final transformed bots:', {
        count: transformed.length,
        bots: transformed,
      });
    }

    return transformed;
  }, [gridBots, stableDependencies.prices, stableDependencies.exchanges]);

  // Shared drawer-bot resolution: list lookup + by-id fallback (archived/share
  // bots) + sticky-through-refetch, all in one place for every bot page.
  const drawerBot = useDrawerBot({
    selectedBotId: selectedBot,
    listBots: transformedBots,
    type: BotTypesEnum.grid,
    shareId,
    listLoading: botsLoading,
    transformRaw: (raw) => transformGridBotToBot(raw as unknown as Bot, [], []),
  });

  const handleSelectBot = useCallback(
    (botId: string | null) => {
      if (botId) {
        navigate(`/grid/view/${botId}`);
      } else {
        navigate('/grid');
      }
    },
    [navigate]
  );

  // Track pageview when bot is selected and data is available
  // Note: Actual pageview tracking is handled by useBotAnalytics in BotDetailsDrawer
  // This useEffect is kept for potential future analytics needs
  useEffect(() => {
    if (selectedBot && gridBots && isAnalyticsReady()) {
      const botData = gridBots.find((b) => b._id === selectedBot);
      if (botData) {
        // Bot data available - drawer will handle pageview tracking
        logger.debug(`[GridBots] Bot selected: ${selectedBot}`);
      }
    }
  }, [selectedBot, gridBots]);

  // Register cache status and query keys so StaleIndicator can work
  const gridCacheKey = useCacheKey(
    'botList' /* , {
    input: { status: filterOptions.status },
  } */
  );
  useCacheStatus('grid-bots', [gridCacheKey], ['botList']);

  // Transform bot data for the drawer component using the adapter pattern
  // This follows the same pattern as DCA bots in TradingBots.tsx lines 625-634
  /* const transformBotForDrawer = useCallback(
    (item: ReturnType<typeof transformGridBotToBot>): DrawerBot | null => {
      // Find the original Grid bot data to extract detailed settings
      const originalBot = gridBots.find((bot) => bot._id === item.id);
      if (!originalBot) {
        return null;
      }

      // Create a base DrawerBot structure from the transformed item
      // This ensures all required fields are present before passing to adapter
      // Use Partial<DrawerBot> to handle optional fields correctly
      const baseDrawerBot = {
        id: item.id,
        name: item.name,
        type: 'grid' as const,
        exchange: item.exchange,
        exchangeUUID: item.exchangeUUID || '',
        symbol: item.symbol,
        symbols: item.symbols || [item.symbol],
        pair: item.pair || item.symbol,
        coinPair: item.coinPair || item.symbol,
        strategy: item.strategy || 'Grid Trading',
        status: item.status,
        scanner: item.scanner || 'Grid Bot',
        color: item.color || '#10b981',
        profit: item.profit,
        profitUsd: item.profitUsd,
        pnlPercent: item.pnlPercent,
        invested: item.invested,
        investedUsd: item.investedUsd,
        runtime: item.runtime,
        totalProfitUsd: item.profitUsd,
        totalProfitPercent: item.pnlPercent,
        value: item.value || 0, // Explicitly pass through the calculated value
        avgDaily: item.avgDaily || 0, // Pass through calculated avgDaily
        avgDailyPerc: item.avgDailyPerc ?? 0, // Pass through calculated avgDailyPerc
        annualizedReturn: item.annualizedReturn || 0, // Pass through calculated annualizedReturn
        tradingTime: item.runtime,
        created: new Date(originalBot.created).toLocaleDateString(),
        usage: item.usage || 0,
        deals: item.closedTrades || 0,
        currentCost: item.currentCost || item.investedUsd,
        maxCost: item.maxCost || item.investedUsd,
        currentBaseUsage: item.currentBaseUsage,
        maxBaseUsage: item.maxBaseUsage,
        workingTime: item.workingTime, // Pass through calculated workingTime
        workingDays: item.workingDays, // Pass through calculated workingDays
        unrealizedPnl: item.unrealizedPnl,
        unrealizedPnlUsd: item.unrealizedPnlUsd,
        unrealizedPnlPercent: item.unrealizedPnlPercent,
        openTrades: item.openTrades,
        closedTrades: item.closedTrades,
        rawData: item.rawData,
      } as DrawerBot;

      // Use the toDrawerBot adapter to enhance with grid-specific details
      // The adapter will handle extracting grid settings and additional metadata
      return toDrawerBot({
        type: 'grid',
        item: baseDrawerBot,
        original: originalBot,
      });
    },
    [gridBots]
  ); */

  // Create a map of bot IDs to original bot data for actions
  const botDataMap = useMemo(() => {
    const map = new Map();
    gridBots.forEach((bot) => map.set(bot._id, bot));
    return map;
  }, [gridBots]);

  // Bulk toolbar: entries, confirmation and per-bot run from the registry.
  const toBulkRef = useCallback(
    (row: ReturnType<typeof transformGridBotToBot>) =>
      toBotRef(botDataMap.get(row.id) ?? row, 'grid'),
    [botDataMap]
  );
  const bulk = useBulkBotRunner(toBulkRef);

  // Date columns bucket and render their day in the ACCOUNT's zone, the same
  // boundary the `filterType: 'date'` filter matches on — not the browser's.
  const accountTimeZone = useAccountTimeZone();
  // Define columns for the data table
  const columns: ColumnDef<ReturnType<typeof transformGridBotToBot>>[] =
    useMemo(
      () => [
        {
          accessorKey: 'name',
          header: 'NAME',
          meta: {
            filterType: 'textSelect',
            getOptionValue: (row: unknown) =>
              ((row as Record<string, unknown>)['name'] as string) || '',
            description: BOT_METRIC_DESCRIPTIONS.grid.name,
          },
          cell: ({ getValue, row }) => {
            const name = getValue() as string;
            const id = row.original.id as string;
            return (
              <BotNameCell
                name={name}
                id={id}
                kind="grid"
                showBadges={false}
              />
            );
          },
        },
        {
          id: 'coinPair',
          header: 'COIN PAIR',
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.coinPair,
            filterType: 'array',
            getFilterValue: (row: unknown) => {
              const bot = row as Record<string, unknown>;
              const symbol = bot['symbol'] as
                | Record<string, unknown>
                | undefined;
              const base = (symbol?.['baseAsset'] as string) || '';
              const quote = (symbol?.['quoteAsset'] as string) || '';
              return [
                `${base}/${quote}`,
                `${base}${quote}`,
                base,
                quote,
              ].filter(Boolean);
            },
          },
          accessorFn: (row) => {
            const base = row.symbol?.baseAsset || '';
            const quote = row.symbol?.quoteAsset || '';
            return `${base}/${quote}`;
          },
          cell: ({ row }) => {
            const bot = row.original;
            const pair = `${bot.symbol?.baseAsset || ''}/${bot.symbol?.quoteAsset || ''}`;
            return (
              <CoinPair
                pair={pair}
                iconSize="sm"
                showText={true}
                layout="horizontal"
              />
            );
          },
        },
        {
          accessorKey: 'budget',
          header: 'BUDGET',
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.budget,
            filterType: 'number',
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          aggregationFn: 'sum',
          cell: ({ getValue }) => {
            const budget = getValue() as number;
            return privacyMode ? '***' : formatUsd(budget);
          },
          footerValue: (value: number) => (
            <span className="font-bold">
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          accessorKey: 'value',
          header: 'CURRENT VALUE',
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.currentValue,
            filterType: 'number',
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          aggregationFn: 'sum',
          cell: ({ row, getValue }) => {
            if (row.original.isActive && row.original.loadedPrices === false) {
              return <Skeleton className="h-4 w-16" />;
            }
            const value = getValue() as number;
            return privacyMode ? '***' : formatUsd(value);
          },
          footerValue: (value: number) => (
            <span className="font-bold">
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          id: 'valueChange',
          header: 'NET PNL',
          accessorFn: (row) => row.valueChangeUsdNumber || 0,
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.netPnl,
            filterType: 'number', reportingUsd: true,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          aggregationFn: 'sum',
          cell: ({ row }) => {
            if (row.original.isActive && row.original.loadedPrices === false) {
              return <Skeleton className="h-4 w-16" />;
            }
            const bot = row.original;
            const valueChangeUsd = bot.valueChangeUsdNumber || 0;
            const valueChangePerc = +(bot.valueChange || 0);
            return (
              <ProfitAndPerc
                value={valueChangeUsd}
                percentage={valueChangePerc}
                privacyMode={privacyMode}
                chipPosition="right"
                size="sm"
                percLabel={gridPnlBasisLabel(bot.pnlLeverage)}
              />
            );
          },
          footerValue: (value: number) => (
            <span
              className={
                privacyMode
                  ? 'text-muted-foreground font-bold'
                  : value >= 0
                    ? 'text-success font-bold'
                    : 'text-destructive font-bold'
              }
            >
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          id: 'unrealizedPnl',
          header: 'UNREALIZED PNL',
          accessorFn: (row) => row.unrealizedPnlUsd || 0,
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.unrealizedPnl,
            filterType: 'number', reportingUsd: true,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          aggregationFn: 'sum',
          cell: ({ row }) => {
            if (row.original.isActive && row.original.loadedPrices === false) {
              return <Skeleton className="h-4 w-16" />;
            }
            const bot = row.original;
            const unrealized = bot.unrealizedPnlUsd || 0;
            // On the same basis as Net PnL beside it: the margin on futures.
            const percentage = bot.unrealizedPnlPerc || 0;
            return (
              <ProfitAndPerc
                value={unrealized}
                percentage={percentage}
                privacyMode={privacyMode}
                chipPosition="right"
                size="sm"
                pending={bot.unPnlPending}
                percLabel={gridPnlBasisLabel(bot.pnlLeverage)}
              />
            );
          },
          footerValue: (value: number) => (
            <span
              className={
                privacyMode
                  ? 'text-muted-foreground font-bold'
                  : value >= 0
                    ? 'text-success font-bold'
                    : 'text-destructive font-bold'
              }
            >
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          id: 'avgDaily',
          header: 'AVG DAILY',
          accessorFn: (row) => row.avgDaily || 0,
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.avgDaily,
            filterType: 'number',
            enableTotalsRow: true,
            totalsDefaultAggregation: 'average',
          },
          aggregationFn: 'mean',
          cell: ({ row }) => {
            const bot = row.original;
            const avgDaily = bot.avgDaily || 0;
            const avgDailyPerc = bot.avgDailyPerc || 0;
            return (
              <ProfitAndPerc
                value={avgDaily}
                percentage={avgDailyPerc}
                privacyMode={privacyMode}
                chipPosition="right"
                size="sm"
                percLabel={gridPnlBasisLabel(bot.pnlLeverage)}
              />
            );
          },
          footerValue: (value: number) => (
            <span
              className={
                privacyMode
                  ? 'text-muted-foreground font-bold'
                  : value >= 0
                    ? 'text-success font-bold'
                    : 'text-destructive font-bold'
              }
            >
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          accessorKey: 'annualizedReturn',
          header: 'ANNUALIZED RETURN',
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.annualizedReturn,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'average',
            totalsValueFn: (row: ReturnType<typeof transformGridBotToBot>) =>
              row.annualizedReturn ?? 0,
          },
          cell: ({ row }) => {
            const annualizedReturnPerc = row.original.annualizedReturn ?? 0;
            const annualizedReturnUsd = (row.original.avgDaily ?? 0) * 365;
            return (
              <ProfitAndPerc
                value={annualizedReturnUsd}
                percentage={annualizedReturnPerc}
                privacyMode={privacyMode}
                chipPosition="right"
                size="sm"
                percLabel={gridPnlBasisLabel(row.original.pnlLeverage)}
              />
            );
          },
          footerValue: (value: number) =>
            renderPnlPercFooter(value, privacyMode),
        },
        {
          id: 'totalProfit',
          header: `REALIZED PNL, ${currency.symbol}`,
          accessorFn: (row) => row.totalProfitUsd || 0,
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.realizedPnl,
            filterType: 'number', reportingUsd: true,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          aggregationFn: 'sum',
          cell: ({ row }) => {
            const bot = row.original;
            const totalProfit = bot.totalProfitUsd || 0;
            // `profitPerc` is FREE profit over the initial balance, so it
            // under-reported the dollar figure beside it on any running bot
            // holding unreleased profit. `fullProfitPerc` is the same
            // numerator as `totalProfit`.
            const profitPerc = bot.fullProfitPerc || 0;
            return (
              <ProfitAndPerc
                value={totalProfit}
                percentage={profitPerc}
                privacyMode={privacyMode}
                chipPosition="right"
                size="sm"
                percLabel={gridPnlBasisLabel(bot.pnlLeverage)}
              />
            );
          },
          footerValue: (value: number) => (
            <span
              className={
                privacyMode
                  ? 'text-muted-foreground font-bold'
                  : value >= 0
                    ? 'text-success font-bold'
                    : 'text-destructive font-bold'
              }
            >
              {privacyMode ? '***' : formatUsd(value)}
            </span>
          ),
        },
        {
          id: 'transactions',
          header: 'TRANSACTIONS',
          // Without an accessor TanStack treats the column as unfilterable
          // (and unsortable), so the numeric filter below never appeared.
          accessorFn: (row) =>
            (row.transactionsCount?.buy || 0) +
            (row.transactionsCount?.sell || 0),
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.transactions,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          cell: ({ row }) => {
            const bot = row.original;
            const buyCount = bot.transactionsCount?.buy || 0;
            const sellCount = bot.transactionsCount?.sell || 0;
            const total = buyCount + sellCount;
            return `${total}`;
          },
          footerValue: (value: number) => (
            <span className="font-bold">{Math.round(value)}</span>
          ),
        },
        {
          accessorKey: 'created',
          header: 'CREATED',
          meta: {
            filterType: 'date',
            description: BOT_METRIC_DESCRIPTIONS.grid.created,
          },
          cell: ({ getValue }) => {
            const created = getValue() as string;
            const date = new Date(created);
            return date.toLocaleDateString(undefined, {
              timeZone: accountTimeZone,
            });
          },
        },
        {
          accessorKey: 'workingTime',
          header: 'TRADING TIME',
          meta: {
            filterType: 'number',
            filterUnit: 'days',
            getNumericFilterValue: (row: unknown) =>
              durationTextToDays((row as { workingTime?: string }).workingTime),
            description: BOT_METRIC_DESCRIPTIONS.grid.tradingTime,
          },
        },
        {
          id: 'totalGrids',
          header: 'TOTAL GRIDS',
          accessorFn: (row) => row.levels.all.buy + row.levels.all.sell,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.totalGrids,
          },
          cell: ({ row }) => {
            const bot = row.original;
            return `${bot.levels.all.buy + bot.levels.all.sell}`;
          },
        },
        {
          id: 'gridLevels',
          header: 'GRID LEVELS',
          accessorFn: (row) =>
            `${row.levels.active.buy + row.levels.active.sell} / ${row.levels.all.buy + row.levels.all.sell}`,
          meta: {
            filterType: 'string',
            description: BOT_METRIC_DESCRIPTIONS.grid.gridLevels,
          },
          cell: ({ row }) => {
            const bot = row.original;
            return `${bot.levels.active.buy + bot.levels.active.sell} / ${bot.levels.all.buy + bot.levels.all.sell}`;
          },
        },
        {
          accessorKey: 'exchangeUUID',
          header: 'EXCHANGE',
          meta: {
            description: BOT_METRIC_DESCRIPTIONS.grid.exchange,
            filterType: 'array',
            getFilterValue: (row: unknown) => {
              const bot = row as Record<string, unknown>;
              return [bot['exchangeName'], bot['exchange']].filter(
                Boolean
              ) as string[];
            },
          },
          cell: ({ getValue }) => {
            const exchangeUUID = getValue() as string;
            return (
              <div className="flex items-center">
                <ExchangeChip
                  exchangeId={exchangeUUID}
                  size="sm"
                  layout="stacked"
                  chipStyle="soft"
                />
              </div>
            );
          },
          getGroupingValue: (row) => row.exchangeName || row.exchange,
          aggregatedCell: ({ row }) => {
            const exchangeUUID =
              (row.getGroupingValue('exchangeUUID') as string) || '';
            return (
              <div className="flex items-center gap-xs font-medium">
                <ExchangeChip
                  exchangeId={exchangeUUID}
                  size="sm"
                  layout="stacked"
                  chipStyle="soft"
                />
              </div>
            );
          },
        },
        {
          accessorKey: 'status',
          header: 'BOT STATUS',
          meta: {
            // Bot status is a closed enum, so it filters like one. `array` is
            // the filter type that offers `Is any of` / `Is none of` and the
            // checkbox multi-select, letting ONE condition select several
            // statuses. Two separate conditions on a column are ANDed, so
            // without this a user wanting "open or range" can only build a
            // filter that matches nothing. Same declaration as the DCA bots
            // status column, and as EXCHANGE on this page.
            filterType: 'array',
            description: BOT_METRIC_DESCRIPTIONS.grid.status,
          },
          cell: ({ getValue, row }) => {
            const status = getValue() as string;
            const reason = (row.original as { statusReason?: unknown })
              .statusReason;
            const tooltip =
              status === 'error' && typeof reason === 'string'
                ? reason
                : undefined;
            return (
              <span className="inline-flex items-center gap-xs">
                <StatusChip
                  status={status}
                  size="xs"
                  chipStyle="soft"
                  tooltip={tooltip}
                  botId={row.original._id}
                />
                <GridTrailingChip
                  bot={row.original}
                  quoteAsset={row.original.symbol?.quoteAsset}
                />
              </span>
            );
          },
          getGroupingValue: (row) => row.status,
          aggregatedCell: ({ row }) => {
            const status = (row.getGroupingValue('status') as string) || '';
            return (
              <div className="flex items-center gap-xs font-medium">
                <StatusChip status={status} size="xs" chipStyle="soft" />
              </div>
            );
          },
        },
        {
          id: 'drawdown',
          header: 'DRAWDOWN',
          // `stats.drawdownPercent` is stored as a POSITIVE magnitude (see
          // core/src/bot/gridMonitor.ts); sort/filter on that magnitude, but
          // feed the chip a negative so it is coloured as a loss, like every
          // other drawdown cell in the app.
          accessorFn: (row) => Math.abs(row.stats?.drawdownPercent || 0) * 100,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.drawdown,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'average',
          },
          cell: ({ row }) => {
            const bot = row.original;
            const drawdownPerc = bot.stats?.drawdownPercent || 0;
            return (
              <ProfitLossPercChip
                value={-Math.abs(drawdownPerc) * 100}
                size="sm"
                showSign={false}
              />
            );
          },
          // Values are positive magnitudes; shown as a loss like the cell.
          footerValue: (value: number) => (
            <span
              className={
                privacyMode
                  ? 'text-muted-foreground font-bold'
                  : value > 0
                    ? 'text-destructive font-bold'
                    : 'font-bold'
              }
            >
              {privacyMode ? '***' : `${value.toFixed(2)}%`}
            </span>
          ),
        },
        {
          id: 'runUp',
          header: 'RUN UP',
          accessorFn: (row) => (row.stats?.runUpPercent || 0) * 100,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.runUp,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'average',
          },
          cell: ({ row }) => {
            const bot = row.original;
            const runUpPerc = bot.stats?.runUpPercent || 0;
            return (
              <ProfitLossPercChip value={runUpPerc * 100} size="sm" showSign />
            );
          },
          footerValue: (value: number) =>
            renderPnlPercFooter(value, privacyMode),
        },
        {
          id: 'timeInLoss',
          header: 'TIME IN LOSS',
          // The percentage the cell shows, not the raw tracked milliseconds.
          accessorFn: (row) =>
            ((row.stats?.timeInLoss || 0) / (row.stats?.trackTime || 1)) * 100,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.timeInLoss,
          },
          cell: ({ row }) => {
            const bot = row.original;
            const timeInLoss = bot.stats?.timeInLoss || 0;
            const totalTime = bot.stats?.trackTime || 1;
            const percentage = (timeInLoss / totalTime) * 100;
            return (
              <ProfitLossPercChip
                value={percentage}
                size="sm"
                showSign={false}
              />
            );
          },
        },
        {
          id: 'timeInProfit',
          header: 'TIME IN PROFIT',
          accessorFn: (row) =>
            ((row.stats?.timeInProfit || 0) / (row.stats?.trackTime || 1)) *
            100,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.timeInProfit,
          },
          cell: ({ row }) => {
            const bot = row.original;
            const timeInProfit = bot.stats?.timeInProfit || 0;
            const totalTime = bot.stats?.trackTime || 1;
            const percentage = (timeInProfit / totalTime) * 100;
            return (
              <ProfitLossPercChip
                value={percentage}
                size="sm"
                showSign={false}
              />
            );
          },
        },
        {
          id: 'creditsCost',
          header: 'CREDITS IN USE',
          // Bots that released their credits sort/filter as 0 (spec 128).
          accessorFn: (row) => creditsInUse(row) ?? 0,
          meta: {
            filterType: 'number',
            description: BOT_METRIC_DESCRIPTIONS.grid.creditsCost,
            enableTotalsRow: true,
            totalsDefaultAggregation: 'sum',
          },
          cell: ({ row }) => {
            const cost = creditsInUse(row.original);
            return cost === undefined ? null : cost.toFixed(2);
          },
          footerValue: (value: number) => (
            <span className="font-bold">{value.toFixed(2)}</span>
          ),
        },
        {
          id: 'botId',
          accessorFn: (row) => row.id,
          header: 'BOT ID',
          meta: { description: BOT_METRIC_DESCRIPTIONS.grid.botId },
          cell: ({ row }) => {
            const value = row.original.id;
            if (!value)
              return <span className="text-muted-foreground">—</span>;
            return <span className="text-xs font-mono">{value}</span>;
          },
          enableSorting: false,
        },
        {
          id: 'actions',
          header: 'ACTIONS',
          cell: ({ row }) => {
            const bot = row.original;
            return (
              <BotTableActions
                source={botDataMap.get(bot.id) ?? bot}
                kind="grid"
              />
            );
          },
          enableSorting: false,
          enableHiding: false,
          size: 56,
        },
      ],
      [privacyMode, botDataMap, accountTimeZone, formatUsd, currency]
    );
  // Server mode only honours sorts/filters with a server field.
  const serverColumns = useMemo(
    () => withServerFields(columns, GRID_BOT_SERVER_FIELDS),
    [columns]
  );

  // archived/active counts are intentionally not shown in header anymore

  // Filter functionality is now handled by the native QuickFilterBar component

  const filteredData = useMemo(() => {
    let data = transformedBots;

    // No need for archive filtering here - handled by API query based on showArchived

    if (activeFilters.status.length > 0) {
      data = data.filter((bot) =>
        activeFilters.status.includes(bot.status ?? '')
      );
    }

    if (activeFilters.exchange.length > 0) {
      data = data.filter((bot) =>
        activeFilters.exchange.includes(bot.exchange ?? '')
      );
    }

    if (activeFilters.profitability === 'profitable') {
      data = data.filter((bot) => (bot.totalProfitUsd ?? 0) > 0);
    } else if (activeFilters.profitability === 'losing') {
      data = data.filter((bot) => (bot.totalProfitUsd ?? 0) < 0);
    }

    return data;
  }, [transformedBots, activeFilters]);

  // Put starred bots first and then sort by creation date (newest first)
  const starredBotIds = useStarredBotsStore((s) => s.starredBotIds);
  const orderedFilteredData = useMemo(() => {
    // Server-paged rows arrive in the server's order; keep it.
    if (botListPaging.serverPaged) return filteredData;
    return [...filteredData].sort((a, b) => {
      const aStar = starredBotIds.has(a.id) ? 0 : 1;
      const bStar = starredBotIds.has(b.id) ? 0 : 1;
      if (aStar !== bStar) return aStar - bStar;

      // Try createdAt, fall back to original grid bot created value
      const findOriginalCreated = (id: string) => {
        const original = gridBots.find((g) => g._id === id);
        return original ? new Date(original.created).getTime() : 0;
      };

      const aCreated = a.createdAt ?? findOriginalCreated(a.id) ?? 0;
      const bCreated = b.createdAt ?? findOriginalCreated(b.id) ?? 0;
      return bCreated - aCreated;
    });
  }, [filteredData, starredBotIds, gridBots, botListPaging.serverPaged]);

  // Keep current values in refs so BotCardWrapper can read the latest values
  // without recreating the component type (which causes all cards to remount).
  const selectedBotRef = useRef(selectedBot);
  selectedBotRef.current = selectedBot;
  const privacyModeRef = useRef(privacyMode);
  privacyModeRef.current = privacyMode;
  const handleSelectBotRef = useRef(handleSelectBot);
  handleSelectBotRef.current = handleSelectBot;

  const BotCardWrapper = useMemo(
    () =>
      React.memo(
        ({
          item,
          index,
        }: {
          item: ReturnType<typeof transformGridBotToBot>;
          index: number;
        }) => (
          <BotCard
            type={BotTypesEnum.grid}
            item={item}
            index={index}
            onClick={(bot) => handleSelectBotRef.current(bot.id)}
            isSelected={selectedBotRef.current === item.id}
            privacyMode={privacyModeRef.current}
          />
        )
      ),

    [] // Never recreate — refs keep values current without changing component identity
  );

  // Only show the loading skeleton on first load when there is no cached data
  if ((botsLoading || statsLoading) && gridBots.length === 0) {
    return (
      <MainLayout pageTitle="Grid Bots" activePage="/grid-bots">
        <BotsSkeleton
          title="Loading Grid Bots"
          description="Fetching your grid bot data and performance metrics..."
          statCount={4}
          statColumns={{ xs: 1, sm: 2, md: 2, lg: 4 }}
          statCardPadding="p-md"
          headerPadding="p-lg"
        />
      </MainLayout>
    );
  }

  if (botsError) {
    return (
      <MainLayout pageTitle="Grid Bots" activePage="/grid-bots">
        <WidgetContainer layout="flex" verticalGap>
          <Widget className="p-lg text-card-foreground" noPadding>
            <div className="space-y-xs">
              <h1 className="text-2xl font-bold">Grid Bots</h1>
              <p>Error loading grid bots</p>
            </div>
          </Widget>
        </WidgetContainer>
      </MainLayout>
    );
  }

  // Share-mode: render ONLY the shared grid bot's drawer (no list,
  // no stats, no create button). MainLayout short-circuits to
  // SharedPageLayout when isDemo, so chrome is minimal.
  if (shareId) {
    const sharedBotForDrawer = drawerBot.bot;
    const sharedOwnerId =
      (drawerBot.rawBot as { userId?: string } | null)?.userId;
    return (
      <MainLayout pageTitle="Shared grid bot" activePage="/grid-bots">
        {sharedBotForDrawer ? (
          <BotDetailsDrawer
            type={BotTypesEnum.grid}
            bot={sharedBotForDrawer}
            open
            onClose={() => navigate('/grid')}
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
    <MainLayout pageTitle="Grid Bots" activePage="/grid-bots">
      <WidgetContainer
        layout="flex"
        verticalGap
        className="h-full min-h-0 flex-1"
      >
        {/* Stats boxes moved into header */}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.4,
            delay: 0.3,
            ease: [0.25, 0.1, 0.25, 1],
          }}
        >
          <Widget
            className="p-sm text-card-foreground flex-1 min-h-[500px]"
            noPadding
            overflow="auto"
          >
            <div className="flex flex-col h-full min-h-[500px]">
              <motion.div
                className="shrink-0"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: 0.5 }}
              >
                {/* Small screens: title and New on same row */}
                <div className="flex items-center justify-between w-full sm:hidden">
                  <div className="flex items-center gap-sm">
                    <div className="flex items-center gap-xs">
                      <h2 className="font-semibold text-xl">
                        Active Grid Bots
                      </h2>
                      <StaleIndicator componentId="grid-bots" />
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
                    </div>
                  </div>

                  <div className="flex items-center gap-xs">
                    {readOnly ? (
                      <span title="Creating bots is not available in demo mode">
                        <MotionButton variant="default" disabled={true}>
                          <Plus className="w-4 h-4" />
                          New
                        </MotionButton>
                      </span>
                    ) : (
                      <MotionButton
                        variant="default"
                        onClick={() => navigate('/grid/new')}
                      >
                        <Plus className="w-4 h-4" />
                        New
                      </MotionButton>
                    )}
                  </div>
                </div>

                {/* Small screens: full-width stats row */}
                <div className="flex w-full items-center gap-xs sm:hidden mt-2">
                  <BotListStatsBoxes
                    stats={botListStats}
                    privacyMode={privacyMode}
                    isLoading={botsLoading || statsLoading}
                    activityLabel="bots"
                    className="min-w-0 flex-1"
                  />
                  <Slot name="bots.list.actions" />
                </div>

                {/* Large screens: title, stats and button on a single row */}
                <div className="hidden sm:grid sm:grid-cols-[auto_1fr_auto] sm:items-center w-full">
                  <div className="flex items-center gap-sm">
                    <div className="flex items-center gap-xs">
                      <h2 className="font-semibold text-xl">
                        Active Grid Bots
                      </h2>
                      <StaleIndicator componentId="grid-bots" />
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
                    </div>
                  </div>

                  <div className="min-w-0 flex justify-end px-md">
                    <BotListStatsBoxes
                      stats={botListStats}
                      privacyMode={privacyMode}
                      isLoading={botsLoading || statsLoading}
                      activityLabel="bots"
                    />
                  </div>

                  <div className="flex items-center gap-xs justify-end">
                    <Slot name="bots.list.actions" />
                    {readOnly ? (
                      <span title="Creating bots is not available in demo mode">
                        <MotionButton variant="default" disabled={true}>
                          <Plus className="w-4 h-4" />
                          New
                        </MotionButton>
                      </span>
                    ) : (
                      <MotionButton
                        variant="default"
                        onClick={() => navigate('/grid/new')}
                      >
                        <Plus className="w-4 h-4" />
                        New
                      </MotionButton>
                    )}
                  </div>
                </div>
              </motion.div>

              <motion.div
                className="flex-1 min-h-[400px] overflow-hidden"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.6 }}
              >
                <DataTable
                  tableId="grid-bots"
                  columns={serverColumns}
                  serverSide={botListPaging.serverSide}
                  data={orderedFilteredData}
                  enableGlobalFilter={true}
                  enableColumnFilters={true}
                  enableSorting={true}
                  enableColumnVisibility={true}
                  defaultColumnVisibility={{ botId: false }}
                  enableGrouping={true}
                  enableCardView={true}
                  defaultView="cards"
                  defaultPinnedColumns={{ left: [], right: ['actions'] }}
                  showPagination={true}
                  cardComponent={BotCardWrapper}
                  cardViewBreakpoints={CARD_VIEW_COLUMNS}
                  cardViewGap={16}
                  emptyReplacesBody={
                    !showArchived && !readOnly && transformedBots.length === 0
                  }
                  emptyContent={
                    showArchived || readOnly || transformedBots.length > 0 ? (
                      <EmptyState
                      size="page"
                      icon={<Grid3x3 className="w-6 h-6" />}
                      title={
                        showArchived
                          ? 'No archived grid bots'
                          : 'No grid bots yet'
                      }
                      description={
                        showArchived
                          ? 'Bots you archive move here. Un-archive one to bring it back to your active list.'
                          : 'Grid bots place a ladder of buy and sell orders to profit from price oscillations in a range. Set up your first grid to get started.'
                      }
                      action={
                        showArchived
                          ? {
                              label: 'Back to active bots',
                              onClick: () => setShowArchived((prev) => !prev),
                            }
                          : readOnly
                            ? undefined
                            : {
                                label: 'Create grid bot',
                                onClick: () => navigate('/grid/new'),
                                icon: <Plus className="w-5 h-5" />,
                              }
                      }
                      secondaryAction={
                        showArchived
                          ? undefined
                          : {
                              label: 'View archived bots',
                              onClick: () => setShowArchived((prev) => !prev),
                            }
                      }
                    />
                    ) : (
                      <FeatureEmptyState
                        className="text-foreground"
                        icon={<Grid3x3 className="size-6" />}
                        title="Profit from every swing"
                        subtitle="Grid bots ladder buy and sell orders across a range and bank each bounce, day and night."
                        highlights={[
                          { icon: <ArrowLeftRight />, label: 'Built for sideways markets' },
                          { icon: <Layers />, label: 'Automatic order ladder' },
                          { icon: <Repeat />, label: 'Compounds every swing' },
                        ]}
                        action={{
                          label: 'Create grid bot',
                          onClick: () => navigate('/grid/new'),
                          icon: <Plus />,
                        }}
                        video={{
                          url: 'https://youtu.be/qHkq8tbiDhY',
                          title: 'How grid bots work',
                        }}
                      >
                        <Slot name="bots.list.empty-strategies" botType="grid" />
                      </FeatureEmptyState>
                    )
                  }
                  className="h-full min-h-[400px]"
                  enableQuickFilterBar={true}
                  quickFilterBarStorageKey="grid-bots-filters"
                  onRowClick={(bot) => handleSelectBot(bot.id)}
                  getRowIsSelected={(bot) => selectedBot === bot.id}
                  getRowId={(bot) => bot.id}
                  bulkActions={bulk.bulkActions}
                  customToolbarActions={
                    <Button
                      variant={showArchived ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => setShowArchived((prev) => !prev)}
                      className="h-9 gap-2 px-3"
                      title={
                        showArchived ? 'Show Active Bots' : 'Show Archived Bots'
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
                        showArchived ? 'Show Active Bots' : 'Show Archived Bots'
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
                  // New button moved to widget header
                />

                {bulk.dialogs}
              </motion.div>
            </div>
          </Widget>
        </motion.div>
        {/* Bot Details Drawer - OPTIMIZED: Single shared drawer instead of one per bot */}
        {selectedBot &&
          (() => {
            const selectedBotData = drawerBot.bot;
            if (!selectedBotData) return null;

            const sharedOwnerId =
              (drawerBot.rawBot as { userId?: string } | null)?.userId;
            const viewOnly =
              !!shareId ||
              (!!currentUser && !!sharedOwnerId && sharedOwnerId !== currentUser.id);

            /* const drawerBot = transformBotForDrawer(selectedBotData);
            if (!drawerBot) return null; */

            return (
              <BotDetailsDrawer
                type={BotTypesEnum.grid}
                bot={selectedBotData}
                open={true}
                onClose={() => handleSelectBot(null)}
                viewOnly={viewOnly}
                ownerUserId={sharedOwnerId}
              >
                <div />
              </BotDetailsDrawer>
            );
          })()}
      </WidgetContainer>
    </MainLayout>
  );
};

export default GridBots;
