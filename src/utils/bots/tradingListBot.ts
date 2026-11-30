import { IS_CLOUD } from '@/config/mode';
import { logger } from '@/lib/loggerInstance';
import { transformDcaBotToBot } from '@/types/dcaBot';
import type {
  BotLiveStats,
  BotStats,
  ComboBot,
  DCABot,
  Prices,
} from '@/types';

/**
 * The money figures the Trading page's Bots tab shows for a DCA, combo or grid
 * bot.
 *
 * Self-hosted: the server's `liveStats` first, overridden by what the client
 * can price. Cloud, DCA and combo: `liveStats` is not refreshed there, so only
 * the client transform counts, and a figure it cannot price has no value.
 */
export type TradingListBot = {
  _id: string;
  settings?: { strategy?: string; futures?: boolean; coinm?: boolean };
  usage?: {
    current?: { base?: number; quote?: number };
    max?: { base?: number; quote?: number };
    currentUsd?: number;
    maxUsd?: number;
  };
  /** A grid bot's `used.quote` is a number; a DCA / combo bot's is not read. */
  assets?: { used?: { quote?: unknown } };
  liveStats?: Partial<BotLiveStats>;
};

type Kind = 'dca' | 'combo' | 'grid';

const firstPositive = (
  ...candidates: Array<number | undefined>
): number | undefined =>
  candidates.find((v): v is number => typeof v === 'number' && v > 0);

// SHORT spot and COIN-M futures track usage in BASE; LONG spot and USD-M
// futures in QUOTE. The backend leaves the unused side at 0.
const usesBaseSide = (bot: TradingListBot): boolean => {
  const isLongSide = `${bot.settings?.strategy ?? ''}`
    .toUpperCase()
    .includes('LONG');
  return bot.settings?.futures ? Boolean(bot.settings?.coinm) : !isLongSide;
};

/** The Bots tab's Value column for a DCA / combo bot; undefined = unknown. */
export const tradingListBotValueUsd = (
  bot: TradingListBot
): number | undefined => {
  const baseSide = usesBaseSide(bot);
  const current = bot.usage?.current;
  if (IS_CLOUD) {
    const value = firstPositive(
      bot.usage?.currentUsd,
      // A base-asset amount is not USD.
      baseSide ? undefined : current?.quote
    );
    if (value !== undefined) return value;
    return (current?.base ?? 0) !== 0 || (current?.quote ?? 0) !== 0
      ? undefined
      : 0;
  }
  return (
    firstPositive(
      bot.usage?.currentUsd,
      bot.liveStats?.currentCost,
      baseSide ? current?.base : current?.quote
    ) ?? 0
  );
};

export const tradingListBotMetrics = (
  bot: TradingListBot,
  prices: Prices,
  kind: Kind,
  stats?: BotStats | undefined
) => {
  const grid = kind === 'grid';
  const baseSide = usesBaseSide(bot);
  const gridUsed = Number(bot.assets?.used?.quote) || 0;
  const maxUsage = grid
    ? gridUsed
    : (baseSide ? bot.usage?.max?.base : bot.usage?.max?.quote) || 0;
  const currentUsage = grid
    ? gridUsed
    : (baseSide ? bot.usage?.current?.base : bot.usage?.current?.quote) || 0;
  const usageTotal = maxUsage > 0 ? (currentUsage / maxUsage) * 100 : 0;

  // The server's live stats: refreshed for every bot when self-hosted, only
  // for grid bots on the cloud.
  const trusted = !IS_CLOUD || grid;
  const live = trusted ? bot.liveStats : undefined;

  const transformed =
    !grid && (!trusted || prices.length > 0)
      ? (() => {
          try {
            return transformDcaBotToBot(
              bot as unknown as DCABot | ComboBot,
              [],
              prices,
              kind === 'combo',
              [],
              stats
            );
          } catch (error) {
            logger.warn(
              '[Trading] Failed to compute bot metrics via transformDcaBotToBot',
              { botId: bot._id, error }
            );
            return undefined;
          }
        })()
      : undefined;

  // A finite, non-zero client figure wins over the server's.
  const prefer = (client: number | undefined, server: number) =>
    typeof client === 'number' && client !== 0 && !Number.isNaN(client)
      ? client
      : server;
  const finite = (v: number | undefined) =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;

  return {
    usageTotal,
    currentValue: trusted
      ? (firstPositive(
          bot.usage?.currentUsd,
          live?.currentCost,
          currentUsage
        ) ?? 0)
      : (firstPositive(bot.usage?.currentUsd) ?? transformed?.currentValue),
    maxValue: trusted
      ? (firstPositive(bot.usage?.maxUsd, live?.maxCost, maxUsage) ?? 0)
      : (firstPositive(bot.usage?.maxUsd, transformed?.maxValue) ?? 0),
    unPnl: trusted
      ? prefer(transformed?.unPnl, live?.value || 0)
      : transformed?.unPnl,
    unPnlPerc: trusted
      ? prefer(
          transformed?.unPnlPerc,
          live?.relativeValue ? live.relativeValue * 100 : 0
        )
      : transformed?.unPnlPerc,
    unPnlPending: trusted ? undefined : (transformed?.unPnlPending ?? true),
    avgDaily: prefer(
      trusted ? transformed?.avgDaily : finite(transformed?.avgDaily),
      live?.avgDaily || 0
    ),
    avgDailyPerc: prefer(
      trusted ? transformed?.avgDailyPerc : finite(transformed?.avgDailyPerc),
      live?.avgDailyRelative ? live.avgDailyRelative * 100 : 0
    ),
    annualizedReturn: prefer(
      finite(transformed?.annualizedReturn),
      live?.annualizedReturn || 0
    ),
  };
};
