import { cn } from '@/lib/utils';
import { exampleOrdersStore } from '@/utils/bots/dca/example-orders';
import { type ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle,
  ChevronDown,
  Clock,
  Copy,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from 'lucide-react';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import logger from '../../lib/loggerInstance';
import {
  formatOrderTime,
  formatPriceInQuote as priceInQuote,
  formatQuoteAmount,
} from '@/utils/formatters';
import { toast } from '@/lib/toast';
import {
  StrategyEnum,
  type AddFundsSettings,
  type DCAGrid,
  type DealComboTrail,
  type DealDcaTrail,
  type FundsTrigger,
  type PendingAddFundsEntry,
  type TransactionChart,
} from '../../types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ConfirmationDialog } from '../ui/confirmation-dialog';
import { ProgressBar } from '../ui/ProgressBar';
import { DataTable } from '../ui/data-table/data-table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import {
  useBuyDealBaseRemainder,
  useCancelOrder,
} from '@/hooks/useOrderActions';
import { formatNumber } from '@/utils/numberFormatter';
import { fundsTriggerView } from '@/utils/deals/fundsTriggerView';
import { useOrderStore } from '@/stores/live/orderStore';
import type { ViewOrder } from '@/types/bots';
import type { SmartViewOrder } from '@/hooks/bots/dca/useDealSmartOrders';
import { AdaptiveCloseCutBadge } from './AdaptiveCloseCutBadge';
import { OrderFee, OrderSlippage } from './OrderCostCells';
import {
  costTone,
  formatCost,
  isFiniteNumber,
  orderHasFee,
  orderHasSlippage,
} from '@/utils/tradingCosts';

type PendingFundsEntry = AddFundsSettings & { id: string };

type OrderRowModel = ViewOrder & { __smart?: boolean };

// Footer totals cover what actually executed: an unfilled (or projected) row
// adds nothing. One deal is one pair, so base and quote amounts share a unit.
const filledQty = (o: OrderRowModel): number =>
  o.__smart || !(o.filled > 0) ? 0 : o.filled;
const filledQuote = (o: OrderRowModel): number => filledQty(o) * o.price;
/** Fee paid in quote; NaN (footer n/m) when an order executed but carries no
 *  fee figure, so the total never silently undercounts. */
const paidFeeQuote = (o: OrderRowModel): number =>
  isFiniteNumber(o.feeQuote) ? o.feeQuote : filledQty(o) > 0 ? NaN : 0;

interface DealOrdersSectionProps {
  dealId: string;
  botId: string;
  botType: 'DCA' | 'Combo' | 'Hedge DCA' | 'Hedge Combo' | 'Grid' | 'Terminal' | 'Signal';
  exchange?: string;
  pendingOrders: ViewOrder[];
  completedOrders: ViewOrder[];
  isLoadingOrders: boolean;
  chartOrders?: DCAGrid[];
  chartTransactions?: TransactionChart[];
  /** Projected, not-yet-placed "smart order" ladder levels (parity w/ legacy). */
  smartOrders?: SmartViewOrder[];
  /** Sort direction for the ladder (long = high→low). */
  strategy?: StrategyEnum;
  /**
   * Deal's pending manual "add funds" requests. A pending order whose limit
   * price matches one of these is canceled via `cancelPendingAddFundsDealOrder`
   * (it tears down the pending request + the placed order), mirroring legacy.
   */
  pendingAddFunds?: PendingAddFundsEntry[];
  /** Deal's pending manual "reduce funds" requests (see `pendingAddFunds`). */
  pendingReduceFunds?: PendingFundsEntry[];
  /**
   * Add / reduce funds waiting for a price. Nothing is on the exchange, so
   * they are listed apart from the orders; cancelling one goes through
   * `cancelPendingAddFundsDealOrder` with the trigger's id.
   */
  fundsTriggers?: FundsTrigger[];
  /** Spec 408: DCA levels reached and trailing; nothing is on the exchange. */
  dcaTrail?: DealDcaTrail | null;
  /** Spec 408: an armed combo trailing take profit (net profit %). */
  comboTrail?: DealComboTrail | null;
  /**
   * When set, the NEXT DCA-order row gets an "Execute now" action that fills
   * that level at market instead of waiting for its price. The parent owns the
   * confirmation dialog and the mutation — this component only offers the
   * affordance on the one row it belongs on.
   * https://community.gainium.io/t/execute-next-dca-manually/5072
   */
  onExecuteNextDca?: (() => void) | undefined;
  /** Pair base asset, used to label base-order remainder quantities. */
  baseAsset?: string | undefined;
}

/**
 * Is this row still working on the venue — something that can yet execute?
 *
 * Terminal rows (`filled` / `cancelled`) are not, and no action that fills a
 * level belongs on them. Projected `__smart` rows are: they are the levels the
 * bot has not placed yet, which is exactly what "Execute now" acts on for a
 * `dcaByMarket` deal or beyond `activeOrdersCount`.
 */
const isRestingRow = (order: OrderRowModel): boolean =>
  !!order.__smart || order.status === 'pending' || order.status === 'partial';

const getStatusColor = (status: string) => {
  switch (status) {
    case 'pending':
      return 'bg-warning/10 text-warning border-warning/20';
    case 'filled':
      return 'bg-success/10 text-success border-success/20';
    case 'cancelled':
      return 'bg-destructive/10 text-destructive border-destructive/20';
    case 'partial':
      return 'bg-info/10 text-info border-info/20';
    case 'new':
      return 'bg-muted text-muted-foreground';
    default:
      return 'bg-muted text-muted-foreground';
  }
};

