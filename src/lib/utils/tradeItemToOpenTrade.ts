import type { OpenTrade } from '@/components/widgets/shared/OpenOrdersWidget';
import type { DCADeals, DealOrderBlock } from '@/types';
import { tpSLConfig } from '@/utils/bots/dca/tpSlConfig';
import { tradeProfitFace } from '@/utils/bots/reportingProfit';
import { formatDuration } from '@/utils/formatters';
import {
  calculateDealCost,
  calculateDealSize,
  calculateDealValue,
  calculateUsagePercentage,
  dealWorkingMs,
} from './tradingMetrics';

/** A row of the Trading page's Trades list (deals of every kind, plus grid bots). */
export interface TradeItem {
  id: string;
  type:
    | 'DCA'
    | 'Combo'
    | 'Hedge DCA'
    | 'Hedge Combo'
    | 'Grid'
    | 'Terminal'
    | 'Signal';
  /** A Signal Bot deal: its actions run as hedge DCA deal actions. */
  hedge?: boolean;
  /** An order of this open deal the exchange refuses (spec 396). */
  orderBlocked?: DealOrderBlock;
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
  initialBalance?:
    | {
        base: number;
        quote: number;
      }
    | undefined;
  usage: {
    current: {
      base: number;
      quote: number;
    };
    currentUsd?: number | undefined;
    max?:
      | {
          base: number;
          quote: number;
        }
      | undefined;
    maxUsd?: number | undefined;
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
        total: number;
        totalUsd: number;
        lastTime?: number;
      }
    | undefined;
  unrealizedProfit?: number | undefined;
  /** Open deal whose live price has not arrived yet: unrealizedProfit is the server's last saved value. */
  unrealizedPending?: boolean | undefined;
  avgPrice?: number | undefined;
  levels: {
    complete: number;
    all: number;
  };
  created?: number | undefined;
  /**
   * Deal end timestamps, carried so a CLOSED deal's Working Time can stop at
   * its close instead of counting on to now (bug #567). Absent on the grid-BOT
   * rows that also enter this list — for a bot, "trading time" legitimately
   * keeps running.
   */
  closeTime?: number | undefined;
  /** Why a closed deal closed (`DCACloseTriggerEnum`). */
  closeTrigger?: string | undefined;
  /** `deal.ac` — what Adaptive Close intended to close and closed. */
  ac?: { before: number; after: number } | null | undefined;
  updateTime?: number | undefined;
  initialPrice?: number | undefined;
  // Gauge properties
  outerGaugePercent?: number;
  centerText?: string;
  showInnerGauge?: boolean;
  stats?: DCADeals['stats'];
  settings?: DCADeals['settings'];
  futures?: boolean;
  coinm?: boolean;
  note?: string;
}

