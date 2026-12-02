/** Helpers for the sidebar's Signal Bots submenu (`SignalBotsNavList`). */
import type { SignalListBot } from '@/types/signalBot';

/** Rows shown before the "All Signal Bots" link takes over. */
export const SIGNAL_NAV_LIST_LIMIT = 8;

export const signalBotNavName = (bot: SignalListBot): string => {
  const long = bot.bots?.find((b) => b.settings?.strategy === 'LONG');
  const short = bot.bots?.find((b) => b.settings?.strategy === 'SHORT');
  return (
    long?.settings?.name ||
    short?.settings?.name ||
    bot.bots?.[0]?.settings?.name ||
    'Signal Bot'
  );
};

const STATUS_ORDER: Record<string, number> = {
  open: 0,
  range: 0,
  error: 1,
  monitoring: 2,
  closed: 3,
};

/** Running bots first, then by name. */
export const sortSignalBotsForNav = (
  bots: SignalListBot[]
): SignalListBot[] =>
  [...bots].sort((a, b) => {
    const sa = STATUS_ORDER[String(a.status ?? '').toLowerCase()] ?? 4;
    const sb = STATUS_ORDER[String(b.status ?? '').toLowerCase()] ?? 4;
    if (sa !== sb) return sa - sb;
    return signalBotNavName(a).localeCompare(signalBotNavName(b));
  });
