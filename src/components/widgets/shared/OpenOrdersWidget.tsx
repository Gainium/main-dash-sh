// Usage: shared trades/deals table used by the Trading page Trades tab,
// the Trading dashboard Open Orders widget wrapper, and the Trading Terminal panel.
// Not used in the bot drawer (see DrawerDealsTable for drawer deals UI).
import { dealStartBlockedSummary } from '@/lib/utils/dealStartBlocked';
import {
  activeDealOrderBlock,
  dealOrderBlockedSummary,
} from '@/lib/utils/dealOrderBlocked';
import { EditedDealIcon } from '@/components/trades/EditedDealIcon';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import InlineNoteCell from '@/components/ui/InlineNoteCell';
import { Tooltip as HelpTooltip } from '@/components/ui/tooltip';
import {
  DealClosedOutsideBadge,
  DealProfitUnknown,
} from '@/components/trades/DealClosedOutsideBadge';
import { AdaptiveCloseCutBadge } from '@/components/trades/AdaptiveCloseCutBadge';
import { adaptiveCloseCutText } from '@/lib/utils/adaptiveCloseCut';
import {
  dealClosedOutside,
  isDealProfitUnknown,
} from '@/lib/utils/dealClosedOutside';
import getLatestPrices from '@/helper/price';
import { useSetDealNote } from '@/hooks/useSetDealNote';
import { tpSLConfig } from '@/utils/bots/dca/tpSlConfig';
import {
  computeCompoundBreakdown,
  type CompoundBreakdownEntry,
} from '@/lib/utils/compoundBreakdown';
/* import { useGraphQL } from '@/hooks/useGraphQL';
import { GraphQlQuery } from '@/lib/api'; */
import { buildDealBulkActions } from '@/features/deals/actions/dealActionRegistry';
import { DealActionsContext } from '@/features/deals/actions/dealActionsContext';
import { DealActionsMenu } from '@/features/deals/actions/DealActionsMenu';
import { dealRefFromTrade } from '@/features/deals/actions/dealRef';
import { useDealActionHost } from '@/features/deals/actions/useDealActionHost';
import type { PercentBasis } from '@/features/bots/shared/runtime/dialogs/adjustFundsAmount';
import { DealEditDrawer } from '@/components/deals/DealEditDrawer';
import { TradeDetailDrawer } from '@/components/trades/TradeDetailDrawer';
import { useDealTablePaging } from '@/hooks/useDealTablePaging';
import {
  useDealPositionValues,
  type DealPositionRef,
  type DealPositionValue,
} from '@/hooks/useDealPositionValues';
import { PartialCount } from '@/components/ui/large-account';
import { serverDealUnrealizedPnl } from '@/lib/utils/dealUnrealizedPnl';
import {
  withServerFields,
  type ColumnServerFields,
  type DataTableServerSide,
} from '@/components/ui/data-table/serverSide';
import { toast } from '@/lib/toast';
import { formatTradingPair } from '@/lib/utils';
import {
    calculateDealCost,
    calculateDealNetPnl,
    calculateDealOpenPnl,
    calculateDealSize,
    calculateDealUsagePercentage,
    calculateDealValue,
    calculatePnlPercentage,
    calculatePnlPercentageNullable,
    dealGridProfitPercentageSortValue,
    dealPercentStringSortValue,
    dealWorkingMs,
    dealWorkingTimeSortValue,
    isMetricUnavailable,
    toDealSortEpochMs,
    toSortableMetricValue,
} from '@/lib/utils/tradingMetrics';
import {
    useTableCustomState,
    type DataTableViewMode,
} from '@/stores/tablePreferencesStore';
import {
    BotTypesEnum,
    DCACloseTriggerEnumMap,
    DCADealStatusEnum,
    type DCADeals,
    type DealStartBlock,
    type DealOrderBlock,
    type GetLatestPricesResult,
} from '@/types';
import type { TransformedTrade } from '@/types/dcaDeal';
import { buildBotViewRoute } from '@/utils/bots/navigation';
import { formatDuration, formatPairPrice } from '@/utils/formatters';
import { ResponsiveAmount } from '@/components/ui/ResponsiveAmount';
import { getPrecision } from '@/features/trading-terminal/components/exchangeOrderColumns';
import { formatNumber } from '@/utils/numberFormatter';
import {
  formatUsdAsReporting,
  getReportingCurrency,
  usdToReporting,
} from '@/utils/reportingCurrency';
import { extractPairAssets, findTradingPair } from '@/utils/pairs';
import { useTradingPairsDataStore } from '@/stores/tradingPairsDataStore';
import { SYMBOL_COLUMN_FILTER_META } from '@/components/widgets/shared/symbolColumnFilterMeta';
import { calculateExecutionsSummary } from '@/utils/tradeJournalMetrics';
import { type ColumnDef } from '@tanstack/react-table';
import {
    Copy,
    ExternalLink,
    MoreHorizontal,
    PauseCircle,
    Receipt,
} from 'lucide-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useOrderStore } from '@/stores/live';
import { useChartColors } from '../../../hooks/useChartColors';
import logger from '../../../lib/loggerInstance';
import { TradeCard } from '../../trades/TradeCard';
import { Button } from '../../ui/button';
import {
    BotTypeChip,
    ExchangeChip,
    ProfitAndPerc,
    ProfitLossPercChip,
    StatusChip,
    StrategyChip,
} from '../../ui/chip';
import { PendingLiveValue } from '../../ui/pending-live-value';
import { DataTable, type BulkAction } from '../../ui/data-table/data-table';
import { DealUsageGauge } from '@/components/deals/DealUsageGauge';
import EmptyState from '../../ui/empty-state';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '../../ui/select';
import { Skeleton } from '../../ui/skeleton';
import CoinPair from './CoinPair';
import { DealOrdersDialog } from './DealOrdersDialog';
import { DealLevelsText } from '@/components/deals/DealLevelsText';

// Interface for GraphQL DCA Deal data
export interface DCADeal {
  _id: string;
  dcaBot?: { exchange?: string } | Array<{ exchange?: string }>;
  levels: {
    complete: number;
    all: number;
  };
  status: string;
  currentBalances: {
    base: number;
    quote: number;
  };
  initialBalances: {
    base: number;
    quote: number;
  };
  symbol: {
    symbol: string;
    quoteAsset: string;
    baseAsset: string;
  };
  strategy: string;
  botId: string;
  botName?: string;
  settings: {
    futures: boolean;
    coinm: boolean;
    useTp?: boolean;
    tpPerc?: number;
    multiTp?: Array<{
      percentage: number;
      price?: number;
      pricePercent?: number;
    }>;
    useSl?: boolean;
    slPerc?: number;
    multiSl?: Array<{
      percentage: number;
      price?: number;
      pricePercent?: number;
    }>;
  };
  usage: {
    current: {
      base: number;
      quote: number;
    };
  };
  exchangeUUID: string;
  exchange?: string;
  initialPrice?: number;
  createTime?: string;
  updateTime?: string;
  closeTime?: string;
  lastPrice?: number;
  avgPrice?: number;
  closeTrigger?: string;
  flags?: string[] | null;
  ac?: { before: number; after: number } | null;
  profit?: {
    total?: number;
    totalUsd?: number;
    gridProfit?: number;
    gridProfitUsd?: number;
  };
  stats?: {
    drawdownPercent?: number;
    runUpPercent?: number;
    timeInLoss?: number;
    timeInProfit?: number;
    trackTime?: number;
  };
  sizes?: {
    base?: number;
  };
  transactions?: {
    buy?: number;
    sell?: number;
  };
  trailingMode?: string;
}

// Interface for GraphQL response data structure
export interface GetDCADealsData {
  result: DCADeal[];
}

// Interface for transformed trade data
export interface OpenTrade extends DealPositionValue {
  id: string;
  /** An order of this open deal the exchange refuses (spec 396). */
  orderBlocked?: DealOrderBlock;
  dealId?: string;
  active: boolean;
  type: 'DCA' | 'Combo' | 'Hedge DCA' | 'Hedge Combo' | 'Grid' | 'Terminal' | 'Signal';
  /** True for terminal deals — they have no bot page, so bot links are hidden */
  terminal?: boolean;
  /** A hedge leg's deal rendered under its leg's plain type ('DCA' / 'Combo'). */
  hedge?: boolean;
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  strategy: string;
  status: string;
  exchange: string;
  exchangeUUID?: string | undefined;
  botId?: string | undefined; // Added to support orders fetching
  botName?: string | undefined;
  /** Settings a hand edit left different from the bot's (spec 250). */
  editedSettings?: string[] | undefined;
  currentBalance: {
    base: number;
    quote: number;
  };
  usage: {
    current: {
      base: number;
      quote: number;
    };
    currentUsd?: number;
    max?: {
      base: number;
      quote: number;
    };
    maxUsd?: number;
  };
  /** Base a percentage add/reduce resolves to; see `percentBasis`. */
  percentBasis?: PercentBasis | undefined;
  profit?: {
    total: number;
    totalUsd: number;
    pureBase: number;
    pureQuote: number;
  };
  funding?: {
    total: number;
    totalUsd: number;
    lastTime?: number;
  };
  unrealizedProfit?: number;
  /** Open deal shown with its saved P&L until the live price arrives. */
  unrealizedPending?: boolean | undefined;
  avgPrice?: number;
  levels: {
    complete: number;
    all: number;
  };
  /** Risk-based DCA deal (`settings.useRiskReward`) — disables manual
   * "Change DCA levels". */
  riskBased?: boolean;
  created?: number;
  notes: string;
  pair: string;
  dealType: string;
  /** Derivatives deal; see the note on `TransformedTrade.futures`. */
  futures?: boolean | undefined;
  side: 'BUY' | 'SELL';
  orders: number;
  entryPrice: number;
  initialPrice?: number | undefined;
  pnl: number;
  cost: number;
  value: number;
  size: number;
  usagePercentage: number;
  createdTime: Date;
  workingTime: string;
  drawdown: number;
  runUp: number;
  timeInLoss: string;
  timeInProfit: string;
  takeProfitConfig: string;
  stopLossConfig: string;
  // Gauge properties
  outerGaugePercent?: number;
  centerText?: string;
  showInnerGauge?: boolean;
  // Exit properties (used in journal integration)
  exitPrice?: number;
  exitTime?: number;
  settings?: {
    futures?: boolean;
  };
  // Additional fields for old dashboard parity
  initialBalances?: {
    base: number;
    quote: number;
  };
  currentBalances?: {
    base: number;
    quote: number;
  };
  closeTrigger?: string;
  /** `deal.flags` — e.g. `closedExternally` / `profitUnknown`. */
  flags?: string[] | undefined;
  /** `deal.ac` — what Adaptive Close intended to close and closed. */
  ac?: { before: number; after: number } | null | undefined;
  closePrice?: number;
  gridProfit?: number;
  gridProfitUsd?: number;
  transactionsBuy?: number;
  transactionsSell?: number;
  transactionsTotal?: number;
  updateTime?: string;
  closeTime?: string;
  trailingMode?: string;
  compoundBreakdown?: CompoundBreakdownEntry[];
}

const LOG_PREFIX = '[OpenOrdersWidget]';

// ---------------------------------------------------------------------------
// Inline editable note cell – mirrors main-dash processRowUpdate behaviour
// ---------------------------------------------------------------------------

const ACTIVE_DEAL_STATUSES = new Set([
  DCADealStatusEnum.error,
  DCADealStatusEnum.open,
  DCADealStatusEnum.start,
]);