const getStatusIcon = (status: string) => {
  switch (status) {
    case 'pending':
      return <Clock className="w-3 h-3" />;
    case 'filled':
      return <CheckCircle className="w-3 h-3" />;
    case 'cancelled':
      return <XCircle className="w-3 h-3" />;
    case 'partial':
      return <Clock className="w-3 h-3" />;
    default:
      return <Clock className="w-3 h-3" />;
  }
};

const StatusBadge: React.FC<{ status: string }> = ({ status }) => (
  <Badge
    variant="outline"
    className={cn('text-xs border px-2 py-0.5', getStatusColor(status))}
  >
    <span className="flex items-center gap-1">
      {getStatusIcon(status)}
      {status}
    </span>
  </Badge>
);

const copyOrderId = async (orderId: string) => {
  try {
    await navigator.clipboard.writeText(orderId);
  } catch (error) {
    console.error('Failed to copy order ID:', error);
  }
};

/**
 * Card-view row context. The card renderer is handed to `DataTable` by
 * component type (`cardComponent`), so it can't close over the section's cancel
 * handlers the way the inline table cells can — it reads them from here instead.
 */
interface OrderCardContextValue {
  isCancellable: (order: OrderRowModel) => boolean;
  requestCancel: (order: OrderRowModel) => void;
  isCanceling: boolean;
}

const OrderCardContext = createContext<OrderCardContextValue | null>(null);

/**
 * The original (pre-table) order card. Now the non-default "Card" view of the
 * orders DataTable; the table view is the default. Kept visually identical to
 * the previous list so nothing regresses for users who prefer cards.
 */