/** A Trading-page trade row as the shared OpenOrdersWidget row. */
export const transformTradeItemToOpenTrade = (trade: TradeItem): OpenTrade => {
  let createdTime: number;

  if (trade.created) {
    createdTime = +new Date(trade.created);
  } else {
    createdTime = +new Date(); // Fallback to now if created time is missing
  }

  // How long it ran. A closed/canceled DEAL stops at its close instead of
  // counting on to now — see `dealWorkingMs` (V1 parity, bug #567). Grid-BOT
  // rows carry no closeTime, so they keep counting as before.
  // Formatted through the shared `formatDuration` so a deal that ran under an
  // hour reports the minutes it ran instead of flooring to "0H" (bug #567).
  const workingTime = formatDuration(
    dealWorkingMs({
      status: trade.status,
      createTime: createdTime,
      closeTime: trade.closeTime,
      updateTime: trade.updateTime,
    }),
  );

  const baseSymbol =
    trade.symbol.split('/')[0] ||
    trade.symbol.replace(/USDT|USDC|BUSD|USD/, '');
  const quoteSymbol = trade.symbol.includes('/')
    ? trade.symbol.split('/')[1]
    : trade.symbol.replace(baseSymbol, '') || 'USD';
  const pair = `${baseSymbol}/${quoteSymbol}`;

  const currentUsageUsd =
    trade.usage.currentUsd !== undefined
      ? trade.usage.currentUsd
      : trade.usage.current.quote;
  const maxUsageUsd =
    trade.usage.maxUsd !== undefined
      ? trade.usage.maxUsd
      : trade.usage.max?.quote;

  // Strategy-aware cost/value/size matching legacy (terminal/utils.ts)
  const metricsInput = {
    strategy: trade.strategy,
    avgPrice: trade.avgPrice || 0,
    usage: {
      current: {
        base: trade.usage.current.base,
        quote: trade.usage.current.quote,
      },
    },
    currentBalances: trade.currentBalance,
    initialBalances: trade.initialBalance,
    futures: trade.futures,
    coinm: trade.coinm,
    leverage: trade.settings?.leverage,
    marginType: trade.settings?.marginType,
  };

  const cost = calculateDealCost(metricsInput);
  const size = calculateDealSize(metricsInput);
  const value = calculateDealValue(metricsInput);
  const usagePercentage =
    maxUsageUsd && maxUsageUsd > 0
      ? calculateUsagePercentage(currentUsageUsd, maxUsageUsd)
      : cost > 0
        ? Math.min(calculateUsagePercentage(value, cost), 100)
        : 0;

  const normalizedStatus = String(trade.status || '').toLowerCase();
  const isClosedTrade = ['closed', 'cancelled', 'canceled'].includes(
    normalizedStatus,
  );

  return {
    orderBlocked: trade.orderBlocked,
    baseAsset: trade.baseAsset || '',
    quoteAsset: trade.quoteAsset || '',
    active: !isClosedTrade,
    id: trade.id,
    type: trade.type,
    ...(trade.hedge ? { hedge: true } : {}),
    symbol: trade.symbol,
    strategy: trade.strategy,
    status: trade.status,
    exchange: trade.exchange,
    exchangeUUID: trade.exchangeUUID,
    botId: trade.botId, // Pass botId for orders fetching
    botName: trade.botName,
    editedSettings: trade.editedSettings,
    currentBalance: trade.currentBalance,
    usage: {
      current: trade.usage.current,
      currentUsd: trade.usage.currentUsd || trade.usage.current.quote,
      max: trade.usage.max || trade.usage.current,
      maxUsd:
        trade.usage.maxUsd ||
        trade.usage.max?.quote ||
        trade.usage.current.quote,
    },
    ...(() => {
      const face = tradeProfitFace({
        symbol: { baseAsset: trade.baseAsset, quoteAsset: trade.quoteAsset },
        settings: trade.settings as
          { profitCurrency?: string; coinm?: boolean } | undefined,
        coinm: trade.coinm,
        profit: trade.profit,
      });
      return face ? { profitAsset: face.asset } : {};
    })(),
    profit: trade.profit || {
      total: 0,
      totalUsd: 0,
      pureBase: 0,
      pureQuote: 0,
    },
    funding: trade.funding,
    unrealizedProfit: trade.unrealizedProfit || 0,
    ...(trade.unrealizedPending && { unrealizedPending: true }),
    avgPrice: trade.avgPrice || 0,
    levels: trade.levels,
    created: createdTime,
    ...(trade.closeTime
      ? { closeTime: new Date(trade.closeTime).toISOString() }
      : {}),
    ...(trade.closeTrigger && { closeTrigger: trade.closeTrigger }),
    ...(trade.ac && { ac: trade.ac }),
    initialPrice: trade.initialPrice,
    notes: trade.note || '',
    pair,
    dealType: trade.type.includes('Hedge') ? 'FUTURES' : 'SPOT',
    // The deal's real market type, for the deal actions (`dealRefFromTrade`):
    // `dealType` above marks only hedge deals FUTURES. Left undefined when the
    // row does not know, so consumers can still fall back to `dealType`.
    futures: trade.futures,
    side: trade.strategy?.toUpperCase().includes('LONG') ? 'BUY' : 'SELL',
    orders: trade.levels.complete,
    entryPrice: trade.initialPrice || trade.avgPrice || 0,
    pnl: trade.profit?.totalUsd || 0,
    cost,
    value,
    size,
    usagePercentage,
    createdTime: new Date(createdTime),
    workingTime,
    drawdown: trade.stats?.drawdownPercent
      ? trade.stats.drawdownPercent * 100
      : 0,
    runUp: trade.stats?.runUpPercent ? trade.stats.runUpPercent * 100 : 0,
    timeInLoss:
      trade.stats?.timeInLoss && trade.stats?.trackTime
        ? `${((trade.stats.timeInLoss / trade.stats.trackTime) * 100).toFixed(1)}%`
        : '-',
    timeInProfit:
      trade.stats?.timeInProfit && trade.stats?.trackTime
        ? `${((trade.stats.timeInProfit / trade.stats.trackTime) * 100).toFixed(1)}%`
        : '-',
    takeProfitConfig: trade.settings ? tpSLConfig(trade.settings, 'tp') : '-',
    stopLossConfig: trade.settings ? tpSLConfig(trade.settings, 'sl') : '-',
    // Pass gauge properties
    outerGaugePercent: trade.outerGaugePercent || 0,
    centerText: trade.centerText || '0%',
    showInnerGauge: trade.showInnerGauge || false,
  };
};