const CANCELED_DEAL_STATUSES = new Set(['canceled', 'cancelled']);

const isCanceledDealStatus = (status?: string | null): boolean =>
  CANCELED_DEAL_STATUSES.has(String(status || '').toLowerCase());

const isActiveDealStatus = (status?: string | null): boolean =>
  ACTIVE_DEAL_STATUSES.has(
    String(status || '').toLowerCase() as DCADealStatusEnum
  );

const isInactiveDealStatus = (status?: string | null): boolean => {
  const normalizedStatus = String(status || '').toLowerCase();
  return (
    normalizedStatus === DCADealStatusEnum.closed ||
    isCanceledDealStatus(normalizedStatus)
  );
};

const isClosedDealStatus = (status?: string | null): boolean => {
  return isInactiveDealStatus(status);
};

const mapOpenTradeTypeToBotType = (
  type: string,
  botTypeOverride?: OpenTrade['type']
): BotTypesEnum => {
  const t = botTypeOverride || type;
  switch (t) {
    case 'DCA':
    case 'dca':
      return BotTypesEnum.dca;
    case 'Combo':
    case 'combo':
      return BotTypesEnum.combo;
    case 'Hedge DCA':
    case 'hedgeDca':
      return BotTypesEnum.hedgeDca;
    case 'Hedge Combo':
    case 'hedgeCombo':
      return BotTypesEnum.hedgeCombo;
    case 'Grid':
    case 'grid':
      return BotTypesEnum.grid;
    case 'Terminal':
    case 'terminal':
      return BotTypesEnum.terminal;
    // A Signal Bot deal (spec 347).
    case 'Signal':
    case 'signal':
      return 'signal' as BotTypesEnum;
    default:
      return BotTypesEnum.dca;
  }
};

/** A quote-denominated amount in USD, NaN when the feed has no rate. */
const quoteToUsd = (row: DealPositionValue, amount: unknown): number => {
  const n = Number(amount || 0);
  if (n === 0) return 0;
  return row.quoteUsdRate ? n * row.quoteUsdRate : NaN;
};

export interface OpenTradesWidgetProps {
  // Widget-specific props
  widgetId?: string;
  isEditable?: boolean;
  onCollapse?: (widgetId: string, collapsed: boolean) => void;
  onTabMove?: (
    fromTabId: string,
    toWidgetId: string,
    toTabIndex: number
  ) => void;
  data?: Record<string, unknown>;
  settings?: Record<string, unknown>;

  // Filtering props
  /** Scope the widget's own deal list to one bot's deals instead of the
   *  Trading Terminal's. */
  botId?: string;
  showClosedTrades?: boolean;
  enableStatusToggle?: boolean;
  defaultStatusFilter?: 'open' | 'closed';
  filteredExchanges?: string[];
  filteredBotTypes?: string[];
  filteredStrategies?: string[];

  // Display props
  title?: string;
  emptyMessage?: string;
  /** Rich empty-state node; takes precedence over `emptyMessage`. */
  emptyContent?: React.ReactNode;
  enableCardView?: boolean;
  /** Columns shown until the user changes them; defaults to the Trades set. */
  defaultColumnVisibility?: Record<string, boolean>;
  /** View the list opens in until the user switches it; defaults to cards. */
  defaultView?: DataTableViewMode;
  privacyMode?: boolean;
  /** Pin the table header while the page scrolls (full-page deal lists). */
  pinHeaderOnPageScroll?: boolean;
  // Terminal specific display tweaks
  hideBotName?: boolean; // If true, do not show the Bot Name column (useful for terminal page)
  botTypeOverride?: OpenTrade['type']; // Force the displayed Type column to this value (e.g., 'Terminal')

  // Callback props
  /** `shown` = the rows as listed (filtered and sorted) when it was clicked. */
  onTradeClick?: (trade: OpenTrade, shown: OpenTrade[]) => void;
  /** Fired when the open/closed segmented toggle changes (and once on mount
   *  with the initial/persisted value). Lets the parent drive its deal fetch
   *  by status, since the toggle state lives in this widget but the data is
   *  fetched by the page. Only meaningful with `enableStatusToggle`. */
  onStatusFilterChange?: (status: 'open' | 'closed') => void;
  /** The deal to mark as selected (the one last viewed). */
  selectedDealId?: string | null;
  onRefresh?: () => void;
  bulkActions?: BulkAction<OpenTrade>[]; // Allow parent to define bulk actions
  /** Raw DCADeals[] sourced by the parent. The widget uses this as a lookup
   *  pool when opening the deal-detail drawer, so callers whose displayed
   *  trades came from a different fetch (e.g. `useDcaDeals({terminal:false})`
   *  on the Trading Bots /deals tab) don't fall through to the navigate
   *  fallback just because the widget's internal `useDcaDeals({terminal:true})`
   *  doesn't contain those deals. */
  rawDeals?: DCADeals[];
  /** When the widget is driven by external `data.trades` (e.g. the hedge bot
   *  drawer feeding combined-leg deals), the internal GraphQL loading flag is
   *  bypassed and `isLoading` would be permanently false — so a parent that
   *  fetches those trades itself must pass its own loading state here to get
   *  the skeleton while the fetch is in flight. Ignored unless external
   *  `data.trades` is supplied. */
  externalLoading?: boolean;
  /** Optional node rendered in place of the default skeleton while loading.
   *  The bot drawer passes the shared `DealsLoadingIndicator` so hedge bots
   *  show the same "Loading deals…" treatment as the single-bot deals table. */
  loadingIndicator?: React.ReactNode;
  /**
   * Server-paged mode (large accounts, or a deal list the server capped):
   * `data.trades` is ONE page; paging/sort/search go to the server through
   * `serverSide`. Only columns in `fields` are server-sortable; the rest show
   * a greyed sort icon.
   */
  serverPaging?: {
    serverSide: DataTableServerSide;
    fields: Record<string, ColumnServerFields>;
    /** Every deal matching the current query — makes exports complete. */
    fetchAllDeals?: () => Promise<DCADeals[]>;
  };
  /** Maps a fetched deal to the row a caller-supplied `data.trades` holds
   *  (for complete exports in server mode). Defaults to the widget's own. */
  exportDealToTrade?: (deal: DCADeals) => OpenTrade;
  /** The supplied trades are a capped subset: render "N of M" beside the
   *  status toggle so the list never reads as complete. */
  partial?: { shown: number; total: number } | null;
  /** Rendered after the status toggle (e.g. a bot's "Open Deal" button);
   *  the compact form is used when the toolbar is tight. Pass memoised nodes. */
  toolbarAction?: React.ReactNode;
  toolbarActionCompact?: React.ReactNode;
}

// Stable module-level defaults. Using inline `= []` / `= {}` defaults in the
// destructure (or inline object props below) mints a NEW reference every render,
// which churns the `columns` memo / DataTable table-preference state every render
// and can drive a "Maximum update depth exceeded" remount loop (React #185).
const EMPTY_STRING_LIST: string[] = [];
const TRADES_DEFAULT_COLUMN_VISIBILITY = {
  positionValue: false,
  unrealizedProfitPercentage: false,
  realizedProfitPercentage: false,
  netPnl: false,
  netPnlPercentage: false,
  gridProfitPercentage: false,
};
const TRADES_DEFAULT_PINNED_COLUMNS = { left: [], right: ['actions'] };

/** The selected deal, for the cards: their component identity must not change. */
const SelectedDealContext = React.createContext<string | null>(null);

const openTradePosition = (t: OpenTrade): DealPositionRef => ({
  active: t.active,
  size: Number(t.size || 0),
  symbol: t.symbol,
  exchange: t.exchange,
  quoteAsset: t.quoteAsset,
});

