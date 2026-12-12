import {
  computeDealUnrealizedPnlFromPrices,
  serverDealUnrealizedPnl,
} from '@/lib/utils/dealUnrealizedPnl';
import type { ExitSettings } from '@/utils/trades/projectExitLevels';
import { tradeProfitFace } from '@/utils/bots/reportingProfit';
import {
  calculateComboRangeBasis,
  calculateDealCost,
  calculateDealSize,
  calculateDealValue,
  dealWorkingMs,
  isLongStrategy,
} from '@/lib/utils/tradingMetrics';
import { getPricesFetchedAt } from '@/helper/price';
import {
  expectsRestingTpOrder,
  tpSLConfig,
} from '@/utils/bots/dca/tpSlConfig';
import { formatDuration } from '@/utils/formatters';
import {
  computeCompoundBreakdown,
  type CompoundBreakdownEntry,
} from '@/lib/utils/compoundBreakdown';
import {
  BotTypesEnum,
  DCADealStatusEnum,
  DCATypeEnum,
  ExchangeEnum,
  type AllFees,
  type ComboDeals,
  type DCADeals,
  type DealStartBlock,
  type DealOrderBlock,
  type Prices,
} from '.';
import type { DrawerBot } from './bots/drawer';
import type { DealPositionValue } from '@/hooks/useDealPositionValues';
import { isCoinmExchange, isFuturesExchange } from '@/utils/exchangeUtils';
import {
  percentBasis,
  type PercentBasis,
} from '@/features/bots/shared/runtime/dialogs/adjustFundsAmount';

export type TradeChartPoint = {
  time: string;
  price: number;
};

/**
 * Spec 250 — the settings a hand edit left different from the bot's, or
 * undefined when the deal was not edited or matches its bot.
 */
export const editedSettingsOf = (
  settings?: { changed?: boolean | null; changedKeys?: string[] | null } | null
): string[] | undefined =>
  settings?.changed && settings.changedKeys && settings.changedKeys.length > 0
    ? settings.changedKeys
    : undefined;

