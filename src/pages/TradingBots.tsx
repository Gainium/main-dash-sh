import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import type { DataTableViewMode } from '@/stores/tablePreferencesStore';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { durationTextToDays } from '@/lib/utils/durationText';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { type ColumnDef } from '@tanstack/react-table';
import { motion, type Transition } from 'framer-motion';
import { Activity, Archive, ArrowDownToLine, Bot, Plus, Target } from 'lucide-react';
import EmptyState from '../components/ui/empty-state';
import FeatureEmptyState from '../components/ui/feature-empty-state';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BotCard } from '../components/bots/BotCard';
import { BotNameCell } from '../components/bots/BotNameCell';
import { BotTableActions } from '../components/bots/BotTableActions';
import { toBotRef } from '@/features/bots/actions/botRef';
import { useBulkBotRunner } from '@/hooks/useBulkBotRunner';
import { BotUsageCell } from '../components/bots/BotUsageCell';
import { Skeleton } from '@/components/ui/skeleton';
import { NoLiveValue } from '@/components/ui/no-live-value';
import { IS_CLOUD } from '@/config/mode';

import { BotDetailsDrawer } from '../components/bots/BotDetailsDrawer';
import MainLayout from '../components/layout/MainLayout';
import WidgetContainer from '../components/layout/WidgetContainer';
import { Slot } from '@/lib/extensions';
import BotsSkeleton from '../components/ui/BotsPageSkeleton';
import { Button } from '../components/ui/button';
import { DataTable } from '../components/ui/data-table/data-table';
import {
  botListColumnsHiddenByDefault,
  useBotListColumns,
} from '@/lib/extensions/botListExtensions';
import { MotionButton } from '../components/ui/MotionWrapper';
import Widget from '../components/ui/widget';
import getLatestPrices, { getLocalPrices } from '../helper/price';
import {
  computeDcaBotStatsSummary,
  emptyDcaBotStatsSummary,
  useDcaBots,
} from '../hooks/useDcaBots';
/* import { useDcaDeals } from '../hooks/useDcaDeals'; */
import { sameFeeRows, toSortedFeeRows } from '@/lib/utils/feeRows';
import { useUserFees } from '../hooks/useUserFeesService';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';

import { isReadOnly } from '@/lib/demoMode';
import { BOT_METRIC_DESCRIPTIONS } from '@/lib/botMetricDescriptions';
import { creditsInUse } from '@/lib/botList/creditsInUse';
import { isReady as isAnalyticsReady } from '@/lib/analytics';
import { useStarredBotsStore } from '@/stores/starredBotsStore';
import {
  BotTypesEnum,
  StrategyEnum,
  type BotStatus,
  type DCABot,
  /*   type DCADeals, */
  type ExchangeInUser,
} from '@/types';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui/tabs';
import OpenOrdersWidget from '../components/widgets/shared/OpenOrdersWidget';
/* import { toDrawerBot } from '../adapters/bots/drawer'; */
import { useExchangesFromContext } from '@/contexts/ExchangeDataContext';
import {
  ExchangeChip,
  ProfitAndPerc,
  ProfitLossPercChip,
  StatusChip,
  StrategyChip,
} from '../components/ui/chip';
import { PendingLiveValue } from '../components/ui/pending-live-value';
import BotListStatsBoxes from '../components/ui/BotListStatsBoxes';
import CoinPair from '../components/widgets/shared/CoinPair';
import StaleIndicator from '../components/widgets/shared/StaleIndicator';
import { useBotModeGuard } from '../hooks/bots/base/useBotModeGuard';
import { useCacheKey } from '../hooks/useCacheKey';
import { useCacheStatus } from '../hooks/useCacheStatus';
import { logger } from '../lib/loggerInstance';
import { useTradingBotStore } from '../stores/botWidgetsStoreFactory';
import { useBotStatsStore } from '../stores/live/botStatsStore';
import { transformDcaBotToBot } from '../types/dcaBot';
import { useShareContext } from '../hooks/useShareContext';
import { useDrawerBot } from '../hooks/useDrawerBot';
import { useStableBotTransforms } from '../hooks/useStableBotTransforms';
import { useBotListPaging } from '../hooks/useBotListPaging';
import { useDealTablePaging } from '../hooks/useDealTablePaging';
import { CANONICAL_DCA_STATUSES } from '../lib/botList/botListWindow';
import {
  BOT_LIST_PARTIAL_TOOLTIP,
  DCA_BOT_SERVER_FIELDS,
} from '../lib/botList/botListServerFields';
import { withServerFields } from '../components/ui/data-table/serverSide';
import { PartialCount } from '../components/ui/large-account';
import type { CalculatedBotStats } from '../services/metrics/BotMetricsCalculator';

type DcaBotRow = ReturnType<typeof transformDcaBotToBot>;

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

const TRADING_BOTS_DEFAULT_COLUMN_VISIBILITY = {
  positionValue: false,
  profitPerc: false,
  unPnlPerc: false,
  avgDailyPerc: false,
  netPnl: false,
  netPnlPercentage: false,
  botId: false,
};

const TRADING_BOTS_DEFAULT_PINNED_COLUMNS = {
  left: [] as string[],
  right: ['actions'],
};

const TRADING_BOTS_CARD_VIEW_BREAKPOINTS = {
  default: 1,
  480: 1,
  600: 2,
  900: 3,
  1200: 4,
};

const TRADING_BOTS_SKELETON_STAT_COLUMNS = {
  xs: 1,
  sm: 2,
  md: 3,
  lg: 5,
};

const TRADING_BOTS_WIDGET_MOTION = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: {
    duration: 0.4,
    delay: 0.3,
    ease: [0.25, 0.1, 0.25, 1],
  } as Transition,
};

const TRADING_BOTS_HEADER_MOTION = {
  initial: { opacity: 0, x: -20 },
  animate: { opacity: 1, x: 0 },
  transition: { duration: 0.3, delay: 0.5 },
};

const TRADING_BOTS_TABLE_MOTION = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, delay: 0.6 },
};

const useRenderTelemetry = (
  componentName: string,
  getMetadata?: () => Record<string, unknown>
) => {
  const renderCountRef = useRef(0);
  renderCountRef.current += 1;

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    const metadata = getMetadata ? getMetadata() : undefined;

    logger.debug(`[RenderTelemetry] ${componentName}`, {
      renderCount: renderCountRef.current,
      ...(metadata || {}),
    });
  });
};

interface TradingBotsCardContextValue {
  onSelect: (botId: string) => void;
  selectedBotId: string | null;
  getOriginalBot: (botId: string) => DCABot | undefined;
  /* getBotDeals: (botId: string) => DCADeals[]; */
  privacyMode: boolean;
}

const TradingBotsCardContext = React.createContext<
  TradingBotsCardContextValue | undefined
>(undefined);

const useTradingBotsCardContext = (): TradingBotsCardContextValue => {
  const context = useContext(TradingBotsCardContext);
  if (!context) {
    throw new Error(
      'BotCardWrapper must be used within a TradingBotsCardContext provider'
    );
  }
  return context;
};

interface BotCardWrapperProps {
  item: ReturnType<typeof transformDcaBotToBot>;
  index: number;
}

