/**
 * Sidebar submenu for Signal Bots (main-app spec 347): the user's Signal Bots,
 * each a link to its drawer (`/signal/view/:id`), with the bot's status dot
 * and pair like the other bot lists. Mounted by the V1 sidebar only while the
 * Signal Bots submenu is open (see `NavigationItem.submenu`).
 */
import React from 'react';
import { Link, useLocation } from 'react-router-dom';

import CoinPair from '@/components/widgets/shared/CoinPair';
import { TruncatedText } from '@/components/ui/TruncatedText';
import { useSignalBots } from '@/hooks/useSignalBots';
import { linkTo } from '@/lib/demoMode';
import { getBotStatusConfig } from '@/utils/botUtils';

import {
  SIGNAL_NAV_LIST_LIMIT,
  signalBotNavName,
  sortSignalBotsForNav,
} from './signalBotsNav';

export function SignalBotsNavList({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const { bots, isLoading } = useSignalBots();
  const { pathname } = useLocation();
  const sorted = React.useMemo(() => sortSignalBotsForNav(bots), [bots]);
  const shown = sorted.slice(0, SIGNAL_NAV_LIST_LIMIT);

  if (isLoading) {
    return (
      <div className="px-4 py-1.5 text-xs text-muted-foreground">Loading…</div>
    );
  }
  if (!sorted.length) {
    return (
      <div className="px-4 py-1.5 text-xs text-muted-foreground">
        No Signal Bots yet
      </div>
    );
  }

  return (
    <div className="mb-1 px-2" data-testid="signal-bots-nav-list">
      {shown.map((bot) => {
        const href = `/signal/view/${bot._id}`;
        const isActive = pathname.startsWith(href);
        const status = getBotStatusConfig(bot.status);
        // First pair only: the row is narrow and the name tells bots apart.
        const firstSymbol = bot.symbol?.find((s) => s.value?.symbol)?.value
          ?.symbol;
        const name = signalBotNavName(bot);
        return (
          <Link
            key={bot._id}
            to={linkTo(href)}
            onClick={() => onNavigate?.()}
            title={`${name} · ${status.label}`}
            className={`flex items-center gap-2 py-1.5 px-2 rounded-md text-sm transition-colors duration-200 ${
              isActive
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
            }`}
          >
            <span
              className="w-1.5 h-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: status.color }}
              aria-label={status.label}
            />
            {firstSymbol && (
              <CoinPair
                symbols={[firstSymbol]}
                maxDisplay={1}
                iconSize="sm"
                showText={false}
                className="shrink-0"
              />
            )}
            <TruncatedText text={name} maxWidth="min(130px, 8rem)" />
          </Link>
        );
      })}
      {sorted.length > shown.length && (
        <Link
          to={linkTo('/signal')}
          onClick={() => onNavigate?.()}
          className="block py-1 px-2 text-xs text-muted-foreground hover:text-primary"
        >
          All Signal Bots ({sorted.length})
        </Link>
      )}
    </div>
  );
}

export default SignalBotsNavList;
