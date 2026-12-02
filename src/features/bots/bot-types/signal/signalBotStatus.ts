import type { SignalBot } from '@/types/signalBot';

/** A Signal Bot container is running while open (error keeps it running). */
export const isSignalBotRunning = (bot: Pick<SignalBot, 'status'>): boolean =>
  bot.status === 'open' || bot.status === 'range' || bot.status === 'error';