const BotCardWrapper: React.FC<BotCardWrapperProps> = React.memo(
  ({ item, index }) => {
    const { onSelect, selectedBotId, getOriginalBot, privacyMode } =
      useTradingBotsCardContext();

    useRenderTelemetry('BotCardWrapper', () => ({ botId: item.id }));

    const originalBot = useMemo(
      () => getOriginalBot(item.id),
      [getOriginalBot, item.id]
    );

    const handleClick = useCallback(() => {
      onSelect(item.id);
    }, [item.id, onSelect]);

    const originalBotProps = useMemo(
      () => (originalBot ? { originalBotData: originalBot } : undefined),
      [originalBot]
    );

    const isSelected = useMemo(
      () => selectedBotId === item.id,
      [selectedBotId, item.id]
    );

    return (
      <BotCard
        item={item}
        index={index}
        onClick={handleClick}
        isSelected={isSelected}
        {...(originalBotProps ?? {})}
        privacyMode={privacyMode}
        type={BotTypesEnum.dca}
      />
    );
  }
);

BotCardWrapper.displayName = 'BotCardWrapper';

const PRICE_UPDATE_THROTTLE_MS = 10000; // Increased to 10 seconds for better stability

const TradingBots: React.FC = () => {
  const navigate = useNavigate();
  const params = useParams<{ id?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  // Check if in demo mode (read-only)
  const readOnly = isReadOnly();

  // Selected bot comes from route param now
  const selectedBot = useMemo(() => params.id ?? null, [params.id]);

  // When opening a specific bot via /bot/view/:id, keep the bot's real
  // paper/live mode authoritative over the global toggle so a refresh doesn't
  // flip the drawer to the wrong mode (and the bot vanishes). Thread 4872.
  useBotModeGuard(selectedBot ?? undefined, BotTypesEnum.dca, {
    enabled: !!selectedBot,
  });

  // One-time migration: if legacy ?view=<botId> is present on /bot, redirect
  // to /bot/view/:id. Only ObjectId-shaped values are legacy bot links —
  // `?view=deals` / `?view=bots` now belong to the page-level tabs below.
  useEffect(() => {
    const legacyView = searchParams.get('view');
    if (legacyView && /^[0-9a-f]{24}$/i.test(legacyView) && !params.id) {
      navigate(`/bot/view/${legacyView}`, { replace: true });
    }
  }, [navigate, params.id, searchParams]);

  // Function to update selected bot by navigating
  const updateSelectedBot = useCallback(
    (botId: string | null) => {
      // Carry the page-level Bots/Deals view across drawer open/close —
      // these navigations replace the whole query string otherwise.
      const suffix = searchParams.get('view') === 'deals' ? '?view=deals' : '';
      if (botId) {
        navigate(`/bot/view/${botId}${suffix}`);
      } else {
        navigate(`/bot${suffix}`);
      }
    },
    [navigate, searchParams]
  );

  // Advanced filtering state
  const [activeFilters] = useState<{
    status: string[];
    exchange: string[];
    strategy: string[];
    profitability: 'all' | 'profitable' | 'losing';
  }>({
    status: [],
    exchange: [],
    strategy: [],
    profitability: 'all',
  });

  const [showArchived, setShowArchived] = useState(false);
  // Host-registered list columns (see botListExtensions).
  const extensionColumns = useBotListColumns<{ id: string }>(
    BotTypesEnum.dca,
    (bot) => bot.id
  );
  const [currentViewMode, setCurrentViewMode] =
    useState<DataTableViewMode>('cards');

  // Exchange data for bot value calculations
  const [userExchanges, setUserExchanges] = useState<ExchangeInUser[]>([]);

  // User fees service with caching
  const { fetchMultipleFees } = useUserFees();
  const [allFees, setAllFees] = useState<
    Array<{ exchange: string; symbol: string; fee: number }>
  >([]);

  // Auth and UI stores
  const tokens = useAuthStore((state) => state.tokens);
  const currentUser = useAuthStore((state) => state.user);
  const privacyMode = useUIStore((state) => state.privacyMode);
  const { formatUsd, currency } = useReportingCurrency();
  const { data: exchangesData } = useExchangesFromContext();

  // Share-link viewers land here without auth — fetch the bot directly
  // via its share id. When `shareId` is set, the list query is bypassed
  // and the drawer is hydrated from the single shared bot record.
  const { shareId } = useShareContext();

  // Manage widget layout
  const { initializeDefaultWidgets } = useTradingBotStore();

  useEffect(() => {
    initializeDefaultWidgets();
  }, [initializeDefaultWidgets]);

  // State to track if price service is ready (only set once)
  const [priceServiceReady, setPriceServiceReady] = useState(false);

  // Initialize price service for VALUE calculations
  useEffect(() => {
    const unsubscribePrices = getLatestPrices(
      (result) => {
        if (result.status === 'OK' && !priceServiceReady) {
          // Only set once to avoid continuous re-renders
          setPriceServiceReady(true);
        } else if (result.status !== 'OK') {
          console.error(
            '❌ [TradingBots] Price service initialization failed:',
            result.reason
          );
        }
      },
      false // don't load US exchanges
    );

    return () => {
      unsubscribePrices();
    };
  }, [priceServiceReady]); // Add priceServiceReady to dependencies

  const useDcaBotsOptions: { status: BotStatus[] } = useMemo(
    () => ({
      status: showArchived ? ['archive'] : [],
    }),
    [showArchived]
  );

  const {
    bots: canonicalDcaBots,
    isLoading: botsLoading,
    isError: botsError,
    error: botsErrorObj,
    refetch: refetchBots,
    data: _rawBotData,
    total: canonicalTotal,
    isPartial: canonicalPartial,
    loadedCount: canonicalLoaded,
  } = useDcaBots(useDcaBotsOptions);

  // A list the server capped pages on the server (sorted and searched there);
  // one that fits in what is loaded stays client-side, with no requests.
  const botListPaging = useBotListPaging({
    type: 'dca',
    tableId: 'trading-bots',
    canonical: {
      bots: canonicalDcaBots,
      total: canonicalTotal,
      isPartial: canonicalPartial,
      loadedCount: canonicalLoaded,
    },
    statuses: showArchived ? ['archive'] : CANONICAL_DCA_STATUSES,
    fields: DCA_BOT_SERVER_FIELDS,
  });
  const dcaBots = botListPaging.bots;

  /* const { deals: allDeals } = useDcaDeals({});

  const dealsByBotId = useMemo(() => {
    const map = new Map<string, DCADeals[]>();
    for (const deal of allDeals || []) {
      if (!deal.botId) continue;
      if (!map.has(deal.botId)) {
        map.set(deal.botId, []);
      }
      map.get(deal.botId)?.push(deal);
    }
    return map;
  }, [allDeals]); */

  const originalBotMap = useMemo(() => {
    const map = new Map<string, DCABot>();
    for (const bot of dcaBots || []) {
      map.set(bot._id, bot);
    }
    return map;
  }, [dcaBots]);

  const getOriginalBot = useCallback(
    (botId: string) => originalBotMap.get(botId),
    [originalBotMap]
  );


  /* const getBotDeals = useCallback(
    (botId: string) => dealsByBotId.get(botId) ?? [],
    [dealsByBotId]
  ); */

  const handleSelectBot = useCallback(
    (botId: string) => {
      logger.info('[TradingBots] Bot selected:', {
        botId,
      });
      updateSelectedBot(botId);
    },
    [updateSelectedBot]
  );

  // Track pageview when bot is selected and data is available
  // Note: Actual pageview tracking is handled by useBotAnalytics in BotDetailsDrawer
  // This useEffect is kept for potential future analytics needs
  useEffect(() => {
    if (selectedBot && dcaBots && isAnalyticsReady()) {
      const botData = dcaBots.find((b) => b._id === selectedBot);
      if (botData) {
        // Bot data available - drawer will handle pageview tracking
        logger.debug(`[TradingBots] Bot selected: ${selectedBot}`);
      }
    }
  }, [selectedBot, dcaBots]);

  const cardContextValue = useMemo(
    () => ({
      onSelect: handleSelectBot,
      selectedBotId: selectedBot,
      getOriginalBot,
      /* getBotDeals, */
      privacyMode,
    }),
    [
      /* getBotDeals, */ getOriginalBot,
      handleSelectBot,
      selectedBot,
      privacyMode,
    ]
  );
  // Debug dcaBots changes
  /*   useEffect(() => {
    // Removed debug logging to reduce console noise
  }, [dcaBots, botsLoading, botsError]); */

  const statsSummary = useMemo(() => {
    if (botsError) {
      return emptyDcaBotStatsSummary;
    }
    // Summed over the canonical list (the loaded window), not the visible
    // page; a capped window is flagged by the PartialCount next to the title.
    return computeDcaBotStatsSummary(canonicalDcaBots);
  }, [botsError, canonicalDcaBots]);

  const {
    closedTrades,
    profit,
    accumulatedProfit,
    profitByDay,
    activeBots,
    totalBots,
    activeDeals,
    profitableBots,
    successRate,
    bestBot,
    capitalMetrics,
    exchangeDistribution,
    exchangeCount,
  } = statsSummary;

  const statsLoading = botsLoading;

  // If route param points to non-existent bot, navigate back to /bot.
  // Skip this entirely in share mode — the visitor's bot list is empty
  // by design (see useDcaBots gating), and we'd otherwise kick a
  // share-link visitor off the URL they were sent.
  // Redirect only when the bot is genuinely not found (drawerBot.notFound below
  // accounts for the by-id fallback). See the effect after `drawerBot`.

  // Register cache status so stale indicator can show and revalidate as needed
  const dcaCacheKey = useCacheKey('dcaBotList', { input: { all: true } });
  useCacheStatus('trading-bots', [dcaCacheKey], ['dcaBotList']);

  // Live update integration - no need to subscribe per bot, stores handle all updates globally
  const liveBotStats = useBotStatsStore((state) => state.botStats);

  // Transform bot data for the drawer component with enhanced settings
  /* const transformBotForDrawer = (
    item: ReturnType<typeof transformDcaBotToBot>
  ) => {
    // Find the original DCA bot data to extract detailed settings
    return transformedBots.find((bot) => bot._id === item.id);

    // Use the toDrawerBot adapter to properly extract and map all data including stats/chart
    // The adapter will handle extracting rawData.stats.chart from original.stats
    return toDrawerBot({
      type: 'dca',
      item,
      original: originalBot,
    });
  }; */

  // Transform DCA bots to the format expected by the UI with proper sorting
  // Fetch exchanges data
  useEffect(() => {
    if (exchangesData?.data) {
      const exchanges = exchangesData.data.exchanges || [];
      setUserExchanges(exchanges);
    }
  }, [exchangesData]);

  // Memoize userExchanges to prevent unnecessary re-renders
  const memoizedUserExchanges = useMemo(() => userExchanges, [userExchanges]);

  // Memoize price data with throttled updates to prevent rapid re-renders
  const [currentPrices, setCurrentPrices] = useState(() => getLocalPrices());
  const lastPriceUpdateRef = useRef(0);

  const lastAcceptedPricesLengthRef = useRef(0);

  useEffect(() => {
    // Subscribe to price updates
    const unsubscribe = getLatestPrices((result) => {
      if (result.status === 'OK' && result.data) {
        const now = Date.now();
        const timeSinceLastUpdate = now - lastPriceUpdateRef.current;

        // The price helper invokes this callback twice on subscribe: once
        // synchronously with IDB-cached prices (often empty/stale on a fresh
        // session), then again ~100ms later with the live `/tickers` fetch.
        // The 10s throttle was rejecting that second-pass live update,
        // leaving the page stuck on the empty/stale cache for up to a full
        // 60s helper interval. That breaks the unPnL formula path in
        // transformDcaBotToBot (no prices → `useLiveStats=true`) and bots
        // without server-side `liveStats` show VALUE = 0.
        // Always accept an update when our current snapshot is empty, or
        // when the new payload is materially larger than what we have.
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

  // Memoize bot symbols map to prevent unnecessary fee fetching
  const botSymbolsMap = useMemo(() => {
    const symbolsMap = new Map<string, Set<string>>();

    for (const bot of (dcaBots || []).filter(
      (b) => b.status !== 'closed' && b.status !== 'archive'
    )) {
      const exchangeUuid = bot.exchangeUUID;
      if (!exchangeUuid) continue;

      for (const symbolEntry of bot.symbol || []) {
        const symbol = symbolEntry.value?.symbol;
        if (!symbol) continue;

        if (!symbolsMap.has(exchangeUuid)) {
          symbolsMap.set(exchangeUuid, new Set());
        }
        symbolsMap.get(exchangeUuid)?.add(symbol);
      }
    }

    return symbolsMap;
  }, [dcaBots]);

  // Fetch fees for value calculations using the service
  useEffect(() => {
    if (botSymbolsMap.size === 0) {
      return;
    }

    // Use the service to fetch fees with automatic caching
    fetchMultipleFees({
      exchangeSymbolMap: botSymbolsMap,
      options: {
        debug: import.meta.env.DEV,
      },
    })
      .catch((error) => {
        logger.error('[TradingBots] Error fetching fees via service:', error);
      })
      .then((res) => {
        // Keep the previous state when the fees did not change: storing a new
        // array on every refetch re-rendered the page (and every card) each
        // time the bot list's identity changed, which could loop.
        const next = toSortedFeeRows(res || []);
        setAllFees((prev) => (sameFeeRows(prev, next) ? prev : next));
      });
  }, [botSymbolsMap, tokens?.accessToken, fetchMultipleFees]);

  // Debounce dcaBots changes to prevent excessive re-renders
  /* const [dcaBots, setDebouncedDcaBots] = useState(dcaBots); */

  /* useEffect(() => {
    if (dcaBots.length && !dcaBots.length) {
      setDebouncedDcaBots(dcaBots);
    }
    const timer = setTimeout(() => {
      // Only update if there are meaningful changes to avoid unnecessary updates
      const hasChanges =
        dcaBots.length !== dcaBots.length ||
        dcaBots.some((bot, index) => {
          const existingBot = dcaBots[index];
          return (
            !existingBot ||
            bot._id !== existingBot._id ||
            bot.status !== existingBot.status ||
            bot.profit?.totalUsd !== existingBot.profit?.totalUsd ||
            bot.usage?.current?.quote !== existingBot.usage?.current?.quote
          );
        });

      if (hasChanges) {
        setDebouncedDcaBots(dcaBots);
      }
    }, 1000); // Increased debounce time to 1 second

    return () => clearTimeout(timer);
  }, [dcaBots, dcaBots]); */

  // Create stable, throttled dependencies for bot transformation
  // Instead of separate state for each dependency, use a single combined state
  const [stableDependencies, setStableDependencies] = useState(() => ({
    prices: memoizedPrices,
    fees: allFees,
    exchanges: memoizedUserExchanges,
    lastUpdated: Date.now(),
  }));

  // Combine all dependency updates into a single, debounced update
  useEffect(() => {
    const timer = setTimeout(() => {
      // Only update if there are actual changes
      if (
        stableDependencies.prices !== memoizedPrices ||
        stableDependencies.fees !== allFees ||
        stableDependencies.exchanges !== memoizedUserExchanges
      ) {
        setStableDependencies({
          prices: memoizedPrices,
          fees: allFees,
          exchanges: memoizedUserExchanges,
          lastUpdated: Date.now(),
        });
      }
    }, 1500); // Increased debounce time to 1.5 seconds for better stability

    return () => clearTimeout(timer);
  }, [
    memoizedPrices,
    allFees,
    memoizedUserExchanges,
    stableDependencies.prices,
    stableDependencies.fees,
    stableDependencies.exchanges,
  ]);
  // Transform each bot with a per-bot memo: a bot keeps its previous output
  // object when its raw record, its own live-stats slice, and the shared deps
  // are all referentially unchanged. A live-stats tick bumps the whole
  // `liveBotStats` object reference, but only the ticking bot's slice actually
  // changes — so only that bot's card gets a fresh `item` and re-renders,
  // instead of the entire grid. See useStableBotTransforms.
  const transformBot = useCallback(
    (dcaBot: DCABot, slice: CalculatedBotStats | undefined) => {
      try {
        // Use stable references to prevent constant recalculations
        return transformDcaBotToBot(
          dcaBot,
          stableDependencies.fees,
          stableDependencies.prices,
          false,
          stableDependencies.exchanges,
          slice
        );
      } catch (error) {
        logger.error('[TradingBots] Error transforming bot:', {
          botId: dcaBot._id,
          error,
        });
        throw error;
      }
    },
    [stableDependencies]
  );

  const stableTransformedBots = useStableBotTransforms(
    dcaBots,
    (dcaBot) => dcaBot._id,
    (id) => liveBotStats[id],
    stableDependencies,
    transformBot
  );

  const transformedBots = useMemo(() => {
    // Server-paged rows arrive in the server's order; keep it.
    if (botListPaging.serverPaged) return stableTransformedBots;
    // Sort bots by creation date (newest first) by default. Copy first so the
    // per-bot cache's element references stay intact for the card memos.
    return [...stableTransformedBots].sort((a, b) => {
      const aCreated = a.createdAt ?? new Date(a.created || 0).getTime();
      const bCreated = b.createdAt ?? new Date(b.created || 0).getTime();
      return bCreated - aCreated;
    });
  }, [stableTransformedBots, botListPaging.serverPaged]);

  // Create a lookup map for original bot data to avoid repeated finds
  const botDataMap = useMemo(() => {
    const map = new Map();
    dcaBots.forEach((bot) => map.set(bot._id, bot));
    return map;
  }, [dcaBots]);

  // Date columns bucket and render their day in the ACCOUNT's zone, the same
  // boundary the daily-profit surfaces use — not the browser's.
  const accountTimeZone = useAccountTimeZone();
  // Define columns for the data table
  const columns: ColumnDef<ReturnType<typeof transformDcaBotToBot>>[] = useMemo(
    () => [
      {
        accessorKey: 'coinPair',
        header: 'COIN PAIR',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.coinPair,
          filterType: 'array',
          getFilterValue: (row: unknown) => {
            const bot = row as Record<string, unknown>;
            const pair = (bot['pair'] as string) || '';
            const symbolData = Array.isArray(bot['symbol'])
              ? (bot['symbol'] as unknown[])[0]
              : bot['symbol'];
            const symbolValue =
              symbolData &&
              typeof symbolData === 'object' &&
              'value' in (symbolData as Record<string, unknown>)
                ? (symbolData as Record<string, unknown>)['value']
                : symbolData;
            const sv = symbolValue as Record<string, unknown> | undefined;
            const symbol = (sv?.['symbol'] as string) || '';
            const baseAsset = (sv?.['baseAsset'] as string) || '';
            const quoteAsset = (sv?.['quoteAsset'] as string) || '';
            return [
              pair,
              symbol,
              baseAsset,
              quoteAsset,
              pair.replace('/', ''),
            ].filter(Boolean);
          },
        },
        cell: ({ row }) => {
          const bot = row.original;
          const originalBot = botDataMap.get(bot.id);

          // Get base and quote assets from bot data
          const symbolData = Array.isArray(bot.symbol)
            ? bot.symbol[0]
            : bot.symbol;
          const symbolValue =
            symbolData && 'value' in symbolData ? symbolData.value : symbolData;
          const baseAsset = symbolValue?.baseAsset;
          const quoteAsset = symbolValue?.quoteAsset;

          // Get symbols array from original bot settings
          const symbols = originalBot?.settings?.pair
            ? [originalBot.settings.pair].flat()
            : undefined;

          return (
            <CoinPair
              baseAsset={baseAsset}
              quoteAsset={quoteAsset}
              symbols={symbols}
              maxDisplay={3}
              iconSize="sm"
              showText={true}
              layout="horizontal"
            />
          );
        },
      },
      {
        accessorKey: 'name',
        header: 'NAME',
        meta: {
          filterType: 'textSelect',
          getOptionValue: (row: unknown) =>
            ((row as Record<string, unknown>)['name'] as string) || '',
          description: BOT_METRIC_DESCRIPTIONS.dca.name,
        },
        cell: ({ getValue, row }) => {
          const name = getValue() as string;
          const id = row.original.id as string;
          return <BotNameCell name={name} id={id} kind="dca" />;
        },
      },
      {
        accessorKey: 'strategy',
        header: 'STRATEGY',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.strategy,
          filterType: 'array',
          getFilterValue: (row: unknown) => {
            const bot = row as Record<string, unknown>;
            const settings = bot['settings'] as
              | Record<string, unknown>
              | undefined;
            return (settings?.['strategy'] as string) || '';
          },
        },
        cell: ({ getValue, row }) => {
          const strategy =
            (getValue() as string) || row.original.settings?.strategy || 'LONG';
          return (
            <StrategyChip
              strategy={strategy as StrategyEnum}
              size="xs"
              chipStyle="solid"
            />
          );
        },
        getGroupingValue: (row) => row.settings?.strategy || 'LONG',
        aggregatedCell: ({ row }) => {
          const strategy =
            (row.getGroupingValue('strategy') as string) || 'LONG';
          return (
            <div className="flex items-center gap-xs font-medium">
              <StrategyChip
                strategy={strategy as StrategyEnum}
                size="xs"
                chipStyle="solid"
              />
            </div>
          );
        },
      },
      {
        accessorKey: 'exchangeUUID',
        header: 'EXCHANGE',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.exchange,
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
        accessorKey: 'currentValue',
        header: 'CURRENT COST',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.currentCost,
          totalsMayLackValues: true,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        sortUndefined: 'last',
        cell: ({ getValue }) => {
          const cost = getValue() as number | undefined;
          if (!privacyMode && cost === undefined) return <NoLiveValue waiting />;
          return <span>{privacyMode ? '***' : formatUsd(cost ?? 0)}</span>;
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        accessorKey: 'positionValue',
        header: 'CURRENT VALUE',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.currentValue,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        sortUndefined: 'last',
        cell: ({ row }) => {
          if (row.original.unPnl === undefined) {
            return (
              <NoLiveValue waiting={row.original.currentValue === undefined} />
            );
          }
          if (row.original.isActive && row.original.loadedPrices === false) {
            return <Skeleton className="h-4 w-16" />;
          }
          const value = row.original.positionValue;
          if (value === undefined) {
            return <span className="text-muted-foreground">-</span>;
          }
          return (
            <PendingLiveValue pending={row.original.unPnlPending}>
              {privacyMode ? '***' : formatUsd(value)}
            </PendingLiveValue>
          );
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        accessorKey: 'maxValue',
        header: 'MAX COST',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.maxCost,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        cell: ({ getValue }) => {
          const cost = getValue() as number;
          return <span>{privacyMode ? '***' : formatUsd(cost)}</span>;
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
      },
      {
        accessorKey: 'totalProfitUsd',
        header: `REALIZED PNL, ${currency.symbol}`,
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.realizedPnl,
          filterType: 'number', reportingUsd: true,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        cell: ({ row }) => {
          const profit = row.original.totalProfitUsd ?? 0;
          const percentage = row.original.profitPerc ?? 0;
          return (
            <ProfitAndPerc
              value={profit}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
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
        accessorKey: 'profitPerc',
        header: 'REALIZED PNL, %',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.realizedPnlPerc,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          totalsValueFn: (row: DcaBotRow) => row.profitPerc ?? 0,
        },
        cell: ({ row }) => {
          const percentage = row.original.profitPerc ?? 0;
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
      },
      {
        accessorKey: 'unPnl',
        sortUndefined: 'last',
        header: 'UNREALIZED PNL',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.unrealizedPnl,
          totalsMayLackValues: true,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        cell: ({ row }) => {
          if (row.original.unPnl === undefined) {
            return (
              <NoLiveValue waiting={row.original.currentValue === undefined} />
            );
          }
          if (row.original.isActive && row.original.loadedPrices === false) {
            return <Skeleton className="h-4 w-16" />;
          }
          const value = row.original.unPnl ?? 0;
          const percentage = row.original.unPnlPerc ?? 0;
          return (
            <ProfitAndPerc
              value={value}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
              pending={row.original.unPnlPending}
            />
          );
        },
        footerValue: (value: number) => (
          <span
            className={
              privacyMode
                ? 'text-muted-foreground font-bold'
                : value >= 0
                  ? 'text-green-600 font-bold'
                  : 'text-red-600 font-bold'
            }
          >
            {privacyMode
              ? '***'
              : formatUsd(value)}
          </span>
        ),
      },
      {
        accessorKey: 'unPnlPerc',
        sortUndefined: 'last',
        header: 'UNREALIZED PNL, %',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.unrealizedPnlPerc,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          totalsMayLackValues: true,
          totalsValueFn: (row: DcaBotRow) =>
            row.unPnl === undefined ? NaN : (row.unPnlPerc ?? 0),
        },
        cell: ({ row }) => {
          if (row.original.unPnl === undefined) {
            return (
              <NoLiveValue waiting={row.original.currentValue === undefined} />
            );
          }
          if (row.original.isActive && row.original.loadedPrices === false) {
            return <Skeleton className="h-4 w-12" />;
          }
          const percentage = row.original.unPnlPerc ?? 0;
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
      },
      {
        accessorKey: 'avgDaily',
        header: 'AVG DAILY',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.avgDaily,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
        },
        aggregationFn: 'mean',
        cell: ({ row }) => {
          const daily = row.original.avgDaily ?? 0;
          const dailyPerc = row.original.avgDailyPerc ?? 0;
          return (
            <ProfitAndPerc
              value={daily}
              percentage={dailyPerc}
              privacyMode={privacyMode}
              chipPosition="bottom"
              size="sm"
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
        accessorKey: 'avgDailyPerc',
        header: 'AVG DAILY, %',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.avgDailyPerc,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          totalsValueFn: (row: DcaBotRow) => row.avgDailyPerc ?? 0,
        },
        cell: ({ row }) => {
          const percentage = row.original.avgDailyPerc ?? 0;
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
      },
      {
        id: 'netPnl',
        header: 'NET PNL',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.netPnl,
          totalsMayLackValues: true,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        sortUndefined: 'last',
        accessorFn: (row) => {
          if (row.unPnl === undefined) return undefined;
          const totalProfit = row.totalProfitUsd ?? 0;
          return totalProfit + row.unPnl;
        },
        cell: ({ row }) => {
          if (row.original.unPnl === undefined) {
            return (
              <NoLiveValue waiting={row.original.currentValue === undefined} />
            );
          }
          if (row.original.isActive && row.original.loadedPrices === false) {
            return <Skeleton className="h-4 w-16" />;
          }
          const totalProfit = row.original.totalProfitUsd ?? 0;
          const unrealized = row.original.unPnl ?? 0;
          const netPnl = totalProfit + unrealized;
          const cost = row.original.currentValue || row.original.maxValue || 0;
          const percentage = cost > 0 ? (netPnl / cost) * 100 : 0;
          return (
            <ProfitAndPerc
              value={netPnl}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
              pending={row.original.unPnlPending}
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
        id: 'netPnlPercentage',
        header: 'NET PNL, %',
        meta: {
          description: BOT_METRIC_DESCRIPTIONS.dca.netPnlPerc,
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          // Rows without a live unrealized P&L have no net % yet (accessor
          // returns undefined); the footer shows how many it covers.
          totalsMayLackValues: true,
        },
        sortUndefined: 'last',
        accessorFn: (row) => {
          if (row.unPnl === undefined) return undefined;
          const totalProfit = row.totalProfitUsd ?? 0;
          const unrealized = row.unPnl;
          const netPnl = totalProfit + unrealized;
          const cost = row.currentValue || row.maxValue || 0;
          return cost > 0 ? (netPnl / cost) * 100 : 0;
        },
        cell: ({ row }) => {
          if (row.original.unPnl === undefined) {
            return (
              <NoLiveValue waiting={row.original.currentValue === undefined} />
            );
          }
          if (row.original.isActive && row.original.loadedPrices === false) {
            return <Skeleton className="h-4 w-12" />;
          }
          const totalProfit = row.original.totalProfitUsd ?? 0;
          const unrealized = row.original.unPnl ?? 0;
          const netPnl = totalProfit + unrealized;
          const cost = row.original.currentValue || row.original.maxValue || 0;
          const percentage = cost > 0 ? (netPnl / cost) * 100 : 0;
          return (
            <PendingLiveValue pending={row.original.unPnlPending}>
              <ProfitLossPercChip value={percentage} size="sm" />
            </PendingLiveValue>
          );
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
      },
      {
        accessorKey: 'annualizedReturn',
        header: 'ANNUALIZED RETURN',
        meta: {
          filterType: 'number',
          description: BOT_METRIC_DESCRIPTIONS.dca.annualizedReturn,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
          totalsValueFn: (row: DcaBotRow) => row.annualizedReturn ?? 0,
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
            />
          );
        },
        footerValue: (value: number) => renderPnlPercFooter(value, privacyMode),
      },
      {
        accessorKey: 'workingTime',
        header: 'TRADING TIME',
        meta: {
          filterType: 'number',
          filterUnit: 'days',
          getNumericFilterValue: (row: unknown) =>
            durationTextToDays((row as { workingTime?: string }).workingTime),
          description: BOT_METRIC_DESCRIPTIONS.dca.tradingTime,
        },
      },
      {
        accessorKey: 'created',
        header: 'CREATED',
        meta: {
          filterType: 'date',
          description: BOT_METRIC_DESCRIPTIONS.dca.created,
        },
        cell: ({ row }) => {
          const created = row.original.created;
          if (!created) return 'N/A';
          const date = new Date(created);
          return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: accountTimeZone,
          });
        },
      },
      {
        accessorKey: 'status',
        header: 'STATUS',
        meta: {
          filterType: 'array',
          description: BOT_METRIC_DESCRIPTIONS.dca.status,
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
            <StatusChip
              status={status}
              size="xs"
              chipStyle="soft"
              tooltip={tooltip}
              botId={row.original._id}
            />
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
        accessorKey: 'usage',
        // Sort/filter on the numeric `usageTotal` percentage, not the nested
        // `usage` object that `accessorKey: 'usage'` would otherwise resolve to.
        accessorFn: (row) => row.usageTotal || 0,
        header: 'USAGE',
        meta: {
          filterType: 'number',
          description: BOT_METRIC_DESCRIPTIONS.dca.usage,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'average',
        },
        cell: ({ row }) => (
          <BotUsageCell
            botId={row.original.id}
            usageTotal={row.original.usageTotal}
            dealType="dca"
          />
        ),
        footerValue: (value: number) => (
          <span className="font-bold">{`${value.toFixed(0)}%`}</span>
        ),
      },
      {
        accessorKey: 'deals',
        accessorFn: (row) => (row as DCABot).dealsInBot.all || 0,
        header: 'DEALS',
        meta: {
          filterType: 'number',
          description: BOT_METRIC_DESCRIPTIONS.dca.deals,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        cell: ({ row }) => {
          const totalDeals = (row.original as DCABot).dealsInBot.all;
          const activeDeals = (row.original as DCABot).dealsInBot.active;
          return (
            <div className="text-center">
              <div>Active: {activeDeals || 0}</div>
              <div>Total: {totalDeals || 0}</div>
            </div>
          );
        },
        footerValue: (value: number) => (
          <span className="font-bold">{Math.round(value)}</span>
        ),
      },
      {
        accessorKey: 'cost',
        // Bots that released their credits sort/filter as 0 (spec 128).
        accessorFn: (row) => creditsInUse(row) ?? 0,
        header: 'CREDITS IN USE',
        meta: {
          filterType: 'number',
          description: BOT_METRIC_DESCRIPTIONS.dca.creditsCost,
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
        meta: { description: BOT_METRIC_DESCRIPTIONS.dca.botId },
        cell: ({ row }) => {
          const value = row.original.id;
          if (!value) return <span className="text-muted-foreground">—</span>;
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
              kind="dca"
            />
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 56,
      },
    ],
    [botDataMap, privacyMode, accountTimeZone, formatUsd, currency]
  );
  // Server mode only honours sorts/filters with a server field.
  const serverColumns = useMemo(() => {
    // Registered columns go just before Actions.
    const at = columns.findIndex((c) => c.id === 'actions');
    const all = [
      ...columns.slice(0, at),
      ...(extensionColumns as typeof columns),
      ...columns.slice(at),
    ];
    return withServerFields(all, DCA_BOT_SERVER_FIELDS);
  }, [columns, extensionColumns]);

  // Apply advanced filtering with archive support
  const filteredData = useMemo(() => {
    let filtered = transformedBots;

    // No need for archive filtering here - handled by API query based on showArchived

    // Filter by status
    if (activeFilters.status.length > 0) {
      filtered = filtered.filter((bot) =>
        activeFilters.status.includes(bot.status)
      );
    }

    // Filter by exchange
    if (activeFilters.exchange.length > 0) {
      filtered = filtered.filter(
        (bot) =>
          activeFilters.exchange.includes(bot.exchange) ||
          activeFilters.exchange.includes(bot.exchangeUUID || '')
      );
    }

    // Filter by strategy
    if (activeFilters.strategy.length > 0) {
      filtered = filtered.filter((bot) =>
        activeFilters.strategy.includes(
          bot.settings.strategy || StrategyEnum.long
        )
      );
    }

    // Filter by profitability
    if (activeFilters.profitability === 'profitable') {
      filtered = filtered.filter((bot) => bot.totalProfitUsd > 0);
    } else if (activeFilters.profitability === 'losing') {
      filtered = filtered.filter((bot) => bot.totalProfitUsd < 0);
    }

    return filtered;
  }, [transformedBots, activeFilters]);

  // Put starred bots first (subscribe to starred ids for reactivity)
  const starredBotIds = useStarredBotsStore((s) => s.starredBotIds);
  const orderedFilteredData = useMemo(() => {
    // Server-paged: the server's order is the order (starred-first would
    // reshuffle only the visible page and read as a wrong sort).
    if (botListPaging.serverPaged) return filteredData;
    return [...filteredData].sort((a, b) => {
      const aStar = starredBotIds.has(a.id) ? 0 : 1;
      const bStar = starredBotIds.has(b.id) ? 0 : 1;
      if (aStar !== bStar) return aStar - bStar;

      const aCreated = a.createdAt ?? new Date(a.created || 0).getTime();
      const bCreated = b.createdAt ?? new Date(b.created || 0).getTime();
      return bCreated - aCreated;
    });
  }, [filteredData, starredBotIds, botListPaging.serverPaged]);

  useRenderTelemetry('TradingBotsPage', () => ({
    filteredCount: orderedFilteredData.length,
    viewMode: currentViewMode,
  }));

  // Count active filters

  // Filter functionality is now handled by the native QuickFilterBar component

  // Use real statistics data instead of mock
  const statsData = useMemo(
    () => ({
      closedTrades,
      profit,
      accumulatedProfit,
      profitByDay,
      activeBots,
      totalBots,
      activeDeals,
      profitableBots,
      successRate,
      bestBot,
      capitalMetrics,
      exchangeDistribution,
      exchangeCount,
      botListStats: statsSummary.botListStats,
    }),
    [
      closedTrades,
      profit,
      accumulatedProfit,
      profitByDay,
      activeBots,
      totalBots,
      activeDeals,
      profitableBots,
      successRate,
      bestBot,
      capitalMetrics,
      exchangeDistribution,
      exchangeCount,
      statsSummary.botListStats,
    ]
  );

  // Shared drawer-bot resolution: list lookup + by-id fallback (archived/share
  // bots) + sticky-through-refetch, all in one place for every bot page.
  const drawerBot = useDrawerBot({
    selectedBotId: selectedBot,
    listBots: transformedBots,
    type: BotTypesEnum.dca,
    shareId,
    listLoading: botsLoading,
    transformRaw: (raw) =>
      transformDcaBotToBot(
        raw as DCABot,
        [],
        // The cloud has no server value to fall back on, so price it here.
        IS_CLOUD ? stableDependencies.prices : [],
        false,
        [],
        undefined
      ),
    transformKey: IS_CLOUD ? stableDependencies.prices : undefined,
  });
  const selectedBotData = drawerBot.bot;

  // Redirect to the list only when the bot is genuinely not found (already
  // accounts for the by-id fallback + share mode).
  useEffect(() => {
    if (!shareId && drawerBot.notFound) {
      logger.warn(`[TradingBots] Bot ${selectedBot} not found, navigating back`);
      navigate('/bot', { replace: true });
    }
  }, [shareId, drawerBot.notFound, selectedBot, navigate]);

  // viewOnly mirrors main-dash useDCAPage.ts:1031 — true for any share-
  // link visitor, true for a logged-in user looking at someone else's
  // bot. Gates mutating actions in the drawer.
  const viewOnly = useMemo(() => {
    if (shareId) return true;
    if (!selectedBotData || !currentUser) return false;
    const ownerId = (drawerBot.rawBot as { userId?: string } | null)?.userId;
    if (!ownerId) return false;
    return ownerId !== currentUser.id;
  }, [shareId, selectedBotData, currentUser, drawerBot.rawBot]);
  const onCloseBot = useCallback(
    () => updateSelectedBot(null),
    [updateSelectedBot]
  );

  const handleCreateBot = useCallback(() => {
    navigate('/bot/new');
  }, [navigate]);

  const toggleArchived = useCallback(() => {
    setShowArchived((prev) => !prev);
  }, []);

  const handleRowClick = useCallback(
    (bot: ReturnType<typeof transformDcaBotToBot>) => {
      handleSelectBot(bot.id);
    },
    [handleSelectBot]
  );

  // Bulk toolbar: entries, confirmation and per-bot run from the registry.
  const toBulkRef = useCallback(
    (row: ReturnType<typeof transformDcaBotToBot>) =>
      toBotRef(getOriginalBot(row.id) ?? row, 'dca'),
    [getOriginalBot]
  );
  const bulk = useBulkBotRunner(toBulkRef);

  const getRowId = useCallback(
    (bot: ReturnType<typeof transformDcaBotToBot>) => bot.id,
    []
  );

  const customToolbarActions = useMemo(
    () => (
      <>
        <Button
          variant={showArchived ? 'default' : 'ghost'}
          size="sm"
          onClick={toggleArchived}
          className="h-9 gap-2 px-3"
          title={showArchived ? 'Show Active Bots' : 'Show Archived Bots'}
        >
          <Archive className="h-4 w-4" />
          <span>Archived</span>
        </Button>
      </>
    ),
    [showArchived, toggleArchived]
  );
  const customToolbarActionsCompact = useMemo(
    () => (
      <>
        <Button
          variant={showArchived ? 'default' : 'ghost'}
          size="icon"
          onClick={toggleArchived}
          className="h-9 w-9"
          title={showArchived ? 'Show Active Bots' : 'Show Archived Bots'}
          aria-label={showArchived ? 'Show active bots' : 'Show archived bots'}
        >
          <Archive className="h-4 w-4" />
        </Button>
      </>
    ),
    [showArchived, toggleArchived]
  );

  // ----- Deals tab -----
  // `?view=deals` is the source of truth for the page-level Bots/Deals
  // toggle so reloads and deep links land on the right view. Absence of
  // the param means the default Bots view. (Legacy `?view=<botId>` links
  // are redirected by the migration effect near the top of the component.)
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

  // Drive the deal fetch by the widget's open/closed toggle. Without this the
  // backend defaults to open-only and the Closed view is always empty.
  const [dealsStatus, setDealsStatus] = useState<'open' | 'closed'>('open');

  // Server-paged for large accounts, and as soon as the first window of
  // deals comes back capped (never a silent subset).
  // The bots' pairs, so the Symbol filter of a server-paged list also offers
  // pairs whose deals are older than the loaded window.
  const dealsTablePairs = useMemo(
    () =>
      canonicalDcaBots.flatMap((b) =>
        b.settings?.pair ? [b.settings.pair].flat() : []
      ),
    [canonicalDcaBots]
  );
  const dealsTableBotNames = useMemo(
    () => canonicalDcaBots.map((b) => b.settings?.name ?? '').filter(Boolean),
    [canonicalDcaBots]
  );
  const dealsTable = useDealTablePaging({
    status: dealsStatus,
    terminal: false,
    tableId: `dca-bot-deals-trades-${dealsStatus}`,
    pairs: dealsTablePairs,
    botNames: dealsTableBotNames,
  });
  const dcaDealsForTab = dealsTable.deals;

  // Transform DCA deals to OpenTrade[] for the OpenOrdersWidget
  const dcaDealsAsOpenTrades = useMemo(() => {
    if (!dcaDealsForTab || dcaDealsForTab.length === 0) return [];
    return dcaDealsForTab.map(dcaDealToOpenTrade);
  }, [dcaDealsForTab]);

  const customToolbarActionsOverflow = useMemo(
    () => ({
      menuLabel: showArchived ? 'Show Active Bots' : 'Show Archived Bots',
      menuIcon: Archive,
      onMenuClick: toggleArchived,
    }),
    [showArchived, toggleArchived]
  );

  // Only show the loading skeleton on first load (no cached data present)
  if ((botsLoading || statsLoading) && dcaBots.length === 0) {
    return (
      <MainLayout pageTitle="Trading Bots" activePage="/bot">
        <BotsSkeleton
          title="Loading Trading Bots"
          description="Fetching your bot data and performance metrics..."
          statCount={5}
          statColumns={TRADING_BOTS_SKELETON_STAT_COLUMNS}
        />
      </MainLayout>
    );
  }

  // Only replace the whole page when there is genuinely nothing to show.
  //
  // The list is hydrated from a persisted store, so a failed *refetch* normally
  // still has a complete set of bots behind it. Blanking that to a bare error
  // string threw away the user's entire page for a transient backend blip and
  // read as breakage — observed 2026-08-06 during a bot-worker restart, where
  // the backend was fine and the bots were all trading. If we have bots, show
  // them; the data is a few seconds stale at worst.
  if (botsError && !dcaBots?.length) {
    // Prefer the real reason. The query layer already produces a specific,
    // calm message for the restart case ("The bot service may be busy or
    // restarting — please try again in a moment"), which is far more use than
    // a generic failure line.
    const reason =
      botsErrorObj?.message?.trim() || 'Error loading trading bots';

    return (
      <MainLayout pageTitle="Trading Bots" activePage="/bot">
        <WidgetContainer layout="flex" verticalGap>
          <Widget className="p-sm text-card-foreground" noPadding>
            <div className="space-y-sm">
              <h1 className="text-2xl font-bold">Trading Bots</h1>
              <p className="text-muted-foreground">{reason}</p>
              <p className="text-sm text-muted-foreground">
                Your bots keep trading regardless — this only affects loading
                the list here.
              </p>
              <Button variant="outline" size="sm" onClick={() => refetchBots()}>
                Retry
              </Button>
            </div>
          </Widget>
        </WidgetContainer>
      </MainLayout>
    );
  }

  // Share-mode: render ONLY the shared bot's drawer. Skip the list,
  // stats cards, create button — all of which would either expose
  // the visitor's data (now empty via the hook gate) or invite them
  // to mutate something the share link must not permit. MainLayout
  // itself short-circuits to SharedPageLayout in share mode, so the
  // outer chrome is already minimal.
  if (shareId) {
    return (
      <MainLayout pageTitle="Shared bot" activePage="/bot">
        {selectedBotData ? (
          <BotDetailsDrawer
            type={BotTypesEnum.dca}
            bot={selectedBotData}
            open={true}
            privacyMode={privacyMode}
            onClose={() => navigate('/bot')}
            viewOnly={true}
            ownerUserId={
              (drawerBot.rawBot as { userId?: string } | null)?.userId
            }
            fullWidth={true}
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
    <MainLayout pageTitle="Trading Bots" activePage="/bot">
      <Slot name="bot.listMounted" />
      <div className="h-full min-h-0 flex flex-col" data-tour="bot.list">
        <WidgetContainer
          layout="flex"
          verticalGap
          className="h-full min-h-0 flex-1"
        >
          {/* Enhanced Statistics Cards moved into header */}

          {/* Active Trading Bots - Full Height */}
          <motion.div
            {...TRADING_BOTS_WIDGET_MOTION}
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
                <div className="flex flex-col h-full min-h-[500px] md:h-auto md:flex-1">
                  <motion.div
                    className="shrink-0"
                    {...TRADING_BOTS_HEADER_MOTION}
                  >
                    {/* Small screens: title and New on the same row */}
                    <div className="flex items-center justify-between w-full sm:hidden">
                      <div className="flex items-center gap-xs">
                        <h2 className="font-semibold text-xl">Trading Bots</h2>
                        <StaleIndicator componentId="trading-bots" />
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

                      <div className="flex items-center gap-xs">
                        <TabsList className="w-auto!" fullWidth={false}>
                          <TabsTrigger value="bots">Bots</TabsTrigger>
                          <TabsTrigger value="deals">Deals</TabsTrigger>
                        </TabsList>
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
                            onClick={handleCreateBot}
                            className="fx-glow"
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
                        stats={statsData.botListStats}
                        privacyMode={privacyMode}
                        isLoading={botsLoading || statsLoading}
                        className="min-w-0 flex-1"
                      />
                      <Slot name="bots.list.actions" />
                    </div>

                    {/* Large screens: title, stats and button on a single row */}
                    <div className="hidden sm:grid sm:grid-cols-[auto_1fr_auto] sm:items-center w-full">
                      <div className="flex items-center gap-xs">
                        <h2 className="font-semibold text-xl">Trading Bots</h2>
                        <StaleIndicator componentId="trading-bots" />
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

                      <div className="min-w-0 flex justify-end px-md">
                        <BotListStatsBoxes
                          stats={statsData.botListStats}
                          privacyMode={privacyMode}
                          isLoading={botsLoading || statsLoading}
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
                              <Plus className="w-4 h-4" />
                              New
                            </MotionButton>
                          </span>
                        ) : (
                          <MotionButton
                            variant="default"
                            onClick={handleCreateBot}
                            className="fx-glow"
                          >
                            <Plus className="w-4 h-4" />
                            New
                          </MotionButton>
                        )}
                      </div>
                    </div>
                  </motion.div>

                  {/* Advanced Filters Panel moved to after DataTable */}

                  <TabsContent
                    value="bots"
                    className="flex-1 min-h-[400px] overflow-hidden mt-0"
                  >
                    {/* Data Table with Card View - Full Height */}
                    <motion.div
                      className="flex-1 min-h-[400px] overflow-hidden md:h-full"
                      {...TRADING_BOTS_TABLE_MOTION}
                    >
                      <TradingBotsCardContext.Provider value={cardContextValue}>
                        <DataTable
                          tableId="trading-bots"
                          columns={serverColumns}
                          serverSide={botListPaging.serverSide}
                          data={orderedFilteredData}
                          enableGlobalFilter={true}
                          enableColumnFilters={true}
                          enableSorting={true}
                          enableColumnVisibility={true}
                          defaultColumnVisibility={{
                            ...TRADING_BOTS_DEFAULT_COLUMN_VISIBILITY,
                            ...botListColumnsHiddenByDefault(BotTypesEnum.dca),
                          }}
                          enableGrouping={true}
                          enableCardView={true}
                          defaultView="cards"
                          defaultPinnedColumns={
                            TRADING_BOTS_DEFAULT_PINNED_COLUMNS
                          }
                          showPagination={true}
                          cardComponent={BotCardWrapper}
                          cardViewBreakpoints={
                            TRADING_BOTS_CARD_VIEW_BREAKPOINTS
                          }
                          cardViewGap={16}
                          emptyReplacesBody={
                            !showArchived && !readOnly && transformedBots.length === 0
                          }
                          emptyContent={
                            showArchived || readOnly || transformedBots.length > 0 ? (
                              <EmptyState
                              size="page"
                              icon={<Bot className="w-6 h-6" />}
                              title={
                                showArchived
                                  ? 'No archived DCA bots'
                                  : 'No DCA bots yet'
                              }
                              description={
                                showArchived
                                  ? 'Bots you archive move here. Un-archive one to bring it back to your active list.'
                                  : 'DCA bots dollar-cost-average into a position and take profit at your defined targets. Create one to start trading.'
                              }
                              action={
                                showArchived
                                  ? {
                                      label: 'Back to active bots',
                                      onClick: toggleArchived,
                                    }
                                  : readOnly
                                    ? undefined
                                    : {
                                        label: 'Create DCA bot',
                                        onClick: handleCreateBot,
                                        icon: <Plus className="w-5 h-5" />,
                                      }
                              }
                              secondaryAction={
                                showArchived
                                  ? undefined
                                  : {
                                      label: 'View archived bots',
                                      onClick: toggleArchived,
                                    }
                              }
                            />
                            ) : (
                              <FeatureEmptyState
                                className="text-foreground"
                                icon={<Bot className="size-6" />}
                                title="Buy the dips, sell the rips"
                                subtitle="DCA bots average into every dip with DCA orders and close at your take-profit, around the clock."
                                highlights={[
                                  { icon: <ArrowDownToLine />, label: 'DCA orders on dips' },
                                  { icon: <Target />, label: 'Take profit & stop loss' },
                                  { icon: <Activity />, label: 'Indicator & webhook entries' },
                                ]}
                                action={{
                                  label: 'Create DCA bot',
                                  onClick: handleCreateBot,
                                  icon: <Plus />,
                                }}
                                video={{
                                  url: 'https://youtu.be/dKXa_PLhcbU',
                                  title: 'How DCA bots work',
                                }}
                              >
                                <Slot name="bots.list.empty-strategies" botType="dca" />
                              </FeatureEmptyState>
                            )
                          }
                          className="h-full min-h-[400px]"
                          onViewModeChange={setCurrentViewMode}
                          enableQuickFilterBar={true}
                          quickFilterBarStorageKey="trading-bots-filters"
                          betweenToolbarAndContent={null}
                          onRowClick={handleRowClick}
                          getRowId={getRowId}
                          bulkActions={bulk.bulkActions}
                          firstToolbarActions={null}
                          customToolbarActions={customToolbarActions}
                          customToolbarActionsCompact={
                            customToolbarActionsCompact
                          }
                          customToolbarActionsOverflow={
                            customToolbarActionsOverflow
                          }
                          // New button moved to widget header - remove DataTable overflow entry
                        />

                        {bulk.dialogs}
                      </TradingBotsCardContext.Provider>
                    </motion.div>
                  </TabsContent>

                  <TabsContent
                    value="deals"
                    className="flex-1 min-h-[400px] overflow-hidden mt-0"
                  >
                    <OpenOrdersWidget
                      pinHeaderOnPageScroll
                      widgetId="dca-bot-deals"
                      data={{ trades: dcaDealsAsOpenTrades }}
                      rawDeals={dcaDealsForTab}
                      serverPaging={dealsTable.serverPaging}
                      exportDealToTrade={dcaDealToOpenTrade}
                      enableStatusToggle={true}
                      onStatusFilterChange={setDealsStatus}
                      privacyMode={privacyMode}
                    />
                  </TabsContent>
                </div>
              </Tabs>
            </Widget>
          </motion.div>

          {/* Bot Details Drawer - OPTIMIZED: Single shared drawer instead of one per bot */}
          {selectedBotData && (
            <BotDetailsDrawer
              type={BotTypesEnum.dca}
              bot={selectedBotData}
              open={true}
              privacyMode={privacyMode}
              onClose={onCloseBot}
              viewOnly={viewOnly}
              ownerUserId={
                (drawerBot.rawBot as { userId?: string } | null)?.userId
              }
            >
              {/* Empty trigger - drawer is controlled by URL parameters */}
              <div />
            </BotDetailsDrawer>
          )}
        </WidgetContainer>
      </div>
    </MainLayout>
  );
};

export default TradingBots;
