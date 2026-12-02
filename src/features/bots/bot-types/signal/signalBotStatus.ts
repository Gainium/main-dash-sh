import type { SignalBot } from '@/types/signalBot';

/** A Signal Bot container is running while open (error keeps it running). */
export const isSignalBotRunning = (bot: Pick<SignalBot, 'status'>): boolean =>
  bot.status === 'open' || bot.status === 'range' || bot.status === 'error';

/**
 * Open deals and profit of a Signal Bot: the sum of its two legs. The
 * container document itself keeps no deal counts or profit.
 */
export const signalBotOpenDeals = (
  bot: Pick<SignalBot, 'bots' | 'dealsInBot'>
): number =>
  bot.bots?.length
    ? bot.bots.reduce((n, l) => n + (l.dealsInBot?.active ?? 0), 0)
    : (bot.dealsInBot?.active ?? 0);

export const signalBotProfitUsd = (
  bot: Pick<SignalBot, 'bots' | 'profit'>
): number | undefined => {
  if (!bot.bots?.length) return bot.profit?.totalUsd;
  const vals = bot.bots
    .map((l) => l.profit?.totalUsd)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
};
