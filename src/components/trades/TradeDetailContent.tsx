import {
  BotTypesEnum,
  StrategyEnum,
  type AddFundsSettings,
  type DealComboTrail,
  type DealDcaTrail,
  type FundsTrigger,
  type DCAGrid,
  type PendingAddFundsEntry,
  type TransactionChart,
} from '@/types';
import type { ViewOrder } from '@/types/bots';
import type { SmartViewOrder } from '@/hooks/bots/dca/useDealSmartOrders';
import type { CompoundBreakdownEntry } from '@/lib/utils/compoundBreakdown';
import { extractPairAssets } from '@/utils/pairs';
import { Activity, Clock, DollarSign, Layers, Repeat } from 'lucide-react';
import React from 'react';
import { formatCurrency, formatPercentage } from '../../lib/utils';
import { formatPriceWithPrecision } from '@/utils/formatters';
import { formatNumber } from '../../utils/numberFormatter';
import { plainAmount } from '@/utils/bots/dca/profit-split';
import { calculateDealOpenPnl } from '@/lib/utils/tradingMetrics';
import { Card } from '../ui/card';
import {
  BotTypeChip,
  ExchangeChip,
  ProfitAndPerc,
  StatusChip,
  StrategyChip,
} from '../ui/chip';
import { DealOrdersSection } from './DealOrdersSection';
import { DealCostsSection } from './DealCostsSection';
import { DrawerBotEvents } from '../widgets/bots/drawer/DrawerBotEvents';
import { isFiniteNumber } from '@/utils/tradingCosts';
import {
  ExecuteNextDcaDialog,
  canExecuteNextDca,
} from '@/features/bots/shared/runtime';
import { useExecuteNextDca } from '@/hooks/useDealActions';
import { Slot } from '@/lib/extensions';
import { toast } from '@/lib/toast';
import { DealLevelsText } from '@/components/deals/DealLevelsText';
import { useDealStore } from '@/stores/live';
import { SkippedDcaLevels, type SkippedDcaLevel } from './SkippedDcaLevels';
import {
  DealClosedOutsideBadge,
  DealProfitUnknown,
} from './DealClosedOutsideBadge';
import { AdaptiveCloseCutBadge } from './AdaptiveCloseCutBadge';
import { isDealProfitUnknown } from '@/lib/utils/dealClosedOutside';
import { usePositionEntriesLabel } from '@/hooks/useSinglePosition';
import {
  useAssetDisplayName,
  useResolvePairAsset,
} from '@/hooks/useResolvePairAsset';
import CoinPair from '../widgets/shared/CoinPair';

interface TradeDetailContentProps {
  trade: {
    id: string;
    type: 'DCA' | 'Combo' | 'Hedge DCA' | 'Hedge Combo' | 'Grid' | 'Terminal' | 'Signal';
    symbol:
      | string
      | {
          symbol: string;
          baseAsset: string;
          quoteAsset: string;
        };
    strategy: string;
    status: string;
    exchange: string;
    exchangeUUID?: string;
    botName?: string | undefined;
    botId?: string; // Added to support orders fetching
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
    profit?:
      | {
          total: number;
          totalUsd: number;
          pureBase: number;
          pureQuote: number;
          native?: number;
        }
      | undefined;
    /** Currency `profit.native` is in (see `tradeProfitFace`). */
    profitAsset?: string;
    /** `deal.flags` / `deal.closeTrigger` — see `dealClosedOutside`. */
    flags?: string[] | undefined;
    closeTrigger?: string | undefined;
    ac?: { before: number; after: number } | null | undefined;
    funding?:
      | {
          total: number;
          totalUsd: number;
          lastTime?: number;
        }
      | undefined;
    unrealizedProfit?: number | undefined;
    unrealizedPending?: boolean | undefined;
    avgPrice?: number | undefined;
    levels: {
      complete: number;
      all: number;
    };
    created?: number | undefined;
    compoundBreakdown?: CompoundBreakdownEntry[] | undefined;
    /** Risk-based DCA deal — its levels are engine-managed, so the manual
     *  "Execute next DCA" action is withheld (same rule as Change DCA levels). */
    riskBased?: boolean | undefined;
    /** Where the deal's take profit currently sits; used to project where it
     *  moves to after an early DCA level. */
    takeProfitPrice?: number | undefined;
  };
  privacyMode?: boolean;
  showChips?: boolean;
  pendingOrders: ViewOrder[];
  completedOrders: ViewOrder[];
  isLoadingOrders: boolean;
  chartOrders?: DCAGrid[];
  chartTransactions?: TransactionChart[];
  smartOrders?: SmartViewOrder[];
  strategy?: StrategyEnum;
  pendingAddFunds?: PendingAddFundsEntry[];
  pendingReduceFunds?: (AddFundsSettings & { id: string })[];
  fundsTriggers?: FundsTrigger[];
  dcaTrail?: DealDcaTrail | null;
  comboTrail?: DealComboTrail | null;
}