export type TransformedTrade = DealPositionValue & {
  active: boolean;
  /** Currency `profit.native` is in, when the deal says (see `tradeProfitFace`). */
  profitAsset?: string;
  id: string;
  type:
    | 'DCA'
    | 'Combo'
    | 'Hedge DCA'
    | 'Hedge Combo'
    | 'Grid'
    | 'Terminal'
    | 'Signal';
  /** True for terminal deals — they have no bot page, so bot links are hidden */
  terminal?: boolean;
  /**
   * True for a hedge bot's leg deal that is rendered under its leg's plain
   * `type` ('DCA' / 'Combo'). The deal actions treat it as a hedge deal.
   */
  hedge?: boolean;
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
  profit?:
    | {
        total: number;
        totalUsd: number;
        pureBase: number;
        pureQuote: number;
        /** The deal's own `profit.total`, in its profit currency (see `tradeProfitFace`). */
        native?: number;
      }
    | undefined;
  funding?:
    | {
        /** Cumulative funding in quote asset (signed; negative = paid) */
        total: number;
        totalUsd: number;
        /** Last applied settlement time (ms) */
        lastTime?: number;
        history?: {
          time: number;
          rate: number;
          markPrice?: number;
          qty: number;
          feeQuote: number;
          feeUsd: number;
        }[];
      }
    | undefined;
  unrealizedProfit?: number | undefined;
  /** Open deal whose live price has not arrived yet: unrealizedProfit is the server's last saved value. */
  unrealizedPending?: boolean | undefined;
  /**
   * What a percentage add/reduce resolves to for this deal, in base units.
   * Derived here because this is the only place that already holds every input
   * the engine reads (`lastPrice`, futures/coinm, leverage + margin type, and
   * both balance snapshots); the deal shapes downstream carry none of them.
   * Undefined when the deal has no usable position yet.
   */
  percentBasis?: PercentBasis | undefined;
  avgPrice?: number | undefined;
  levels: {
    complete: number;
    all: number;
  };
  /** Risk-based DCA deal (`settings.useRiskReward`) — DCA levels are managed
   * by the risk engine, so manual "Change DCA levels" is disabled for these. */
  riskBased?: boolean | undefined;
  created?: number | undefined;
  // Enhanced properties for advanced cards
  initialPrice?: number | undefined;
  notes?: string;
  pair?: string;
  dealType?: string;
  /**
   * Derivatives deal. Explicit because `dealType` does NOT mean the same thing
   * in both trade transforms — here it is the bot type ('DCA', 'Combo', 'Hedge
   * DCA'), while `dcaDealToOpenTrade` sets it to 'FUTURES' / 'SPOT'. Anything
   * reading market type off that field is right on one path and wrong on the
   * other.
   */
  futures?: boolean;
  side?: 'BUY' | 'SELL';
  orders?: number;
  entryPrice?: number;
  pnl?: number;
  cost?: number;
  /** Combo deals: the denominator of main-app's drawdown / run-up %, when it
   * differs from `cost` (max usage on the full TP basis). */
  rangeBasis?: number;
  /** The deal's TP / SL settings, to place a bot-managed TP or SL (one that
   * is not an exchange order) — see `projectExitLevels`. */
  exitSettings?: ExitSettings;
  value?: number;
  size?: number;
  usagePercentage?: number;
  createdTime?: Date;
  workingTime?: string;
  drawdown?: number;
  runUp?: number;
  timeInLoss?: string;
  timeInProfit?: string;
  takeProfitConfig?: string;
  /** Open non-combo deal whose TP should be a resting exchange order
   *  (see `expectsRestingTpOrder`), so its absence is worth showing. */
  tpOrderExpected?: boolean;
  stopLossConfig?: string;
  // Gauge properties
  outerGaugePercent?: number;
  centerText?: string;
  showInnerGauge?: boolean;
  // Chart data (real values provided by API)
  chartData?: TradeChartPoint[];
  takeProfitPrice?: number;
  stopLossPrice?: number;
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
  closePrice?: number;
  gridProfit?: number;
  gridProfitUsd?: number;
  transactionsBuy?: number;
  transactionsSell?: number;
  transactionsTotal?: number;
  updateTime?: string;
  closeTime?: string;
  trailingMode?: string;
  /**
   * Price the armed trailing exit will fire at (`deal.trailingLevel`). 0 /
   * absent means the engine has NOT armed trailing — it is the companion of
   * `trailingMode`, and both must be truthy before a deal is really trailing.
   */
  trailingLevel?: number;
  exitPrice?: number;
  compoundBreakdown?: CompoundBreakdownEntry[] | undefined;
  /**
   * Why this deal exists but has never opened - the venue refused its opening
   * order. Absent on every normal deal.
   */
  startBlocked?: DealStartBlock;
  /** An order of this open deal the exchange refuses (the bot's error). */
  orderBlocked?: DealOrderBlock;
};

/**
 * `percentBasis` for a raw deal record, deriving the futures/coinm/leverage
 * inputs the same way the trade transform does.
 *
 * Exported because the Trading page builds its own flattened deal rows rather
 * than going through `transformDealToTrade`, and both must hand the Add/Reduce
 * funds dialog the same number — a preview that disagrees between the bot
 * drawer and the trades table would be worse than no preview at all.
 */
