/**
 * Maps a single DCA deal record into the loose `OpenTrade`-shaped object the
 * `OpenOrdersWidget` consumes via its `data.trades` prop.
 *
 * Extracted verbatim from `TradingBots.tsx` so the Hedge DCA bots page can
 * feed the exact same widget with the exact same per-deal shape — keeping the
 * two "Deals" tabs in lock-step instead of drifting two near-identical copies.
 */
import type { ExitSettings } from '@/utils/trades/projectExitLevels';
import { tpSLConfig } from '@/utils/bots/dca/tpSlConfig';
import { computeCompoundBreakdown } from '@/lib/utils/compoundBreakdown';
import {
  calculateDealCost,
  calculateDealSize,
  calculateDealValue,
  dealWorkingMs,
  isLongStrategy,
} from '@/lib/utils/tradingMetrics';
import { isCoinmExchange, isFuturesExchange } from '@/utils/exchangeUtils';
import { extractPairAssets } from '@/utils/pairs';
import { formatDuration } from '@/utils/formatters';
import { DCATypeEnum, ExchangeEnum, type DCADeals } from '@/types';
import { editedSettingsOf, percentBasisFromDeal } from '@/types/dcaDeal';

export function dcaDealToOpenTrade(deal: DCADeals) {
  const symbol = deal.symbol?.symbol || 'Unknown';
  // Not `symbol.replace(quoteAsset, '')`: that strips only the quote substring
  // and leaves the venue's separator behind, so a hyphen-native symbol became a
  // pair no one uses (`GAIB-USD` -> `GAIB-` -> `GAIB-/USD`). The API already
  // reports the base asset; `extractPairAssets` is the shared fallback the
  // Symbol cell itself renders through.
  const baseSymbol =
    deal.symbol?.baseAsset || extractPairAssets(symbol).baseAsset || symbol;
  const quoteSymbol = deal.symbol?.quoteAsset || 'USD';
  const pair = `${baseSymbol}/${quoteSymbol}`;
  // Cost/size must be strategy-aware: usage is tracked on the QUOTE side for
  // LONG spot / USD-M futures but on the BASE side for SHORT spot / COIN-M. The
  // old `usage.current.quote` read returned 0 for SHORT spot deals — blanking
  // Cost/Notional, zeroing Unrealized-% (pnl/0), and dropping them from any
  // `cost > 0` positions filter. Reuse the same short-aware helpers the
  // canonical `transformDealToTrade` uses so both transforms agree.
  const futures =
    `${deal.settings?.futures}` !== 'null'
      ? deal.settings?.futures
      : isFuturesExchange(deal.exchange ?? ExchangeEnum.binance);
  const coinm =
    `${deal.settings?.coinm}` !== 'null'
      ? deal.settings?.coinm
      : isCoinmExchange(deal.exchange ?? ExchangeEnum.binance);
  const metricsInput = {
    strategy: deal.strategy,
    status: deal.status,
    avgPrice: deal.avgPrice,
    usage: {
      current: {
        base: deal.usage?.current?.base || 0,
        quote: deal.usage?.current?.quote || 0,
      },
    },
    currentBalances: deal.currentBalances,
    initialBalances: deal.initialBalances,
    futures,
    coinm,
    leverage: deal.settings?.leverage,
    marginType: deal.settings?.marginType,
  };
  const cost = calculateDealCost(metricsInput);
  const createdTime = deal.createTime ? new Date(deal.createTime) : new Date();
  // Closed/canceled deals stop at their close instead of counting on to now —
  // see `dealWorkingMs` (V1 parity, bug #567).
  //
  // Format through the shared `formatDuration` rather than flooring to hours
  // here: a deal that ran under an hour floors to 0 and used to render "0H",
  // claiming it never ran at all (bug #567 — 63 of the reporter's 288 closed
  // deals). `formatDuration` falls through to minutes and seconds, matching
  // V1's `friendlyTime` granularity and the Stats tab, which already reports
  // these same deal durations through this helper.
  const workingTime = formatDuration(dealWorkingMs(deal));

  // Closed/canceled deals have no unrealized P&L. The server keeps a stale
  // `stats.unrealizedProfit` on closed deals, so gate on active status
  // (legacy parity with main-dash `isActiveDeal`). Zero (not undefined) so
  // the table's totals row and sort treat closed deals as neutral.
  const active = ['open', 'start', 'error'].includes(
    String(deal.status).toLowerCase()
  );
  const hookUnrealized = (deal as { unrealizedUsd?: number }).unrealizedUsd;
  const unrealizedProfit = !active
    ? 0
    : typeof hookUnrealized === 'number'
      ? hookUnrealized
      : (deal.stats?.unrealizedProfit ?? 0);

  return {
    baseAsset: deal.symbol?.baseAsset || '',
    quoteAsset: quoteSymbol,
    active,
    id: deal._id || deal.botId,
    // A Signal Bot deal (spec 347) is labelled Signal wherever it is listed.
    type: (deal.type === DCATypeEnum.signal ? 'Signal' : 'DCA') as
      | 'DCA'
      | 'Signal',
    symbol,
    strategy: deal.strategy || 'DCA',
    status: deal.status || 'Unknown',
    exchange: deal.exchange || 'Unknown',
    exchangeUUID: deal.exchangeUUID,
    botId: deal.botId,
    botName: deal.botName || undefined,
    editedSettings: editedSettingsOf(deal.settings),
    currentBalance: {
      base: deal.currentBalances?.base || 0,
      quote: deal.currentBalances?.quote || 0,
    },
    usage: {
      current: {
        base: deal.usage?.current?.base || 0,
        quote: deal.usage?.current?.quote || 0,
      },
      currentUsd: deal.usage?.currentUsd || deal.usage?.current?.quote || 0,
      max: deal.usage?.max
        ? {
            base: deal.usage.max.base || 0,
            quote: deal.usage.max.quote || 0,
          }
        : undefined,
      maxUsd: deal.usage?.maxUsd || deal.usage?.max?.quote || 0,
    },
    profit: {
      total: deal.profit?.total || 0,
      totalUsd: deal.profit?.totalUsd || 0,
      pureBase: deal.profit?.pureBase || 0,
      pureQuote: deal.profit?.pureQuote || 0,
    },
    ...(deal.funding && { funding: deal.funding }),
    unrealizedProfit,
    unrealizedPending:
      active && !!(deal as { unrealizedPending?: boolean }).unrealizedPending,
    avgPrice: deal.avgPrice || 0,
    // The Add/Reduce funds dialog needs this to resolve a percentage and to
    // cap a reduce at the position. `transformDealToTrade` has always
    // attached it; this transform — which is what the trades list and the
    // Hedge DCA deals tab actually feed the widget with — never did, so the
    // "% of position" preview silently resolved to nothing on those rows.
    ...(() => {
      const basis = percentBasisFromDeal(deal);
      return basis ? { percentBasis: basis } : {};
    })(),
    levels: deal.levels || { complete: 0, all: 0 },
    created: +createdTime,
    notes: deal.note || '',
    pair,
    dealType: deal.settings?.futures ? 'FUTURES' : 'SPOT',
    futures: !!deal.settings?.futures,
    side: (deal.strategy === 'SHORT' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
    orders: deal.levels?.complete || 0,
    entryPrice: deal.initialPrice || deal.avgPrice || 0,
    initialPrice: deal.initialPrice,
    pnl: deal.profit?.totalUsd || 0,
    cost,
    // Notional = the position's value, NOT cost + profit: `cost` is already
    // divided by leverage, so that repeated the margin on a leveraged futures
    // deal. Same helper as Terminal deals and V1's bot deals table.
    value: calculateDealValue(metricsInput),
    size: calculateDealSize(metricsInput),
    // SHORT spot / COIN-M usage lives on the base side; reading only the quote
    // side reported 0% usage for short deals (legacy parity with
    // transformDealToTrade's `usesBaseSide`).
    usagePercentage: (futures ? coinm : !isLongStrategy(deal.strategy))
      ? deal.usage?.max?.base
        ? ((deal.usage.current?.base || 0) / deal.usage.max.base) * 100
        : 0
      : deal.usage?.max?.quote
        ? ((deal.usage.current?.quote || 0) / deal.usage.max.quote) * 100
        : 0,
    createdTime,
    workingTime,
    drawdown: deal.stats?.drawdownPercent ? deal.stats.drawdownPercent * 100 : 0,
    runUp: deal.stats?.runUpPercent ? deal.stats.runUpPercent * 100 : 0,
    timeInLoss:
      deal.stats?.timeInLoss && deal.stats?.trackTime
        ? `${((deal.stats.timeInLoss / deal.stats.trackTime) * 100).toFixed(1)}%`
        : '-',
    timeInProfit:
      deal.stats?.timeInProfit && deal.stats?.trackTime
        ? `${((deal.stats.timeInProfit / deal.stats.trackTime) * 100).toFixed(1)}%`
        : '-',
    outerGaugePercent:
      deal.levels?.all > 0
        ? (deal.levels.complete / deal.levels.all) * 100
        : 0,
    // Where a bot-managed TP / SL sits (see `projectExitLevels`).
    exitSettings: deal.settings as ExitSettings,
    takeProfitConfig: deal.settings ? tpSLConfig(deal.settings, 'tp') : '-',
    stopLossConfig: deal.settings ? tpSLConfig(deal.settings, 'sl') : '-',
    initialBalances: deal.initialBalances,
    currentBalances: deal.currentBalances,
    closeTrigger: deal.closeTrigger,
    flags: deal.flags,
    orderBlocked: deal.orderBlocked,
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
    updateTime: deal.updateTime
      ? new Date(deal.updateTime).toISOString()
      : undefined,
    // ISO string so the Close Time column re-parses it unambiguously;
    // a locale string gets misparsed by new Date() and swaps day/month.
    closeTime: deal.closeTime
      ? new Date(deal.closeTime).toISOString()
      : undefined,
    trailingMode: deal.trailingMode,
    // Per-order auto-compounding breakdown (orig size + amount compounding
    // added), surfaced in the deal detail drawer. Undefined when the bot
    // isn't compounding.
    compoundBreakdown: computeCompoundBreakdown(deal.sizes),
  };
}