/** The deal row a deal details view renders. */
export type DealDetailTrade = TradeDetailContentProps['trade'];

export const TradeDetailContent: React.FC<TradeDetailContentProps> = ({
  trade,
  privacyMode = false,
  showChips = false,
  pendingOrders,
  completedOrders,
  isLoadingOrders,
  chartOrders,
  chartTransactions,
  smartOrders,
  strategy,
  pendingAddFunds,
  pendingReduceFunds,
  fundsTriggers,
  dcaTrail,
  comboTrail,
}) => {
  // Execute next DCA — the deal-detail ladder is the one place that shows the
  // level being acted on, so the action is offered inline on that row.
  const [executeNextDcaOpen, setExecuteNextDcaOpen] = React.useState(false);
  const canShowExecuteNextDca = canExecuteNextDca(trade);
  const executeNextDcaMutation = useExecuteNextDca();
  const handleExecuteNextDcaConfirm = React.useCallback(
    (expectedLevel: number) => {
      if (!trade.botId) {
        toast.error('Cannot execute the next DCA - missing bot ID');
        return;
      }
      executeNextDcaMutation.mutate({
        dealId: trade.id,
        botId: trade.botId,
        expectedLevel,
      });
      setExecuteNextDcaOpen(false);
    },
    [executeNextDcaMutation, trade.botId, trade.id]
  );

  // Skipped ladder levels: the engine's own record of them, off the live deal.
  const missedLevels = useDealStore((s) =>
    trade.botId
      ? (s.deals[trade.botId]?.[trade.id]?.missedLevels ?? null)
      : null
  );
  const [skippedTarget, setSkippedTarget] =
    React.useState<SkippedDcaLevel | null>(null);
  const handleSkippedConfirm = React.useCallback(
    (level: number) => {
      if (!trade.botId) {
        toast.error('Cannot execute the DCA level - missing bot ID');
        return;
      }
      executeNextDcaMutation.mutate({
        dealId: trade.id,
        botId: trade.botId,
        missedLevel: level,
      });
      setSkippedTarget(null);
    },
    [executeNextDcaMutation, trade.botId, trade.id]
  );

  const progressPercentage =
    trade.levels.all > 0 ? (trade.levels.complete / trade.levels.all) * 100 : 0;
  // Single-position bots: entries instead of levels (see DealLevelsText).
  const positionEntries = usePositionEntriesLabel(trade.id);

  const normalizedStatus = String(trade.status || '').toLowerCase();
  const isClosedTrade = ['closed', 'cancelled', 'canceled'].includes(
    normalizedStatus
  );
  const profitUnknown = isDealProfitUnknown({
    ...trade,
    active: !isClosedTrade,
  });
  // Open position only: what the deal already banked is under Realized.
  const openUnrealized = calculateDealOpenPnl({
    active: !isClosedTrade,
    unrealizedProfit: trade.unrealizedProfit,
    realizedProfit: trade.profit?.totalUsd,
  });

  // Extract symbol string
  const symbolString =
    typeof trade.symbol === 'string' ? trade.symbol : trade.symbol.symbol;

  const parsedAssets = extractPairAssets(symbolString);
  const baseAsset =
    (typeof trade.symbol !== 'string' && trade.symbol.baseAsset) ||
    parsedAssets.baseAsset;
  const quoteAsset =
    (typeof trade.symbol !== 'string' && trade.symbol.quoteAsset) ||
    parsedAssets.quoteAsset;

  // Pair header: icon + tickers + spelled-out names, so similar tickers
  // (tokenized ETFs/stocks) are recognisable without leaving the deal.
  const resolvePairAsset = useResolvePairAsset();
  const pairMeta = resolvePairAsset(trade.exchange, baseAsset, quoteAsset);
  const quoteName = useAssetDisplayName(
    pairMeta.exchange ?? trade.exchange,
    quoteAsset
  );
  const baseName =
    pairMeta.displayName && pairMeta.displayName !== baseAsset
      ? pairMeta.displayName
      : undefined;
  const quoteDisplayName =
    quoteName && quoteName !== quoteAsset ? quoteName : undefined;

  // Convert type to match BotTypeChip expectations
  const getBotType = (type: string): BotTypesEnum => {
    switch (type) {
      case 'DCA':
        return BotTypesEnum.dca;
      case 'Combo':
        return BotTypesEnum.combo;
      case 'Hedge DCA':
        return BotTypesEnum.hedgeDca;
      case 'Hedge Combo':
        return BotTypesEnum.hedgeCombo;
      case 'Grid':
        return BotTypesEnum.grid;
      case 'Terminal':
        return BotTypesEnum.dca;
      default:
        return BotTypesEnum.dca;
    }
  };

  return (
    <div className="space-y-lg">
      {/* Status and Type Section */}
      {showChips && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-md">
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Type</div>
              <BotTypeChip
                botType={getBotType(trade.type)}
                size="sm"
                chipStyle="solid"
                {...(trade.type === 'Signal' && { label: 'Signal' })}
              />
            </div>
          </Card>

          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Status</div>
              <div className="flex flex-wrap items-center gap-xs">
                <StatusChip status={trade.status} size="sm" chipStyle="solid" />
                {trade.botId &&
                  (trade.type === 'DCA' || trade.type === 'Combo') && (
                    <Slot
                      name="deal.badges"
                      dealId={trade.id}
                      botId={trade.botId}
                      botType={trade.type === 'Combo' ? 'combo' : 'dca'}
                    />
                  )}
              </div>
            </div>
          </Card>

          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Strategy</div>
              <StrategyChip
                strategy={trade.strategy}
                size="sm"
                chipStyle="solid"
              />
            </div>
          </Card>

          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Exchange</div>
              <ExchangeChip
                exchangeId={trade.exchangeUUID || trade.exchange}
                size="sm"
                chipStyle="solid"
              />
            </div>
          </Card>
        </div>
      )}

      {/* Pair: icon, tickers and full names */}
      {baseAsset && (
        <Card className="p-md">
          <div className="flex items-center gap-md">
            <CoinPair
              baseAsset={baseAsset}
              quoteAsset={quoteAsset}
              {...(pairMeta.assetClass && { assetClass: pairMeta.assetClass })}
              {...(pairMeta.exchange && { exchange: pairMeta.exchange })}
              iconSize="lg"
              showText={false}
            />
            <div className="min-w-0 space-y-xs">
              <div className="font-medium">
                {baseAsset}
                {quoteAsset && (
                  <span className="text-muted-foreground"> / {quoteAsset}</span>
                )}
              </div>
              {(baseName || quoteDisplayName) && (
                <div className="text-sm text-muted-foreground break-words">
                  {baseName ?? baseAsset}
                  {quoteAsset && <> / {quoteDisplayName ?? quoteAsset}</>}
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Bot Name if available */}
      {trade.botName && (
        <Card className="p-md">
          <div className="space-y-xs">
            <div className="text-sm text-muted-foreground">Bot Name</div>
            <div className="font-medium">{trade.botName}</div>
          </div>
        </Card>
      )}

      {/* Profit & Loss Section */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
          <DollarSign className="w-5 h-5" />
          Profit & Loss
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="flex items-center gap-xs text-sm text-muted-foreground">
                Realized Profit
                <DealClosedOutsideBadge deal={trade} />
                <AdaptiveCloseCutBadge
                  before={trade.ac?.before}
                  after={trade.ac?.after}
                />
              </div>
              {profitUnknown ? (
                <DealProfitUnknown className="text-lg font-semibold" />
              ) : (
                <>
                  <ProfitAndPerc
                    value={trade.profit?.totalUsd || 0}
                    quoteAsset={trade.profitAsset}
                    quoteValue={
                      trade.profitAsset ? trade.profit?.native : undefined
                    }
                    percentage={
                      trade.usage.currentUsd
                        ? ((trade.profit?.totalUsd || 0) /
                            trade.usage.currentUsd) *
                          100
                        : 0
                    }
                    privacyMode={privacyMode}
                    chipPosition="right"
                    size="lg"
                  />
                  <div className="text-sm text-muted-foreground">
                    {plainAmount(trade.profit?.pureBase)}{' '}
                    {baseAsset} /{' '}
                    {plainAmount(trade.profit?.pureQuote)}{' '}
                    {quoteAsset}
                  </div>
                </>
              )}
            </div>
          </Card>

          {openUnrealized !== undefined && !isClosedTrade && (
            <Card className="p-md">
              <div className="space-y-xs">
                <div className="text-sm text-muted-foreground">
                  Unrealized Profit
                </div>
                <ProfitAndPerc
                  value={openUnrealized}
                  percentage={
                    trade.usage.currentUsd
                      ? (openUnrealized / trade.usage.currentUsd) * 100
                      : 0
                  }
                  privacyMode={privacyMode}
                  chipPosition="right"
                  size="lg"
                  pending={trade.unrealizedPending}
                />
              </div>
            </Card>
          )}

          {!!trade.funding?.totalUsd && (
            <Card className="p-md">
              <div className="space-y-xs">
                <div className="text-sm text-muted-foreground">
                  Funding Fees
                </div>
                <ProfitAndPerc
                  value={trade.funding.totalUsd}
                  percentage={
                    trade.usage.currentUsd
                      ? (trade.funding.totalUsd / trade.usage.currentUsd) * 100
                      : 0
                  }
                  privacyMode={privacyMode}
                  chipPosition="right"
                  size="lg"
                />
                {trade.funding.lastTime ? (
                  <div className="text-sm text-muted-foreground">
                    Last funding {new Date(trade.funding.lastTime).toLocaleString()}
                  </div>
                ) : null}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Gross → Fees → Slippage → Net. Grid has no deals of its own. */}
      {/* Hidden when the profit is unknown: its Net bar is that profit. */}
      {trade.botId && trade.type !== 'Grid' && !profitUnknown && (
        <DealCostsSection
          botId={trade.botId}
          dealId={trade.id}
          kind={
            trade.type === 'Combo' || trade.type === 'Hedge Combo'
              ? 'combo'
              : 'dca'
          }
          quoteAsset={quoteAsset}
          // What the Realized Profit card above shows (ProfitAndPerc of
          // totalUsd). Not `trade.profit.total`: the bot drawer's deal
          // mapping fills that from pureBase.
          {...(isFiniteNumber(trade.profit?.totalUsd) && {
            realizedUsd: trade.profit.totalUsd,
          })}
          privacyMode={privacyMode}
          version={`${normalizedStatus}:${completedOrders.length}:${
            trade.profit?.total ?? ''
          }`}
        />
      )}

      {/* Auto-Compounding Section — how much compounding added to each order.
          Only rendered when the deal actually compounded (see
          computeCompoundBreakdown). */}
      {trade.compoundBreakdown && trade.compoundBreakdown.length > 0 && (
        <div>
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
            <Repeat className="w-5 h-5" />
            Auto-Compounding
          </h3>
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-6 gap-y-1 text-sm">
                <div className="text-muted-foreground">Order</div>
                <div className="text-muted-foreground text-right whitespace-nowrap">
                  Configured
                </div>
                <div className="text-muted-foreground text-right whitespace-nowrap">
                  Compounded
                </div>
                <div className="text-muted-foreground text-right whitespace-nowrap">
                  Effective
                </div>
                {trade.compoundBreakdown.map((entry) => (
                  <React.Fragment key={entry.key}>
                    <div className="font-medium">{entry.key}</div>
                    <div className="text-right tabular-nums">
                      {privacyMode
                        ? '***'
                        : formatNumber(entry.valueOrig, false)}
                    </div>
                    <div
                      className={`text-right tabular-nums ${
                        entry.valueAdded >= 0 ? 'text-profit' : 'text-loss'
                      }`}
                    >
                      {privacyMode
                        ? '***'
                        : `${entry.valueAdded >= 0 ? '+' : ''}${formatNumber(
                            entry.valueAdded,
                            false
                          )}`}
                    </div>
                    <div className="text-right tabular-nums font-medium">
                      {privacyMode
                        ? '***'
                        : formatNumber(
                            entry.valueOrig + entry.valueAdded,
                            false
                          )}
                    </div>
                  </React.Fragment>
                ))}
              </div>
              <div className="text-xs text-muted-foreground">
                Amounts in {baseAsset}. Auto-compounding reinvests realized
                profit by increasing each order&apos;s size above its configured
                amount.
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Balance & Usage Section */}
      <div>
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
          <Activity className="w-5 h-5" />
          Balance & Usage
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">
                Current Balance
              </div>
              <div className="space-y-1">
                <div className="font-medium">
                  {privacyMode
                    ? '***'
                    : formatNumber(trade.currentBalance.base, false)}{' '}
                  {baseAsset}
                </div>
                <div className="font-medium">
                  {privacyMode
                    ? '***'
                    : formatNumber(trade.currentBalance.quote, false)}{' '}
                  {quoteAsset}
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Current Usage</div>
              <div className="space-y-1">
                <div className="font-medium">
                  {privacyMode
                    ? '***'
                    : formatNumber(trade.usage.current.base, false)}{' '}
                  {baseAsset}
                </div>
                <div className="font-medium">
                  {privacyMode
                    ? '***'
                    : formatNumber(trade.usage.current.quote, false)}{' '}
                  {quoteAsset}
                </div>
                {trade.usage.currentUsd && (
                  <div className="text-sm text-muted-foreground">
                    ≈{' '}
                    {privacyMode
                      ? '***'
                      : formatCurrency(trade.usage.currentUsd, 2)}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {trade.usage.max && (
            <Card className="p-md">
              <div className="space-y-xs">
                <div className="text-sm text-muted-foreground">Max Usage</div>
                <div className="space-y-1">
                  <div className="font-medium">
                    {privacyMode
                      ? '***'
                      : formatNumber(trade.usage.max.base, false)}{' '}
                    {baseAsset}
                  </div>
                  <div className="font-medium">
                    {privacyMode
                      ? '***'
                      : formatNumber(trade.usage.max.quote, false)}{' '}
                    {quoteAsset}
                  </div>
                  {trade.usage.maxUsd && (
                    <div className="text-sm text-muted-foreground">
                      ≈{' '}
                      {privacyMode
                        ? '***'
                        : formatCurrency(trade.usage.maxUsd, 2)}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Price Information */}
      {trade.avgPrice && (
        <div>
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
            <DollarSign className="w-5 h-5" />
            Price Information
          </h3>
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Average Price</div>
              <div className="text-2xl font-bold">
                {formatPriceWithPrecision(trade.avgPrice)} {quoteAsset}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Levels Progress — a Signal Bot deal has no DCA ladder */}
      {trade.type !== 'Signal' && (
        <div>
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
            <Layers className="w-5 h-5" />
            Progress
          </h3>
          <Card className="p-md">
            <div className="space-y-md">
              <div className="flex justify-between items-center">
                <div className="text-sm text-muted-foreground">
                  {positionEntries ? 'Position' : 'Levels Completed'}
                </div>
                <div className="font-medium">
                  <DealLevelsText dealId={trade.id} levels={trade.levels} />
                </div>
              </div>
              <div className="w-full bg-muted rounded-full h-3">
                <div
                  className="bg-primary h-3 rounded-full transition-all duration-300"
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>
              <div className="text-sm text-muted-foreground text-center">
                {formatPercentage(progressPercentage / 100)}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Created Time */}
      {trade.created && (
        <div>
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-xs">
            <Clock className="w-5 h-5" />
            Timeline
          </h3>
          <Card className="p-md">
            <div className="space-y-xs">
              <div className="text-sm text-muted-foreground">Created</div>
              <div className="font-medium">
                {new Date(trade.created).toLocaleString()}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Orders Section */}
      {trade.type === 'DCA' &&
        !isClosedTrade &&
        missedLevels &&
        missedLevels.length > 0 && (
          <SkippedDcaLevels
            levels={missedLevels}
            onExecute={setSkippedTarget}
            disabled={executeNextDcaMutation.isPending}
          />
        )}

      {trade.botId ? (
        <DealOrdersSection
          dealId={trade.id}
          botId={trade.botId}
          botType={trade.type}
          exchange={trade.exchange}
          completedOrders={completedOrders}
          pendingOrders={pendingOrders}
          isLoadingOrders={isLoadingOrders}
          chartOrders={chartOrders}
          chartTransactions={chartTransactions}
          smartOrders={smartOrders}
          {...(strategy && { strategy })}
          {...(pendingAddFunds && { pendingAddFunds })}
          {...(pendingReduceFunds && { pendingReduceFunds })}
          {...(fundsTriggers && { fundsTriggers })}
          {...(dcaTrail && { dcaTrail })}
          {...(comboTrail && { comboTrail })}
          {...(baseAsset && { baseAsset })}
          {...(canShowExecuteNextDca && {
            onExecuteNextDca: () => setExecuteNextDcaOpen(true),
          })}
        />
      ) : (
        import.meta.env.DEV && (
          <Card className="p-lg">
            <div className="text-sm text-muted-foreground">
              Orders section unavailable: botId is missing from trade data
              <br />
              <span className="text-xs">Deal ID: {trade.id}</span>
            </div>
          </Card>
        )
      )}

      {/* The deal's own events, as the bot drawer's Events tab shows them for
          the whole bot. While the deal is open, pair-wide events with no deal
          id (e.g. "market is closed" refusals) are included: they are what
          explains a deal with no orders on the exchange. */}
      {trade.botId && trade.type !== 'Grid' && (
        <DrawerBotEvents
          key={`deal-events-${trade.id}`}
          widgetId={`deal-events-${trade.id}`}
          botId={trade.botId}
          botType={
            trade.type === 'Combo' || trade.type === 'Hedge Combo'
              ? BotTypesEnum.combo
              : BotTypesEnum.dca
          }
          deal={{
            id: trade.id,
            ...(!isClosedTrade && {
              symbol:
                typeof trade.symbol === 'string'
                  ? trade.symbol
                  : trade.symbol.symbol,
            }),
            ...(trade.created ? { from: trade.created } : {}),
          }}
        />
      )}

      {skippedTarget && (
        <ExecuteNextDcaDialog
          open={!!skippedTarget}
          onOpenChange={(o) => {
            if (!o) {
              setSkippedTarget(null);
            }
          }}
          trade={trade}
          missedLevel={skippedTarget}
          onConfirm={handleSkippedConfirm}
          isProcessing={executeNextDcaMutation.isPending}
        />
      )}

      {canShowExecuteNextDca && (
        <ExecuteNextDcaDialog
          open={executeNextDcaOpen}
          onOpenChange={setExecuteNextDcaOpen}
          trade={trade}
          onConfirm={handleExecuteNextDcaConfirm}
          isProcessing={executeNextDcaMutation.isPending}
        />
      )}
    </div>
  );
};
