/**
 * Builds the Trading page's trade rows (deals of every kind, plus grid bots)
 * from the raw deal lists. Moved out of `pages/Trading.tsx` unchanged so the
 * dashboard's Recent closed deals widget lists closed trades exactly as the
 * Trading page's Closed trades tab does.
 */
import { editedSettingsOf, percentBasisFromDeal } from '@/types/dcaDeal';
import { isDealPnlPending, type LiveDealPnl } from '@/hooks/useLiveDealPnl';
import { logger } from '@/lib/loggerInstance';
import {
  calculateDealOuterGaugePercentage,
  calculatePnlPercentage,
} from '@/lib/utils/tradingMetrics';
import type { TradeItem } from '@/lib/utils/tradeItemToOpenTrade';
import {
  DCADealStatusEnum,
  DCATypeEnum,
  StrategyEnum,
  type ComboDeals,
  type DCADeals,
} from '@/types';
import type { GridBot } from '@/types/gridBot';

/** When a stopped grid bot's run ended: its last working shift, else its last update. */
export const gridBotCloseTime = (bot: {
  workingShift?: { end?: number | null }[] | null;
  updated?: string | number | Date | null;
}): number | undefined => {
  const ends = (bot.workingShift ?? [])
    .map((w) => Number(w?.end))
    .filter((t) => Number.isFinite(t) && t > 0);
  if (ends.length) return Math.max(...ends);
  const updated = bot.updated ? +new Date(bot.updated) : NaN;
  return Number.isFinite(updated) ? updated : undefined;
};

type GaugeDeal = {
  usage?: {
    current?: { base?: number; quote?: number };
    max?: { base?: number; quote?: number };
    currentUsd?: number;
    maxUsd?: number;
  };
  strategy?: string;
  initialBalances?: { base?: number; quote?: number };
  currentBalances?: { base?: number; quote?: number };
  unrealizedProfit?: number;
};
const calculateDealGaugeValues = (
  deal: GaugeDeal,
  unrealizedProfit?: number
) => {
  const outerGaugePercent = calculateDealOuterGaugePercentage({
    strategy: deal.strategy,
    initialBalances: deal.initialBalances,
    currentBalances: deal.currentBalances,
    usage: deal.usage,
    min: 0,
    max: 200,
  });

  // Calculate unrealized PnL percentage for center text display
  const finalUnrealizedProfit =
    unrealizedProfit !== undefined
      ? unrealizedProfit
      : deal.unrealizedProfit || 0;
  const currentUsageUsd =
    deal.usage?.currentUsd || deal.usage?.current?.quote || 0;

  // Calculate unrealized PnL percentage (unrealizedProfit / currentUsageUsd)
  const unrealizedPnlPercent = calculatePnlPercentage(
    finalUnrealizedProfit,
    currentUsageUsd
  );

  // Format center text
  const centerText =
    finalUnrealizedProfit !== 0
      ? `${unrealizedPnlPercent >= 0 ? '+' : ''}${unrealizedPnlPercent.toFixed(2)}%`
      : '0%';

  return {
    outerGaugePercent,
    centerText,
    showInnerGauge: false, // Remove inner gauge as requested
  };
};

export interface TradeItemSources {
  dcaDeals?: readonly DCADeals[] | null;
  comboDeals?: readonly ComboDeals[] | null;
  terminalDeals?: readonly DCADeals[] | null;
  gridBots?: readonly GridBot[] | null;
  /** Live unrealized P&L of the open DCA and terminal deals. */
  liveDealPnl: Map<string, LiveDealPnl>;
}

