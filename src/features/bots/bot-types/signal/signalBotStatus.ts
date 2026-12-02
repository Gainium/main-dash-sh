import type { SignalBot, SignalLegProblem } from '@/types/signalBot';

/** A Signal Bot container is running while open (error keeps it running). */
export const isSignalBotRunning = (bot: Pick<SignalBot, 'status'>): boolean =>
  bot.status === 'open' || bot.status === 'range' || bot.status === 'error';

/**
 * The side that is not running while the bot shows running, or null. Only a
 * running bot has one: a stopped bot's sides are stopped on purpose.
 */
export const signalLegProblem = (
  bot: Pick<SignalBot, 'status' | 'legProblem'>
): SignalLegProblem | null =>
  isSignalBotRunning(bot) && bot.legProblem?.side ? bot.legProblem : null;

/** Badge text: which side is down. */
export const legProblemLabel = (problem: SignalLegProblem): string =>
  problem.side === 'both'
    ? 'Both sides down'
    : problem.side === 'short'
      ? 'Short side down'
      : 'Long side down';

export const legProblemReason = (problem: SignalLegProblem): string =>
  problem.reason ||
  (problem.side === 'both'
    ? 'Neither side of this Signal Bot is running.'
    : `The ${problem.side ?? 'long'} side of this Signal Bot is not running.`);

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

/** The pairs (exchange symbols) of a Signal Bot, from its container. */
export const signalBotPairSymbols = (bot: {
  symbol?: { value?: { symbol?: string } }[] | null;
}): string[] =>
  (bot.symbol ?? [])
    .map((s) => s.value?.symbol)
    .filter((s): s is string => !!s);

/** The exchange a Signal Bot trades on (both sides share it). */
export const signalBotExchange = (bot: {
  bots?: { exchange?: string | null }[] | null;
}): string | undefined => {
  const exchange = bot.bots?.find((leg) => leg.exchange)?.exchange;
  return exchange ? String(exchange) : undefined;
};