const OrderCard: React.FC<{ item: OrderRowModel; index: number }> = ({
  item: order,
  index,
}) => {
  const ctx = useContext(OrderCardContext);
  const [isExpanded, setIsExpanded] = useState(false);

  const isBuy = order.type === 'buy';
  const isSmart = !!order.__smart;
  const fillPercentage =
    order.amount > 0 ? (order.filled / order.amount) * 100 : 0;
  const statusKey = isSmart ? 'new' : order.status;
  const statusLabel = isSmart ? 'new' : order.status;
  const cancellable = !isSmart && !!ctx?.isCancellable(order);

  const handleRowClick = (e: React.MouseEvent) => {
    if (isSmart) {
      return;
    }
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }
    setIsExpanded((v) => !v);
  };

  return (
    <div
      className={cn(
        'rounded-lg overflow-hidden transition-colors',
        // Card view sits flush against the toolbar otherwise — give the first
        // card the same breathing room above it as the gap between cards.
        index === 0 && '',
        isSmart ? 'bg-muted/25' : 'bg-muted/40'
      )}
    >
      {/* Order Summary Row */}
      <div
        className={cn(
          'p-md transition-colors',
          isSmart ? 'cursor-default' : 'cursor-pointer hover:bg-muted'
        )}
        onClick={handleRowClick}
      >
        <div className="flex items-center justify-between gap-md">
          {/* Left: Order Type & Status */}
          <div className="flex items-center gap-sm min-w-0 flex-1">
            <div
              className={cn(
                'p-xs rounded-lg',
                isSmart
                  ? 'bg-muted text-muted-foreground'
                  : isBuy
                  ? 'bg-success/10 text-success'
                  : 'bg-destructive/10 text-destructive'
              )}
            >
              {isSmart ? (
                <Sparkles className="w-5 h-5" />
              ) : isBuy ? (
                <TrendingUp className="w-5 h-5" />
              ) : (
                <TrendingDown className="w-5 h-5" />
              )}
            </div>

            <div className="flex flex-col min-w-0 flex-1">
              <span
                className={cn(
                  'text-sm font-semibold mb-1',
                  isSmart ? 'text-muted-foreground' : 'text-foreground'
                )}
              >
                {order.orderType || 'LIMIT'}
              </span>
              <div className="flex items-center gap-xs flex-wrap">
                <StatusBadge status={statusKey === 'new' ? statusLabel : statusKey} />
                <AdaptiveCloseCutBadge
                  before={order.acBefore}
                  after={order.acAfter}
                />
              </div>
            </div>
          </div>

          {/* Center: Price & Amount */}
          <div className="hidden md:flex flex-col items-end">
            <span className="text-sm font-medium">
              {priceInQuote(order.price, order.quoteAsset)}
            </span>
            <span className="text-xs text-muted-foreground">
              {order.amount.toFixed(6)}
            </span>
          </div>

          {/* Right: Total & Expand */}
          <div className="flex items-center gap-sm">
            <div className="flex flex-col items-end">
              <span className="text-sm font-semibold">
                {formatQuoteAmount(order.total, order.quoteAsset)}
              </span>
              {order.status === 'partial' && !isSmart && (
                <span className="text-xs text-muted-foreground">
                  {fillPercentage.toFixed(0)}% filled
                </span>
              )}
            </div>
            {!isSmart && (
              <ChevronDown
                className={cn(
                  'w-4 h-4 text-muted-foreground transition-transform',
                  isExpanded && 'rotate-180'
                )}
              />
            )}
          </div>
        </div>
      </div>

      {/* Expanded Details */}
      {isExpanded && (
        <div className="px-md bg-background/60">
          <div className="space-y-md">
            {/* Progress Bar for Partial Fills */}
            {order.status === 'partial' && (
              <div className="space-y-xs">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Fill Progress</span>
                  <span className="font-medium">
                    {order.filled.toFixed(6)} / {order.amount.toFixed(6)}
                  </span>
                </div>
                <ProgressBar
                  value={fillPercentage}
                  variant={fillPercentage === 100 ? 'success' : 'default'}
                  size="sm"
                />
              </div>
            )}

            {/* Order Details Grid */}
            <div className="grid grid-cols-2 gap-md">
              <div className="space-y-sm">
                {orderHasFee(order) && (
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">Fee</span>
                    <OrderFee order={order} />
                  </div>
                )}
                {orderHasSlippage(order) && (
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">
                      Slippage
                    </span>
                    <OrderSlippage order={order} />
                  </div>
                )}
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">
                    Order Price
                  </span>
                  <span className="text-sm font-medium">
                    {priceInQuote(order.price, order.quoteAsset)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Amount</span>
                  <span className="text-sm font-medium">
                    {order.amount.toFixed(6)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">Filled</span>
                  <span className="text-sm font-medium">
                    {order.filled.toFixed(6)}
                  </span>
                </div>
              </div>

              <div className="space-y-sm">
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">
                    Total Value
                  </span>
                  <span className="text-sm font-medium">
                    {formatQuoteAmount(order.total, order.quoteAsset)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs text-muted-foreground">
                    Remaining
                  </span>
                  <span className="text-sm font-medium">
                    {order.remaining.toFixed(6)}
                  </span>
                </div>
                {order.executedPrice &&
                  order.executedQuantity &&
                  order.executedQuantity > 0 && (
                    <div className="flex flex-col">
                      <span className="text-xs text-muted-foreground">
                        Avg. Executed Price
                      </span>
                      <span className="text-sm font-medium">
                        {priceInQuote(order.executedPrice, order.quoteAsset)}
                      </span>
                    </div>
                  )}
              </div>
            </div>

            {/* Order ID */}
            <div className="flex items-center justify-between">
              <div className="flex flex-col flex-1 min-w-0">
                <span className="text-xs text-muted-foreground mb-1">
                  Order ID
                </span>
                <span className="text-xs font-mono text-foreground truncate">
                  {order.id}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => copyOrderId(order.id)}
                className="shrink-0"
              >
                <Copy className="w-3 h-3 mr-1" />
                Copy
              </Button>
            </div>

            {/* Timestamps */}
            <div className="grid grid-cols-2 gap-md text-xs">
              <div className="flex flex-col">
                <span className="text-muted-foreground">Created</span>
                <span className="font-medium">
                  {formatOrderTime(order.createTime) ?? 'Not placed'}
                </span>
              </div>
              {order.updateTime && (
                <div className="flex flex-col">
                  <span className="text-muted-foreground">Updated</span>
                  <span className="font-medium">
                    {formatOrderTime(order.updateTime) ?? '—'}
                  </span>
                </div>
              )}
            </div>

            {/* Cancel action — only for cancellable open orders */}
            {cancellable && (
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={ctx?.isCanceling}
                  onClick={() => ctx?.requestCancel(order)}
                  className="text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
                >
                  <XCircle className="w-3 h-3 mr-1" />
                  {ctx?.isCanceling ? 'Canceling…' : 'Cancel order'}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const DealOrdersSection: React.FC<DealOrdersSectionProps> = ({
  dealId,
  botId,
  botType,
  exchange,
  pendingOrders: _pendingOrders,
  completedOrders: _completedOrders,
  isLoadingOrders: isLoading,
  chartOrders = [],
  chartTransactions = [],
  smartOrders = [],
  onExecuteNextDca,
  strategy = StrategyEnum.long,
  pendingAddFunds = [],
  pendingReduceFunds = [],
  fundsTriggers: _fundsTriggers = [],
  dcaTrail,
  comboTrail,
  baseAsset: baseAssetProp,
}) => {
  const [cancelTriggerTarget, setCancelTriggerTarget] =
    useState<FundsTrigger | null>(null);
  // Cancelled here, until the deal refresh stops returning them.
  const [droppedTriggers, setDroppedTriggers] = useState<string[]>([]);
  const fundsTriggers = useMemo(
    () =>
      _fundsTriggers
        .filter((t) => !droppedTriggers.includes(t.id))
        .map(fundsTriggerView),
    [_fundsTriggers, droppedTriggers]
  );
  const [cancelTarget, setCancelTarget] = useState<OrderRowModel | null>(null);
  const [buyRestOpen, setBuyRestOpen] = useState(false);
  const buyBaseRemainder = useBuyDealBaseRemainder();
  const [selectedTab, setActiveTab] = useState<
    'pending' | 'completed' | 'waiting'
  >('pending');
  const {
    cancelTerminalOrder,
    cancelPendingOrder,
    isLoading: isCanceling,
  } = useCancelOrder();

  // Debug logging
  if (import.meta.env.DEV) {
    logger.info('[DealOrdersSection] Initialized with:', {
      dealId,
      botId,
      botType,
      exchange,
    });
  }

  // Scope orders to this deal.
  const pendingOrders = useMemo(
    () => _pendingOrders.filter((o) => o.dealId === dealId),
    [_pendingOrders, dealId]
  );

  const completedOrders = useMemo(
    () => _completedOrders.filter((o) => o.dealId === dealId),
    [_completedOrders, dealId]
  );

  useEffect(() => {
    return () => {
      exampleOrdersStore.setOrders([]);
      exampleOrdersStore.setTransactions([]);
    };
  }, []);

  useEffect(() => {
    exampleOrdersStore.setOrders(chartOrders);
  }, [chartOrders]);

  useEffect(() => {
    exampleOrdersStore.setTransactions(chartTransactions);
  }, [chartTransactions]);

  // Sort each list as a price ladder (long: high→low, short: low→high) so the
  // deal reads top-to-bottom, matching the chart.
  const sortLadder = useCallback(
    (orders: OrderRowModel[]): OrderRowModel[] => {
      const isLong = strategy === StrategyEnum.long;
      return [...orders].sort((a, b) =>
        isLong ? b.price - a.price : a.price - b.price
      );
    },
    [strategy]
  );

  // Open = on the exchange now. Waiting = not sent yet: the projected
  // (smart) DCA levels the bot has not placed, plus the trailing / price
  // triggers below. `ladderData` is both, for "Execute next DCA".
  const pendingData = useMemo(
    () => sortLadder(pendingOrders),
    [pendingOrders, sortLadder]
  );
  const smartData = useMemo(
    () => sortLadder(smartOrders),
    [smartOrders, sortLadder]
  );
  const ladderData = useMemo(
    () => sortLadder([...pendingOrders, ...smartOrders]),
    [pendingOrders, smartOrders, sortLadder]
  );
  const completedData = useMemo(
    () => sortLadder(completedOrders),
    [completedOrders, sortLadder]
  );

  // The unfilled rest of a part-filled LIMIT base order, resting as a LIMIT
  // add-funds order. Older backends don't send `baseRemainder` — missing means
  // there is no remainder, and nothing below renders.
  const baseRemainder = useMemo(
    () => pendingAddFunds.find((p) => p.baseRemainder === true) ?? null,
    [pendingAddFunds]
  );
  const baseAsset =
    baseAssetProp ||
    _pendingOrders.find((o) => o.baseAsset)?.baseAsset ||
    _completedOrders.find((o) => o.baseAsset)?.baseAsset ||
    '';
  const remainderQty = baseRemainder ? +baseRemainder.qty : NaN;
  const remainderTotal = baseRemainder?.baseTotal
    ? +baseRemainder.baseTotal
    : NaN;
  const remainderFilled =
    Number.isFinite(remainderQty) && Number.isFinite(remainderTotal)
      ? Math.max(remainderTotal - remainderQty, 0)
      : NaN;
  const dealQuoteAsset =
    _pendingOrders.find((o) => o.quoteAsset)?.quoteAsset ||
    _completedOrders.find((o) => o.quoteAsset)?.quoteAsset ||
    '';
  const withBase = (value: string) =>
    baseAsset ? `${value} ${baseAsset}` : value;
  // Mirrors the cancel action: Grid orders are not deal add-funds orders.
  const canBuyRest = !!baseRemainder && botType !== 'Grid';
  // A short deal's remainder is a sell.
  const restVerb = strategy === StrategyEnum.short ? 'Sell' : 'Buy';

  const handleConfirmBuyRest = async () => {
    setBuyRestOpen(false);
    try {
      await buyBaseRemainder.mutateAsync({ dealId, botId });
      toast.success(`${restVerb} at market requested`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Failed to ${restVerb.toLowerCase()} the rest at market`
      );
    }
  };

  const pendingCount = pendingData.length;
  const completedCount = completedData.length;
  const totalOrders = pendingCount + completedCount + smartData.length;

  // Land on the tab that actually has orders when the deal changes (closed
  // deals have only closed orders; open deals usually have open ones).
  useEffect(() => {
    setActiveTab(
      pendingData.length > 0
        ? 'pending'
        : smartData.length > 0 || fundsTriggers.length > 0 || !!dcaTrail
          ? 'waiting'
          : completedData.length > 0
            ? 'completed'
            : 'pending'
    );
    // Re-pick only on deal change — not every time the arrays re-derive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealId]);

  // Legacy parity (main-dash `setCancelOrderOrPendingAddFunds`): a placed order
  // that lines up by limit price with a pending manual add/reduce-funds request
  // must be canceled through the pending-add-funds mutation (which tears down
  // both the request and the placed order); everything else is a plain terminal
  // order cancel.
  const findPendingFundsForOrder = useCallback(
    (order: OrderRowModel): PendingFundsEntry | null => {
      const matchesPrice = (p: PendingFundsEntry) =>
        p.useLimitPrice && p.limitPrice ? +p.limitPrice === +order.price : false;
      return (
        pendingAddFunds.find(matchesPrice) ??
        pendingReduceFunds.find(matchesPrice) ??
        null
      );
    },
    [pendingAddFunds, pendingReduceFunds]
  );

  /**
   * The row "Execute next DCA" acts on: the nearest unfilled DCA order.
   * `ladderData` (open + not-yet-placed levels) is sorted from the current price outward,
   * so the FIRST `dealRegular` row is the next level — for a long that is the
   * highest-priced DCA order, for a short the lowest.
   *
   * Two exclusions matter. The take profit is `dealTP`, so filtering on
   * `dealRegular` drops it (it sorts first for a long, being above price).
   * A pending manual add/reduce-funds order is ALSO `dealRegular` and would
   * otherwise be offered as "the next DCA level" — it is not a ladder level at
   * all, so `findPendingFundsForOrder` screens it out by limit price, the same
   * way the cancel path tells the two apart.
   *
   * Smart (projected) rows are deliberately eligible: for a `dcaByMarket` deal,
   * or beyond `activeOrdersCount` with smart orders on, the next level is only
   * ever projected — nothing rests on the venue for it.
   *
   * The action belongs to the pending ladder, so it is offered only while that
   * tab is the one being read: `columns` is shared with the Completed table,
   * and a row is matched by bare id, so without this an order that reached the
   * section twice (same `clientOrderId`, one copy per status) put the button on
   * its own completed 100%-filled row. `isRestingRow` screens out a terminal
   * row whichever table it is drawn in.
   */
  const nextDcaRowId = useMemo(() => {
    if (!onExecuteNextDca || selectedTab === 'completed') {
      return null;
    }
    const next = ladderData.find(
      (o) =>
        o.typeOrder === 'dealRegular' &&
        isRestingRow(o) &&
        !findPendingFundsForOrder(o)
    );
    return next?.id ?? null;
  }, [onExecuteNextDca, selectedTab, ladderData, findPendingFundsForOrder]);

  // Mirrors legacy `shouldHaveCancel`: only real (non-projected) open DCA /
  // add-funds / reduce-funds orders are cancellable. Grid orders use a
  // different cancellation path and are excluded.
  const isOrderCancellable = useCallback(
    (order: OrderRowModel): boolean => {
      if (order.__smart) return false;
      if (botType === 'Grid') return false;
      if (order.status !== 'pending' && order.status !== 'partial') return false;
      return order.typeOrder === 'dealRegular' || !!order.reduceFundsId;
    },
    [botType]
  );

  const handleConfirmCancel = async () => {
    const order = cancelTarget;
    setCancelTarget(null);
    if (!order) return;

    const pending = findPendingFundsForOrder(order);
    try {
      if (pending) {
        await cancelPendingOrder({ dealId, botId, orderId: pending.id });
      } else {
        await cancelTerminalOrder({
          dealId,
          botId,
          orderId: order.clientOrderId,
        });
      }
      // The order store only ever merges fetched orders — it never drops one
      // the backend stops returning. Remove it locally so a canceled order
      // disappears immediately instead of lingering (the V2 "still shows" bug).
      useOrderStore.getState().removeOrder(botId, order.clientOrderId, 'new');
      toast.success('Order canceled');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to cancel order'
      );
    }
  };

  // The fee and slippage columns only earn their space once an order carries
  // a figure (an older backend sends neither).
  const showFee = useMemo(
    () => pendingOrders.some(orderHasFee) || completedOrders.some(orderHasFee),
    [pendingOrders, completedOrders]
  );
  const showSlippage = useMemo(
    () =>
      pendingOrders.some(orderHasSlippage) ||
      completedOrders.some(orderHasSlippage),
    [pendingOrders, completedOrders]
  );

  // Table columns. Cells close over the cancel handlers directly; the card
  // renderer reads them from OrderCardContext instead (see OrderCard).
  const columns = useMemo<ColumnDef<OrderRowModel>[]>(
    () => [
      {
        id: 'order',
        header: 'ORDER',
        enableSorting: false,
        cell: ({ row }) => {
          const order = row.original;
          const isBuy = order.type === 'buy';
          const isSmart = !!order.__smart;
          return (
            <div className="flex items-center gap-sm min-w-0">
              <div
                className={cn(
                  'p-xs rounded-lg shrink-0',
                  isSmart
                    ? 'bg-muted text-muted-foreground'
                    : isBuy
                    ? 'bg-success/10 text-success'
                    : 'bg-destructive/10 text-destructive'
                )}
              >
                {isSmart ? (
                  <Sparkles className="w-4 h-4" />
                ) : isBuy ? (
                  <TrendingUp className="w-4 h-4" />
                ) : (
                  <TrendingDown className="w-4 h-4" />
                )}
              </div>
              <span className="text-sm font-medium truncate">
                {order.orderType || 'LIMIT'}
              </span>
              <AdaptiveCloseCutBadge
                before={order.acBefore}
                after={order.acAfter}
              />
            </div>
          );
        },
      },
      // Fee and slippage come straight after the order's name: the drawer's
      // table is ~540px wide at its default width, and anything past the
      // second column is behind a horizontal scroll.
      ...(showFee
        ? [
            {
              id: 'fee',
              header: 'FEE',
              enableSorting: false,
              meta: {
                enableTotalsRow: true,
                totalsDefaultAggregation: 'sum',
                totalsMayLackValues: true,
                totalsValueFn: paidFeeQuote,
              },
              footerValue: (value: number) => (
                <span
                  className={cn(
                    'font-bold tabular-nums whitespace-nowrap',
                    costTone(value, dealQuoteAsset) === 'down'
                      ? 'text-destructive'
                      : costTone(value, dealQuoteAsset) === 'up'
                        ? 'text-success'
                        : undefined
                  )}
                >
                  {formatCost(value, dealQuoteAsset)}
                </span>
              ),
              cell: ({ row }) => <OrderFee order={row.original} />,
            } satisfies ColumnDef<OrderRowModel>,
          ]
        : []),
      ...(showSlippage
        ? [
            {
              id: 'slippage',
              header: 'SLIPPAGE',
              enableSorting: false,
              cell: ({ row }) => <OrderSlippage order={row.original} />,
            } satisfies ColumnDef<OrderRowModel>,
          ]
        : []),
      {
        accessorKey: 'status',
        header: 'STATUS',
        enableSorting: true,
        cell: ({ row }) => {
          const order = row.original;
          return <StatusBadge status={order.__smart ? 'new' : order.status} />;
        },
      },
      {
        accessorKey: 'price',
        header: 'PRICE',
        enableSorting: true,
        sortingFn: 'basic',
        cell: ({ getValue, row }) => (
          <span className="text-sm tabular-nums">
            {priceInQuote(getValue() as number, row.original.quoteAsset)}
          </span>
        ),
      },
      {
        accessorKey: 'amount',
        header: 'AMOUNT',
        enableSorting: true,
        sortingFn: 'basic',
        meta: {
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsValueFn: filledQty,
        },
        footerValue: (value: number) => (
          <span className="font-bold tabular-nums">
            {value.toFixed(6)}
            {baseAsset ? ` ${baseAsset}` : ''}
          </span>
        ),
        cell: ({ getValue }) => (
          <span className="text-sm tabular-nums">
            {(getValue() as number).toFixed(6)}
          </span>
        ),
      },
      {
        id: 'filled',
        header: 'FILLED',
        enableSorting: false,
        cell: ({ row }) => {
          const order = row.original;
          const pct =
            order.amount > 0 ? (order.filled / order.amount) * 100 : 0;
          return (
            <span className="text-sm tabular-nums text-muted-foreground">
              {pct.toFixed(0)}%
            </span>
          );
        },
      },
      {
        accessorKey: 'total',
        header: 'TOTAL',
        enableSorting: true,
        sortingFn: 'basic',
        meta: {
          enableTotalsRow: true,
          totalsDefaultAggregation: 'sum',
          totalsValueFn: filledQuote,
        },
        footerValue: (value: number) => (
          <span className="font-bold tabular-nums">
            {formatQuoteAmount(value, dealQuoteAsset)}
          </span>
        ),
        cell: ({ getValue, row }) => (
          <span className="text-sm font-medium tabular-nums">
            {formatQuoteAmount(getValue() as number, row.original.quoteAsset)}
          </span>
        ),
      },
      {
        // When the order EXECUTED, not when it was placed — the same
        // `getOrderExecutionTime` value the deal's chart plots its marker on,
        // and what legacy shows in this column. A resting limit fills hours or
        // days after it is placed, so the two are different events; placement
        // time stays available under "Created" in the expanded card.
        accessorKey: 'time',
        header: 'TIME',
        enableSorting: true,
        sortingFn: 'basic',
        cell: ({ getValue }) => {
          const when = formatOrderTime(getValue() as string | number | undefined);
          if (!when) {
            return null;
          }
          return (
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {when}
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const order = row.original;
          const isNextDca =
            !!nextDcaRowId && order.id === nextDcaRowId && isRestingRow(order);
          if (!isNextDca && !isOrderCancellable(order)) return null;
          return (
            <div className="flex items-center justify-end gap-xs">
              {isNextDca && onExecuteNextDca ? (
                <Button
                  size="sm"
                  className="h-8"
                  title="Fill this level at market now instead of waiting for its price"
                  onClick={onExecuteNextDca}
                >
                  <Zap className="w-3.5 h-3.5 mr-1" />
                  Execute now
                </Button>
              ) : null}
              {isOrderCancellable(order) ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                  disabled={isCanceling}
                  title="Cancel order"
                  onClick={() => setCancelTarget(order)}
                >
                  <XCircle className="w-4 h-4" />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [
      isOrderCancellable,
      isCanceling,
      nextDcaRowId,
      onExecuteNextDca,
      showFee,
      showSlippage,
      dealQuoteAsset,
      baseAsset,
    ]
  );

  const cardContext = useMemo<OrderCardContextValue>(
    () => ({
      isCancellable: isOrderCancellable,
      requestCancel: setCancelTarget,
      isCanceling,
    }),
    [isOrderCancellable, isCanceling]
  );

  const handleConfirmCancelTrigger = async () => {
    const t = cancelTriggerTarget;
    setCancelTriggerTarget(null);
    if (!t) return;
    try {
      await cancelPendingOrder({ dealId, botId, orderId: t.id });
      setDroppedTriggers((prev) => [...prev, t.id]);
      toast.success('Trigger cancelled');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Failed to cancel the trigger'
      );
    }
  };

  const quoteAssetOfDeal =
    _pendingOrders.find((o) => o.quoteAsset)?.quoteAsset ||
    _completedOrders.find((o) => o.quoteAsset)?.quoteAsset ||
    '';
  // Spec 408: what trails right now. Nothing of it is on the exchange.
  const long = strategy !== StrategyEnum.short;
  const dcaTrailLevels = dcaTrail?.levels ?? [];
  const trailRows =
    dcaTrailLevels.length > 0 || comboTrail?.peak != null ? (
      <>
        {dcaTrailLevels.length > 0 ? (
          <div
            className="flex flex-wrap items-center gap-xs rounded-lg border border-dashed border-border/70 bg-muted/10 px-sm py-xs text-sm"
            data-testid="deal-dca-trail"
          >
            {long ? (
              <TrendingUp className="h-4 w-4 text-success" />
            ) : (
              <TrendingDown className="h-4 w-4 text-destructive" />
            )}
            <span className="font-medium">
              Trailing DCA order{dcaTrailLevels.length > 1 ? 's' : ''}
            </span>
            <span className="text-muted-foreground">
              level{dcaTrailLevels.length > 1 ? 's' : ''}{' '}
              {dcaTrailLevels.join(', ')}
              {dcaTrail?.trigger ? (
                <>
                  {' '}
                  · {long ? 'buy' : 'sell'} when price {long ? '≥' : '≤'}{' '}
                  <span className="font-mono text-foreground">
                    {formatNumber(dcaTrail.trigger, true)}
                  </span>
                </>
              ) : null}
            </span>
            <Badge variant="outline" className="text-xs">
              Not on exchange
            </Badge>
          </div>
        ) : null}
        {comboTrail?.peak != null ? (
          <div
            className="flex flex-wrap items-center gap-xs rounded-lg border border-dashed border-border/70 bg-muted/10 px-sm py-xs text-sm"
            data-testid="deal-combo-trail"
          >
            <TrendingUp className="h-4 w-4 text-success" />
            <span className="font-medium">Trailing take profit</span>
            <span className="text-muted-foreground">
              peak{' '}
              <span className="font-mono text-foreground">
                {formatNumber(comboTrail.peak)}%
              </span>
              {comboTrail.fireAt != null && comboTrail.fireAt > 0 ? (
                <>
                  {' '}
                  · closes at{' '}
                  <span className="font-mono text-foreground">
                    {formatNumber(comboTrail.fireAt)}%
                  </span>{' '}
                  net profit
                </>
              ) : comboTrail.fireAt != null && comboTrail.peak != null ? (
                // The trail never closes below break-even (it disarms at 0),
                // so a fire level at or under 0 is not reachable yet.
                <>
                  {' '}
                  · closes once the peak passes{' '}
                  <span className="font-mono text-foreground">
                    {formatNumber(comboTrail.peak - comboTrail.fireAt)}%
                  </span>
                </>
              ) : null}
            </span>
          </div>
        ) : null}
      </>
    ) : null;
  const triggerCount =
    fundsTriggers.length +
    (dcaTrailLevels.length > 0 ? 1 : 0) +
    (comboTrail?.peak != null ? 1 : 0);
  const waitingCount = triggerCount + smartData.length;
  // Spec 408: what waits for price (trailing, add / reduce funds triggers) is
  // its own tab, shown only while something waits.
  const activeTab =
    selectedTab === 'waiting' && waitingCount === 0 ? 'pending' : selectedTab;
  const triggersBlock =
    triggerCount > 0 ? (
      <div className="space-y-xs pt-sm" data-testid="deal-funds-triggers">
        {trailRows}
        {fundsTriggers.map((t) => {
          const add = t.kind === 'add';
          const unit = t.asset === 'base' ? baseAsset : quoteAssetOfDeal;
          const amount =
            t.type === 'perc'
              ? `${t.qty}% of the position`
              : `${t.qty ?? ''} ${unit}`.trim();
          const mode =
            t.executionMode === 'chase'
              ? 'chasing limit'
              : t.executionMode === 'split'
                ? 'split order'
                : 'market';
          return (
            <div
              key={t.id}
              className="flex flex-wrap items-center gap-xs rounded-lg border border-dashed border-border/70 bg-muted/10 px-sm py-xs text-sm"
              data-testid="deal-funds-trigger"
            >
              {add ? (
                <TrendingUp className="h-4 w-4 text-success" />
              ) : (
                <TrendingDown className="h-4 w-4 text-destructive" />
              )}
              <span className="font-medium">
                {add ? 'Add funds' : 'Reduce funds'}
              </span>
              <span className="text-muted-foreground">{amount}</span>
              {t.trailing ? (
                <span className="text-muted-foreground">
                  · {mode}, trailing {formatNumber(t.trailPerc ?? 1)}%
                  {t.trailStartedAt && t.trailTrigger ? (
                    <>
                      {' '}
                      · trigger{' '}
                      <span className="font-mono text-foreground">
                        {formatNumber(t.trailTrigger, true)}
                      </span>
                    </>
                  ) : t.triggerPrice > 0 ? (
                    <>
                      {' '}
                      from price {t.direction === 'down' ? '≤' : '≥'}{' '}
                      <span className="font-mono text-foreground">
                        {formatNumber(t.triggerPrice, true)}
                      </span>
                    </>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted-foreground">
                  · {mode} when price {t.direction === 'down' ? '≤' : '≥'}{' '}
                  <span className="font-mono text-foreground">
                    {formatNumber(t.triggerPrice, true)}
                  </span>
                </span>
              )}
              <Badge variant="outline" className="text-xs">
                Not on exchange
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-7"
                disabled={isCanceling}
                onClick={() => setCancelTriggerTarget(t)}
              >
                <XCircle className="mr-1 h-3.5 w-3.5" />
                Cancel
              </Button>
            </div>
          );
        })}
      </div>
    ) : null;
  const cancelTriggerDialog = (
    <ConfirmationDialog
      open={!!cancelTriggerTarget}
      onOpenChange={(isOpen) => !isOpen && setCancelTriggerTarget(null)}
      title="Cancel trigger"
      description="The bot stops waiting for this price. Nothing was placed on the exchange, so nothing else changes."
      confirmText="Cancel trigger"
      cancelText="Keep it"
      onConfirm={handleConfirmCancelTrigger}
    />
  );

  const header = (
    <div className="flex items-center gap-xs flex-wrap">
      <ShoppingCart className="w-5 h-5 text-muted-foreground" />
      <h3 className="text-lg font-semibold">Orders</h3>
      {baseRemainder && (
        <>
          <Badge
            variant="outline"
            className={cn(
              'text-xs border px-2 py-0.5',
              getStatusColor('partial')
            )}
            data-testid="base-remainder-badge"
          >
            Partially filled
            {Number.isFinite(remainderFilled) &&
              ` ${formatNumber(remainderFilled, true)} / ${withBase(
                formatNumber(remainderTotal, true)
              )}`}
          </Badge>
          {canBuyRest && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 ml-auto"
              disabled={buyBaseRemainder.isPending}
              title={`Cancel the resting base order remainder and ${restVerb.toLowerCase()} the rest at market`}
              onClick={() => setBuyRestOpen(true)}
            >
              <Zap className="w-3.5 h-3.5 mr-1" />
              {buyBaseRemainder.isPending
                ? `${restVerb === 'Buy' ? 'Buying' : 'Selling'}…`
                : `${restVerb} rest at market`}
            </Button>
          )}
        </>
      )}
    </div>
  );

  const buyRestDialog = canBuyRest ? (
    <ConfirmationDialog
      open={buyRestOpen}
      onOpenChange={setBuyRestOpen}
      title={`${restVerb} rest at market`}
      description={`This cancels the resting limit order and ${
        restVerb === 'Buy' ? 'buys' : 'sells'
      } the remaining ${withBase(
        formatNumber(remainderQty, true)
      )} at market price.`}
      confirmText={`${restVerb} at market`}
      cancelText="Keep limit order"
      onConfirm={handleConfirmBuyRest}
    />
  ) : null;

  if (isLoading) {
    return (
      <Card className="p-lg">
        <div className="mb-4">{header}</div>
        <div className="text-center text-muted-foreground py-8">
          Loading orders...
        </div>
        {buyRestDialog}
      </Card>
    );
  }

  if (totalOrders === 0 && waitingCount === 0) {
    return (
      <Card className="p-lg">
        <div className="mb-4">{header}</div>
        <div className="text-center text-muted-foreground py-8">
          <ShoppingCart className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p>No orders found for this deal</p>
        </div>
        {buyRestDialog}
      </Card>
    );
  }

  const dataTableCommonProps = {
    columns,
    enableCardView: true as const,
    defaultView: 'table' as const,
    cardComponent: OrderCard,
    cardViewBreakpoints: { default: 1 },
    enableUrlSync: false as const,
    enableGlobalFilter: true as const,
    enableColumnFilters: false as const,
    enableColumnReordering: false as const,
    enableColumnVisibility: false as const,
    enableSorting: true as const,
    showPagination: true as const,
    initialPageSize: 10,
  };

  return (
    <Card className="p-lg">
      {header}

      <OrderCardContext.Provider value={cardContext}>
        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            setActiveTab(v as 'pending' | 'completed' | 'waiting')
          }
          className="mt-md"
        >
          <TabsList
            className={cn(
              'grid w-full',
              waitingCount > 0 ? 'grid-cols-3' : 'grid-cols-2'
            )}
          >
            <TabsTrigger value="pending">Open ({pendingCount})</TabsTrigger>
            <TabsTrigger value="completed">
              Closed ({completedCount})
            </TabsTrigger>
            {waitingCount > 0 ? (
              <TabsTrigger
                value="waiting"
                data-testid="deal-orders-waiting-tab"
              >
                Waiting ({waitingCount})
              </TabsTrigger>
            ) : null}
          </TabsList>

          {waitingCount > 0 ? (
            <TabsContent value="waiting">
              {triggersBlock}
              {smartData.length > 0 ? (
                <DataTable
                  tableId="deal-orders-waiting"
                  data={smartData}
                  emptyMessage="Nothing is waiting for this deal."
                  {...dataTableCommonProps}
                />
              ) : null}
            </TabsContent>
          ) : null}

          <TabsContent value="pending">
            <DataTable
              tableId="deal-orders-pending"
              data={pendingData}
              emptyMessage="No open orders for this deal."
              {...dataTableCommonProps}
            />
          </TabsContent>

          <TabsContent value="completed">
            <DataTable
              tableId="deal-orders-completed"
              data={completedData}
              emptyMessage="No closed orders for this deal."
              {...dataTableCommonProps}
            />
          </TabsContent>
        </Tabs>
      </OrderCardContext.Provider>

      <ConfirmationDialog
        open={!!cancelTarget}
        onOpenChange={(isOpen) => !isOpen && setCancelTarget(null)}
        title="Cancel order"
        description={
          cancelTarget
            ? `Cancel this ${
                cancelTarget.type === 'buy' ? 'buy' : 'sell'
              } order for ${cancelTarget.amount.toFixed(
                6
              )} @ ${priceInQuote(
                cancelTarget.price,
                cancelTarget.quoteAsset
              )}? This action cannot be undone.`
            : ''
        }
        confirmText="Cancel order"
        cancelText="Keep order"
        variant="destructive"
        onConfirm={handleConfirmCancel}
      />
      {cancelTriggerDialog}
      {buyRestDialog}
    </Card>
  );
};