export const percentBasisFromDeal = (deal: {
  strategy?: string | undefined;
  avgPrice?: number | undefined;
  lastPrice?: number | undefined;
  exchange?: ExchangeEnum | string | undefined;
  usage?: { current?: { base?: number; quote?: number } } | undefined;
  currentBalances?: { base?: number } | undefined;
  initialBalances?: { base?: number } | undefined;
  settings?:
    | {
        futures?: boolean | undefined;
        coinm?: boolean | undefined;
        leverage?: number | undefined;
        marginType?: string | undefined;
      }
    | undefined;
}): PercentBasis | null => {
  const futures =
    `${deal.settings?.futures}` !== 'null' && deal.settings?.futures !== undefined
      ? !!deal.settings.futures
      : isFuturesExchange((deal.exchange as ExchangeEnum) ?? ExchangeEnum.binance);
  const coinm =
    `${deal.settings?.coinm}` !== 'null' && deal.settings?.coinm !== undefined
      ? !!deal.settings.coinm
      : isCoinmExchange((deal.exchange as ExchangeEnum) ?? ExchangeEnum.binance);
  const long = isLongStrategy(deal.strategy ?? '');

  return percentBasis({
    usageCurrentBase: deal.usage?.current?.base || 0,
    usageCurrentQuote: deal.usage?.current?.quote || 0,
    avgPrice: deal.avgPrice || 0,
    lastPrice: deal.lastPrice || 0,
    // The position still on the books — the same expression the take-profit
    // block uses.
    remainingBase: long
      ? deal.currentBalances?.base || 0
      : (deal.initialBalances?.base || 0) - (deal.currentBalances?.base || 0),
    long,
    futures,
    coinm,
    leverage: deal.settings?.leverage,
    marginType: deal.settings?.marginType,
  });
};

