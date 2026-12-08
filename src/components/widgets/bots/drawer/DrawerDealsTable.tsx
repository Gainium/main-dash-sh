/* eslint-disable @typescript-eslint/no-explicit-any */
// Usage: bot details drawer deals table (active/closed tabs) rendered via DrawerWidgetRenderer.
// Not used by the Trading page or the Trading Terminal; those use OpenOrdersWidget.
import { dealStartBlockedSummary } from '@/lib/utils/dealStartBlocked';
import {
  activeDealOrderBlock,
  dealOrderBlockedSummary,
} from '@/lib/utils/dealOrderBlocked';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { Tooltip as HelpTooltip } from '@/components/ui/tooltip';
import type { DrawerBot } from '@/types/bots/drawer';
import type { ColumnDef } from '@tanstack/react-table';
import {
    Handshake,
    MoreHorizontal,
    PauseCircle,
    Plus,
    Square,
} from 'lucide-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBotSpecificDeals } from '../../../../hooks/useBotSpecificDeals';
/* import { useComboBots } from '../../../../hooks/useComboBots'; */
import {
/* useComboDeals, */ type ComboDeal,
} from '../../../../hooks/useComboDeals';
/* import { useHedgeDeals } from '../../../../hooks/useHedgeDeals'; */
import { formatNumber } from '@/utils/numberFormatter';
import { useReportingCurrency } from '@/hooks/useReportingCurrency';
import { formatPairPrice } from '@/utils/formatters';
import { ResponsiveAmount } from '@/components/ui/ResponsiveAmount';
import { getPrecision } from '@/features/trading-terminal/components/exchangeOrderColumns';
import { findTradingPair } from '@/utils/pairs';
import { useTradingPairsDataStore } from '@/stores/tradingPairsDataStore';
import { logger } from '../../../../lib/loggerInstance';
import { toast } from '../../../../lib/toast';
import {
    BotTypesEnum,
    DCADealStatusEnum,
    type DCABot,
    type DCADeals,
} from '../../../../types';
import { TradeCard } from '../../../trades/TradeCard';
/* import { TradeDetailDrawer } from '../../../trades/TradeDetailDrawer'; */
import { buildDealBulkActions } from '@/features/deals/actions/dealActionRegistry';
import { DealActionsContext } from '@/features/deals/actions/dealActionsContext';
import { DealActionsMenu } from '@/features/deals/actions/DealActionsMenu';
import { dealRefFromTrade } from '@/features/deals/actions/dealRef';
import { useDealActionHost } from '@/features/deals/actions/useDealActionHost';
import getLatestPrices, { getLocalPrices } from '@/helper/price';
import { useUserFees } from '@/hooks/useUserFeesService';
import {
    calculateDealNetPnl,
    calculateDealOpenPnl,
    calculatePnlPercentage,
    calculatePnlPercentageNullable,
    dealGridProfitPercentageSortValue,
    dealPercentStringSortValue,
    dealWorkingTimeSortValue,
    isMetricUnavailable,
    toDealSortEpochMs,
    toSortableMetricValue,
} from '@/lib/utils/tradingMetrics';
import { useAuthStore } from '@/stores/authStore';
import type { ViewOrder } from '@/types/bots';
import { transformDealToTrade, type TransformedTrade } from '@/types/dcaDeal';
import { TrailingBadge } from '@/components/trades/TrailingBadge';
import {
  DealClosedOutsideBadge,
  DealProfitUnknown,
} from '@/components/trades/DealClosedOutsideBadge';
import {
  dealClosedOutside,
  isDealProfitUnknown,
} from '@/lib/utils/dealClosedOutside';
import { Button } from '../../../ui/button';
import {
    ProfitAndPerc,
    ProfitLossPercChip,
    StatusChip,
    StrategyChip,
} from '../../../ui/chip';
import { PendingLiveValue } from '../../../ui/pending-live-value';
import { DataTable, type BulkAction } from '../../../ui/data-table/data-table';
import { DualArcProgressGauge } from '../../../ui/DualArcProgressGauge';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '../../../ui/select';
import { Skeleton } from '../../../ui/skeleton';
import {
  useDealPositionValues,
  type DealPositionRef,
} from '@/hooks/useDealPositionValues';
import { cn } from '@/lib/utils';
import CoinPair from '../../../widgets/shared/CoinPair';
import { Slot } from '../../../../lib/extensions';
import { DealOrdersDialog } from '../../../widgets/shared/DealOrdersDialog';
import { useDealOrders } from '@/hooks/useDealOrders';
import { splitDealOrders } from '@/utils/orders/viewOrder';
import { SYMBOL_COLUMN_FILTER_META } from '../../../widgets/shared/symbolColumnFilterMeta';
import { DealsLoadingIndicator } from './DealsLoadingIndicator';
import { DrawerSection } from './DrawerSection';
import { useLargeAccount } from '../../../../hooks/useLargeAccount';
import { useShareContext } from '../../../../hooks/useShareContext';
import { DealLevelsText } from '@/components/deals/DealLevelsText';
import { useOpenBotDeal } from '@/components/deals/useOpenBotDeal';
import {
  createDealNavList,
  type DealNavList,
} from '@/features/deals/detail/dealNavigation';
import { useDealTablePaging } from '../../../../hooks/useDealTablePaging';
import {
  DRAWER_CLOSED_DEAL_SERVER_FIELDS,
  DRAWER_OPEN_DEAL_SERVER_FIELDS,
} from '../../../../lib/botList/dealListServerFields';
import { withServerFields } from '../../../ui/data-table/serverSide';

const DRAWER_TOTALS_COLUMNS = {
  cost: 'cost',
  realizedProfitUsd: 'realizedPnl',
  unrealizedProfitNet: 'unrealizedPnl',
};
/** The selected deal, for the cards: their component identity must not change. */
const SelectedDealContext = React.createContext<string | null>(null);

interface TradeCardWrapperProps {
  item: TransformedTrade;
  index: number;
  onTradeSelect?: (trade: any) => void;
  privacyMode?: boolean;
  botType: BotTypesEnum;
}

const TradeCardWrapper = React.memo<TradeCardWrapperProps>(
  ({
    item,
    onTradeSelect,
    privacyMode = false,
    botType,
  }) => {
    const handleClick = onTradeSelect ? () => onTradeSelect(item) : undefined;

    const selected = React.useContext(SelectedDealContext) === item?.id;

    if (!item) return null;

    return (
      <TradeCard
        trade={item}
        enableEnhancedView={true}
        showChart={item.active}
        privacyMode={privacyMode}
        botType={botType}
        // The card's default surface (surface-muted ≈ the effective glass
        // panel color) all but vanishes inside the drawer — it's meant to
        // contrast against the darker page canvas, not a translucent surface-2
        // sheet. Lift it onto the solid "floating" surface (surface-2) + a
        // shadow so it reads as a raised card. Elevation/surface, not a border.
        // `!` overrides the inline background the card's `position` prop sets.
        className={cn(
          'bg-popover! shadow-md',
          selected && 'deal-selected outline-2 -outline-offset-2 outline-primary'
        )}
        {...(handleClick && { onClick: handleClick })}
      />
    );
  },
  (prevProps, nextProps) => {
    // Custom comparison: only rerender if item data changed (not reference)
    if (!prevProps.item || !nextProps.item) {
      return prevProps.item === nextProps.item;
    }
    return (
      prevProps.item.id === nextProps.item.id &&
      prevProps.item.pnl === nextProps.item.pnl &&
      prevProps.item.usagePercentage === nextProps.item.usagePercentage &&
      prevProps.privacyMode === nextProps.privacyMode &&
      prevProps.onTradeSelect === nextProps.onTradeSelect
    );
  }
);

TradeCardWrapper.displayName = 'TradeCardWrapper';

const transformedTradePosition = (t: TransformedTrade): DealPositionRef => ({
  active: t.active,
  size: Number(t.size || 0),
  symbol: typeof t.symbol === 'string' ? t.symbol : t.symbol.symbol,
  exchange: t.exchange,
  quoteAsset: typeof t.symbol === 'string' ? '' : t.symbol.quoteAsset,
});

export interface DrawerDealsTableProps {
  widgetId: string;
  botId?: string;
  bot?: DrawerBot;
  privacyMode?: boolean;
  onTradeSelect?: (trade: any, list?: DealNavList<TransformedTrade>) => void;
  /** Which list shows first (Back from a closed deal returns to Closed). */
  initialTab?: 'active' | 'closed';
  /** Scroll the selected deal into view once it is listed (Back from details). */
  revealSelected?: boolean;
  symbol?: string | null;
  setSymbol?: React.Dispatch<React.SetStateAction<string | null>>;
  completedOrders?: ViewOrder[];
  pendingOrders?: ViewOrder[];
  /** `pendingOrders` has loaded, so a deal missing its TP order there really
   *  has none resting (until then the TP cell makes no claim either way). */
  pendingOrdersReady?: boolean;
  onTradeChartSelect?: (
    trade: any,
    list?: DealNavList<TransformedTrade>
  ) => void;
  onEditDeal?: (deal: DCADeals[]) => void;
  /** Externally selected deal ID (e.g. auto-selected by parent) */
  externalSelectedDealId?: string | null;
  /**
   * Deep-link target: open this deal once when it appears in the loaded set.
   * The parent owns this as a one-shot (it goes null after `onAutoOpenHandled`)
   * so a remount of this list after Back/Close can't re-open the deal.
   */
  autoOpenDealId?: string | null;
  /** Called once the `autoOpenDealId` deal has been opened. */
  onAutoOpenHandled?: () => void;
}

const LOG_PREFIX = 'DrawerDealsTable';

/** A deal row's symbol as the plain string the Pair column filters on. */
const drawerDealSymbol = (row: unknown): string => {
  const symbol = (row as TransformedTrade).symbol;
  return (typeof symbol === 'string' ? symbol : symbol?.symbol) || '';
};