export function buildTradeItems({
  dcaDeals,
  comboDeals,
  terminalDeals,
  gridBots,
  liveDealPnl,
}: TradeItemSources): TradeItem[] {
  const trades: TradeItem[] = [];

  // No local price/USDRate usage for unrealized PnL; rely on hooks

  logger.debug('[Trades] Raw data:', {
    dcaDeals: dcaDeals?.length || 0,
    comboDeals: comboDeals?.length || 0,
    /* hedgeComboDeals: hedgeComboDeals?.length || 0,
    hedgeDcaDeals: hedgeDcaDeals?.length || 0, */
    terminalDeals: terminalDeals?.length || 0,
    gridBots: gridBots?.length || 0,
    sampleDcaDeals: dcaDeals?.slice(0, 2) || [],
  });

  // Collect all deals for unrealized PnL calculation with source tracking
  type DealCalc = DCADeals & { dealSource?: string };
  const allDeals: DealCalc[] = [];

  // Add DCA deals
  if (dcaDeals && dcaDeals.length > 0) {
    // DCA deals handled directly below using hook-provided unrealizedUsd
  }

  // Add Combo deals
  if (comboDeals && comboDeals.length > 0) {
    comboDeals.forEach((deal) => {
      // Add debug logging to see what ID the deal has when added to allDeals
      logger.debug('[Trades] Adding combo deal to allDeals:', {
        dealObject: deal,
        dealId: deal._id,
        dealBotId: deal.botId,
        dealExchangeUUID: deal.exchangeUUID,
        availableKeys: Object.keys(deal),
      });
      allDeals.push({
        ...(deal as unknown as DCADeals),
        dealSource: 'Combo',
      });
      // No exchange tracking needed here
    });
  }

  // Add Hedge Combo deals
  /*  if (hedgeComboDeals && hedgeComboDeals.length > 0) {
    hedgeComboDeals.forEach((deal) => {
      allDeals.push({
        ...(deal as unknown as DCADeals),
        dealSource: 'HedgeCombo',
      });
      // No exchange tracking needed here
    });
  }

  // Add Hedge DCA deals
  if (hedgeDcaDeals && hedgeDcaDeals.length > 0) {
    hedgeDcaDeals.forEach((deal) => {
      allDeals.push({
        ...(deal as unknown as DCADeals),
        dealSource: 'HedgeDCA',
      });
      // No exchange tracking needed here
    });
  } */

  // Add Terminal deals
  if (terminalDeals && terminalDeals.length > 0) {
    terminalDeals.forEach((deal) => {
      allDeals.push({
        ...(deal as unknown as DCADeals),
        dealSource: 'Terminal',
      });
      // No exchange tracking needed here
    });
  }

  // Add Grid bots
  // No exchange tracking needed here
  // Removed local unrealized PnL calculation and mapping

  // Transform DCA deals using hook-provided unrealized
  if (dcaDeals && dcaDeals.length > 0) {
    dcaDeals.forEach((deal, index: number) => {
      try {
        // Get calculated unrealized PnL using actual deal ID
        const actualDealId = deal._id || deal.botId;
        // Live value when the deal is priced; else the hook's stored one.
        const liveUnrealized = liveDealPnl.get(deal._id)?.unrealizedUsd;
        const unrealizedPending = isDealPnlPending(deal, liveDealPnl);
        const hookUnrealized =
          liveUnrealized ?? (deal as { unrealizedUsd?: number }).unrealizedUsd;
        const unrealizedProfit =
          typeof hookUnrealized === 'number'
            ? hookUnrealized
            : (deal.stats.unrealizedProfit ?? 0);
        const displayAvg = (deal as { displayAvg?: number }).displayAvg;
        const avgPrice =
          Number.isFinite(displayAvg) && (displayAvg || 0) > 0
            ? displayAvg
            : deal.avgPrice;

        if (index === 0) {
          logger.debug('[Trades] Sample DCA deal transformation:', {
            actualDealId,
            finalUnrealizedProfit: unrealizedProfit,
            dealSymbol: deal.symbol?.symbol,
            dealCurrentBalances: deal.currentBalances,
            dealInitialBalances: deal.initialBalances,
            dealKeys: { _id: deal._id, botId: deal.botId },
            botName: deal.botName,
            dcaBotSettingsName: deal.dcaBot?.settings?.name,
          });
        }

        // Calculate gauge values for this deal (cast to compatible type)
        const gaugeValues = calculateDealGaugeValues(
          deal as unknown as GaugeDeal,
          unrealizedProfit
        );

        trades.push({
          id: actualDealId || `dca-${index}`,
          type: deal.type === DCATypeEnum.signal ? 'Signal' : 'DCA',
          orderBlocked: deal.orderBlocked,
          ...(deal.type === DCATypeEnum.signal ? { hedge: true } : {}),
          symbol: deal.symbol?.symbol || 'Unknown',
          ...(() => {
            const basis = percentBasisFromDeal(deal as never);
            return basis ? { percentBasis: basis } : {};
          })(),
          baseAsset: deal.symbol?.baseAsset || '',
          quoteAsset: deal.symbol?.quoteAsset || '',
          strategy: deal.strategy || 'DCA',
          status: deal.status || 'Unknown',
          exchange: deal.exchange || 'Unknown',
          exchangeUUID: deal.exchangeUUID,
          botId: deal.botId, // Add botId for orders fetching
          botName: deal.botName || undefined,
          editedSettings: editedSettingsOf(
            (deal as { settings?: Parameters<typeof editedSettingsOf>[0] })
              .settings
          ),
          currentBalance: {
            base: deal.currentBalances?.base || 0,
            quote: deal.currentBalances?.quote || 0,
          },
          initialBalance: deal.initialBalances
            ? {
                base: deal.initialBalances.base || 0,
                quote: deal.initialBalances.quote || 0,
              }
            : undefined,
          usage: {
            current: {
              base: deal.usage?.current?.base || 0,
              quote: deal.usage?.current?.quote || 0,
            },
            currentUsd: deal.usage?.currentUsd,
            max: deal.usage?.max
              ? {
                  base: deal.usage.max.base || 0,
                  quote: deal.usage.max.quote || 0,
                }
              : undefined,
            maxUsd: deal.usage?.maxUsd,
          },
          profit: {
            total: deal.profit?.total || 0,
            native: deal.profit?.total || 0,
            totalUsd: deal.profit?.totalUsd || 0,
            pureBase: deal.profit?.pureBase || 0,
            pureQuote: deal.profit?.pureQuote || 0,
          },
          ...(deal.funding && {
            funding: {
              total: deal.funding.total,
              totalUsd: deal.funding.totalUsd,
              ...(deal.funding.lastTime !== undefined && {
                lastTime: deal.funding.lastTime,
              }),
            },
          }),
          unrealizedProfit,
          unrealizedPending,
          avgPrice,
          levels: {
            complete: deal.levels?.complete || 0,
            all: deal.levels?.all || 0,
          },
          initialPrice: deal.initialPrice,
          created: deal.createTime,
          // Carried so a CLOSED deal's Working Time can stop at its close
          // instead of counting on to now (bug #567) — see `dealWorkingMs`.
          closeTime: deal.closeTime,
          closeTrigger: deal.closeTrigger,
          updateTime: deal.updateTime,
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
          stats: deal.stats,
          settings: deal.settings,
          futures: Boolean(deal.settings?.futures),
          coinm: Boolean(deal.settings?.coinm),
          note: deal.note,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming DCA deal:', error);
      }
    });
  }

  // Transform Combo deals
  if (comboDeals && comboDeals.length > 0) {
    comboDeals.forEach((deal, index: number) => {
      try {
        // Use hook-provided unrealizedUsd or fall back to backend stats
        const dealWithId = deal as unknown as Record<string, unknown>; // lightweight typing
        const actualDealId =
          deal._id ||
          deal.botId ||
          (dealWithId['id'] as string | undefined) ||
          (dealWithId['dealId'] as string | undefined) ||
          deal.exchangeUUID;
        const hookUnrealized = (deal as { unrealizedUsd?: number })
          .unrealizedUsd;
        const unrealizedProfit =
          typeof hookUnrealized === 'number'
            ? hookUnrealized
            : (deal.stats?.unrealizedProfit ?? 0);

        // Calculate gauge values for this deal (cast to compatible type)
        const gaugeValues = calculateDealGaugeValues(
          deal as unknown as DCADeals,
          unrealizedProfit
        );

        if (index === 0) {
          logger.debug('[Trades] Sample Combo deal transformation:', {
            actualDealId,
            finalUnrealizedProfit: unrealizedProfit,
            dealSymbol: deal.symbol?.symbol,
            allDealProperties: Object.keys(deal),
            exchangeUUID: deal.exchangeUUID,
            botName: deal.botName,
            dcaBotType: Array.isArray(deal.dcaBot)
              ? 'array'
              : typeof deal.dcaBot,
            dcaBotSettingsName: Array.isArray(deal.dcaBot)
              ? deal.dcaBot[0]?.settings?.name
              : deal.dcaBot?.settings?.name,
          });
        }

        trades.push({
          id: (actualDealId as string | undefined) || `combo-${index}`,
          type: 'Combo',
          orderBlocked: deal.orderBlocked,
          symbol: deal.symbol?.symbol || 'Unknown',
          ...(() => {
            const basis = percentBasisFromDeal(deal as never);
            return basis ? { percentBasis: basis } : {};
          })(),
          baseAsset: deal.symbol?.baseAsset || '',
          quoteAsset: deal.symbol?.quoteAsset || '',
          strategy: deal.strategy || 'Combo',
          status: deal.status || 'Unknown',
          exchange: deal.dcaBot?.exchange || deal.exchangeUUID || 'Unknown',
          exchangeUUID: deal.exchangeUUID,
          botId: deal.botId, // Add botId for orders fetching
          botName: deal.botName || deal.dcaBot?.settings?.name || undefined,
          editedSettings: editedSettingsOf(
            (deal as { settings?: Parameters<typeof editedSettingsOf>[0] })
              .settings
          ),
          currentBalance: {
            base: deal.currentBalances?.base || 0,
            quote: deal.currentBalances?.quote || 0,
          },
          initialBalance: deal.initialBalances
            ? {
                base: deal.initialBalances.base || 0,
                quote: deal.initialBalances.quote || 0,
              }
            : undefined,
          usage: {
            current: {
              base: deal.usage?.current?.base || 0,
              quote: deal.usage?.current?.quote || 0,
            },
            currentUsd: deal.usage?.current?.quote || 0, // Fallback since ComboDeal doesn't have currentUsd
            max: deal.usage?.max
              ? {
                  base: deal.usage.max.base || 0,
                  quote: deal.usage.max.quote || 0,
                }
              : undefined,
            maxUsd: deal.usage?.max?.quote || 0, // Fallback since ComboDeal doesn't have maxUsd
          },
          profit: {
            total: deal.profit?.total || 0,
            native: deal.profit?.total || 0,
            totalUsd: deal.profit?.totalUsd || 0,
            pureBase: deal.profit?.pureBase || 0,
            pureQuote: deal.profit?.pureQuote || 0,
          },
          unrealizedProfit,
          unrealizedPending: (deal as { unrealizedPending?: boolean })
            .unrealizedPending,
          avgPrice: deal.avgPrice,
          levels: {
            complete: deal.levels?.complete || 0,
            all: deal.levels?.all || 0,
          },
          initialPrice: deal.initialPrice,
          created: deal.createTime,
          // Carried so a CLOSED deal's Working Time can stop at its close
          // instead of counting on to now (bug #567) — see `dealWorkingMs`.
          closeTime: deal.closeTime,
          closeTrigger: deal.closeTrigger,
          updateTime: deal.updateTime,
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
          stats: deal.stats,
          settings: deal.settings,
          futures: Boolean(deal.settings?.futures),
          coinm: Boolean(deal.settings?.coinm),
          note: deal.note,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming Combo deal:', error);
      }
    });
  }

  // Transform Hedge Combo deals
  /* if (hedgeComboDeals && hedgeComboDeals.length > 0) {
    hedgeComboDeals.forEach((deal, index: number) => {
      try {
        // No local unrealized PnL calculation; set to 0
        const actualDealId = deal._id || deal.botId;
        const unrealizedProfit = 0;

        // Calculate gauge values for this deal (cast to compatible type)
        const gaugeValues = calculateDealGaugeValues(
          deal as unknown as DCADeals,
          unrealizedProfit
        );

        trades.push({
          id: actualDealId || `hedge-combo-${index}`,
          type: 'Hedge Combo',
          symbol: deal.symbol?.symbol || 'Unknown',
          ...(() => {
            const basis = percentBasisFromDeal(deal as never);
            return basis ? { percentBasis: basis } : {};
          })(),
          strategy: deal.strategy || 'Hedge Combo',
          status: deal.status || 'Unknown',
          exchange: deal.dcaBot?.exchange || deal.exchangeUUID || 'Unknown',
          exchangeUUID: deal.exchangeUUID,
          botId: deal.botId, // Add botId for orders fetching
          botName: deal.botName || deal.dcaBot?.settings?.name || undefined,
          editedSettings: editedSettingsOf(
            (deal as { settings?: Parameters<typeof editedSettingsOf>[0] }).settings
          ),
          currentBalance: {
            base: deal.currentBalances?.base || 0,
            quote: deal.currentBalances?.quote || 0,
          },
          initialBalance: deal.initialBalances
            ? {
                base: deal.initialBalances.base || 0,
                quote: deal.initialBalances.quote || 0,
              }
            : undefined,
          usage: {
            current: {
              base: deal.usage?.current?.base || 0,
              quote: deal.usage?.current?.quote || 0,
            },
            currentUsd: deal.usage?.current?.quote || 0, // Fallback since HedgeComboDeal doesn't have currentUsd
            max: deal.usage?.max
              ? {
                  base: deal.usage.max.base || 0,
                  quote: deal.usage.max.quote || 0,
                }
              : undefined,
            maxUsd: deal.usage?.max?.quote || 0, // Fallback since HedgeComboDeal doesn't have maxUsd
          },
          profit: deal.profit
            ? {
                total: deal.profit.total,
                native: deal.profit.total,
                totalUsd: deal.profit.totalUsd,
                pureBase: deal.profit.pureBase,
                pureQuote: deal.profit.pureQuote,
              }
            : undefined,
          unrealizedProfit,
          avgPrice: deal.avgPrice,
          levels: {
            complete: deal.levels?.complete || 0,
            all: deal.levels?.all || 0,
          },
          initialPrice: deal.initialPrice,
          created: deal.createTime,
          // Carried so a CLOSED deal's Working Time can stop at its close
          // instead of counting on to now (bug #567) — see `dealWorkingMs`.
          closeTime: deal.closeTime,
          closeTrigger: deal.closeTrigger,
          updateTime: deal.updateTime,
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming Hedge Combo deal:', error);
      }
    });
  } */

  // Transform Hedge DCA deals
  /* if (hedgeDcaDeals && hedgeDcaDeals.length > 0) {
    hedgeDcaDeals.forEach((deal: HedgeDcaDeal, index: number) => {
      try {
        // No local unrealized PnL; fall back to hedgeDcaDeal profit
        const actualDealId = deal._id || deal.botId;
        const unrealizedProfit = deal.profit?.totalUsd || 0;

        // Calculate gauge values for this deal (cast to compatible type)
        const gaugeValues = calculateDealGaugeValues(
          deal as unknown as DCADeals,
          unrealizedProfit
        );

        trades.push({
          id: actualDealId || `hedge-dca-${index}`,
          type: 'Hedge DCA',
          symbol: deal.symbol?.symbol || 'Unknown',
          ...(() => {
            const basis = percentBasisFromDeal(deal as never);
            return basis ? { percentBasis: basis } : {};
          })(),
          strategy: deal.strategy || 'Hedge DCA',
          status: deal.status || 'Unknown',
          exchange: deal.dcaBot?.exchange || deal.exchangeUUID || 'Unknown',
          exchangeUUID: deal.exchangeUUID,
          botId: deal.botId, // Add botId for orders fetching
          botName: deal.botName || deal.dcaBot?.settings?.name || undefined,
          editedSettings: editedSettingsOf(
            (deal as { settings?: Parameters<typeof editedSettingsOf>[0] }).settings
          ),
          currentBalance: {
            base: deal.currentBalances?.base || 0,
            quote: deal.currentBalances?.quote || 0,
          },
          initialBalance: deal.initialBalances
            ? {
                base: deal.initialBalances.base || 0,
                quote: deal.initialBalances.quote || 0,
              }
            : undefined,
          usage: {
            current: {
              base: deal.usage?.current?.base || 0,
              quote: deal.usage?.current?.quote || 0,
            },
            currentUsd: deal.usage?.current?.quote || 0, // Fallback since HedgeDcaDeal doesn't have currentUsd
            max: deal.usage?.max
              ? {
                  base: deal.usage.max.base || 0,
                  quote: deal.usage.max.quote || 0,
                }
              : undefined,
            maxUsd: deal.usage?.max?.quote || 0, // Fallback since HedgeDcaDeal doesn't have maxUsd
          },
          profit: deal.profit?.totalUsd
            ? {
                total: deal.profit.total || 0,
                native: deal.profit.total || 0,
                totalUsd: deal.profit.totalUsd,
                pureBase: deal.profit.pureBase || 0,
                pureQuote: deal.profit.pureQuote || 0,
              }
            : undefined,
          unrealizedProfit,
          avgPrice: deal.avgPrice,
          levels: {
            complete: deal.levels?.complete || 0,
            all: deal.levels?.all || 0,
          },
          initialPrice: deal.initialPrice,
          created: deal.createTime,
          // Carried so a CLOSED deal's Working Time can stop at its close
          // instead of counting on to now (bug #567) — see `dealWorkingMs`.
          closeTime: deal.closeTime,
          closeTrigger: deal.closeTrigger,
          updateTime: deal.updateTime,
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming Hedge DCA deal:', error);
      }
    });
  } */

  // Transform Terminal deals using hook-provided unrealized (likely zero for closed)
  if (terminalDeals && terminalDeals.length > 0) {
    terminalDeals.forEach((deal: DCADeals, index: number) => {
      try {
        // Get calculated unrealized PnL using actual deal ID
        const actualDealId = deal._id || deal.botId;
        // Terminal deals are typically closed; hook returns undefined for inactive -> default to 0
        const liveUnrealized = liveDealPnl.get(deal._id)?.unrealizedUsd;
        const unrealizedPending = isDealPnlPending(deal, liveDealPnl);
        const hookUnrealized =
          liveUnrealized ?? (deal as { unrealizedUsd?: number }).unrealizedUsd;
        const unrealizedProfit =
          typeof hookUnrealized === 'number'
            ? hookUnrealized
            : (deal.stats.unrealizedProfit ?? 0);
        const displayAvg = (deal as { displayAvg?: number }).displayAvg;
        const avgPrice =
          Number.isFinite(displayAvg) && (displayAvg || 0) > 0
            ? displayAvg
            : deal.avgPrice;

        // Calculate gauge values for this deal (cast to compatible type)
        const gaugeValues = calculateDealGaugeValues(
          deal as unknown as GaugeDeal,
          unrealizedProfit
        );

        trades.push({
          id: actualDealId || `terminal-${index}`,
          type: 'Terminal',
          symbol: deal.symbol?.symbol || 'Unknown',
          ...(() => {
            const basis = percentBasisFromDeal(deal as never);
            return basis ? { percentBasis: basis } : {};
          })(),
          baseAsset: deal.symbol?.baseAsset || '',
          quoteAsset: deal.symbol?.quoteAsset || '',
          strategy: deal.strategy || 'Terminal',
          status: deal.status || 'Unknown',
          exchange: deal.exchange || 'Unknown',
          exchangeUUID: deal.exchangeUUID,
          botId: deal.botId, // Add botId for orders fetching
          botName: deal.botName || undefined,
          editedSettings: editedSettingsOf(
            (deal as { settings?: Parameters<typeof editedSettingsOf>[0] })
              .settings
          ),
          currentBalance: {
            base: deal.currentBalances?.base || 0,
            quote: deal.currentBalances?.quote || 0,
          },
          initialBalance: deal.initialBalances
            ? {
                base: deal.initialBalances.base || 0,
                quote: deal.initialBalances.quote || 0,
              }
            : undefined,
          usage: {
            current: {
              base: deal.usage?.current?.base || 0,
              quote: deal.usage?.current?.quote || 0,
            },
            currentUsd: deal.usage?.currentUsd,
            max: deal.usage?.max
              ? {
                  base: deal.usage.max.base || 0,
                  quote: deal.usage.max.quote || 0,
                }
              : undefined,
            maxUsd: deal.usage?.maxUsd,
          },
          profit: deal.profit
            ? {
                total: deal.profit.total,
                native: deal.profit.total,
                totalUsd: deal.profit.totalUsd,
                pureBase: deal.profit.pureBase || 0,
                pureQuote: deal.profit.pureQuote || 0,
              }
            : undefined,
          unrealizedProfit,
          unrealizedPending,
          avgPrice,
          levels: {
            complete: deal.levels?.complete || 0,
            all: deal.levels?.all || 0,
          },
          initialPrice: deal.initialPrice,
          created: deal.createTime,
          // Carried so a CLOSED deal's Working Time can stop at its close
          // instead of counting on to now (bug #567) — see `dealWorkingMs`.
          closeTime: deal.closeTime,
          closeTrigger: deal.closeTrigger,
          updateTime: deal.updateTime,
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
          stats: deal.stats,
          settings: deal.settings,
          futures: Boolean(deal.settings?.futures),
          coinm: Boolean(deal.settings?.coinm),
          note: deal.note,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming Terminal deal:', error);
      }
    });
  }

  // Transform Grid bots
  if (gridBots && gridBots.length > 0) {
    gridBots.forEach((bot) => {
      try {
        // For Grid bots, we need to create a compatible deal object for gauge calculations
        const dealForGauge: Partial<DCADeals> & {
          usage?: {
            current: { base: number; quote: number };
            currentUsd?: number;
            max?: { base: number; quote: number };
            maxUsd?: number;
          };
          unrealizedProfit?: number;
        } = {
          botId: bot._id,
          status:
            bot.status === 'open' ||
            bot.status === 'range' ||
            bot.status === 'monitoring'
              ? DCADealStatusEnum.open
              : bot.status === 'closed' || bot.status === 'error'
                ? DCADealStatusEnum.closed
                : DCADealStatusEnum.start,
          currentBalances: {
            base: bot.currentBalances?.base || 0,
            quote: bot.currentBalances?.quote || 0,
          },
          usage: {
            current: {
              base: bot.assets?.used?.base || 0,
              quote: bot.assets?.used?.quote || 0,
            },
            currentUsd: bot.assets?.used?.quote || 0,
            max: {
              base: bot.assets?.used?.base || 0,
              quote: bot.assets?.used?.quote || 0,
            },
            maxUsd: bot.assets?.used?.quote || 0,
          },
          strategy: StrategyEnum.long,
          unrealizedProfit: 0,
        };

        // Calculate gauge values for this bot
        const gaugeValues = calculateDealGaugeValues(dealForGauge);

        trades.push({
          id: `grid-${bot._id}`,
          type: 'Grid',
          symbol: bot.symbol?.symbol || 'Unknown',
          baseAsset: bot.symbol?.baseAsset || '',
          quoteAsset: bot.symbol?.quoteAsset || '',
          strategy: 'Grid Trading',
          status: bot.status || 'Unknown',
          exchange: bot.exchange || 'Unknown',
          exchangeUUID: bot.exchangeUUID,
          botId: bot._id, // Add botId for orders fetching
          botName: bot.settings?.name || undefined,
          currentBalance: {
            base: bot.currentBalances?.base || 0,
            quote: bot.currentBalances?.quote || 0,
          },
          usage: {
            current: {
              base: bot.assets?.used?.base || 0,
              quote: bot.assets?.used?.quote || 0,
            },
            currentUsd: bot.assets?.used?.quote || 0, // Fallback to quote for USD
            max: {
              base: bot.assets?.used?.base || 0, // Use current as max since no max available
              quote: bot.assets?.used?.quote || 0,
            },
            maxUsd: bot.assets?.used?.quote || 0, // Fallback to quote for USD
          },
          ...(bot.profit && {
            profit: {
              total: bot.profit.total || 0,
              totalUsd: bot.profit.totalUsd || 0,
              pureBase: 0,
              pureQuote: 0,
            },
          }),
          levels: {
            complete:
              (bot.levels?.active?.buy || 0) + (bot.levels?.active?.sell || 0),
            all: (bot.levels?.all?.buy || 0) + (bot.levels?.all?.sell || 0),
          },
          initialPrice: bot.initialPrice,
          created: +new Date(bot.created),
          // A stopped bot's run ends at its last working shift.
          ...(bot.status === 'closed' || bot.status === 'error'
            ? { closeTime: gridBotCloseTime(bot) }
            : {}),
          // Add gauge values
          outerGaugePercent: gaugeValues.outerGaugePercent,
          centerText: gaugeValues.centerText,
          showInnerGauge: gaugeValues.showInnerGauge,
        });
      } catch (error) {
        logger.error('[Trades] Error transforming Grid bot:', error);
      }
    });
  }
  // Final defensive dedupe by id across all sources.
  // If a duplicate exists, prefer Terminal classification.
  const dedupedTradesMap = new Map<string, TradeItem>();
  trades.forEach((trade) => {
    const existing = dedupedTradesMap.get(trade.id);
    if (!existing || trade.type === 'Terminal') {
      dedupedTradesMap.set(trade.id, trade);
    }
  });
  const dedupedTrades = Array.from(dedupedTradesMap.values());

  logger.debug('[Trades] Final trades:', {
    count: dedupedTrades.length,
    sample: dedupedTrades.slice(0, 3),
  });

  return dedupedTrades;
}