const OpenOrdersWidget: React.FC<OpenTradesWidgetProps> = ({
  widgetId = 'open-trades',
  data: _data,
  settings: _settings,
  botId,
  showClosedTrades: _showClosedTrades = false,
  enableStatusToggle: _enableStatusToggle = false,
  defaultStatusFilter,
  filteredExchanges = EMPTY_STRING_LIST,
  filteredBotTypes = EMPTY_STRING_LIST,
  filteredStrategies = EMPTY_STRING_LIST,
  emptyMessage = 'No trades found',
  emptyContent,
  enableCardView = true,
  defaultColumnVisibility = TRADES_DEFAULT_COLUMN_VISIBILITY,
  defaultView = 'cards',
  privacyMode = false,
  pinHeaderOnPageScroll = false,
  hideBotName = false,
  botTypeOverride,
  onTradeClick,
  onStatusFilterChange,
  selectedDealId = null,
  bulkActions,
  rawDeals,
  externalLoading,
  loadingIndicator,
  serverPaging,
  exportDealToTrade,
  partial,
  toolbarAction,
  toolbarActionCompact,
}) => {
  const navigate = useNavigate();
  const colors = useChartColors();

  // Stable refs for TradeCardWrapper closure values — updated every render so
  // the memoised component always reads the latest values without needing to
  // recreate its function reference (which would cause full card remounts).
  const onTradeClickRef = useRef(onTradeClick);
  onTradeClickRef.current = onTradeClick;
  const shownRowsRef = useRef<OpenTrade[]>([]);
  const onFilteredRowsChange = useCallback((rows: OpenTrade[]) => {
    shownRowsRef.current = rows;
  }, []);
  const privacyModeRef = useRef(privacyMode);
  privacyModeRef.current = privacyMode;
  const botTypeOverrideRef = useRef(botTypeOverride);
  botTypeOverrideRef.current = botTypeOverride;

  const getBotTypeForChipRef = useRef<(type: string) => BotTypesEnum>(
    () => BotTypesEnum.dca
  );

  const showClosedTrades = useMemo(
    () => _showClosedTrades,
    [_showClosedTrades]
  );
  // Persist the Open/Closed segment toggle alongside the table's other prefs
  // (under the same tableId the DataTable uses below) so it survives reloads.
  const [statusFilter, setStatusFilter] = useTableCustomState<
    'open' | 'closed'
  >(
    `${widgetId}-trades`,
    'statusFilter',
    defaultStatusFilter ?? (showClosedTrades ? 'closed' : 'open')
  );
  const enableStatusToggle = useMemo(
    () => _enableStatusToggle,
    [_enableStatusToggle]
  );
  const effectiveShowClosedTrades = useMemo(
    () => (enableStatusToggle ? statusFilter === 'closed' : showClosedTrades),
    [enableStatusToggle, statusFilter, showClosedTrades]
  );

  // Report the toggle value up so the parent can fetch the matching status.
  // Fires on mount (syncing the persisted value) and on every change. Kept in
  // a ref so changing the callback identity doesn't re-fire it.
  const onStatusFilterChangeRef = useRef(onStatusFilterChange);
  onStatusFilterChangeRef.current = onStatusFilterChange;
  useEffect(() => {
    if (!enableStatusToggle) return;
    onStatusFilterChangeRef.current?.(statusFilter);
  }, [enableStatusToggle, statusFilter]);

  // State for orders dialog
  const [ordersDialogOpen, setOrdersDialogOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<{
    dealId: string;
    botId: string;
    symbol: string;
    exchange: string;
  } | null>(null);

  // Subscribe to the raw orders slice so socket-driven order writes re-render
  // this widget. The memoized LiveUpdateContext no longer re-renders on store
  // writes, so a render-time getAllOrders() getter would stay frozen. Selecting
  // `orders` (whose identity changes only on order writes, not on loading/error
  // writes) and deriving via the store's getAllOrders keeps liveOrdersData
  // referentially stable across unrelated renders.
  const ordersState = useOrderStore((s) => s.orders);
  const getAllOrders = useOrderStore((s) => s.getAllOrders);
  // Memoize liveOrders so that transformDCADealToOpenTrade (which lists liveOrders
  // as a dependency) is not recreated on every render. Without this, any parent
  // re-render (e.g. from latestPrices updates) would cascade through baseTrades →
  // trades → DataTable → all cards re-render unnecessarily.
  const liveOrdersData = useMemo(
    () => getAllOrders(),
    // `ordersState` is the reactive trigger: getAllOrders() reads the store
    // imperatively, so the memo must recompute when the orders slice changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ordersState, getAllOrders]
  );
  const liveOrders = useMemo(
    () =>
      Object.values(liveOrdersData)
        .flat()
        .filter((order) => {
          // Filter out orders with missing required fields
          // OrderData has 'time' and 'transactTime' fields, not 'timestamp'
          const hasTimestamp = !!(order?.time || order?.transactTime);
          const hasId = !!(order?.id || order?.clientOrderId);

          // Only show orders with NEW, PARTIALLY_FILLED, or PENDING status
          // FILLED orders should not appear as open trades
          const isOpenStatus =
            order?.status &&
            ['NEW', 'PARTIALLY_FILLED', 'PENDING', 'PENDING_CANCEL'].includes(
              order.status
            );

          if (!hasId || !hasTimestamp) {
            // Silently skip - these warnings flood the console for completed orders
            return false;
          }

          if (!isOpenStatus) {
            // Filter out filled/canceled orders
            return false;
          }

          return true;
        }),

    [liveOrdersData]
  );

  // Only whether a price snapshot has arrived: the per-row values come from
  // the deal list hook (or the parent), so holding every tick in state here only
  // re-rendered the whole widget on each price refresh.
  const [pricesLoaded, setPricesLoaded] = useState(false);

  useEffect(() => {
    const unsubscribe = getLatestPrices((result: GetLatestPricesResult) => {
      if (result.status === 'OK' && result.data) {
        if (result.data.length) setPricesLoaded(true);
      } else {
        logger.error(`${LOG_PREFIX}: Price fetch failed`, {
          reason: result.reason,
        });
      }
    }, false);

    return () => unsubscribe();
  }, []);

  // Unrealized/net P&L are computed from the live-prices feed. Until it
  // arrives the values fall back to a stale/zero number, so gate the
  // price-dependent cells on a skeleton (legacy parity with main-dash's
  // per-row `loadedPrices`).
  const pricesLoading = !pricesLoaded;


  // Check if external trade data is provided
  const externalTrades = _data?.['trades'] as OpenTrade[] | undefined;
  const useExternalData = Array.isArray(externalTrades);

  // The fetch follows the open/closed toggle (the backend defaults to
  // open-only when no status is sent).
  // A parent that supplies both the trades and the raw deals needs nothing
  // from this fetch (the drawer lookup is served by `rawDeals`); skipping it
  // saves a whole terminal-deal list read on every Deals tab. The widget's own
  // list (the Trading Terminal's open orders) pages on the server for large
  // accounts, or once its first window comes back capped.
  const internalDeals = useDealTablePaging({
    status: effectiveShowClosedTrades ? 'closed' : 'open',
    terminal: !botId,
    ...(botId ? { botId } : {}),
    tableId: enableStatusToggle
      ? `${widgetId}-trades-${statusFilter}`
      : `${widgetId}-trades`,
    enabled: !(useExternalData && Array.isArray(rawDeals)),
  });
  const dcaDealsResponse = internalDeals.deals;
  const graphqlLoading = internalDeals.isLoading;
  const graphqlError = internalDeals.error;
  // Server paging applies to the table only when it shows this widget's own
  // list; a parent passing `data.trades` decides for its rows.
  const effectiveServerPaging =
    serverPaging ?? (useExternalData ? undefined : internalDeals.serverPaging);

  const activeDealsRaw = useMemo(() => {
    // Merge internally-fetched deals with caller-supplied rawDeals (de-duped
    // by _id) so the deal-drawer find covers both sources. Without this the
    // Trading Bots /deals tab loses its drawer because its deals come from
    // `useDcaDeals({terminal:false})` while the widget fetches `terminal:true`.
    const seen = new Set<string>();
    const merged: DCADeals[] = [];
    const push = (d: DCADeals | undefined) => {
      if (!d || !d._id || seen.has(d._id)) return;
      seen.add(d._id);
      merged.push(d);
    };
    dcaDealsResponse.forEach(push);
    rawDeals?.forEach(push);
    return merged.filter((d) => isActiveDealStatus(d.status));
  }, [dcaDealsResponse, rawDeals]);

  // Broader pool for the drawer-open lookup that doesn't gate on active
  // status, so closed deals can also be opened in the drawer when the parent
  // explicitly handed us their raw deals.
  const allKnownDeals = useMemo(() => {
    const seen = new Set<string>();
    const merged: DCADeals[] = [];
    const push = (d: DCADeals | undefined) => {
      if (!d || !d._id || seen.has(d._id)) return;
      seen.add(d._id);
      merged.push(d);
    };
    dcaDealsResponse.forEach(push);
    rawDeals?.forEach(push);
    return merged;
  }, [dcaDealsResponse, rawDeals]);
  const [openDetailDrawerTrade, setOpenDetailDrawerTrade] = useState<
    DCADeals[] | null
  >(null);
  // The raw deal we hand the edit drawer carries no bot type of its own (see
  // the `botType` prop on DealEditDrawer), so capture it from the row being
  // edited — the transformed row is the only place the deal's engine is known
  // on this side. Without it the drawer defaults every deal to DCA and a
  // combo save goes out as the DCA mutation, which reads a different
  // collection and fails with "Deal not found".
  const [editDrawerBotType, setEditDrawerBotType] = useState<
    BotTypesEnum | undefined
  >(undefined);
  // Read-only "Trade Details" drawer (separate from the editable
  // DealEditDrawer that openDetailDrawerTrade above feeds). Card body click
  // and the row's "View Details" menu open this one; the row's "Edit" menu
  // opens the editable one.
  const [openDetailsTrade, setOpenDetailsTrade] = useState<OpenTrade | null>(
    null
  );
  const openDetailsRef = useRef<(trade: OpenTrade) => void>(() => undefined);
  openDetailsRef.current = setOpenDetailsTrade;

  const handleCloseEditDrawer = useCallback(() => {
    setOpenDetailDrawerTrade(null);
    setEditDrawerBotType(undefined);
  }, []);
  const showEditDrawer = useMemo(
    () => openDetailDrawerTrade !== null,
    [openDetailDrawerTrade]
  );

  const openEditInBotDrawer = useCallback(
    (trade: TransformedTrade) => {
      if (!trade.botId) {
        toast.error('Bot details are unavailable for this deal');
        return;
      }

      // Terminal deals stay in the terminal — never send the user to a bot
      // page for them (the route would resolve to a broken DCA view).
      if (
        trade.terminal ||
        mapOpenTradeTypeToBotType(trade.type, botTypeOverride) ===
          BotTypesEnum.terminal
      ) {
        toast.error('Terminal deals have no bot page');
        return;
      }

      const botTypeForRoute = mapOpenTradeTypeToBotType(
        trade.type,
        botTypeOverride
      );
      const route = buildBotViewRoute(botTypeForRoute, trade.botId);
      const query = new URLSearchParams({
        tab: 'deals',
        editDealId: trade.id,
        chartDealId: trade.id,
      });

      navigate(`${route}?${query.toString()}`);
    },
    [botTypeOverride, navigate]
  );

  /*   const graphQueryKey = enableStatusToggle ? 'dcaDealList' : 'getDCADeals';
  const graphQuery = enableStatusToggle
    ? GraphQlQuery.dcaDealList({
        terminal: true,
        status: effectiveShowClosedTrades
          ? DCADealStatusEnum.closed
          : DCADealStatusEnum.open,
      })
    : GraphQlQuery.getDCADeals({ terminal: true });

  const {
    data: dcaDealsResponse,
    isLoading: graphqlLoading,
    error: graphqlError,
  } = useGraphQL<GetDCADealsData>(graphQueryKey, graphQuery); */

  // In external-data mode the internal GraphQL fetch is bypassed, so honor the
  // parent's own loading flag (e.g. hedge drawer's paginated hedge-deal fetch)
  // — otherwise the widget would show its empty state while deals are still
  // streaming in.
  const isLoading = useExternalData ? (externalLoading ?? false) : graphqlLoading;
  const error = useExternalData ? null : graphqlError;

  // Log GraphQL errors for debugging
  useEffect(() => {
    if (graphqlError) {
      logger.error(
        '[OpenOrdersWidget] GraphQL query error - falling back to live orders only:',
        {
          error: graphqlError,
          message:
            graphqlError instanceof Error
              ? graphqlError.message
              : String(graphqlError),
        }
      );
    }
  }, [graphqlError]);

  // Transform GraphQL data to match OpenTrade interface
  const transformDCADealToOpenTrade = useCallback(
    (deal: DCADeals): OpenTrade => {
      const dcaBot = Array.isArray(deal.dcaBot) ? deal.dcaBot[0] : deal.dcaBot;
      const resolvedExchange = dcaBot?.exchange || deal.exchange || 'Unknown';
      logger.info('Raw DCA Deal Data:', {
        botId: deal.botId,
        exchangeUUID: deal.exchangeUUID,
        exchange: resolvedExchange,
        symbol: deal.symbol?.symbol,
        status: deal.status,
        isActiveByStatus: isActiveDealStatus(deal.status),
      });

      const exchange = resolvedExchange;
      const symbol = deal.symbol.symbol;
      const baseSymbol = symbol.replace(deal.symbol.quoteAsset, '');
      const pair = `${baseSymbol}/${deal.symbol.quoteAsset}`;

      // Use real data from DCA deal
      const initialInvestment = Number(deal.initialBalances.quote || 0);
      const currentBaseAmount = Number(deal.currentBalances.base || 0);
      const currentQuoteAmount = Number(deal.currentBalances.quote || 0);

      const dealOrders = liveOrders.filter(
        (order) =>
          (order as { dealId?: string }).dealId === deal._id &&
          String((order as { status?: string }).status || '').toLowerCase() ===
            'filled'
      );

      const executions = dealOrders.map((order) => {
        const normalizedSide = String(
          (order as { side?: string; type?: string }).side ||
            (order as { side?: string; type?: string }).type ||
            'buy'
        ).toLowerCase();

        const quantity = Number(
          (order as { executedQty?: string; origQty?: string; amount?: number })
            .executedQty ||
            (
              order as {
                executedQty?: string;
                origQty?: string;
                amount?: number;
              }
            ).origQty ||
            (order as { amount?: number }).amount ||
            0
        );
        const price = Number((order as { price?: number | string }).price || 0);

        return {
          id: String((order as { clientOrderId?: string }).clientOrderId || ''),
          action: (normalizedSide === 'sell' ? 'sell' : 'buy') as
            | 'buy'
            | 'sell',
          timestamp:
            (order as { updateTime?: number }).updateTime ||
            (order as { time?: number }).time ||
            Date.now(),
          quantity,
          price,
          fee: 0,
          cost: quantity * price,
        };
      });

      const executionSummary = executions.length
        ? calculateExecutionsSummary(executions)
        : null;

      // Use initialPrice if available, otherwise calculate average entry price
      const deployedCapital = initialInvestment - currentQuoteAmount;
      const fallbackEntryPrice =
        currentBaseAmount > 0 && deployedCapital > 0
          ? deployedCapital / currentBaseAmount
          : 0;
      const entryPrice =
        executionSummary?.averageEntryPrice ??
        (deal.initialPrice ? Number(deal.initialPrice) : fallbackEntryPrice);

      // Strategy-aware calculations matching legacy (terminal/utils.ts)
      const isFutures = Boolean(deal.settings?.futures);
      const isCoinm = Boolean(deal.settings?.coinm);
      const avgPriceNum = Number(deal.avgPrice || entryPrice || 0);

      const metricsInput = {
        strategy: deal.strategy,
        status: deal.status,
        avgPrice: avgPriceNum,
        usage: {
          current: {
            base: Number(deal.usage?.current?.base || 0),
            quote: Number(deal.usage?.current?.quote || 0),
          },
        },
        currentBalances: deal.currentBalances,
        initialBalances: deal.initialBalances,
        futures: isFutures,
        coinm: isCoinm,
        leverage: deal.settings?.leverage,
        marginType: deal.settings?.marginType,
      };

      const cost = calculateDealCost(metricsInput);
      const size = calculateDealSize(metricsInput);
      const value = calculateDealValue(metricsInput);

      // Unrealized P&L in USD: the canonical fee-inclusive value computed
      // live for the rows of a server page (useDealTablePaging overlays it as
      // `unrealizedUsd`), otherwise the server's stored value. Closed/canceled
      // deals have none. (Was a gross, quote-unit formula labelled in dollars.)
      const unrealizedPnl = !isActiveDealStatus(deal.status)
        ? 0
        : ((deal as { unrealizedUsd?: number }).unrealizedUsd ??
          serverDealUnrealizedPnl(
            deal as unknown as Parameters<typeof serverDealUnrealizedPnl>[0]
          )?.unrealizedUsd);
      // Realized P&L comes from the backend's authoritative `deal.profit`, the
      // same source `dcaDealToOpenTrade` / `comboDealToOpenTrade` use. Do NOT
      // derive it from `executionSummary` (same trap as `avgPrice` below):
      // `liveOrders` is filtered to OPEN statuses only, so the FILLED filter
      // feeding `executions` can never match, the summary is always null, and
      // `?? 0` silently overwrote every deal's real profit with 0.00.
      const realizedPnl = Number(deal.profit?.totalUsd || 0);
      const usagePercentage = cost > 0 ? (value / cost) * 100 : 0;

      // Use createTime if available, otherwise generate realistic creation time
      let createdTime: Date;
      if (deal.createTime) {
        createdTime = new Date(deal.createTime);
      } else {
        const daysAgo = Math.floor(Math.random() * 30);
        const hoursAgo = Math.floor(Math.random() * 24);
        createdTime = new Date(
          Date.now() - (daysAgo * 24 + hoursAgo) * 60 * 60 * 1000
        );
      }

      // How long the deal ran. A closed/canceled one stops at its close instead
      // of counting on to now — see `dealWorkingMs` (V1 parity, bug #567).
      // Deliberately NOT derived from `createdTime` above: that falls back to a
      // random date when `createTime` is missing, which would invent a runtime.
      // Formatted through the shared `formatDuration` so a deal that ran under
      // an hour reports the minutes it ran instead of flooring to "0H" (#567).
      const workingTime = formatDuration(dealWorkingMs(deal));

      // Convert type to match our interface
      const getBotType = (strategy: string): OpenTrade['type'] => {
        switch (strategy.toLowerCase()) {
          case 'dca':
          case 'long':
          case 'short':
            return 'DCA';
          case 'combo':
            return 'Combo';
          case 'hedge_dca':
            return 'Hedge DCA';
          case 'hedge_combo':
            return 'Hedge Combo';
          case 'grid':
            return 'Grid';
          default:
            return 'DCA';
        }
      };

      const isCombo =
        deal.strategy?.toLowerCase() === 'combo' ||
        deal.strategy?.toLowerCase() === 'hedge_combo';

      return {
        baseAsset: deal.symbol.baseAsset,
        quoteAsset: deal.symbol.quoteAsset,
        active: isActiveDealStatus(deal.status),
        id: deal._id,
        botId: deal.botId, // Add explicit botId
        type: botTypeOverride || getBotType(deal.strategy),
        // This transform only runs on the widget's internal fetch, which is
        // always `terminal: true` — so every deal here is a terminal deal.
        terminal: true,
        symbol,
        strategy: deal.strategy,
        status: deal.status,
        exchange,
        exchangeUUID: deal.exchangeUUID,
        botName: deal.botName,
        currentBalance: {
          base: currentBaseAmount,
          quote: currentQuoteAmount,
        },
        usage: {
          current: {
            base: currentBaseAmount,
            quote: currentQuoteAmount,
          },
        },
        profit: {
          total: Number(deal.profit?.total || 0),
          totalUsd: realizedPnl,
          pureBase: Number(deal.profit?.pureBase || 0),
          pureQuote: Number(deal.profit?.pureQuote || 0),
        },
        unrealizedProfit: unrealizedPnl,
        unrealizedPending: (deal as { unrealizedPending?: boolean })
          .unrealizedPending,
        // The backend's `deal.avgPrice` is the authoritative running average and
        // is what every other deal table shows (see `dcaDealToOpenTrade` /
        // `comboDealToOpenTrade`). Do NOT derive it from `executionSummary`
        // here: `liveOrders` is filtered to OPEN statuses only, so the FILLED
        // filter feeding `executions` can never match and the summary is always
        // null — which silently fell through to `entryPrice` (= initialPrice)
        // and left "Avg Price" frozen at the first entry after adding funds.
        avgPrice: avgPriceNum,
        levels: deal.levels,
        riskBased: deal.settings?.useRiskReward,
        created: +createdTime,
        notes: deal.note || '',
        pair,
        dealType: deal.settings.futures ? 'FUTURES' : 'SPOT',
        // `dealRefFromTrade` reads the deal kind from this flag, not from
        // `dealType`; without it the funds dialog sized a futures deal
        // against the spot wallet.
        futures: isFutures,
        side: deal.strategy === 'LONG' ? 'BUY' : 'SELL',
        orders: deal.levels.complete,
        entryPrice,
        pnl: realizedPnl,
        cost,
        value,
        size,
        usagePercentage,
        createdTime,
        workingTime,
        drawdown: deal.stats?.drawdownPercent
          ? deal.stats.drawdownPercent * 100
          : 0,
        runUp: deal.stats?.runUpPercent ? deal.stats.runUpPercent * 100 : 0,
        timeInLoss:
          deal.stats?.timeInLoss && deal.stats?.trackTime
            ? `${((deal.stats.timeInLoss / deal.stats.trackTime) * 100).toFixed(1)}%`
            : '-',
        timeInProfit:
          deal.stats?.timeInProfit && deal.stats?.trackTime
            ? `${((deal.stats.timeInProfit / deal.stats.trackTime) * 100).toFixed(1)}%`
            : '-',
        takeProfitConfig: deal.settings
          ? tpSLConfig(deal.settings, 'tp', isCombo)
          : '-',
        stopLossConfig: deal.settings
          ? tpSLConfig(deal.settings, 'sl', isCombo)
          : '-',
        outerGaugePercent: calculateDealUsagePercentage(deal),
        dealId: deal._id,
        // Additional fields for old dashboard parity
        initialBalances: deal.initialBalances,
        currentBalances: deal.currentBalances,
        closeTrigger: deal.closeTrigger,
        flags: deal.flags ?? undefined,
        ac: deal.ac,
        closePrice: deal.lastPrice,
        gridProfit: deal.profit?.gridProfit,
        gridProfitUsd: deal.profit?.gridProfitUsd,
        transactionsBuy: deal.transactions?.buy ?? 0,
        transactionsSell: deal.transactions?.sell ?? 0,
        transactionsTotal:
          (deal.transactions?.buy ?? 0) + (deal.transactions?.sell ?? 0),
        // ISO string, same reason as closeTime below: the Update Time column
        // re-parses this value (to render it and to sort on it) and a locale
        // string gets misparsed by new Date(), swapping day/month.
        updateTime: new Date(deal.updateTime).toISOString(),
        // ISO string so the Close Time column re-parses it unambiguously;
        // a locale string gets misparsed by new Date() and swaps day/month.
        closeTime: deal.closeTime
          ? new Date(deal.closeTime).toISOString()
          : undefined,
        trailingMode: deal.trailingMode,
        compoundBreakdown: computeCompoundBreakdown(deal.sizes),
      };
    },
    [botTypeOverride, liveOrders]
  );

  // FLICKER DEBUG: track what causes transformDCADealToOpenTrade to be recreated
  // (cascades into baseTrades → trades → DataTable re-render)
  const prevBotTypeOverrideRef = useRef(botTypeOverride);
  const prevLiveOrdersRef = useRef(liveOrders);
  const prevTransformRef = useRef(transformDCADealToOpenTrade);
  if (prevTransformRef.current !== transformDCADealToOpenTrade) {
    const changed = [];
    if (prevBotTypeOverrideRef.current !== botTypeOverride)
      changed.push('botTypeOverride');
    if (prevLiveOrdersRef.current !== liveOrders) changed.push('liveOrders');
    logger.debug(
      `[flicker] transformDCADealToOpenTrade recreated. Changed deps: [${changed.join(', ')}]`
    );
    prevBotTypeOverrideRef.current = botTypeOverride;
    prevLiveOrdersRef.current = liveOrders;
    prevTransformRef.current = transformDCADealToOpenTrade;
  }

  // Transform and filter data
  const baseTrades: OpenTrade[] = useMemo(() => {
    // Use external data if provided
    if (useExternalData && externalTrades) {
      let filteredTrades = externalTrades;

      // Apply filters
      if (filteredExchanges.length > 0) {
        filteredTrades = filteredTrades.filter((trade) =>
          filteredExchanges.includes(trade.exchange)
        );
      }

      if (filteredBotTypes.length > 0) {
        filteredTrades = filteredTrades.filter((trade) =>
          filteredBotTypes.includes(trade.type)
        );
      }

      if (filteredStrategies.length > 0) {
        filteredTrades = filteredTrades.filter((trade) =>
          filteredStrategies.includes(trade.strategy)
        );
      }

      return filteredTrades;
    }

    // Fallback to GraphQL data transformation
    if (isLoading || error || !dcaDealsResponse) {
      // No data available - return empty array
      // Note: Individual orders are not the same as open deals/trades
      return [];
    }

    let transformedTrades = dcaDealsResponse.map(transformDCADealToOpenTrade);

    // Note: We don't add individual live orders here as they are not deals/positions
    // This widget shows open DEALS, not individual orders

    // Apply filters
    if (filteredExchanges.length > 0) {
      transformedTrades = transformedTrades.filter((trade) =>
        filteredExchanges.includes(trade.exchange)
      );
    }

    if (filteredBotTypes.length > 0) {
      transformedTrades = transformedTrades.filter((trade) =>
        filteredBotTypes.includes(trade.type)
      );
    }

    if (filteredStrategies.length > 0) {
      transformedTrades = transformedTrades.filter((trade) =>
        filteredStrategies.includes(trade.strategy)
      );
    }

    // If requested, hide bot name from both table and card views
    if (hideBotName) {
      transformedTrades = transformedTrades.map((t) => ({
        ...t,
        botName: undefined,
      }));
    }

    // Debug: detect any transformed trades that are canceled but still present
    const canceledPresent = transformedTrades.filter((t) =>
      isCanceledDealStatus(t.status)
    );
    if (canceledPresent.length > 0) {
      logger.warn(
        `${LOG_PREFIX}: Found ${canceledPresent.length} canceled deal(s) in transformedTrades`,
        {
          examples: canceledPresent
            .slice(0, 5)
            .map((t) => ({ id: t.id, status: t.status, botId: t.botId })),
        }
      );
    } else {
      logger.debug(
        `${LOG_PREFIX}: No canceled deals in transformedTrades (count=${transformedTrades.length})`
      );
    }

    return transformedTrades;
  }, [
    useExternalData,
    externalTrades,
    dcaDealsResponse,
    isLoading,
    error,
    filteredExchanges,
    filteredBotTypes,
    filteredStrategies,
    hideBotName,
    transformDCADealToOpenTrade,
  ]);

  const trades = useMemo(() => {
    if (!enableStatusToggle) {
      return baseTrades;
    }

    const filtered = baseTrades.filter((trade) => {
      const status = trade.status?.toLowerCase();
      return effectiveShowClosedTrades
        ? isInactiveDealStatus(status)
        : isActiveDealStatus(status);
    });

    // Debug: log any canceled deals that ended up in the Open list
    const canceledInOpen = !effectiveShowClosedTrades
      ? filtered.filter((t) => isCanceledDealStatus(t.status))
      : [];
    if (canceledInOpen.length > 0) {
      logger.error(
        `${LOG_PREFIX}: Canceled deals are present in the Open list! count=${canceledInOpen.length}`,
        {
          examples: canceledInOpen
            .slice(0, 5)
            .map((t) => ({ id: t.id, status: t.status, botId: t.botId })),
        }
      );
    }

    logger.debug(
      `${LOG_PREFIX}: trades memo -> total baseTrades=${baseTrades.length}, filtered=${filtered.length}, effectiveShowClosedTrades=${effectiveShowClosedTrades}`
    );

    return filtered;
  }, [baseTrades, enableStatusToggle, effectiveShowClosedTrades]);
  const pricedTrades = useDealPositionValues(trades, openTradePosition);

  // Server mode: the table holds only the page on screen, so exports fetch
  // every deal matching the current status, filters, search and sort.
  const fetchAllServerDeals = effectiveServerPaging?.fetchAllDeals;
  const getExportData = useMemo(() => {
    if (!fetchAllServerDeals) return undefined;
    const toTrade = exportDealToTrade ?? transformDCADealToOpenTrade;
    return async (): Promise<OpenTrade[] | null> => {
      try {
        toast.info('Preparing export — fetching all deals…');
        const rows = (await fetchAllServerDeals()).map(toTrade);
        return hideBotName && !exportDealToTrade
          ? rows.map((t) => ({ ...t, botName: undefined }))
          : rows;
      } catch (error) {
        logger.error(`${LOG_PREFIX}: Failed to fetch all deals for export`, {
          error,
        });
        toast.error(
          'Could not fetch all deals — the export will only include the loaded ones'
        );
        return null; // DataTable falls back to the loaded rows
      }
    };
  }, [
    fetchAllServerDeals,
    exportDealToTrade,
    transformDCADealToOpenTrade,
    hideBotName,
  ]);

  // FLICKER DEBUG: track what causes baseTrades / trades to change
  const prevBaseTradesRef = useRef(baseTrades);
  const prevTradesRef = useRef(trades);
  useEffect(() => {
    if (prevBaseTradesRef.current !== baseTrades) {
      logger.debug(`[flicker] baseTrades reference changed`, {
        prevLen: prevBaseTradesRef.current.length,
        nextLen: baseTrades.length,
      });
      prevBaseTradesRef.current = baseTrades;
    }
    if (prevTradesRef.current !== trades) {
      logger.debug(`[flicker] trades reference changed`, {
        prevLen: prevTradesRef.current.length,
        nextLen: trades.length,
      });
      prevTradesRef.current = trades;
    }
  });

  // Convert type to match BotTypeChip expectations
  const getBotTypeForChip = useCallback(
    (type: string): BotTypesEnum =>
      mapOpenTradeTypeToBotType(type, botTypeOverride),
    [botTypeOverride]
  );
  getBotTypeForChipRef.current = getBotTypeForChip;

  const { openCount, closedCount } = useMemo(() => {
    let open = 0;
    let closed = 0;

    baseTrades.forEach((trade) => {
      const status = trade.status?.toLowerCase();
      const isClosed = isClosedDealStatus(status);
      if (isClosed) {
        closed += 1;
      } else {
        open += 1;
      }
    });

    // Server-paged: the page holds a slice; the server total is the count.
    if (effectiveServerPaging) {
      const n = effectiveServerPaging.serverSide.rowCount;
      return {
        openCount: statusFilter === 'open' ? n : open,
        closedCount: statusFilter === 'closed' ? n : closed,
      };
    }
    return { openCount: open, closedCount: closed };
  }, [baseTrades, effectiveServerPaging, statusFilter]);

  // Only the currently-selected status is actually loaded, so only its count is
  // meaningful. Show the number on the selected option and omit it on the other
  // to avoid a misleading "(0)" on the status the widget hasn't fetched.
  const openOptionLabel =
    statusFilter === 'open' ? `Open (${openCount})` : 'Open';
  const closedOptionLabel =
    statusFilter === 'closed' ? `Closed (${closedCount})` : 'Closed';
  const selectedStatusLabel =
    statusFilter === 'open' ? openOptionLabel : closedOptionLabel;

  // The status <Select> is handed to DataTable as `firstToolbarActions` /
  // `firstToolbarActionsCompact`. Both are deps of the `buttonConfigs` useMemo
  // in ToolbarButtonRow, whose result is the `buttons` prop of the React.memo'd
  // ResponsiveButtonRow — so inline JSX here produced a fresh element identity
  // on EVERY render of this widget, rebuilt the button array and defeated that
  // memo. On /bot?view=deals the deal stores are written once per socket event
  // (`bot deal update` / `data update` arrive ~30x/s on an account with active
  // deals), which is what RenderLoopTripwire reported as "ResponsiveButtonRow —
  // 26 renders in 769ms". Memoised on the primitives the markup actually reads,
  // so the element changes when the labels/counts change and not before.
  // `setStatusFilter` is a stable useCallback over a zustand action
  // (`useTableCustomState`), so it is safe as a dep. Same shape TopDeals
  // already uses for its own toolbar slot (`metricSelectFull`/`Compact`).
  const statusToggleFull = useMemo(
    () =>
      enableStatusToggle ? (
        <Select
          value={statusFilter}
          onValueChange={(value) => setStatusFilter(value as 'open' | 'closed')}
        >
          <SelectTrigger className="h-9 w-40">
            <SelectValue placeholder={selectedStatusLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">{openOptionLabel}</SelectItem>
            <SelectItem value="closed">{closedOptionLabel}</SelectItem>
          </SelectContent>
        </Select>
      ) : undefined,
    [
      enableStatusToggle,
      statusFilter,
      setStatusFilter,
      selectedStatusLabel,
      openOptionLabel,
      closedOptionLabel,
    ]
  );

  const statusToggleCompact = useMemo(
    () =>
      enableStatusToggle ? (
        <Select
          value={statusFilter}
          onValueChange={(value) => setStatusFilter(value as 'open' | 'closed')}
        >
          <SelectTrigger className="h-9 w-24">
            <SelectValue
              placeholder={
                statusFilter === 'open' ? `${openCount}` : `${closedCount}`
              }
            />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">{openOptionLabel}</SelectItem>
            <SelectItem value="closed">{closedOptionLabel}</SelectItem>
          </SelectContent>
        </Select>
      ) : undefined,
    [
      enableStatusToggle,
      statusFilter,
      setStatusFilter,
      openCount,
      closedCount,
      openOptionLabel,
      closedOptionLabel,
    ]
  );

  const toolbarActionFull = useMemo(
    () =>
      toolbarAction ? (
        <div className="flex items-center gap-sm">
          {statusToggleFull}
          {toolbarAction}
        </div>
      ) : (
        statusToggleFull
      ),
    [statusToggleFull, toolbarAction]
  );
  const toolbarActionCompactNode = useMemo(
    () =>
      toolbarActionCompact ? (
        <div className="flex items-center gap-1">
          {statusToggleCompact}
          {toolbarActionCompact}
        </div>
      ) : (
        statusToggleCompact
      ),
    [statusToggleCompact, toolbarActionCompact]
  );

  // Per-deal and bulk actions: one runner for this table's row menus, its
  // cards and its bulk actions, with their dialogs mounted once.
  const { runner: dealActions, dialogs: dealActionDialogs } = useDealActionHost(
    {
      onView: (deal) => {
        const trade = deal.trade as OpenTrade | undefined;
        if (!trade) return;
        if (onTradeClickRef.current) {
          onTradeClickRef.current(trade, shownRowsRef.current);
        } else {
          openDetailsRef.current(trade);
        }
      },
      onEdit: (deals) => {
        const found = deals
          .map(
            (deal) =>
              activeDealsRaw.find((d) => d._id === deal.dealId) ||
              allKnownDeals.find((d) => d._id === deal.dealId)
          )
          .filter((d): d is DCADeals => !!d);
        const first = deals[0]?.trade;
        if (found.length > 0 && first) {
          setEditDrawerBotType(
            mapOpenTradeTypeToBotType(first.type, botTypeOverrideRef.current)
          );
          setOpenDetailDrawerTrade(found);
          return;
        }
        if (first) {
          openEditInBotDrawer(first);
        }
      },
    }
  );

  const defaultBulkActions: BulkAction<OpenTrade>[] = useMemo(
    () =>
      buildDealBulkActions<OpenTrade>({
        toDeal: dealRefFromTrade,
        run: dealActions.run,
      }),
    [dealActions.run]
  );

  // Use provided bulk actions or default ones
  const effectiveBulkActions = bulkActions || defaultBulkActions;
  const setDealNoteMutation = useSetDealNote();

  // Local optimistic overrides for notes: dealId -> note
  const [noteOverrides, setNoteOverrides] = useState<Record<string, string>>(
    {}
  );

  const handleSaveNote = useCallback(
    (dealId: string, note: string, prevNote: string) => {
      if (note === prevNote) return;
      // Optimistic update
      setNoteOverrides((prev) => ({ ...prev, [dealId]: note }));
      setDealNoteMutation.mutate(
        { id: dealId, note },
        {
          onError: () => {
            // Revert on failure
            setNoteOverrides((prev) => ({ ...prev, [dealId]: prevNote }));
          },
        }
      );
    },
    // Stable `mutate` ref, not the whole react-query mutation object (new every
    // render) — keeps this callback (and the memoized `columns` that depends on
    // it) stable so DataTable cells don't remount every render (React #185).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setDealNoteMutation.mutate]
  );

  // Define table columns
  // Date columns bucket and render their day in the ACCOUNT's zone, the same
  // boundary the daily-profit surfaces use — not the browser's.
  const accountTimeZone = useAccountTimeZone();
  // Avg / Initial price render at the pair's own price precision.
  const pairsByProvider = useTradingPairsDataStore((s) => s.pairsByProvider);
  const columns: ColumnDef<OpenTrade>[] = useMemo(() => {
    const pairOf = (trade: OpenTrade) =>
      findTradingPair(pairsByProvider, trade.exchange, trade.symbol);
    const pricePrecisionOf = (trade: OpenTrade) =>
      pairOf(trade)?.priceAssetPrecision;
    // Balances render at the pair's base / quote precision (quote ≥ 2 decimals).
    const amountPrecisionOf = (trade: OpenTrade) => {
      const pair = pairOf(trade);
      if (!pair) return undefined;
      const precision = getPrecision(pair);
      return { base: precision.base, quote: Math.max(precision.quote, 2) };
    };
    const comboTypes = new Set(['Combo', 'Hedge Combo']);
    const hasComboFilter = filteredBotTypes.some((type) =>
      comboTypes.has(type)
    );
    const showComboOnlyColumns =
      (botTypeOverride && comboTypes.has(botTypeOverride)) || hasComboFilter;
    const isTerminalDealsTable =
      String(botTypeOverride || '').toLowerCase() === 'terminal';

    const baseCols: ColumnDef<OpenTrade>[] = [];

    if (!isTerminalDealsTable) {
      baseCols.push({
        accessorKey: 'type',
        header: 'Type',
        meta: {
          filterType: 'array',
          // Canonical value so picking "DCA" / "Combo" matches exactly instead
          // of also substring-matching "Hedge DCA" / "Hedge Combo".
          getOptionValue: (row: unknown) =>
            ((row as Record<string, unknown>)['type'] as string) || '',
          getFilterValue: (row: unknown) => {
            const trade = row as Record<string, unknown>;
            return (trade['type'] as string) || '';
          },
        },
        cell: ({ getValue }) => {
          const type = getValue() as string;
          return (
            <BotTypeChip
              botType={getBotTypeForChip(type)}
              size="xs"
              chipStyle="solid"
            />
          );
        },
      });
    }

    baseCols.push({
      accessorKey: 'symbol',
      header: 'Symbol',
      meta: SYMBOL_COLUMN_FILTER_META,
      cell: ({ row }) => {
        const symbol = row.getValue('symbol') as string;
        const { baseAsset, quoteAsset } = extractPairAssets(symbol);

        return (
          <CoinPair
            baseAsset={baseAsset}
            quoteAsset={quoteAsset}
            pair={formatTradingPair(symbol)}
            iconSize="sm"
            showText={true}
          />
        );
      },
    });

    // Conditionally include Bot Name column
    if (!hideBotName) {
      baseCols.push({
        accessorKey: 'botName',
        header: 'Bot Name',
        meta: {
          filterType: 'textSelect',
          // Picking "Coinbase" matches that bot only, not "Coinbase 2".
          getOptionValue: (row: unknown) =>
            ((row as Record<string, unknown>)['botName'] as string) || '',
        },
        cell: ({ getValue, row }) => {
          const botName = getValue() as string;
          const botId = row.original.botId;
          const type = row.original.type;

          if (!botName) {
            return <div className="text-sm text-muted-foreground">—</div>;
          }

          return (
            <div className="flex items-center gap-xs">
              <div
                className="text-sm text-muted-foreground truncate max-w-52"
                title={botName}
              >
                {botName}
              </div>
              <EditedDealIcon keys={row.original.editedSettings} />
              {/* Terminal deals stay in the terminal — no bot page to open */}
              {botId && !row.original.terminal && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const botTypeForRoute = getBotTypeForChip(type);
                    if (botTypeForRoute) {
                      window.open(
                        buildBotViewRoute(botTypeForRoute, botId),
                        '_blank'
                      );
                    }
                  }}
                  className="p-1 rounded hover:bg-muted/30"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </button>
              )}
            </div>
          );
        },
      });
    }

    // Continue with the rest of the columns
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
    const rest: ColumnDef<OpenTrade>[] = [
      {
        accessorKey: 'strategy',
        header: 'Strategy',
        meta: {
          filterType: 'array',
          getFilterValue: (row: unknown) => {
            const trade = row as Record<string, unknown>;
            return (trade['strategy'] as string) || '';
          },
        },
        cell: ({ getValue }) => {
          const strategy = getValue() as string;
          return (
            <StrategyChip strategy={strategy} size="xs" chipStyle="solid" />
          );
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        meta: { filterType: 'array' },
        cell: ({ getValue, row }) => {
          const status = getValue() as string;
          let chip = <StatusChip status={status} size="xs" />;
          // A deal closed on the exchange (not by the bot), or for less than it
          // held, says so here.
          const { ac } = row.original;
          if (
            dealClosedOutside(row.original) ||
            adaptiveCloseCutText(ac?.before, ac?.after)
          ) {
            chip = (
              <div className="flex flex-col items-start gap-0.5">
                {chip}
                <DealClosedOutsideBadge deal={row.original} />
                <AdaptiveCloseCutBadge before={ac?.before} after={ac?.after} />
              </div>
            );
          }
          // A deal the venue refused to open looks identical to one that is
          // simply waiting: same status, no orders, all-zero numbers. This is
          // the list a user scans when a signal produced nothing, so the reason
          // has to be reachable from the row itself.
          // The deal the bot's error is about: one of its orders the exchange
          // keeps refusing. Spec 396.
          const orderBlocked = activeDealOrderBlock(
            row.original as { status?: string; orderBlocked?: DealOrderBlock }
          );
          if (orderBlocked) {
            // Red, with the refusal in its tooltip: the deal is not healthy
            // while the exchange refuses one of its orders (spec 396 §4.8).
            chip = (
              <span data-testid="deal-order-blocked-dot">
                <StatusChip
                  status="error"
                  size="xs"
                  tooltip={dealOrderBlockedSummary(orderBlocked)}
                />
              </span>
            );
          }
          const startBlocked = (
            row.original as { startBlocked?: DealStartBlock }
          ).startBlocked;
          if (!startBlocked?.reason) {
            return chip;
          }
          return (
            <HelpTooltip tooltip={dealStartBlockedSummary(startBlocked)}>
              <span
                className="relative inline-flex items-center gap-0.5"
                data-testid="deal-start-blocked-dot"
              >
                {chip}
                <PauseCircle className="size-3 text-amber-500" />
              </span>
            </HelpTooltip>
          );
        },
      },
      {
        accessorKey: 'exchange',
        header: 'Exchange',
        meta: {
          filterType: 'array',
          getFilterValue: (row: unknown) => {
            const trade = row as Record<string, unknown>;
            return [trade['exchange'], trade['exchangeUUID']].filter(
              Boolean
            ) as string[];
          },
        },
        cell: ({ row, getValue }) => {
          const exchange = getValue() as string;
          const exchangeUUID = row.original.exchangeUUID || exchange;
          return (
            <ExchangeChip
              exchangeId={exchangeUUID}
              size="sm"
              layout="stacked"
              chipStyle="soft"
            />
          );
        },
      },
      {
        id: 'realizedProfit',
        accessorFn: (row) => Number(row.profit?.totalUsd || 0),
        header: 'Realized P&L',
        meta: {
          filterType: 'number', reportingUsd: true,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
        cell: ({ row }) => {
          if (isDealProfitUnknown(row.original)) return <DealProfitUnknown />;
          const profit = Number(row.original.profit?.totalUsd || 0);
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(profit, cost);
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
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
      },
      {
        // Nothing in the platform produces a `realizedProfitPercentage` field:
        // the rows come from `dcaDealToOpenTrade` / `transformDealToTrade`,
        // which emit `profit`/`pnl`/`cost` and no percentage. The old
        // `accessorKey` therefore read `undefined` for every row, so sorting
        // and the number filter were both silent no-ops while the cell still
        // rendered the right value off `row.original`. Derive it the same way
        // the cell does — and keep the column `id` the accessorKey used to
        // imply, so persisted visibility/order/width settings still resolve.
        id: 'realizedProfitPercentage',
        accessorFn: (row) =>
          calculatePnlPercentage(
            Number(row.profit?.totalUsd || 0),
            Number(row.cost || 0)
          ),
        header: 'Realized P&L, %',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        enableHiding: true,
        cell: ({ row }) => {
          if (isDealProfitUnknown(row.original)) return <DealProfitUnknown />;
          const profit = Number(row.original.profit?.totalUsd || 0);
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(profit, cost);
          if (privacyMode) {
            return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
          }
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
      },
      {
        id: 'unrealizedProfit',
        accessorFn: (row) =>
          toSortableMetricValue(
            calculateDealOpenPnl({
              active: row.active,
              unrealizedProfit: row.unrealizedProfit,
              realizedProfit: row.profit?.totalUsd,
            })
          ),
        header: 'Unrealized P&L',
        meta: {
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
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
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
        cell: ({ row }) => {
          // Closed/canceled deals have no unrealized P&L (legacy parity).
          if (!row.original.active) {
            return <span className="text-muted-foreground">-</span>;
          }
          if (pricesLoading) {
            return <Skeleton className="h-4 w-16" />;
          }
          const unrealizedProfit = calculateDealOpenPnl({
            active: row.original.active,
            unrealizedProfit: row.original.unrealizedProfit,
            realizedProfit: row.original.profit?.totalUsd,
          });
          if (isMetricUnavailable(unrealizedProfit)) {
            return (
              <span className="text-sm text-muted-foreground">
                Price unavailable
              </span>
            );
          }
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(
            Number(unrealizedProfit),
            cost
          );
          return (
            <ProfitAndPerc
              value={Number(unrealizedProfit)}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
              pending={row.original.unrealizedPending}
            />
          );
        },
      },
      {
        id: 'unrealizedProfitPercentage',
        accessorFn: (row) => {
          const percentage = calculatePnlPercentageNullable(
            calculateDealOpenPnl({
              active: row.active,
              unrealizedProfit: row.unrealizedProfit,
              realizedProfit: row.profit?.totalUsd,
            }),
            row.cost
          );
          return toSortableMetricValue(percentage);
        },
        header: 'Unrealized P&L, %',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        enableHiding: true,
        cell: ({ row }) => {
          // Closed/canceled deals have no unrealized P&L (legacy parity).
          if (!row.original.active) {
            return <span className="text-muted-foreground">-</span>;
          }
          if (pricesLoading) {
            return <Skeleton className="h-4 w-12" />;
          }
          const unrealizedProfit = calculateDealOpenPnl({
            active: row.original.active,
            unrealizedProfit: row.original.unrealizedProfit,
            realizedProfit: row.original.profit?.totalUsd,
          });
          if (isMetricUnavailable(unrealizedProfit)) {
            return (
              <ProfitLossPercChip
                value={0}
                size="sm"
                textValue="Price unavailable"
              />
            );
          }
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(
            Number(unrealizedProfit),
            cost
          );
          if (privacyMode) {
            return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
          }
          return (
            <PendingLiveValue
              pending={row.original.active && row.original.unrealizedPending}
            >
              <ProfitLossPercChip value={percentage} size="sm" />
            </PendingLiveValue>
          );
        },
      },
      {
        id: 'netPnl',
        accessorFn: (row) =>
          calculateDealNetPnl({
            active: row.active,
            unrealizedProfit: row.unrealizedProfit,
            realizedProfit: row.profit?.totalUsd,
          }),
        header: 'Net P&L',
        meta: {
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
        },
        aggregationFn: 'sum',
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
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
        cell: ({ row }) => {
          if (isDealProfitUnknown(row.original)) return <DealProfitUnknown />;
          if (row.original.active && pricesLoading) {
            return <Skeleton className="h-4 w-16" />;
          }
          const netPnl = calculateDealNetPnl({
            active: row.original.active,
            unrealizedProfit: row.original.unrealizedProfit,
            realizedProfit: row.original.profit?.totalUsd,
          });
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(netPnl, cost);
          return (
            <ProfitAndPerc
              value={netPnl}
              percentage={percentage}
              privacyMode={privacyMode}
              chipPosition="right"
              size="sm"
              pending={row.original.active && row.original.unrealizedPending}
            />
          );
        },
      },
      {
        accessorFn: (row) => {
          const netPnl = calculateDealNetPnl({
            active: row.active,
            unrealizedProfit: row.unrealizedProfit,
            realizedProfit: row.profit?.totalUsd,
          });
          const cost = Number(row.cost || 0);
          return calculatePnlPercentage(netPnl, cost);
        },
        header: 'Net P&L, %',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        enableHiding: true,
        cell: ({ row }) => {
          if (isDealProfitUnknown(row.original)) return <DealProfitUnknown />;
          if (row.original.active && pricesLoading) {
            return <Skeleton className="h-4 w-12" />;
          }
          const netPnl = calculateDealNetPnl({
            active: row.original.active,
            unrealizedProfit: row.original.unrealizedProfit,
            realizedProfit: row.original.profit?.totalUsd,
          });
          const cost = Number(row.original.cost || 0);
          const percentage = calculatePnlPercentage(netPnl, cost);
          if (privacyMode) {
            return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
          }
          return (
            <PendingLiveValue
              pending={row.original.active && row.original.unrealizedPending}
            >
              <ProfitLossPercChip value={percentage} size="sm" />
            </PendingLiveValue>
          );
        },
      },
      {
        accessorKey: 'avgPrice',
        header: 'Avg Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const value = Number(row.original.avgPrice || 0);
          const quoteAsset = row.original.quoteAsset || '';
          if (!value) return <span className="text-muted-foreground">-</span>;
          return `${formatPairPrice(value, pricePrecisionOf(row.original))} ${quoteAsset}`;
        },
      },
      {
        accessorKey: 'initialPrice',
        header: 'Initial Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const initialPrice = Number(row.original.initialPrice || 0);
          const entryPrice = Number(row.original.entryPrice || 0);
          const avgPrice = Number(row.original.avgPrice || 0);
          const value = initialPrice || entryPrice || avgPrice;
          const quoteAsset = row.original.quoteAsset || '';
          if (!value) return <span className="text-muted-foreground">-</span>;
          return `${formatPairPrice(value, pricePrecisionOf(row.original))} ${quoteAsset}`;
        },
      },
      {
        accessorKey: 'cost',
        header: 'Cost',
        meta: {
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          // Each row is in its own quote: total in USD, leaving out rows the
          // feed cannot convert (the footer says how many it covers).
          totalsMayLackValues: true,
          totalsValueFn: (row: OpenTrade) => quoteToUsd(row, row.cost),
        },
        aggregationFn: 'sum',
        cell: ({ row }) => {
          const cost = Number(row.original.cost || 0);
          const quoteAsset = row.original.quoteAsset || '';
          if (cost === 0)
            return <span className="text-muted-foreground">-</span>;
          return `${formatNumber(cost, true)} ${quoteAsset}`;
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
      },
      {
        accessorKey: 'value',
        header: 'Notional Value',
        meta: {
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          // Each row is in its own quote: total in USD, leaving out rows the
          // feed cannot convert (the footer says how many it covers).
          totalsMayLackValues: true,
          totalsValueFn: (row: OpenTrade) => quoteToUsd(row, row.value),
        },
        aggregationFn: 'sum',
        cell: ({ row }) => {
          const value = Number(row.original.value || 0);
          const quoteAsset = row.original.quoteAsset || '';
          if (value === 0)
            return <span className="text-muted-foreground">-</span>;
          return `${formatNumber(value, true)} ${quoteAsset}`;
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
      },
      {
        accessorKey: 'positionValue',
        header: 'Current Value',
        meta: {
          description: 'Position size × current price',
          filterType: 'number',
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsValueFn: (row: OpenTrade) => row.positionValueUsd ?? NaN,
        },
        aggregationFn: 'sum',
        sortUndefined: 'last',
        cell: ({ row }) => {
          const value = row.original.positionValue;
          if (row.original.active && value === undefined && pricesLoading) {
            return <Skeleton className="h-4 w-16" />;
          }
          if (!value) return <span className="text-muted-foreground">-</span>;
          return (
            <PendingLiveValue pending={row.original.positionValuePending}>
              {privacyMode
                ? '***'
                : `${formatNumber(value, true)} ${row.original.quoteAsset || ''}`}
            </PendingLiveValue>
          );
        },
        footerValue: (value: number) => (
          <span className="font-bold">
            {privacyMode
              ? '***'
              : `${getReportingCurrency().symbol}${formatNumber(usdToReporting(value), true)}`}
          </span>
        ),
      },
      {
        accessorKey: 'size',
        header: 'Size',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const size = Number(row.original.size || 0);
          const baseAsset = row.original.baseAsset || '';
          if (size === 0 || isNaN(size))
            return <span className="text-muted-foreground">-</span>;
          return `${formatNumber(size, false)} ${baseAsset}`;
        },
      },
      {
        accessorKey: 'createdTime',
        header: 'Created',
        meta: { filterType: 'date' },
        cell: ({ getValue }) => {
          const value = getValue() as Date;
          if (!value) return <span className="text-muted-foreground">-</span>;
          return (
            <div className="flex flex-col">
              <span className="text-sm">
                {value.toLocaleDateString(undefined, {
                  timeZone: accountTimeZone,
                })}
              </span>
              <span className="text-xs text-muted-foreground">
                {value.toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: accountTimeZone,
                })}
              </span>
            </div>
          );
        },
      },
      {
        id: 'orders',
        accessorFn: (row) => row.levels.complete,
        header: 'Orders',
        meta: { filterType: 'number', ...countTotalsMeta },
        footerValue: countFooter,
        enableSorting: true,
        cell: ({ row }) => {
          const levels = row.original.levels;
          return (
            <span className="text-sm font-medium">
              <DealLevelsText
                dealId={row.original.dealId || row.original.id}
                levels={levels}
              />
            </span>
          );
        },
      },
      {
        id: 'progress',
        header: 'Progress',
        meta: { filterType: 'string' },
        cell: ({ row }) => {
          const trade = row.original;
          const levels = trade.levels;

          return (
            <button
              type="button"
              className="flex justify-center items-center cursor-pointer hover:opacity-80 transition-opacity bg-transparent border-none p-0"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                console.log('[OpenOrdersWidget] Progress clicked', {
                  botId: trade.botId,
                  dealId: trade.dealId,
                  id: trade.id,
                  symbol: trade.symbol,
                });

                const dealInfo = {
                  dealId: trade.dealId || trade.id,
                  botId: trade.botId || trade.id, // Use id if botId is missing
                  symbol: trade.symbol,
                  exchange: trade.exchange,
                };
                console.log(
                  '[OpenOrdersWidget] Opening dialog with:',
                  dealInfo
                );
                setSelectedDeal(dealInfo);
                setOrdersDialogOpen(true);
                console.log('[OpenOrdersWidget] State should be updated now');
              }}
              title="Click to view orders"
            >
              <DealUsageGauge
                dealId={trade.dealId || trade.id}
                percent={trade.outerGaugePercent || 0}
                levels={levels}
                color={colors.success}
              />
            </button>
          );
        },
      },
      {
        accessorKey: 'drawdown',
        header: 'Drawdown',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: (value: number) => percentFooter(-Math.abs(value)),
        cell: ({ getValue }) => {
          const value = Number(getValue() || 0);
          if (value === 0)
            return <span className="text-muted-foreground">-</span>;
          return (
            <ProfitLossPercChip
              value={-Math.abs(value)}
              size="sm"
              showSign={false}
            />
          );
        },
      },
      {
        accessorKey: 'runUp',
        header: 'Run Up',
        meta: { filterType: 'number', ...averageTotalsMeta },
        footerValue: percentFooter,
        cell: ({ getValue }) => {
          const value = Number(getValue() || 0);
          if (value === 0)
            return <span className="text-muted-foreground">-</span>;
          return <ProfitLossPercChip value={value} size="sm" showSign={true} />;
        },
      },
      {
        id: 'timeInLoss',
        accessorFn: (row) => dealPercentStringSortValue(row.timeInLoss),
        header: 'Time In Loss',
        // The accessor is the numeric percentage the cell renders ("12.3%"),
        // so it both sorts and number-filters (`> 50`) in displayed units.
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const value = row.original.timeInLoss;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          return value;
        },
      },
      {
        id: 'timeInProfit',
        accessorFn: (row) => dealPercentStringSortValue(row.timeInProfit),
        header: 'Time In Profit',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const value = row.original.timeInProfit;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          return value;
        },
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
            dealWorkingTimeSortValue(row as OpenTrade) / 60,
        },
        cell: ({ row }) => {
          const value = row.original.workingTime;
          if (!value) return <span className="text-muted-foreground">-</span>;
          return value;
        },
      },
      {
        accessorKey: 'initialBalances',
        header: 'Initial Balances',
        meta: { filterType: 'string' },
        cell: ({ row }) => {
          const balances = row.original.initialBalances;
          if (!balances)
            return <span className="text-muted-foreground">-</span>;
          const baseAsset = row.original.baseAsset || '';
          const quoteAsset = row.original.quoteAsset || '';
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
      },
      {
        accessorKey: 'currentBalances',
        header: 'Current Balances',
        meta: { filterType: 'string' },
        cell: ({ row }) => {
          const balances = row.original.currentBalances;
          if (!balances)
            return <span className="text-muted-foreground">-</span>;
          const baseAsset = row.original.baseAsset || '';
          const quoteAsset = row.original.quoteAsset || '';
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
      },
      {
        accessorKey: 'closeTrigger',
        header: 'Close Trigger',
        meta: {
          filterType: 'array',
          getOptionValue: (row: unknown) =>
            ((row as Record<string, unknown>)['closeTrigger'] as string) || '',
        },
        cell: ({ row, getValue }) => {
          const value = getValue() as string;
          const status = row.original.status?.toLowerCase();
          // Only show for closed deals
          if (!isClosedDealStatus(status) || !value)
            return <span className="text-muted-foreground">-</span>;
          return (
            <span className="text-sm">
              {DCACloseTriggerEnumMap[value as keyof typeof DCACloseTriggerEnumMap] ??
                value}
            </span>
          );
        },
      },
      {
        accessorKey: 'closePrice',
        header: 'Close Price',
        meta: { filterType: 'number' },
        cell: ({ row }) => {
          const closePrice = Number(row.original.closePrice || 0);
          const status = row.original.status?.toLowerCase();
          // Only show for closed deals
          if (!isClosedDealStatus(status) || !closePrice)
            return <span className="text-muted-foreground">-</span>;
          return formatNumber(closePrice, true);
        },
      },
      {
        accessorKey: 'gridProfitUsd',
        header: 'Grid Profit',
        meta: {
          filterType: 'number',
          reportingUsd: true,
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsValueFn: (row: OpenTrade) =>
            Number((row as { gridProfitUsd?: number }).gridProfitUsd || 0),
        },
        aggregationFn: 'sum',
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
            {privacyMode ? '***' : formatUsdAsReporting(value)}
          </span>
        ),
        cell: ({ row }) => {
          const type = row.original.type;
          // Only show for Combo and Hedge Combo bots
          if (type !== 'Combo' && type !== 'Hedge Combo') {
            return <span className="text-muted-foreground">-</span>;
          }
          const gridProfitUsd = Number(row.original.gridProfitUsd || 0);
          const gridProfit = Number(row.original.gridProfit || 0);
          if (gridProfitUsd === 0 && gridProfit === 0)
            return <span className="text-muted-foreground">-</span>;
          const cost = Number(row.original.cost || 0);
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
      },
      {
        id: 'gridProfitPercentage',
        accessorFn: (row) => dealGridProfitPercentageSortValue(row),
        header: 'Grid Profit, %',
        meta: { filterType: 'number' },
        enableHiding: true,
        cell: ({ row }) => {
          const type = row.original.type;
          // Only show for Combo and Hedge Combo bots
          if (type !== 'Combo' && type !== 'Hedge Combo') {
            return <span className="text-muted-foreground">-</span>;
          }
          const gridProfitUsd = Number(row.original.gridProfitUsd || 0);
          const gridProfit = Number(row.original.gridProfit || 0);
          if (gridProfitUsd === 0 && gridProfit === 0)
            return <span className="text-muted-foreground">-</span>;
          const cost = Number(row.original.cost || 0);
          const percentage = cost > 0 ? (gridProfitUsd / cost) * 100 : 0;
          if (privacyMode) {
            return <ProfitLossPercChip value={0} size="sm" textValue="***" />;
          }
          return <ProfitLossPercChip value={percentage} size="sm" />;
        },
      },
      {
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
          const buy = row.original.transactionsBuy || 0;
          const sell = row.original.transactionsSell || 0;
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
      },
      {
        id: 'updateTime',
        accessorFn: (row) => toDealSortEpochMs(row.updateTime),
        header: 'Update Time',
        meta: { filterType: 'date' },
        cell: ({ row }) => {
          const value = row.original.updateTime;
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
      },
      {
        accessorKey: 'closeTime',
        header: 'Close Time',
        meta: { filterType: 'date' },
        cell: ({ row }) => {
          const value = row.original.closeTime;
          const status = row.original.status?.toLowerCase();
          // Only show for closed deals
          if (!isClosedDealStatus(status) || !value)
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
      },
      {
        accessorKey: 'takeProfitConfig',
        header: 'Take Profit Config',
        meta: { filterType: 'string' },
        cell: ({ getValue }) => {
          const value = getValue() as string;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          return <span className="text-sm whitespace-pre-line">{value}</span>;
        },
      },
      {
        accessorKey: 'stopLossConfig',
        header: 'Stop Loss Config',
        meta: { filterType: 'string' },
        cell: ({ getValue }) => {
          const value = getValue() as string;
          if (!value || value === '-')
            return <span className="text-muted-foreground">-</span>;
          return <span className="text-sm whitespace-pre-line">{value}</span>;
        },
      },
      {
        accessorKey: 'notes',
        header: 'Notes',
        meta: { filterType: 'string' },
        size: 200,
        cell: ({ row }) => {
          const trade = row.original;
          const currentNote = noteOverrides[trade.id] ?? trade.notes ?? '';
          return (
            <InlineNoteCell
              id={trade.id}
              note={currentNote}
              onSave={handleSaveNote}
            />
          );
        },
      },
      {
        accessorKey: 'id',
        header: 'Deal ID',
        meta: { filterType: 'string' },
        cell: ({ getValue }) => {
          const value = getValue() as string;
          if (!value) return <span className="text-muted-foreground">-</span>;

          const handleCopyDealId = (event: React.MouseEvent) => {
            event.stopPropagation();

            if (!navigator.clipboard) {
              toast.error('Clipboard is not available');
              return;
            }

            void navigator.clipboard
              .writeText(value)
              .then(() => {
                toast.success('Deal ID copied');
              })
              .catch((copyError) => {
                logger.error(`${LOG_PREFIX}: Failed to copy deal ID`, {
                  error: copyError,
                  dealId: value,
                });
                toast.error('Failed to copy deal ID');
              });
          };

          return (
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-xs font-mono">{value}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0"
                onClick={handleCopyDealId}
                title="Copy Deal ID"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const trade = row.original;
          return (
            <DealActionsMenu
              deal={dealRefFromTrade(trade)}
              surface="tradesTable"
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  className="p-0"
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Deal actions"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              }
            />
          );
        },
        // enableSorting: false,
        // enableHiding: false,
        size: 80,
      },
    ];

    let allColumns = [...baseCols, ...rest];

    const getColumnKey = (column: ColumnDef<OpenTrade>) =>
      'accessorKey' in column ? column.accessorKey : column.id;

    if (!effectiveShowClosedTrades) {
      allColumns = allColumns.filter((column) => {
        const key = getColumnKey(column);
        return (
          key !== 'closeTrigger' && key !== 'closePrice' && key !== 'closeTime'
        );
      });
    }

    if (!showComboOnlyColumns) {
      allColumns = allColumns.filter((column) => {
        const key = getColumnKey(column);
        return key !== 'gridProfitUsd' && key !== 'transactionsTotal';
      });
    }

    return allColumns;
  }, [
    colors.success,
    privacyMode,
    pricesLoading,
    hideBotName,
    getBotTypeForChip,
    setSelectedDeal,
    setOrdersDialogOpen,
    filteredBotTypes,
    effectiveShowClosedTrades,
    botTypeOverride,
    noteOverrides,
    handleSaveNote,
    accountTimeZone,
    pairsByProvider,
  ]);
  // Server-paged: only columns with a server field sort; others are greyed.
  const serverFields = effectiveServerPaging?.fields;
  const serverColumns = useMemo(
    () => (serverFields ? withServerFields(columns, serverFields) : columns),
    [columns, serverFields]
  );

  // Wrapper component to adapt props for TradeCard.
  // IMPORTANT: useMemo with an empty dep array ensures the component *type* (function
  // reference) never changes across renders. Without this, every re-render caused by
  // latestPrices state updates would produce a new component type, forcing DataTable to
  // fully unmount and remount every card (visible as flickering). All live values are
  // read through refs so the inner component always uses the latest callbacks/props.
  const TradeCardWrapper = useMemo(
    () =>
      ({ item }: { item: OpenTrade; index: number }) => (
        <SelectedDealContext.Consumer>
          {(selectedId) => (
        <TradeCard
          className={selectedId === item.id ? 'deal-selected outline-2 -outline-offset-2 outline-primary' : ''}
          trade={item}
          onClick={() => {
            // Card body / row click → read-only Trade Details drawer.
            // Parents that want a different click target can override via
            // `onTradeClick`.
            if (onTradeClickRef.current) {
              onTradeClickRef.current(item, shownRowsRef.current);
            } else {
              openDetailsRef.current(item);
            }
          }}
          enableEnhancedView={true}
          showChart={item.active}
          showTradeDrawer={false}
          privacyMode={privacyModeRef.current}
          botType={getBotTypeForChipRef.current(item.type)}
        />
          )}
        </SelectedDealContext.Consumer>
      ),
    [] // Never recreate — refs keep values current without changing the type reference
  );

  // FLICKER DEBUG: detect if TradeCardWrapper is unexpectedly recreated
  const prevTradeCardWrapperRef = useRef(TradeCardWrapper);
  if (prevTradeCardWrapperRef.current !== TradeCardWrapper) {
    logger.warn(
      `[flicker] TradeCardWrapper reference CHANGED — all cards will remount!`
    );
    prevTradeCardWrapperRef.current = TradeCardWrapper;
  }

  if (isLoading) {
    // A parent (e.g. the bot drawer) can supply a shared indicator so every
    // bot type's deals loading looks identical; otherwise fall back to the
    // skeleton used on the Trading page / terminal.
    if (loadingIndicator) {
      return <>{loadingIndicator}</>;
    }
    return (
      <div className="flex flex-col gap-sm p-md" aria-busy="true">
        <div className="flex items-center justify-between">
          <Skeleton className="h-6 w-32" />
          <div className="flex gap-xs">
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-md p-md rounded-lg bg-muted/40"
          >
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-xs">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-12" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center p-xl text-destructive">
        Error loading trades: {error.message}
      </div>
    );
  }

  return (
    <SelectedDealContext.Provider value={selectedDealId}>
    <DealActionsContext.Provider value={dealActions}>
      <div className="h-full flex flex-col">
        <DealEditDrawer
          open={showEditDrawer}
          onClose={handleCloseEditDrawer}
          trade={openDetailDrawerTrade}
          botType={editDrawerBotType}
        >
          <div />
        </DealEditDrawer>
        {openDetailsTrade && (
          <TradeDetailDrawer
            open={true}
            onClose={() => setOpenDetailsTrade(null)}
            trade={openDetailsTrade}
            privacyMode={privacyMode}
          >
            <div />
          </TradeDetailDrawer>
        )}
        <DataTable
          // Key table preferences (column visibility, sort, order) per status so
          // the Open and Closed lists keep independent layouts — e.g. hiding the
          // Unrealized P&L column or sorting only affects the list it was set on.
          tableId={
            enableStatusToggle
              ? `${widgetId}-trades-${statusFilter}`
              : `${widgetId}-trades`
          }
          columns={serverColumns}
          data={pricedTrades}
          serverSide={effectiveServerPaging?.serverSide}
          pinHeaderOnPageScroll={pinHeaderOnPageScroll}
          getExportData={getExportData}
          onFilteredRowsChange={onFilteredRowsChange}
          onRowClick={(row) => {
            // Match the card-click default: read-only details drawer unless
            // the parent passed an explicit `onTradeClick` override.
            if (onTradeClickRef.current) {
              onTradeClickRef.current(row, shownRowsRef.current);
            } else {
              openDetailsRef.current(row);
            }
          }}
          firstToolbarActions={
            partial ? (
              <div className="flex items-center gap-xs">
                {statusToggleFull}
                <PartialCount
                  shown={partial.shown}
                  total={partial.total}
                  noun={statusFilter === 'closed' ? 'closed deals' : 'open deals'}
                />
                {toolbarAction}
              </div>
            ) : (
              toolbarActionFull
            )
          }
          firstToolbarActionsCompact={toolbarActionCompactNode}
          enableGlobalFilter={true}
          enableColumnFilters={true}
          enableSorting={true}
          enableColumnVisibility={true}
          defaultColumnVisibility={defaultColumnVisibility}
          enableCardView={enableCardView}
          emptyMessage={emptyMessage}
          emptyContent={
            emptyContent ?? (
              <EmptyState
                size="page"
                icon={<Receipt className="w-6 h-6" />}
                title={emptyMessage}
                description="When your bots open or close trades, they'll show up here."
              />
            )
          }
          className="flex-1"
          cardComponent={TradeCardWrapper}
          defaultView={defaultView}
          cardViewBreakpoints={{
            default: 1,
            600: 2,
            768: 2,
            1024: 3,
            1280: 4,
          }}
          cardViewGap={16}
          getRowId={(row) => row.id}
          {...(selectedDealId && {
            getRowIsSelected: (row: OpenTrade) => row.id === selectedDealId,
          })}
          bulkActions={effectiveBulkActions}
          defaultPinnedColumns={TRADES_DEFAULT_PINNED_COLUMNS}
          enableQuickFilterBar={true}
          quickFilterBarStorageKey={`${widgetId}-trades-filters`}
        />

        {/* Orders Dialog */}
        <DealOrdersDialog
          open={ordersDialogOpen}
          onClose={() => {
            logger.debug(`${LOG_PREFIX}: Closing orders dialog`);
            setOrdersDialogOpen(false);
            setSelectedDeal(null);
          }}
          dealId={selectedDeal?.dealId || ''}
          botId={selectedDeal?.botId || ''}
          symbol={selectedDeal?.symbol || ''}
          exchange={selectedDeal?.exchange || ''}
        />
        {dealActionDialogs}
      </div>
    </DealActionsContext.Provider>
    </SelectedDealContext.Provider>
  );
};

export default OpenOrdersWidget;