export const transformDealToTrade = (
  deal: DCADeals | ComboDeals,
  allFees: AllFees,
  latestPrices: Prices,
  bot?: DrawerBot
): TransformedTrade => {
  const useLiveStats = latestPrices.length === 0;

  const createTime = deal.createTime ? +new Date(deal.createTime) : +new Date();

  const profit = deal.profit || { totalUsd: 0 };
  const usage = deal.usage || {
    current: { quote: 0 },
    max: { quote: 0 },
  };
  const levels = deal.levels || { complete: 0, all: 0 };
  // Hedge-combo legs are combo deals too, so they must use the combo
  // unrealized-P&L formula (legacy parity: main-dash's hedge view passes
  // `combo = true`). Treating them as non-combo runs the generic spot
  // formula, which is wildly wrong for COIN-M legs.
  const combo =
    bot?.type === BotTypesEnum.combo || bot?.type === BotTypesEnum.hedgeCombo;
  // Derive futures/coinm at the function level so they're available in the
  // return statement for cost/value/size helpers.
  const futures =
    `${deal.settings.futures}` !== 'null'
      ? deal.settings.futures
      : isFuturesExchange(deal.exchange ?? ExchangeEnum.binance);
  const coinm =
    `${deal.settings.coinm}` !== 'null'
      ? deal.settings.coinm
      : isCoinmExchange(deal.exchange ?? ExchangeEnum.binance);
  // Leverage/marginType drive the notional-vs-cost split for futures deals;
  // getLeverage() falls back to 1x (collapsing Notional onto Cost) unless both
  // are supplied. Applies to every futures bot type (DCA, Combo, Hedge Combo).
  const leverage = deal.settings.leverage;
  const marginType = deal.settings.marginType;
  // Usage is tracked on the quote side for LONG spot / USD-M futures and on the
  // BASE side for SHORT spot / COIN-M futures. Reading only the quote side made
  // short combos (and coin-m deals) report 0% usage.
  const usesBaseSide = futures ? coinm : !isLongStrategy(deal.strategy);
  const usageCurrentBase =
    'base' in usage.current ? usage.current.base || 0 : 0;
  const usageMaxBase =
    usage.max && 'base' in usage.max ? usage.max.base || 0 : 0;
  const usagePercentage = usesBaseSide
    ? usageMaxBase
      ? (usageCurrentBase / usageMaxBase) * 100
      : 0
    : usage.max?.quote
      ? (usage.current.quote / usage.max.quote) * 100
      : 0;
  // Determine type based on bot configuration
  let dealType:
    | 'DCA'
    | 'Combo'
    | 'Hedge DCA'
    | 'Hedge Combo'
    | 'Grid'
    | 'Terminal'
    | 'Signal' = 'DCA';
  // A Signal Bot deal is a Signal deal even inside its (hedge DCA) container.
  if (deal.type === DCATypeEnum.signal) dealType = 'Signal';
  else if (bot?.type === BotTypesEnum.hedgeDca) dealType = 'Hedge DCA';
  else if (bot?.type === BotTypesEnum.hedgeCombo) dealType = 'Hedge Combo';
  else if (combo) dealType = 'Combo';
  else if (deal.type === DCATypeEnum.terminal) dealType = 'Terminal';

  // Determine botId from deal or component prop
  const resolvedBotId = deal.botId;

  // Calculate working time. A closed/canceled deal stops at its close rather
  // than counting on to now — see `dealWorkingMs` (V1 parity, bug #567).
  // Formatted through the shared `formatDuration` so a deal that ran under an
  // hour reports its minutes instead of flooring to "0h" (bug #567).
  const workingTime = formatDuration(dealWorkingMs(deal));

  // Legacy parity (main-dash `isActiveDeal`, utils/deals.ts): unrealized P&L
  // only exists while a deal is live. Closed/canceled deals must not report it
  // — the server keeps a stale `stats.unrealizedProfit` on closed deals, and
  // the live-price formula below would otherwise recompute a bogus value from
  // leftover balances. Force it to undefined for non-active deals either way.
  const isActiveDeal =
    deal.status === DCADealStatusEnum.open ||
    deal.status === DCADealStatusEnum.error ||
    deal.status === DCADealStatusEnum.start;

  // One fee-inclusive definition for every surface (lib/utils/
  // dealUnrealizedPnl.ts, mirrored by the server's stats worker). Without a
  // price snapshot the server's stored value is shown; with one, the live
  // value (undefined when the deal's price, USD rate or fee cannot be
  // resolved — callers decide whether to fall back to the server value).
  const serverPnl = serverDealUnrealizedPnl(deal);
  const livePnl = useLiveStats
    ? undefined
    : computeDealUnrealizedPnlFromPrices(deal, latestPrices, allFees, {
        combo,
      });
  const unrealizedPnL = isActiveDeal
    ? useLiveStats
      ? serverPnl?.unrealizedUsd
      : livePnl?.unrealizedUsd
    : undefined;

  return {
    id: deal._id,
    active: isActiveDeal,
    type: dealType,
    terminal: dealType === 'Terminal',
    symbol: deal.symbol,
    strategy: deal.strategy || '',
    status: String(deal.status),
    exchange: deal.exchange || '',
    exchangeUUID: deal.exchangeUUID || '',
    botName: bot?.name || '',
    editedSettings: editedSettingsOf(deal.settings),
    botId: resolvedBotId,
    pair:
      deal.symbol?.symbol ||
      (typeof deal.symbol === 'string' ? deal.symbol : deal.symbol?.symbol),
    currentBalance: {
      base: deal.currentBalances?.base || 0,
      quote: deal.currentBalances?.quote || 0,
    },
    usage: {
      current: {
        base: ('base' in usage.current ? usage.current.base : 0) || 0,
        quote: usage.current.quote || 0,
      },
      currentUsd: usage.current.quote,
      max: {
        base: (usage.max && 'base' in usage.max ? usage.max.base : 0) || 0,
        quote: usage.max?.quote || 0,
      },
      maxUsd: usage.max?.quote,
    },
    profit: {
      total: ('pureBase' in profit ? profit.pureBase : 0) || 0,
      totalUsd: profit.totalUsd || 0,
      native: profit.total || 0,
      pureBase: ('pureBase' in profit ? profit.pureBase : 0) || 0,
      pureQuote: ('pureQuote' in profit ? profit.pureQuote : 0) || 0,
    },
    ...(() => {
      const face = tradeProfitFace({
        symbol: deal.symbol,
        settings:
          (deal.settings as { profitCurrency?: string; coinm?: boolean }) ??
          (bot?.settings as { profitCurrency?: string; coinm?: boolean }),
        profit: { native: profit.total },
      });
      return face ? { profitAsset: face.asset } : {};
    })(),
    ...(deal.funding && { funding: deal.funding }),
    avgPrice: deal.avgPrice || 0,
    futures: !!futures,
    ...(() => {
      const basis = percentBasisFromDeal(deal);
      return basis ? { percentBasis: basis } : {};
    })(),
    levels,
    riskBased: deal.settings?.useRiskReward,
    created: createTime,
    initialPrice: deal.initialPrice || 0,
    entryPrice: deal.initialPrice || deal.avgPrice || 0,
    pnl: profit.totalUsd || 0,
    exitSettings: deal.settings as ExitSettings,
    rangeBasis: combo
      ? calculateComboRangeBasis(
          {
            strategy: deal.strategy,
            status: deal.status,
            avgPrice: deal.avgPrice,
            usage: { current: { base: 0, quote: 0 } },
            futures,
            coinm,
            leverage,
            marginType,
          },
          usage.max,
          deal.settings.comboTpBase
        )
      : undefined,
    cost: calculateDealCost({
      strategy: deal.strategy,
      status: deal.status,
      avgPrice: deal.avgPrice,
      usage: {
        current: {
          base:
            usage.current.quote !== undefined
              ? ('base' in usage.current ? usage.current.base : 0) || 0
              : 0,
          quote: usage.current.quote || 0,
        },
      },
      futures,
      coinm,
      leverage,
      marginType,
    }),
    value: calculateDealValue({
      strategy: deal.strategy,
      status: deal.status,
      avgPrice: deal.avgPrice,
      usage: {
        current: {
          base: ('base' in usage.current ? usage.current.base : 0) || 0,
          quote: usage.current.quote || 0,
        },
      },
      futures,
      coinm,
      leverage,
      marginType,
    }),
    size: calculateDealSize({
      strategy: deal.strategy,
      status: deal.status,
      avgPrice: deal.avgPrice,
      usage: {
        current: {
          base: ('base' in usage.current ? usage.current.base : 0) || 0,
          quote: usage.current.quote || 0,
        },
      },
      currentBalances: deal.currentBalances,
      initialBalances: deal.initialBalances,
      futures,
      coinm,
      leverage,
      marginType,
    }),
    usagePercentage,
    outerGaugePercent: usagePercentage,
    centerText: `${Math.round(usagePercentage)}%`,
    showInnerGauge: false,
    unrealizedProfit: unrealizedPnL,
    // Not live yet: the stored value (no prices), no live value (price or fee
    // unresolved), or priced from the previous session's price snapshot.
    unrealizedPending:
      isActiveDeal &&
      (useLiveStats || livePnl === undefined || getPricesFetchedAt() === 0),
    side: deal.strategy === 'SHORT' ? 'SELL' : 'BUY',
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
    workingTime,
    // Additional fields for old dashboard parity
    initialBalances: deal.initialBalances,
    currentBalances: deal.currentBalances,
    closeTrigger: deal.closeTrigger,
    flags: deal.flags,
    startBlocked: deal.startBlocked,
    orderBlocked: deal.orderBlocked,
    closePrice: deal.lastPrice,
    gridProfit: deal.profit?.gridProfit,
    gridProfitUsd: deal.profit?.gridProfitUsd,
    transactionsBuy: deal.transactions?.buy ?? 0,
    transactionsSell: deal.transactions?.sell ?? 0,
    transactionsTotal:
      (deal.transactions?.buy ?? 0) + (deal.transactions?.sell ?? 0),
    updateTime: deal.updateTime
      ? new Date(deal.updateTime).toISOString()
      : undefined,
    closeTime: (deal.closeTime as number | undefined)
      ? new Date(deal.closeTime as number).toISOString()
      : undefined,
    trailingMode: deal.trailingMode,
    trailingLevel: deal.trailingLevel,
    takeProfitConfig: (deal as DCADeals).settings
      ? tpSLConfig((deal as DCADeals).settings, 'tp', combo)
      : '-',
    tpOrderExpected:
      !combo &&
      deal.status === DCADealStatusEnum.open &&
      !!(deal as DCADeals).settings &&
      expectsRestingTpOrder((deal as DCADeals).settings),
    stopLossConfig: (deal as DCADeals).settings
      ? tpSLConfig((deal as DCADeals).settings, 'sl', combo)
      : '-',
    exitPrice: deal.lastPrice,
    // Per-order auto-compounding breakdown, surfaced in the deal detail
    // drawer. Undefined when the bot isn't compounding.
    compoundBreakdown: computeCompoundBreakdown(deal.sizes),
  };
};