export const DrawerDealsTable: React.FC<DrawerDealsTableProps> = ({
  widgetId,
  botId,
  bot,
  privacyMode = false,
  onTradeSelect: _onTradeSelect,
  initialTab = 'active',
  revealSelected = false,
  symbol,
  setSymbol,
  completedOrders = [],
  pendingOrders = [],
  pendingOrdersReady = false,
  onTradeChartSelect,
  onEditDeal,
  externalSelectedDealId,
  autoOpenDealId,
  onAutoOpenHandled,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedChartDealId, setSelectedChartDealId] = useState<string | null>(
    externalSelectedDealId ?? null
  );

  // Sync with externally selected deal (e.g. auto-selected by parent before this tab mounted)
  useEffect(() => {
    if (externalSelectedDealId && externalSelectedDealId !== selectedChartDealId) {
      setSelectedChartDealId(externalSelectedDealId);
    }
  }, [externalSelectedDealId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The rows as shown (filtered, searched, sorted), frozen into the details
  // view's deal navigation when one opens.
  const shownRowsRef = useRef<TransformedTrade[]>([]);
  const onFilteredRowsChange = useCallback((rows: TransformedTrade[]) => {
    shownRowsRef.current = rows;
  }, []);
  const buildNavListRef = useRef<
    () => DealNavList<TransformedTrade> | undefined
  >(() => undefined);
  const onTradeSelect = useCallback(
    (trade: TransformedTrade, onlyChart = false) => {
      setSelectedChartDealId(trade.id);
      // `onlyChart` plots the deal's entry/exit on the drawer chart instead of
      // opening the deal details view. It's optional, so fall back to the
      // details view when no chart consumer is wired up — otherwise the click
      // would be a silent no-op.
      if (onlyChart && onTradeChartSelect) {
        // The drawer opens the details instead when it shows no chart.
        onTradeChartSelect(trade, buildNavListRef.current());
      } else {
        _onTradeSelect?.(trade, buildNavListRef.current());
      }
      const ts =
        typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol;
      if (ts !== symbol && setSymbol) {
        setSymbol(ts);
      }
    },
    [_onTradeSelect, setSymbol, symbol, onTradeChartSelect]
  );
  const [selectedTab, setSelectedTab] = React.useState<'active' | 'closed'>(
    initialTab
  );

  // State for orders dialog
  const [ordersDialogOpen, setOrdersDialogOpen] = useState(false);
  const [selectedDealForOrders, setSelectedDealForOrders] =
    useState<TransformedTrade | null>(null);

  // State for detail drawer
  /*  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [selectedDealForDrawer, setSelectedDealForDrawer] =
    useState<TransformedTrade | null>(null); */

  // Detect if this bot is a Combo bot
  /* const { bots: comboBots } = useComboBots({ paperContext: false }); */
  const isComboBot = React.useMemo(
    () => bot?.type === BotTypesEnum.combo,
    [bot?.type]
  );

  // Detect Hedge bot types

  const isHedgeCombo = useMemo(() => bot?.type === 'hedgeCombo', [bot?.type]);
  const { formatUsd } = useReportingCurrency();
  // The asset a deal's `profit.total` is in: the bot's profit currency.
  const botProfitBase =
    bot?.settings?.profitCurrency === 'base' ||
    !!(bot?.settings as { coinm?: boolean } | undefined)?.coinm;
  const dealProfitAsset = useCallback(
    (trade: TransformedTrade): string | undefined =>
      !bot?.settings?.profitCurrency || typeof trade.symbol === 'string'
        ? undefined
        : botProfitBase
          ? trade.symbol.baseAsset
          : trade.symbol.quoteAsset,
    [bot?.settings?.profitCurrency, botProfitBase]
  );
  const isComboLike = useMemo(
    () => isComboBot || isHedgeCombo,
    [isComboBot, isHedgeCombo]
  );

  // Helper function to check if a deal is active
  /* const isActiveDeal = useCallback((deal: DCADeals): boolean => {
    return [
      DCADealStatusEnum.error,
      DCADealStatusEnum.open,
      DCADealStatusEnum.start,
    ].includes(deal.status);
  }, []); */

  // Get active deals count for the bot
  const activeDealsCount = useMemo(() => {
    const dcaBot = bot as DCABot | undefined;
    return dcaBot?.dealsInBot?.active || 0;
  }, [bot]);

  const closedDealsCount = useMemo(() => {
    const dcaBot = bot as DCABot | undefined;
    return (dcaBot?.dealsInBot?.all || 0) - (dcaBot?.dealsInBot?.active || 0);
  }, [bot]);

  const {
    openNewDeal: handleOpenNewDeal,
    isPending: isOpenDealPending,
    dialogs: openDealDialogs,
  } = useOpenBotDeal({
    botId,
    bot: bot as DCABot | undefined,
    isComboBot,
    activeDealsCount,
  });

  const useDealsOpenInput = useMemo(
    () => ({
      botId: botId || '',
      status: DCADealStatusEnum.open,
      dealType: isComboBot ? ('combo' as const) : ('dca' as const),
    }),
    [botId, isComboBot]
  );

  const useDealsClosedInput = useMemo(
    () => ({
      botId: botId || '',
      status: DCADealStatusEnum.closed,
      dealType: isComboBot ? ('combo' as const) : ('dca' as const),
    }),
    [botId, isComboBot]
  );

  const useDealsInput = useMemo(() => {
    return selectedTab === 'active' ? useDealsOpenInput : useDealsClosedInput;
  }, [selectedTab, useDealsOpenInput, useDealsClosedInput]);

  // Large accounts: a DCA bot's deals page on the server (only the page on
  // screen is fetched; live uPnL only for its rows). Everyone else keeps the
  // bot-specific auto-loader, which reports "N of total" when capped.
  const largeAccount = useLargeAccount();
  const { isDemo: isShareView } = useShareContext();
  const drawerServerPaged =
    largeAccount.active && !isComboBot && !!botId && !isShareView;
  // The bot's pairs: the Symbol filter of the server page offers them all.
  const botPairs = useMemo(
    () => (bot?.settings?.pair ? [bot.settings.pair].flat() : undefined),
    [bot?.settings?.pair]
  );
  const pagedDeals = useDealTablePaging({
    status: selectedTab === 'active' ? 'open' : 'closed',
    terminal: false,
    botId: botId || undefined,
    tableId: `${widgetId}-${selectedTab}-deals`,
    enabled: drawerServerPaged,
    force: true,
    fields: {
      open: DRAWER_OPEN_DEAL_SERVER_FIELDS,
      closed: DRAWER_CLOSED_DEAL_SERVER_FIELDS,
    },
    totalsColumns: DRAWER_TOTALS_COLUMNS,
    pairs: botPairs,
  });
  // An empty id disables the auto-loader while the server page is in use.
  const specificDealsInput = useMemo(
    () => (drawerServerPaged ? { ...useDealsInput, botId: '' } : useDealsInput),
    [drawerServerPaged, useDealsInput]
  );

  // DCA deals: active and closed via bot-specific queries
  const {
    deals: specificDeals,
    isLoading: specificLoading,
    isFetching: dealsFetching,
    isError: dealsError,
    data: _dealsData,
    total: specificServerTotal,
    fetchAllDeals,
  } = useBotSpecificDeals(specificDealsInput);
  const deals = drawerServerPaged ? pagedDeals.deals : specificDeals;
  const dealsLoading = drawerServerPaged ? pagedDeals.isLoading : specificLoading;
  const dealsServerTotal = drawerServerPaged
    ? pagedDeals.total
    : specificServerTotal;

  // Combo deals: fetch all combo deals and filter locally for resilience
  /* const {
    deals: comboDeals,
    isLoading: comboLoading,
    isError: comboError,
  } = useComboDeals(); */

  /*  const comboDealsForBot = useMemo(() => {
    if (!isComboBot) return comboDeals;
    const targetBotId = botId;
    const targetBotName = bot?.settings?.name || bot?.name;

    logger.debug(
      '[DrawerDealsTable:DEAL_FILTERING] Filtering combo deals for bot',
      {
        totalComboDeals: comboDeals.length,
        targetBotId,
        targetBotName,
        allDealIds: comboDeals.map((d) => d._id),
        allDealStatuses: comboDeals.map((d) => d.status),
        allDealBotIds: comboDeals.map((d) => (d as ComboDeal).botId),
      }
    );

    return comboDeals.filter((deal) => {
      const dealBotId = (deal as ComboDeal).botId;
      if (targetBotId && dealBotId) {
        return dealBotId === targetBotId;
      }

      const dcaBotData = (deal as ComboDeal).dcaBot;
      const dealBotName =
        (deal as { botName?: string }).botName ||
        (Array.isArray(dcaBotData)
          ? dcaBotData[0]?.settings?.name
          : dcaBotData?.settings?.name);

      if (targetBotName && dealBotName) {
        return dealBotName === targetBotName;
      }

      return false;
    });
  }, [comboDeals, isComboBot, botId, bot?.name, bot?.settings?.name]); */

  // Hedge deals: aggregate from long/short legs
  /*  const hedgeDealsResult = useHedgeDeals(bot); */

  // Combine all deals for compatibility
  const botDeals = React.useMemo(() => {
    /* if (isHedgeDca || isHedgeCombo) {
      const result = hedgeDealsResult.deals as (DCADeals | ComboDeal)[];
      if (import.meta.env.DEV) {
        console.debug('[DrawerDealsTable] Hedge deals aggregation', {
          type: isHedgeDca ? 'hedgeDca' : 'hedgeCombo',
          total: result.length,
        });
      }
      return result;
    } */
    /* if (isComboBot) {
      const result = comboDealsForBot as (DCADeals | ComboDeal)[];
      if (import.meta.env.DEV) {
        console.debug('[DrawerDealsTable] Combo deals', {
          total: result.length,
        });
      }
      return result;
    } */
    const result = [...deals] as (DCADeals | ComboDeal)[];
    if (import.meta.env.DEV) {
      logger.debug('[DrawerDealsTable] DCA deals', { total: result.length });
    }
    return result;
  }, [
    /* isHedgeDca,
    isHedgeCombo, */
    /*  hedgeDealsResult.deals, */
    /* isComboBot, */
    /*  comboDealsForBot, */
    /*  activeDealsData,
    closedDealsData, */
    deals,
  ]);

  // Combined loading and error states
  const isLoading = /*  isHedgeDca || isHedgeCombo
      ? hedgeDealsResult.isLoading
      : */ /* isComboBot ? comboLoading : */ /* activeLoading || closedLoading */ dealsLoading;
  const isError = /* isHedgeDca || isHedgeCombo
      ? hedgeDealsResult.isError
      : */ /* isComboBot ? comboError : */ /* activeError || closedError */ dealsError;
  const [allFees, setAllFees] = useState<
    Array<{ exchange: string; symbol: string; fee: number }>
  >([]);
  const [currentPrices, setCurrentPrices] = useState(() => getLocalPrices());
  const memoizedAllFees = useMemo(() => allFees, [allFees]);
  const memoizedPrices = useMemo(() => currentPrices, [currentPrices]);
  const [stableDependencies, setStableDependencies] = useState(() => ({
    prices: memoizedPrices,
    fees: memoizedAllFees,
    lastUpdated: Date.now(),
  }));

  // Live prices feed the unrealized/net P&L computation in
  // transformDealToTrade. Until they arrive that transform falls back to a
  // stale/zero value, so gate the price-dependent cells on a skeleton — in
  // lockstep with the exact prices the transform reads (legacy parity with
  // main-dash's per-row `loadedPrices`).
  const pricesLoading = stableDependencies.prices.length === 0;

  const tokens = useAuthStore((state) => state.tokens);

  const { fetchMultipleFees } = useUserFees();

  // Fees must be fetched for EVERY symbol shown in this table, not just the
  // bot's configured settings.pair. A pair can be removed from settings (or
  // auto-dropped by the engine) while a deal on it stays open; those deal
  // symbols still need a fee, otherwise transformDealToTrade forces unrealized
  // P&L to undefined and the row renders "Price unavailable" even though the
  // price is present. Mirror the union-of-deal-symbols pattern the Overview /
  // positions view uses (useDcaDeals). Encoded as a stable string key so the
  // fetch effect only re-runs when the actual target set changes.
  const feeTargetsKey = useMemo(() => {
    const targets = new Set<string>();
    const botExchange = bot?.exchangeUUID;
    if (botExchange && bot?.settings?.pair) {
      for (const symbol of [bot.settings.pair].flat()) {
        if (symbol) targets.add(`${botExchange}\u001f${symbol}`);
      }
    }
    for (const deal of botDeals) {
      const dealExchange =
        (deal as DCADeals | ComboDeal).exchangeUUID || botExchange;
      const dealSymbol = deal.symbol?.symbol;
      if (dealExchange && dealSymbol) {
        targets.add(`${dealExchange}\u001f${dealSymbol}`);
      }
    }
    // Separator is U+001F (unit separator), not NUL: an exchange UUID and a
    // symbol can never contain it, and unlike a literal NUL it keeps this file
    // plain text. A NUL here made `grep` classify the whole file as binary and
    // silently report no matches for every symbol in it, which is how two
    // separate investigations concluded the `?editDealId=` deep link below was
    // dead code.
    return Array.from(targets).sort().join('\n');
  }, [bot?.exchangeUUID, bot?.settings?.pair, botDeals]);

  useEffect(() => {
    if (!feeTargetsKey) {
      return;
    }

    // Rebuild the exchange -> symbols map from the stable key.
    const exchangeSymbolMap = new Map<string, Set<string>>();
    for (const entry of feeTargetsKey.split('\n')) {
      const sep = entry.indexOf('\u001f');
      if (sep < 0) continue;
      const exchange = entry.slice(0, sep);
      const symbol = entry.slice(sep + 1);
      if (!exchangeSymbolMap.has(exchange)) {
        exchangeSymbolMap.set(exchange, new Set());
      }
      exchangeSymbolMap.get(exchange)?.add(symbol);
    }

    // Use the service to fetch fees with automatic caching
    fetchMultipleFees({
      exchangeSymbolMap,
      options: {
        debug: import.meta.env.DEV,
      },
    })
      .catch((error) => {
        logger.error(
          '[DrawerDealsTable] Error fetching fees via service:',
          error
        );
      })
      .then((res) => {
        setAllFees(
          (res || []).map((r) => ({
            exchange: r.exchangeUUID,
            symbol: r.symbol,
            fee: r.maker,
          }))
        );
      });
  }, [feeTargetsKey, tokens?.accessToken, fetchMultipleFees]);
  const lastPriceUpdateRef = useRef(0);
  const PRICE_UPDATE_THROTTLE_MS = 10000; // Increased to 10 seconds for better stability

  useEffect(() => {
    // Subscribe to price updates
    const unsubscribe = getLatestPrices((result) => {
      if (result.status === 'OK' && result.data) {
        const now = Date.now();
        const timeSinceLastUpdate = now - lastPriceUpdateRef.current;

        // Throttle price updates to reduce re-renders
        if (timeSinceLastUpdate > PRICE_UPDATE_THROTTLE_MS) {
          setCurrentPrices(result.data);
          lastPriceUpdateRef.current = now;
        }
      }
    }, false); // false = don't load binance US

    return unsubscribe;
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      // Only update if there are actual changes
      if (
        stableDependencies.prices !== memoizedPrices ||
        stableDependencies.fees !== memoizedAllFees
      ) {
        setStableDependencies({
          prices: memoizedPrices,
          fees: memoizedAllFees,

          lastUpdated: Date.now(),
        });
      }
    }, 1500); // Increased debounce time to 1.5 seconds for better stability

    return () => clearTimeout(timer);
  }, [
    memoizedPrices,
    memoizedAllFees,

    stableDependencies.prices,
    stableDependencies.fees,
  ]);
  // Transform deals to match TradeCard format
  const transformDealToTradeWrapper = useCallback(
    (deal: DCADeals | ComboDeal): TransformedTrade =>
      transformDealToTrade(
        deal,
        stableDependencies.fees,
        stableDependencies.prices,
        bot
      ),
    [stableDependencies.fees, stableDependencies.prices, bot]
  );

  const comboActiveStatuses = useMemo(
    () => new Set(['active', 'open', 'start', 'error', 'range', 'monitoring']),
    []
  );
  const comboClosedStatuses = useMemo(
    () =>
      new Set([
        'closed',
        'completed',
        'canceled',
        'cancelled',
        'stopped',
        'finished',
        'done',
      ]),
    []
  );

  // Separate active and closed deals - using correct DCA deal statuses from enum
  const activeDealsRaw = useMemo(
    () =>
      botDeals.filter((deal: DCADeals | ComboDeal) => {
        const status = String(deal.status).toLowerCase();
        // DCA active statuses
        const dcaActive =
          status === DCADealStatusEnum.open ||
          status === DCADealStatusEnum.start ||
          status === DCADealStatusEnum.error;
        // Combo active statuses
        const comboActive = comboActiveStatuses.has(status);
        return isComboLike ? comboActive : dcaActive;
      }),
    [botDeals, isComboLike, comboActiveStatuses]
  );
  const activeDeals = useMemo(() => {
    return activeDealsRaw.map(transformDealToTradeWrapper);
  }, [activeDealsRaw, transformDealToTradeWrapper]);

  const closedDeals = useMemo(() => {
    const getCreateTime = (d: DCADeals | ComboDeal): number => {
      // DCADeals may use number timestamps; ComboDeal uses string
      if (typeof (d as ComboDeal).createTime === 'string') {
        return new Date((d as ComboDeal).createTime).getTime();
      }
      return (d as unknown as { createTime: number }).createTime;
    };

    const filtered = botDeals
      .filter((deal: DCADeals | ComboDeal) => {
        const status = String(deal.status).toLowerCase();
        const dcaClosed =
          status === DCADealStatusEnum.closed ||
          status === DCADealStatusEnum.canceled;
        const comboClosed = comboClosedStatuses.has(status);
        return isComboLike
          ? comboClosed || !comboActiveStatuses.has(status)
          : dcaClosed;
      })
      .sort((a: DCADeals | ComboDeal, b: DCADeals | ComboDeal) =>
        // Server-paged rows keep the server's order; otherwise newest first.
        drawerServerPaged ? 0 : getCreateTime(b) - getCreateTime(a)
      );

    logger.debug('[DrawerDealsTable:DEAL_FILTERING] Filtering closed deals', {
      totalDeals: botDeals.length,
      filteredClosed: filtered.length,
      isComboLike,
      closedDealIds: filtered.map((d) => d._id),
      closedDealStatuses: filtered.map((d) => d.status),
    });

    return filtered.map(transformDealToTradeWrapper);
  }, [
    botDeals,
    isComboLike,
    transformDealToTradeWrapper,
    comboClosedStatuses,
    comboActiveStatuses,
    drawerServerPaged,
  ]);

  buildNavListRef.current = () => {
    const reader = pagedDeals.serverPaging?.pageReader();
    return createDealNavList({
      deals: shownRowsRef.current,
      tableId: `${widgetId}-${selectedTab}-deals`,
      tab: selectedTab,
      ...(reader
        ? {
            total: pagedDeals.total,
            paging: {
              pageIndex: reader.pageIndex,
              pageSize: reader.pageSize,
              fetchPage: async (page: number) =>
                (await reader.fetchPage(page)).map(transformDealToTradeWrapper),
            },
          }
        : {}),
    });
  };

  // Server-complete export: fetch EVERY page of the current tab's deals.
  // The table's own data is capped by useBotSpecificDeals' display
  // auto-loader (maxPages), so exporting the loaded rows silently truncates
  // large bots (forum: beta thread post #129 — 9 of 311 exported). Status
  // filter + sort mirror the activeDealsRaw / closedDeals memos above.
  const getExportData = useCallback(async (): Promise<
    TransformedTrade[] | null
  > => {
    try {
      toast.info('Preparing export — fetching all deals…');
      const raw = await fetchAllDeals();
      const wanted = raw.filter((deal: DCADeals | ComboDeal) => {
        const status = String(deal.status).toLowerCase();
        if (selectedTab === 'active') {
          return isComboLike
            ? comboActiveStatuses.has(status)
            : status === DCADealStatusEnum.open ||
                status === DCADealStatusEnum.start ||
                status === DCADealStatusEnum.error;
        }
        const dcaClosed =
          status === DCADealStatusEnum.closed ||
          status === DCADealStatusEnum.canceled;
        return isComboLike
          ? comboClosedStatuses.has(status) || !comboActiveStatuses.has(status)
          : dcaClosed;
      });
      const getCreateTime = (d: DCADeals | ComboDeal): number =>
        typeof (d as ComboDeal).createTime === 'string'
          ? new Date((d as ComboDeal).createTime).getTime()
          : (d as unknown as { createTime: number }).createTime;
      wanted.sort((a, b) => getCreateTime(b) - getCreateTime(a));
      return wanted.map(transformDealToTradeWrapper);
    } catch (error) {
      logger.error(`${LOG_PREFIX}: Failed to fetch all deals for export`, {
        botId,
        error,
      });
      toast.error(
        'Could not fetch all deals — the export will only include the loaded ones'
      );
      return null; // DataTable falls back to the loaded rows
    }
  }, [
    fetchAllDeals,
    selectedTab,
    isComboLike,
    comboActiveStatuses,
    comboClosedStatuses,
    transformDealToTradeWrapper,
    botId,
  ]);

  useEffect(() => {
    const editDealId = searchParams.get('editDealId');
    const chartDealId = searchParams.get('chartDealId');

    if (!editDealId && !chartDealId) {
      return;
    }

    if (selectedTab !== 'active') {
      setSelectedTab('active');
    }

    let handled = false;

    if (chartDealId) {
      const chartTarget = activeDeals.find((deal) => deal.id === chartDealId);
      if (chartTarget) {
        onTradeSelect(chartTarget, true);
        handled = true;
      }
    }

    if (editDealId && onEditDeal) {
      const editTarget = activeDealsRaw.find((deal) => deal._id === editDealId);
      if (editTarget) {
        onEditDeal([editTarget]);
        handled = true;
      }
    }

    if (handled) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('editDealId');
      nextParams.delete('chartDealId');
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    searchParams,
    setSearchParams,
    selectedTab,
    activeDeals,
    activeDealsRaw,
    onTradeSelect,
    onEditDeal,
  ]);

  // Deep-link restore: open the parent-supplied `autoOpenDealId` once it's in
  // the loaded set, then notify the parent so it stops supplying it. Because
  // the parent makes this a one-shot, a remount of this list after Back/Close
  // sees `autoOpenDealId === null` and can't re-open the deal.
  const autoOpenedRef = useRef(false);
  useEffect(() => {
    if (autoOpenedRef.current || !autoOpenDealId) {
      return;
    }
    const isClosed = closedDeals.some((d) => d.id === autoOpenDealId);
    const target =
      activeDeals.find((d) => d.id === autoOpenDealId) ??
      closedDeals.find((d) => d.id === autoOpenDealId);
    if (!target) {
      // Deals may still be loading — retry when activeDeals/closedDeals update.
      return;
    }
    autoOpenedRef.current = true;
    if (isClosed && selectedTab !== 'closed') {
      setSelectedTab('closed');
    }
    onTradeSelect(target);
    onAutoOpenHandled?.();
  }, [
    autoOpenDealId,
    activeDeals,
    closedDeals,
    selectedTab,
    onTradeSelect,
    onAutoOpenHandled,
  ]);

  // The rows arrive after this list mounts, and cards move while the masonry
  // measures them, so keep the deal in view until the layout has settled or
  // the user takes over.
  const listRef = useRef<HTMLDivElement>(null);
  const revealOnMountRef = useRef(revealSelected);
  useEffect(() => {
    if (!revealOnMountRef.current) return;
    const REVEAL_EVERY_MS = 200;
    const REVEAL_FOR_MS = 3000;
    const started = Date.now();
    const stop = () => {
      clearInterval(timer);
      window.removeEventListener('wheel', stop, true);
      window.removeEventListener('pointerdown', stop, true);
      window.removeEventListener('keydown', stop, true);
    };
    const timer = setInterval(() => {
      listRef.current
        ?.querySelector('tr[data-state="selected"], .deal-selected')
        ?.scrollIntoView({ block: 'nearest' });
      if (Date.now() - started > REVEAL_FOR_MS) stop();
    }, REVEAL_EVERY_MS);
    window.addEventListener('wheel', stop, true);
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('keydown', stop, true);
    return stop;
  }, []);

  const handleRowClick = useCallback(
    (trade: TransformedTrade, onlyChart = false) => {
      onTradeSelect(trade, onlyChart);
    },
    [onTradeSelect]
  );
  // Clicking a row (or a card) plots the deal's entry/exit on the drawer
  // chart. Clicking the deal that is already selected opens its details, like
  // the row's "View Details" menu entry.
  const onRowClick = useCallback(
    (trade: TransformedTrade) =>
      handleRowClick(trade, trade.id !== selectedChartDealId),
    [handleRowClick, selectedChartDealId]
  );
  // Keep current values in refs so cardComponentWrapper can read the latest values
  // without recreating the component type (which causes all cards to remount).
  const onRowClickRef = useRef(onRowClick);
  onRowClickRef.current = onRowClick;
  const privacyModeCardRef = useRef(privacyMode);
  privacyModeCardRef.current = privacyMode;
  const isComboBotRef = useRef(isComboBot);
  isComboBotRef.current = isComboBot;

  // Stable card component wrapper — useMemo([]) so reference never changes and cards never remount
  const cardComponentWrapper = useMemo(
    () => (props: { item: TransformedTrade; index: number }) => (
      <TradeCardWrapper
        {...props}
        onTradeSelect={(t) => onRowClickRef.current(t)}
        privacyMode={privacyModeCardRef.current}
        botType={isComboBotRef.current ? BotTypesEnum.combo : BotTypesEnum.dca}
      />
    ),
    [] // Never recreate — refs keep values current without changing component identity
  );

  // Handler for opening orders dialog
  const handleOpenOrdersDialog = useCallback((trade: TransformedTrade) => {
    setSelectedDealForOrders(trade);
    setOrdersDialogOpen(true);
  }, []);

  // Handler for opening detail drawer
  /* const handleOpenDetailDrawer = useCallback((trade: TransformedTrade) => {
    setSelectedDealForDrawer(trade);
    setDetailDrawerOpen(true);
  }, []); */

  // Handler for row click - only update chart symbol

  // Per-deal and bulk actions: one runner for this table's row menus, its
  // cards and its bulk actions, with their dialogs mounted once.
  const { runner: dealActions, dialogs: dealActionDialogs } = useDealActionHost(
    {
      onView: (deal) => {
        if (deal.trade) handleRowClick(deal.trade);
      },
      onEdit: (deals) => {
        const ids = new Set(deals.map((deal) => deal.id));
        const found = activeDealsRaw.filter((d) => ids.has(d._id));
        if (found.length > 0 && onEditDeal) {
          onEditDeal(found);
        } else {
          toast.error('Could not find deal to edit');
        }
      },
      filledOrders: completedOrders,
    }
  );

  const bulkActions = useMemo<BulkAction<TransformedTrade>[]>(
    () =>
      buildDealBulkActions<TransformedTrade>({
        toDeal: dealRefFromTrade,
        run: dealActions.run,
      }),
    [dealActions.run]
  );

  // Define columns for the DataTable
  // Date columns bucket and render their day in the ACCOUNT's zone, the same
  // boundary the daily-profit surfaces use — not the browser's.
  const accountTimeZone = useAccountTimeZone();
  // Avg / Entry price render at the pair's own price precision.
  const pairsByProvider = useTradingPairsDataStore((s) => s.pairsByProvider);
  const botExchange = bot?.exchange;
  // Resting take-profit order prices per deal, for the Take Profit column.
  const tpOrderPricesByDeal = useMemo(() => {
    const byDeal = new Map<string, number[]>();
    for (const order of pendingOrders) {
      if (order.typeOrder !== 'dealTP' || !order.dealId) continue;
      if (order.status !== 'pending' && order.status !== 'partial') continue;
      const prices = byDeal.get(order.dealId) ?? [];
      prices.push(order.price);
      byDeal.set(order.dealId, prices);
    }
    return byDeal;
  }, [pendingOrders]);
  const columns = useMemo<
    ColumnDef<ReturnType<typeof transformDealToTradeWrapper>>[]
  >(() => {
    const pairOf = (trade: ReturnType<typeof transformDealToTradeWrapper>) =>
      findTradingPair(
        pairsByProvider,
        trade.exchange || botExchange,
        typeof trade.symbol === 'string' ? trade.symbol : trade.symbol?.symbol
      );
    const pricePrecisionOf = (
      trade: ReturnType<typeof transformDealToTradeWrapper>
    ) => pairOf(trade)?.priceAssetPrecision;
    // Balances render at the pair's base / quote precision (quote ≥ 2 decimals).
    const amountPrecisionOf = (
      trade: ReturnType<typeof transformDealToTradeWrapper>
    ) => {
      const pair = pairOf(trade);
      if (!pair) return undefined;
      const precision = getPrecision(pair);
      return { base: precision.base, quote: Math.max(precision.quote, 2) };
    };
    // Totals: quote-denominated columns are converted to USD per row so deals
    // in different quotes add up; rows without a rate are left out and the
    // footer says how many it covers.
    const quoteUsdTotalsMeta = (amountOf: (t: TransformedTrade) => unknown) => ({
      enableTotalsRow: true,
      totalsDefaultAggregation: 'sum' as const,
      totalsMayLackValues: true,
      totalsValueFn: (t: TransformedTrade) => {
        const amount = Number(amountOf(t) || 0);
        if (amount === 0) return 0;
        return t.quoteUsdRate ? amount * t.quoteUsdRate : NaN;
      },
    });
    const pnlTotalsMeta = (pnlOf: (t: TransformedTrade) => number) => ({
      enableTotalsRow: true,
      totalsDefaultAggregation: 'sum' as const,
      totalsMayLackValues: true,
      totalsValueFn: pnlOf,
    });
    const usdFooter = (value: number) => (
      <span className="font-bold">{privacyMode ? '***' : formatUsd(value)}</span>
    );
    const pnlFooter = (value: number) => (
      <span
        className={cn(
          'font-bold',
          privacyMode
            ? 'text-muted-foreground'
            : value >= 0
              ? 'text-success'
              : 'text-destructive'
        )}
      >
        {privacyMode ? '***' : formatUsd(value)}
      </span>
    );
    const countTotalsMeta = {
      enableTotalsRow: true,
      totalsDefaultAggregation: 'sum' as const,
    };
    // Percentages are averaged, not added; rows without one are left out.
    const averageTotalsMeta = {
      enableTotalsRow: true,
      totalsDefaultAggregation: 'average' as const,
      totalsMayLackValues: true,
    };
    const countFooter = (value: number) => (
      <span className="font-bold">{Math.round(value)}</span>
    );
    const percentFooter = (value: number) =>
      privacyMode ? (
        <ProfitLossPercChip value={0} size="sm" textValue="***" />
      ) : (
        <ProfitLossPercChip value={value} size="sm" />
      );
    const baseColumns: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    >[] = [
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        meta: {
          filterType: 'array',
          getOptionValue: (row: unknown) =>
            (row as TransformedTrade).status || '',
        },
        cell: ({ row }) => {
          const trade = row.original;
          let chip = (
            <StatusChip status={trade.status} size="sm" dotOnly={true} />
          );
          // A deal whose opening order the venue refused reads as an ordinary
          // pending deal here - same chip, no orders, all-zero numbers. The dot
          // alone cannot say that, so hang the reason off it: this table is
          // where a user scans for the deal that "did nothing".
          if (trade.startBlocked?.reason) {
            chip = (
              <HelpTooltip tooltip={dealStartBlockedSummary(trade.startBlocked)}>
                <span
                  className="relative inline-flex items-center gap-0.5"
                  data-testid="deal-start-blocked-dot"
                >
                  {chip}
                  <PauseCircle className="size-3 text-amber-500" />
                </span>
              </HelpTooltip>
            );
          }
          // The deal the bot's error is about: one of its orders the exchange
          // keeps refusing. Spec 396.
          const orderBlocked = activeDealOrderBlock(trade);
          if (orderBlocked) {
            // Red, with the refusal in its tooltip: the deal is not healthy
            // while the exchange refuses one of its orders (spec 396 §4.8).
            chip = (
              <span data-testid="deal-order-blocked-dot">
                <StatusChip
                  status="error"
                  size="sm" dotOnly={true}
                  tooltip={dealOrderBlockedSummary(orderBlocked)}
                />
              </span>
            );
          }
          // Trailing is invisible otherwise: the dot only says open/closed, and
          // an armed trailing exit replaces the deal's TP/SL entirely, so
          // without this the user cannot tell a deal is riding its best price.
          // A deal closed on the exchange (not by the bot) says so here.
          const closedOutside = !!dealClosedOutside(trade);
          if (
            (!trade.trailingMode || !trade.trailingLevel) &&
            !closedOutside
          ) {
            return chip;
          }
          return (
            <div className="flex flex-col items-start gap-0.5">
              {chip}
              <TrailingBadge
                mode={trade.trailingMode}
                level={trade.trailingLevel}
                quoteAsset={
                  typeof trade.symbol === 'string'
                    ? undefined
                    : trade.symbol.quoteAsset
                }
              />
              <DealClosedOutsideBadge deal={trade} />
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
      },
      {
        id: 'symbol',
        accessorFn: (row) => {
          const symbolObj = row.symbol;
          if (typeof symbolObj === 'string') {
            return symbolObj;
          }
          return symbolObj.symbol;
        },
        header: 'Pair',
        // Same filter as the deals tables' Symbol column, but these rows carry
        // the symbol as an object — hand the shared meta the plain string.
        meta: {
          ...SYMBOL_COLUMN_FILTER_META,
          getOptionValue: (row: unknown) => drawerDealSymbol(row),
          getFilterValue: (row: unknown) =>
            SYMBOL_COLUMN_FILTER_META.getFilterValue({
              symbol: drawerDealSymbol(row),
            }),
        },
        cell: ({ row }) => {
          const trade = row.original;
          const symbolObj = trade.symbol;

          // Get base and quote assets from the symbol object
          let baseAsset: string;
          let quoteAsset: string;
          let symbolString: string;

          if (typeof symbolObj === 'string') {
            // Fallback: parse from string
            symbolString = symbolObj;
            const parts = symbolString.split('/');
            baseAsset =
              parts[0] || symbolString.replace(/USDT|USDC|BUSD|USD/, '');
            quoteAsset = parts[1] || 'USDT';
          } else {
            // Use properties from symbol object
            symbolString = symbolObj.symbol;
            baseAsset =
              symbolObj.baseAsset || symbolString.split('/')[0] || 'BTC';
            quoteAsset =
              symbolObj.quoteAsset || symbolString.split('/')[1] || 'USDT';
          }

          return (
            <span className="inline-flex items-center gap-xs">
              <CoinPair
                baseAsset={baseAsset}
                quoteAsset={quoteAsset}
                pair={symbolString}
                iconSize="sm"
                showText={true}
                className="font-medium"
              />
              <Slot
                name="deal.badges"
                dealId={trade.id}
                botId={trade.botId ?? botId}
                botType={isComboBot ? 'combo' : 'dca'}
              />
            </span>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
      },
      {
        id: 'strategy',
        accessorKey: 'strategy',
        header: 'Strategy',
        meta: {
          filterType: 'array',
          getOptionValue: (row: unknown) =>
            (row as TransformedTrade).strategy || '',
        },
        cell: ({ row }) => {
          const strategy = row.original.strategy;
          if (!strategy)
            return <span className="text-muted-foreground">-</span>;
          return (
            <StrategyChip strategy={strategy} size="xs" chipStyle="solid" />
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
      },
      {
        id: 'avgPrice',
        accessorKey: 'avgPrice',
        header: 'Avg Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const trade = row.original;
          const value = Number(trade.avgPrice || 0);
          const symbolObj = trade.symbol;
          const quoteAsset =
            typeof symbolObj === 'string' ? '' : symbolObj.quoteAsset || '';
          if (!value) return <span className="text-muted-foreground">-</span>;
          return (
            <div className="text-sm font-medium">
              {formatPairPrice(value, pricePrecisionOf(trade))} {quoteAsset}
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        sortingFn: 'basic',
      },
      {
        id: 'initialPrice',
        accessorFn: (row) =>
          Number(row.initialPrice || row.entryPrice || row.avgPrice || 0),
        header: 'Entry Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const trade = row.original;
          const value = Number(
            trade.initialPrice || trade.entryPrice || trade.avgPrice || 0
          );
          const symbolObj = trade.symbol;
          const quoteAsset =
            typeof symbolObj === 'string' ? '' : symbolObj.quoteAsset || '';
          if (!value) return <span className="text-muted-foreground">-</span>;
          return (
            <div className="text-sm font-medium">
              {formatPairPrice(value, pricePrecisionOf(trade))} {quoteAsset}
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        sortingFn: 'basic',
      },
      {
        id: 'cost',
        accessorKey: 'cost',
        header: 'Cost',
        meta: {
          filterType: 'number',
          ...quoteUsdTotalsMeta((trade) => trade.cost),
        },
        aggregationFn: 'sum',
        footerValue: usdFooter,
        cell: ({ row }) => {
          const trade = row.original;
          const cost = trade.cost || 0;
          const symbolObj = trade.symbol;
          const quoteAsset =
            typeof symbolObj === 'string'
              ? 'USDT'
              : symbolObj.quoteAsset || 'USDT';

          return (
            <div className="text-sm font-medium">
              {privacyMode
                ? '***'
                : `${formatNumber(cost, false)} ${quoteAsset}`}
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        sortingFn: 'basic',
      },
      {
        id: 'created',
        accessorFn: (row) => {
          const createdDate = row.created
            ? new Date(row.created).getTime()
            : row.createdTime
              ? row.createdTime instanceof Date
                ? row.createdTime.getTime()
                : new Date(row.createdTime).getTime()
              : 0;
          return createdDate;
        },
        header: 'Created',
        meta: { filterType: 'date' },
        cell: ({ row }) => {
          const trade = row.original;
          const createdDate = trade.created
            ? new Date(trade.created)
            : trade.createdTime
              ? trade.createdTime
              : null;

          return (
            <div className="text-sm">
              {createdDate ? (
                <div className="flex flex-col">
                  <span className="font-medium">
                    {createdDate.toLocaleDateString(undefined, {
                      timeZone: accountTimeZone,
                    })}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {createdDate.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: accountTimeZone,
                    })}
                  </span>
                </div>
              ) : (
                <span className="text-muted-foreground">N/A</span>
              )}
            </div>
          );
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'orders',
        accessorFn: (row) => row.levels.complete,
        header: 'Orders',
        meta: { filterType: 'number', ...countTotalsMeta },
        footerValue: countFooter,
        cell: ({ row }) => {
          const trade = row.original;
          return (
            <span className="text-sm font-medium">
              <DealLevelsText dealId={trade.id} levels={trade.levels} />
            </span>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
      },
      {
        id: 'usage',
        // `usage.currentUsd`/`maxUsd` are quote-side only (see
        // transformDealToTrade), so this ring read 0% for SHORT spot and COIN-M
        // deals, whose usage is tracked on the BASE side. Reuse the row's
        // strategy-aware `outerGaugePercent` — the same value the card view and
        // the OpenOrdersWidget usage column already render.
        accessorFn: (row) => row.outerGaugePercent ?? row.usagePercentage ?? 0,
        header: 'Usage',
        cell: ({ row }) => {
          const trade = row.original;
          const usagePercent = Math.round(
            trade.outerGaugePercent ?? trade.usagePercentage ?? 0
          );
          return (
            <div
              className="flex justify-center cursor-pointer hover:opacity-80"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenOrdersDialog(trade);
              }}
            >
              <DualArcProgressGauge
                size={40}
                outerPercentage={usagePercent}
                innerPercentage={0}
                centerText={`${usagePercent}%`}
                label={`${trade.levels.complete}/${trade.levels.all}`}
                showInnerGauge={false}
              />
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        meta: { filterType: 'number' },
        sortingFn: 'basic',
      },
      {
        id: 'size',
        accessorKey: 'size',
        header: 'Size',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const trade = row.original;
          const size = trade.size || 0;
          const symbolObj = trade.symbol;
          const baseAsset =
            typeof symbolObj === 'string'
              ? 'BTC'
              : symbolObj.baseAsset || 'BTC';

          if (size === 0 || isNaN(+(size || '0'))) {
            return <span className="text-muted-foreground">-</span>;
          }
          return (
            <div className="text-sm font-medium">
              {formatNumber(size, false)} {baseAsset}
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        sortingFn: 'basic',
      },
      {
        id: 'value',
        accessorKey: 'value',
        header: 'Notional Value',
        meta: {
          filterType: 'number',
          ...quoteUsdTotalsMeta((trade) => trade.value),
        },
        aggregationFn: 'sum',
        footerValue: usdFooter,
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.value || 0;
          const symbolObj = trade.symbol;
          const quoteAsset =
            typeof symbolObj === 'string'
              ? 'USDT'
              : symbolObj.quoteAsset || 'USDT';

          if (value === 0 || isNaN(+(value || '0'))) {
            return <span className="text-muted-foreground">-</span>;
          }
          return (
            <div className="text-sm font-medium">
              {formatNumber(value, false)} {quoteAsset}
            </div>
          );
        },
        enableSorting: true,
        enableColumnFilter: true,
        sortingFn: 'basic',
      },
      {
        id: 'positionValue',
        accessorKey: 'positionValue',
        header: 'Current Value',
        meta: {
          description: 'Position size × current price',
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsValueFn: (trade: TransformedTrade) =>
            trade.positionValueUsd ?? NaN,
        },
        aggregationFn: 'sum',
        sortUndefined: 'last',
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.positionValue;
          if (trade.active && value === undefined && pricesLoading) {
            return <Skeleton className="h-4 w-16" />;
          }
          if (!value) {
            return <span className="text-muted-foreground">-</span>;
          }
          const quoteAsset =
            typeof trade.symbol === 'string' ? '' : trade.symbol.quoteAsset;
          return (
            <PendingLiveValue pending={trade.positionValuePending}>
              <div className="text-sm font-medium">
                {privacyMode
                  ? '***'
                  : `${formatNumber(value, false)} ${quoteAsset}`}
              </div>
            </PendingLiveValue>
          );
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsd(value)}
          </span>
        ),
        enableSorting: true,
        enableColumnFilter: true,
      },
      {
        id: 'drawdown',
        accessorKey: 'drawdown',
        header: 'Drawdown',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: (value: number) => percentFooter(-Math.abs(value)),
        cell: ({ row }) => {
          const trade = row.original;
          const drawdown = trade.drawdown || 0;
          if (drawdown === 0) {
            return <span className="text-muted-foreground">-</span>;
          }
          return (
            <ProfitLossPercChip
              value={-Math.abs(drawdown)}
              size="sm"
              showSign={false}
            />
          );
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'runUp',
        accessorKey: 'runUp',
        header: 'Run Up',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        cell: ({ row }) => {
          const trade = row.original;
          const runUp = trade.runUp || 0;
          if (runUp === 0) {
            return <span className="text-muted-foreground">-</span>;
          }
          return <ProfitLossPercChip value={runUp} size="sm" showSign={true} />;
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'timeInLoss',
        accessorFn: (row) => dealPercentStringSortValue(row.timeInLoss),
        header: 'Time In Loss',
        // The accessor is the numeric percentage the cell renders ("12.3%"),
        // so it both sorts and number-filters (`> 50`) in displayed units.
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.timeInLoss || '';
          if (!value || value === '-') {
            return <span className="text-muted-foreground">-</span>;
          }
          return <div className="text-sm">{value}</div>;
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'timeInProfit',
        accessorFn: (row) => dealPercentStringSortValue(row.timeInProfit),
        header: 'Time In Profit',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.timeInProfit || '';
          if (!value || value === '-') {
            return <span className="text-muted-foreground">-</span>;
          }
          return <div className="text-sm">{value}</div>;
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'workingTime',
        accessorFn: (row) => dealWorkingTimeSortValue(row),
        header: 'Working Time',
        // Numeric (minutes) accessor for sorting. The cell renders "3D 4H", so
        // the number filter works in HOURS (`> 24` = ran longer than a day).
        meta: {
          filterType: 'number',
          filterUnit: 'hours',
          getNumericFilterValue: (row: unknown) =>
            dealWorkingTimeSortValue(row as TransformedTrade) / 60,
        },
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.workingTime || '';
          if (!value) {
            return <span className="text-muted-foreground">-</span>;
          }
          return <div className="text-sm">{value}</div>;
        },
        enableSorting: true,
        sortingFn: 'basic',
      },
      {
        id: 'initialBalances',
        accessorKey: 'initialBalances',
        header: 'Initial Balances',
        cell: ({ row }) => {
          const balances = row.original.initialBalances;
          const baseAsset =
            typeof row.original.symbol === 'string'
              ? ''
              : row.original.symbol?.baseAsset || '';
          const quoteAsset =
            typeof row.original.symbol === 'string'
              ? ''
              : row.original.symbol?.quoteAsset || '';
          if (!balances)
            return <span className="text-muted-foreground">-</span>;
          const precision = amountPrecisionOf(row.original);
          return (
            <div className="flex flex-col text-xs">
              <ResponsiveAmount
                label="Base: "
                value={balances.base}
                precision={precision?.base}
                asset={baseAsset}
              />
              <ResponsiveAmount
                className="text-muted-foreground"
                label="Quote: "
                value={balances.quote}
                precision={precision?.quote}
                asset={quoteAsset}
              />
            </div>
          );
        },
        enableSorting: false,
      },
      {
        id: 'currentBalances',
        accessorKey: 'currentBalance',
        header: 'Current Balances',
        cell: ({ row }) => {
          const balances = row.original.currentBalance;
          const baseAsset =
            typeof row.original.symbol === 'string'
              ? ''
              : row.original.symbol?.baseAsset || '';
          const quoteAsset =
            typeof row.original.symbol === 'string'
              ? ''
              : row.original.symbol?.quoteAsset || '';
          if (!balances)
            return <span className="text-muted-foreground">-</span>;
          const precision = amountPrecisionOf(row.original);
          return (
            <div className="flex flex-col text-xs">
              <ResponsiveAmount
                label="Base: "
                value={balances.base}
                precision={precision?.base}
                asset={baseAsset}
              />
              <ResponsiveAmount
                className="text-muted-foreground"
                label="Quote: "
                value={balances.quote}
                precision={precision?.quote}
                asset={quoteAsset}
              />
            </div>
          );
        },
        enableSorting: false,
      },
      {
        id: 'closeTrigger',
        accessorKey: 'closeTrigger',
        header: 'Close Trigger',
        meta: {
          filterType: 'array',
          getOptionValue: (row: unknown) =>
            ((row as Record<string, unknown>)['closeTrigger'] as string) || '',
        },
        cell: ({ row }) => {
          const value = (row.original as any).closeTrigger;
          const status = row.original.status?.toLowerCase();
          // Only show for closed deals
          if ((status !== 'closed' && status !== 'canceled') || !value)
            return <span className="text-muted-foreground">-</span>;
          return <span className="text-sm">{value}</span>;
        },
        enableSorting: false,
      },
      {
        id: 'closePrice',
        accessorKey: 'exitPrice',
        header: 'Close Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const closePrice = row.original.exitPrice || 0;
          const status = row.original.status?.toLowerCase();
          if ((status !== 'closed' && status !== 'canceled') || !closePrice)
            return <span className="text-muted-foreground">-</span>;
          return formatNumber(closePrice, true);
        },
        enableSorting: true,
      },
      {
        id: 'gridProfit',
        accessorKey: 'gridProfitUsd',
        header: 'Grid Profit',
        meta: {
          filterType: 'number',
          reportingUsd: true,
          ...pnlTotalsMeta((trade) =>
            Number((trade as { gridProfitUsd?: number }).gridProfitUsd || 0)
          ),
        },
        aggregationFn: 'sum',
        footerValue: pnlFooter,
        cell: ({ row }) => {
          const type = row.original.type;
          // Only show for Combo and Hedge Combo bots
          if (type !== 'Combo' && type !== 'Hedge Combo') {
            return <span className="text-muted-foreground">-</span>;
          }
          const gridProfitUsd = (row.original as any).gridProfitUsd || 0;
          if (gridProfitUsd === 0)
            return <span className="text-muted-foreground">-</span>;
          const cost = row.original.cost || 0;
          const percentage = cost > 0 ? (gridProfitUsd / cost) * 100 : 0;
          return (
            <ProfitAndPerc
              value={gridProfitUsd}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
            />
          );
        },
        enableSorting: true,
      },
      {
        id: 'gridProfitPercentage',
        accessorFn: (row) => dealGridProfitPercentageSortValue(row as never),
        header: 'Grid Profit, %',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        cell: ({ row }) => {
          const type = row.original.type;
          if (type !== 'Combo' && type !== 'Hedge Combo') {
            return <span className="text-muted-foreground">-</span>;
          }
          const gridProfitUsd = (row.original as any).gridProfitUsd || 0;
          if (gridProfitUsd === 0)
            return <span className="text-muted-foreground">-</span>;
          const cost = row.original.cost || 0;
          const percentage = cost > 0 ? (gridProfitUsd / cost) * 100 : 0;
          if (privacyMode) {
            return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
          }
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
        enableSorting: true,
      },
      {
        id: 'transactions',
        accessorKey: 'transactionsTotal',
        header: 'Transactions',
        meta: { filterType: 'number', ...countTotalsMeta },
        footerValue: countFooter,
        cell: ({ row }) => {
          const type = row.original.type;
          // Only show for Combo and Hedge Combo bots
          if (type !== 'Combo' && type !== 'Hedge Combo') {
            return <span className="text-muted-foreground">-</span>;
          }
          const buy = (row.original as any).transactionsBuy || 0;
          const sell = (row.original as any).transactionsSell || 0;
          const total = buy + sell;
          if (total === 0)
            return <span className="text-muted-foreground">-</span>;
          return (
            <div className="flex flex-col text-xs">
              <span className="font-medium">{total} total</span>
              <span className="text-success">↓ {buy} buy</span>
              <span className="text-destructive">↑ {sell} sell</span>
            </div>
          );
        },
        enableSorting: true,
      },
      {
        id: 'updateTime',
        accessorFn: (row) => toDealSortEpochMs((row as any).updateTime),
        header: 'Update Time',
        meta: { filterType: 'date' },
        cell: ({ row }) => {
          const value = (row.original as any).updateTime;
          if (!value) return <span className="text-muted-foreground">-</span>;
          const date = new Date(value);
          return (
            <div className="flex flex-col">
              <span className="text-sm">
                {date.toLocaleDateString(undefined, {
                  timeZone: accountTimeZone,
                })}
              </span>
              <span className="text-xs text-muted-foreground">
                {date.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: accountTimeZone,
                })}
              </span>
            </div>
          );
        },
        enableSorting: true,
      },
      {
        id: 'closeTime',
        accessorKey: 'closeTime',
        header: 'Close Time',
        meta: { filterType: 'date' },
        cell: ({ row }) => {
          const value = (row.original as any).closeTime;
          const status = row.original.status?.toLowerCase();
          if ((status !== 'closed' && status !== 'canceled') || !value)
            return <span className="text-muted-foreground">-</span>;
          const date = new Date(value);
          return (
            <div className="flex flex-col">
              <span className="text-sm">
                {date.toLocaleDateString(undefined, {
                  timeZone: accountTimeZone,
                })}
              </span>
              <span className="text-xs text-muted-foreground">
                {date.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: accountTimeZone,
                })}
              </span>
            </div>
          );
        },
        enableSorting: true,
      },
      {
        id: 'takeProfitConfig',
        accessorKey: 'takeProfitConfig',
        header: 'Take Profit Config',
        cell: ({ row }) => {
          const trade = row.original;
          const value = trade.takeProfitConfig;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          const tpPrices = trade.tpOrderExpected
            ? tpOrderPricesByDeal.get(trade.id)
            : undefined;
          const symbolObj = trade.symbol;
          const quoteAsset =
            typeof symbolObj === 'string' ? '' : symbolObj.quoteAsset || '';
          return (
            <div className="flex flex-col text-sm">
              <span className="whitespace-pre-line">{value}</span>
              {tpPrices && tpPrices.length > 0 ? (
                <span className="whitespace-nowrap">
                  TP price:{' '}
                  {[...tpPrices]
                    .sort((a, b) => a - b)
                    .map((p) => formatPairPrice(p, pricePrecisionOf(trade)))
                    .join(', ')}{' '}
                  {quoteAsset}
                </span>
              ) : trade.tpOrderExpected && pendingOrdersReady ? (
                <HelpTooltip
                  tooltip="Take profit is on, but no take-profit order is resting on the exchange for this deal, so it will not close at its target. The order was not placed or was cancelled; the bot's Events tab shows why."
                  triggerClassName="inline-flex w-fit"
                >
                  <span className="whitespace-nowrap text-warning">
                    No TP order on exchange
                  </span>
                </HelpTooltip>
              ) : null}
            </div>
          );
        },
        enableSorting: false,
      },
      {
        id: 'stopLossConfig',
        accessorKey: 'stopLossConfig',
        header: 'Stop Loss Config',
        cell: ({ row }) => {
          const value = row.original.stopLossConfig;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          return <span className="text-sm whitespace-pre-line">{value}</span>;
        },
        enableSorting: false,
      },
      {
        id: 'dealId',
        accessorKey: 'id',
        header: 'Deal ID',
        cell: ({ row }) => {
          const value = row.original.id;
          if (!value) return <span className="text-muted-foreground">-</span>;
          return <span className="text-xs font-mono">{value}</span>;
        },
        enableSorting: false,
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const trade = row.original;
          return (
            <div
              className="flex items-center justify-end"
              onClick={(e) => e.stopPropagation()}
            >
              <DealActionsMenu
                deal={dealRefFromTrade(trade)}
                surface="drawerTable"
                trigger={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="p-1 h-8 w-8"
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Deal actions"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </Button>
                }
              />
            </div>
          );
        },
        enableSorting: false,
      },
    ];

    const unrealizedPnlColumn: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    > = {
      id: 'unrealizedPnl',
      accessorFn: (row) =>
        toSortableMetricValue(
          calculateDealOpenPnl({
            active: row.active,
            unrealizedProfit: row.unrealizedProfit,
            realizedProfit: row.profit?.totalUsd ?? row.pnl,
          })
        ),
      header: 'Unrealized P&L',
      meta: {
        filterType: 'number',
        ...pnlTotalsMeta((trade) =>
          trade.active
            ? Number(
                calculateDealOpenPnl({
                  active: trade.active,
                  unrealizedProfit: trade.unrealizedProfit,
                  realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
                })
              )
            : 0
        ),
      },
      aggregationFn: 'sum',
      footerValue: pnlFooter,
      cell: ({ row }) => {
        const trade = row.original;
        // Closed/canceled deals have no unrealized P&L (legacy parity).
        if (!trade.active) {
          return <span className="text-muted-foreground">-</span>;
        }
        if (pricesLoading) {
          return <Skeleton className="h-4 w-16" />;
        }
        const unrealizedPnl = calculateDealOpenPnl({
          active: trade.active,
          unrealizedProfit: trade.unrealizedProfit,
          realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
        });
        if (isMetricUnavailable(unrealizedPnl)) {
          return (
            <span className="text-sm text-muted-foreground">
              Price unavailable
            </span>
          );
        }
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (Number(unrealizedPnl) / cost) * 100 : 0;
        return (
          <ProfitAndPerc
            value={Number(unrealizedPnl)}
            percentage={percentage}
            privacyMode={privacyMode}
            chipPosition="right"
            size="sm"

            pending={trade.active && trade.unrealizedPending}
          />
        );
      },
      enableSorting: true,
      enableColumnFilter: true,
      sortingFn: 'basic',
    };

    const unrealizedPnlPercentageColumn: ColumnDef<
      ReturnType<typeof transformDealToTrade>
    > = {
      id: 'unrealizedPnlPercentage',
      accessorFn: (row) => {
        const percentage = calculatePnlPercentageNullable(
          calculateDealOpenPnl({
            active: row.active,
            unrealizedProfit: row.unrealizedProfit,
            realizedProfit: row.profit?.totalUsd ?? row.pnl,
          }),
          row.cost
        );
        return toSortableMetricValue(percentage);
      },
      header: 'Unrealized P&L, %',
      meta: { filterType: 'number', ...averageTotalsMeta },
      footerValue: percentFooter,
      cell: ({ row }) => {
        const trade = row.original;
        // Closed/canceled deals have no unrealized P&L (legacy parity).
        if (!trade.active) {
          return <span className="text-muted-foreground">-</span>;
        }
        if (pricesLoading) {
          return <Skeleton className="h-4 w-12" />;
        }
        const unrealizedPnl = calculateDealOpenPnl({
          active: trade.active,
          unrealizedProfit: trade.unrealizedProfit,
          realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
        });
        if (isMetricUnavailable(unrealizedPnl)) {
          return (
            <ProfitLossPercChip
              value={0}
              size="sm"
              textValue="Price unavailable"
            />
          );
        }
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (Number(unrealizedPnl) / cost) * 100 : 0;
        if (privacyMode) {
          return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
        }
        return (
          <PendingLiveValue pending={trade.active && trade.unrealizedPending}>
            <ProfitLossPercChip value={percentage} size="sm" />
          </PendingLiveValue>
        );
      },
      enableSorting: true,
      enableColumnFilter: true,
      enableHiding: true,
      sortingFn: 'basic',
    };

    const realizedPnlColumn: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    > = {
      id: 'realizedPnl',
      accessorKey: 'profit.totalUsd',
      header: 'Realized P&L',
      meta: {
        filterType: 'number',
        reportingUsd: true,
        ...pnlTotalsMeta((trade) =>
          isDealProfitUnknown(trade)
            ? NaN
            : Number(trade.profit?.totalUsd || trade.pnl || 0)
        ),
      },
      aggregationFn: 'sum',
      footerValue: pnlFooter,
      cell: ({ row }) => {
        const trade = row.original;
        if (isDealProfitUnknown(trade)) return <DealProfitUnknown />;
        const realizedPnl = trade.profit?.totalUsd || trade.pnl || 0;
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (realizedPnl / cost) * 100 : 0;
        return (
          <ProfitAndPerc
            value={realizedPnl}
            quoteAsset={dealProfitAsset(trade)}
            quoteValue={trade.profit?.native}
            percentage={percentage}
            privacyMode={privacyMode}
            chipPosition="right"
            size="sm"
          />
        );
      },
      enableSorting: true,
      enableColumnFilter: true,
      sortingFn: 'basic',
    };

    const realizedPnlPercentageColumn: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    > = {
      id: 'realizedPnlPercentage',
      // Same dead accessor as the shared OpenOrdersWidget column: nothing
      // produces `realizedProfitPercentage` (`transformDealToTrade` emits
      // `profit`/`pnl`/`cost`), so TanStack read `undefined` for every row and
      // both the sort and the number filter were no-ops. Derive it with the
      // existing `calculatePnlPercentage` helper — same formula the cell uses.
      accessorFn: (row) =>
        calculatePnlPercentage(
          Number(row.profit?.totalUsd || row.pnl || 0),
          Number(row.cost || 0)
        ),
      header: 'Realized P&L, %',
      meta: { filterType: 'number', ...averageTotalsMeta },
      footerValue: percentFooter,
      cell: ({ row }) => {
        const trade = row.original;
        if (isDealProfitUnknown(trade)) return <DealProfitUnknown />;
        const realizedPnl = trade.profit?.totalUsd || trade.pnl || 0;
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (realizedPnl / cost) * 100 : 0;
        if (privacyMode) {
          return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
        }
        return <ProfitLossPercChip value={percentage} size="sm" />;
      },
      enableSorting: true,
      enableColumnFilter: true,
      enableHiding: true,
      sortingFn: 'basic',
    };

    const netPnlColumn: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    > = {
      id: 'netPnl',
      accessorFn: (row) =>
        calculateDealNetPnl({
          active: row.active,
          unrealizedProfit: row.unrealizedProfit,
          realizedProfit: row.profit?.totalUsd ?? row.pnl,
        }),
      header: 'Net P&L',
      meta: {
        filterType: 'number',
        ...pnlTotalsMeta((trade) =>
          isDealProfitUnknown(trade)
            ? NaN
            : calculateDealNetPnl({
                active: trade.active,
                unrealizedProfit: trade.unrealizedProfit,
                realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
              })
        ),
      },
      aggregationFn: 'sum',
      footerValue: pnlFooter,
      cell: ({ row }) => {
        const trade = row.original;
        if (isDealProfitUnknown(trade)) return <DealProfitUnknown />;
        if (trade.active && pricesLoading) {
          return <Skeleton className="h-4 w-16" />;
        }
        const netPnl = calculateDealNetPnl({
          active: trade.active,
          unrealizedProfit: trade.unrealizedProfit,
          realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
        });
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (netPnl / cost) * 100 : 0;
        return (
          <ProfitAndPerc
            value={netPnl}
            percentage={percentage}
            privacyMode={privacyMode}
            chipPosition="right"
            size="sm"

            pending={trade.active && trade.unrealizedPending}
          />
        );
      },
      enableSorting: true,
      enableColumnFilter: true,
      sortingFn: 'basic',
    };

    const netPnlPercentageColumn: ColumnDef<
      ReturnType<typeof transformDealToTradeWrapper>
    > = {
      id: 'netPnlPercentage',
      accessorFn: (row) => {
        const netPnl = calculateDealNetPnl({
          active: row.active,
          unrealizedProfit: row.unrealizedProfit,
          realizedProfit: row.profit?.totalUsd ?? row.pnl,
        });
        const cost = row.cost || 0;
        return cost > 0 ? (netPnl / cost) * 100 : 0;
      },
      header: 'Net P&L, %',
      meta: { filterType: 'number', ...averageTotalsMeta },
      footerValue: percentFooter,
      cell: ({ row }) => {
        const trade = row.original;
        if (isDealProfitUnknown(trade)) return <DealProfitUnknown />;
        if (trade.active && pricesLoading) {
          return <Skeleton className="h-4 w-12" />;
        }
        const netPnl = calculateDealNetPnl({
          active: trade.active,
          unrealizedProfit: trade.unrealizedProfit,
          realizedProfit: trade.profit?.totalUsd ?? trade.pnl,
        });
        const cost = trade.cost || 0;
        const percentage = cost > 0 ? (netPnl / cost) * 100 : 0;
        if (privacyMode) {
          return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
        }
        return (
          <PendingLiveValue pending={trade.active && trade.unrealizedPending}>
            <ProfitLossPercChip value={percentage} size="sm" />
          </PendingLiveValue>
        );
      },
      enableSorting: true,
      enableColumnFilter: true,
      enableHiding: true,
      sortingFn: 'basic',
    };

    if (selectedTab === 'closed') {
      baseColumns.splice(4, 0, realizedPnlColumn);
      baseColumns.splice(5, 0, realizedPnlPercentageColumn);
    } else {
      baseColumns.splice(4, 0, unrealizedPnlColumn);
      baseColumns.splice(5, 0, unrealizedPnlPercentageColumn);
      baseColumns.splice(6, 0, netPnlColumn);
      baseColumns.splice(7, 0, netPnlPercentageColumn);
    }

    let filteredColumns = baseColumns;

    if (selectedTab === 'active') {
      filteredColumns = filteredColumns.filter(
        (column) =>
          column.id !== 'closeTrigger' &&
          column.id !== 'closePrice' &&
          column.id !== 'closeTime'
      );
    }

    if (!isComboBot) {
      filteredColumns = filteredColumns.filter(
        (column) => column.id !== 'gridProfit' && column.id !== 'transactions'
      );
    }

    return filteredColumns;
  }, [
    privacyMode,
    formatUsd,
    dealProfitAsset,
    pricesLoading,
    handleOpenOrdersDialog,
    isComboBot,
    selectedTab,
    accountTimeZone,
    botId,
    pairsByProvider,
    botExchange,
    tpOrderPricesByDeal,
    pendingOrdersReady,
  ]);
  // Server-paged drawer: only columns with a server field sort.
  const pagedFields = pagedDeals.serverPaging?.fields;
  const drawerColumns = useMemo(
    () => (pagedFields ? withServerFields(columns, pagedFields) : columns),
    [columns, pagedFields]
  );

  const dealsData = useMemo(
    () => (selectedTab === 'active' ? activeDeals : closedDeals),
    [selectedTab, activeDeals, closedDeals]
  );
  const pricedDealsData = useDealPositionValues(
    dealsData,
    transformedTradePosition
  );

  // The usage gauge's orders dialog lists the deal's own orders. The
  // `pendingOrders`/`completedOrders` props are the bot-level pool, capped at
  // its 2×500 newest orders, so on a busy bot an older deal's base order and
  // early DCA levels are not in it — fetch the deal itself, only while the
  // dialog is open. A hedge deal belongs to its leg's bot, hence `botId`.
  const dialogDeal = ordersDialogOpen ? selectedDealForOrders : null;
  const { orders: dialogDealOrders, isLoading: dialogDealOrdersLoading } =
    useDealOrders(
      dialogDeal ? (dialogDeal.botId || botId || '') : '',
      dialogDeal?.id ?? '',
      isComboLike ? BotTypesEnum.combo : BotTypesEnum.dca
    );
  const ordersForDealDialog = useMemo(() => {
    if (!dialogDeal) return [];
    const { pendingOrders: pending, completedOrders: completed } =
      splitDealOrders(dialogDealOrders, dialogDeal.exchange);
    return [...pending, ...completed];
  }, [dialogDeal, dialogDealOrders]);
  const showTable = useMemo(
    () => (selectedTab === 'active' ? activeDeals : closedDeals).length > 0,
    [selectedTab, activeDeals, closedDeals]
  );
  const emptyMessage = useMemo(
    () => (selectedTab === 'active' ? 'No active deals' : 'No closed deals'),
    [selectedTab]
  );
  const defaultColumnVisibility = useMemo(
    () => ({
      unrealizedPnlPercentage: false,
      realizedPnlPercentage: false,
      gridProfitPercentage: false,
      netPnl: false,
      netPnlPercentage: false,
      dealId: false,
      positionValue: false,
    }),
    []
  );
  const cardViewBreakpoints = useMemo(
    () => ({ default: 1, 600: 2, 768: 2, 1024: 2, 1280: 3 }),
    []
  );
  const firstToolbarAction = useMemo(
    () => (
      <div className="flex items-center gap-sm">
        <Select
          value={selectedTab}
          onValueChange={(value) =>
            setSelectedTab(value as 'active' | 'closed')
          }
        >
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder={`Open (${activeDealsCount})`} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Open ({activeDealsCount})</SelectItem>
            <SelectItem value="closed">Closed ({closedDealsCount})</SelectItem>
          </SelectContent>
        </Select>
        {selectedTab === 'active' ? (
          <Button
            variant="default"
            size="sm"
            onClick={handleOpenNewDeal}
            disabled={isOpenDealPending || !botId}
            className="gap-1"
          >
            <Plus className="w-4 h-4" />
            Open Deal
          </Button>
        ) : null}
      </div>
    ),
    [
      activeDealsCount,
      botId,
      closedDealsCount,
      handleOpenNewDeal,
      isOpenDealPending,
      selectedTab,
    ]
  );
  // Compact form: shown when the toolbar gets tight. Same Select (the deals
  // status filter is too important to drop) but with a w-32 trigger that
  // shows only the count, and the Open Deal button collapses to an icon-only
  // primary button.
  const firstToolbarActionCompact = useMemo(
    () => (
      <div className="flex items-center gap-1">
        <Select
          value={selectedTab}
          onValueChange={(value) =>
            setSelectedTab(value as 'active' | 'closed')
          }
        >
          <SelectTrigger className="h-9 w-24">
            <SelectValue
              placeholder={
                selectedTab === 'active'
                  ? `${activeDealsCount}`
                  : `${closedDealsCount}`
              }
            />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Open ({activeDealsCount})</SelectItem>
            <SelectItem value="closed">Closed ({closedDealsCount})</SelectItem>
          </SelectContent>
        </Select>
        {selectedTab === 'active' ? (
          <Button
            variant="default"
            size="icon"
            onClick={handleOpenNewDeal}
            disabled={isOpenDealPending || !botId}
            className="h-9 w-9"
            title="Open new deal"
            aria-label="Open new deal"
          >
            <Plus className="w-4 h-4" />
          </Button>
        ) : null}
      </div>
    ),
    [
      activeDealsCount,
      botId,
      closedDealsCount,
      handleOpenNewDeal,
      isOpenDealPending,
      selectedTab,
    ]
  );
  const getRowIsSelected = useCallback(
    (row: TransformedTrade) => row.id === selectedChartDealId,
    [selectedChartDealId]
  );
  const getRowId = useCallback((row: TransformedTrade) => row.id, []);
  const cardViewGap = useMemo(() => 16, []);
  const defaultView = useMemo(
    () => (showTable ? 'cards' : 'table'),
    [showTable]
  );
  // Error state — checked before loading so a failed fetch shows the error
  // rather than an indefinite spinner.
  if (isError) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        <div className="text-center text-red-500 py-8">
          <p className="font-medium">Failed to load deals data</p>
          <p className="text-sm text-muted-foreground mt-1">
            Please check your connection and try again
          </p>
        </div>
      </div>
    );
  }

  // Loading state. Show the spinner on the initial load AND whenever a fetch is
  // still in flight for the current tab that has no rows yet — otherwise a bot
  // whose deals are still streaming in (e.g. multi-page auto-load) briefly
  // renders the empty "No deals" state instead of a loading indicator. Applies
  // to both the Open and Closed tabs, all bot types.
  if (isLoading || (dealsFetching && dealsData.length === 0)) {
    return <DealsLoadingIndicator />;
  }

  return (
    <SelectedDealContext.Provider value={selectedChartDealId}>
    <DealActionsContext.Provider value={dealActions}>
      {/* DrawerSection (i.e. a headerless WidgetWrapper) is what carries the
          "Enter fullscreen" control. Without it this tab had no way into
          full-screen at all — not the button, not the triple-tap — which on a
          tablet left the widest table in the drawer stuck at drawer width.
          `bare` keeps the title out of the tab body (the tab bar right above
          already says "Deals") while still naming the widget for the
          full-screen view. The dialogs below stay outside the section; they
          portal to `body` anyway. */}
      <DrawerSection
        widgetId={widgetId}
        widgetType="drawer-deals-table"
        title="Deals"
        bare
        fill
      >
        <div ref={listRef} className="w-full h-full min-h-0 flex flex-col">
          {showTable ? (
            <DataTable
              tableId={`${widgetId}-${selectedTab}-deals`}
              columns={drawerColumns}
              serverSide={pagedDeals.serverPaging?.serverSide}
              data={pricedDealsData}
              enableGlobalFilter
              enableColumnFilters
              enableSorting
              enableColumnVisibility
              defaultColumnVisibility={defaultColumnVisibility}
              defaultPinnedColumns={{ left: [], right: ['actions'] }}
              enableCardView
              cardComponent={cardComponentWrapper}
              defaultView={defaultView}
              cardViewBreakpoints={cardViewBreakpoints}
              cardViewGap={cardViewGap}
              emptyMessage={emptyMessage}
              onRowClick={onRowClick}
              onFilteredRowsChange={onFilteredRowsChange}
              getRowIsSelected={getRowIsSelected}
              bulkActions={bulkActions}
              getRowId={getRowId}
              firstToolbarActions={firstToolbarAction}
              firstToolbarActionsCompact={firstToolbarActionCompact}
              getExportData={getExportData}
              serverTotalRows={dealsServerTotal}
              exportFilename={`${selectedTab === 'active' ? 'open' : 'closed'}-deals`}
            />
          ) : (
            <div className="flex flex-col">
              {/* Keep the Open/Closed status filter reachable even when the
                  current tab has no deals — otherwise closed deals are
                  stranded behind an empty "Open" tab (e.g. a combo bot with
                  0 open but 42 closed deals). */}
              <div className="flex items-center py-2">
                <Select
                  value={selectedTab}
                  onValueChange={(value) =>
                    setSelectedTab(value as 'active' | 'closed')
                  }
                >
                  <SelectTrigger className="h-9 w-40">
                    <SelectValue placeholder={`Open (${activeDealsCount})`} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">
                      Open ({activeDealsCount})
                    </SelectItem>
                    <SelectItem value="closed">
                      Closed ({closedDealsCount})
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="text-center py-8 text-muted-foreground">
                {selectedTab === 'active' ? (
                  <Handshake className="w-8 h-8 mx-auto mb-2 opacity-50" />
                ) : (
                  <Square className="w-8 h-8 mx-auto mb-2 opacity-50" />
                )}
                <p>
                  {selectedTab === 'active'
                    ? 'No active deals'
                    : 'No closed deals'}
                </p>
                <p className="text-sm">
                  {selectedTab === 'active'
                    ? 'Deals will appear here when the bot starts trading'
                    : 'Completed deals will appear here'}
                </p>
                {selectedTab === 'active' ? (
                  <div className="flex items-center justify-center gap-4 ">
                    <Button
                      variant="default"
                      size="sm"
                      onClick={handleOpenNewDeal}
                      disabled={isOpenDealPending || !botId}
                      className="mt-4 gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      Open New Deal
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </DrawerSection>

      {/* Orders Dialog */}
      {selectedDealForOrders && (
        <DealOrdersDialog
          open={ordersDialogOpen}
          onClose={() => {
            setOrdersDialogOpen(false);
            setSelectedDealForOrders(null);
          }}
          dealId={selectedDealForOrders.id}
          botId={selectedDealForOrders.botId || botId || ''}
          symbol={
            typeof selectedDealForOrders.symbol === 'string'
              ? selectedDealForOrders.symbol
              : selectedDealForOrders.symbol.symbol
          }
          exchange={selectedDealForOrders.exchange}
          orders={ordersForDealDialog}
          isLoading={dialogDealOrdersLoading}
        />
      )}

      {dealActionDialogs}

      {/* Detail Drawer */}
      {/* {selectedDealForDrawer && (
        <TradeDetailDrawer
          trade={{
            id: selectedDealForDrawer.id,
            type: selectedDealForDrawer.type,
            symbol: selectedDealForDrawer.symbol,
            strategy: selectedDealForDrawer.strategy,
            status: selectedDealForDrawer.status,
            exchange: selectedDealForDrawer.exchange,
            exchangeUUID: selectedDealForDrawer.exchangeUUID,
            botName: selectedDealForDrawer.botName,
            botId: selectedDealForDrawer.botId,
            currentBalance: selectedDealForDrawer.currentBalance,
            usage: selectedDealForDrawer.usage,
            profit: selectedDealForDrawer.profit,
            unrealizedProfit: selectedDealForDrawer.unrealizedProfit,
            avgPrice: selectedDealForDrawer.avgPrice,
            levels: selectedDealForDrawer.levels,
            created: selectedDealForDrawer.created,
          }}
          open={detailDrawerOpen}
          onClose={() => {
            setDetailDrawerOpen(false);
            setSelectedDealForDrawer(null);
          }}
          privacyMode={privacyMode}
        >
          <div />
        </TradeDetailDrawer>
      )} */}

      {openDealDialogs}
    </DealActionsContext.Provider>
    </SelectedDealContext.Provider>
  );
};

export default DrawerDealsTable;
