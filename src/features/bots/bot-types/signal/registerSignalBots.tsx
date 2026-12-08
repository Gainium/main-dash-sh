/**
 * Signal Bot nav registration (main-app spec 347). Call once at boot from
 * `main.tsx` (sh and cloud). On cloud the entries show for users with access
 * and, while the beta is self-serve, for everyone (the page offers Join), with
 * a Beta chip until the feature is released (main-app spec 395).
 *
 * Registered at boot rather than listed in the nav configs because the access
 * hook reaches the auth/ui stores, and `uiStore` itself imports the V2 nav
 * config — a static import there would be a module cycle.
 */
import { Plus } from 'lucide-react';

import { registerNavigationItem } from '@/components/layout/navigationConfig';
import { registerNavigationGroup } from '@/components/layout/NavigationSidebarV2/navigationConfig';
import {
  useSignalBotsNavBadge,
  useSignalBotsNavVisible,
} from '@/hooks/useSignalBots';
import { getBotTypeIcon } from '@/utils/botUtils';

import { SignalBotsNavList } from './SignalBotsNavList';

let registered = false;

export function registerSignalBots(): void {
  if (registered) return;
  registered = true;
  const SignalIcon = getBotTypeIcon('signal');

  // V1 sidebar: with the bot types, ahead of the hedge bots.
  registerNavigationItem({
    before: 'hedge-dca-bots',
    build: (readOnly) => ({
      id: 'signal-bots',
      icon: <SignalIcon className="w-3 h-3" />,
      label: 'Signal Bots',
      href: '/signal',
      useIsVisible: useSignalBotsNavVisible,
      useBadge: useSignalBotsNavBadge,
      // The › submenu lists the user's Signal Bots (no Backtests: signal
      // bots have none).
      submenu: SignalBotsNavList,
      ...(!readOnly
        ? {
            action: {
              icon: <Plus className="w-3 h-3" />,
              href: '/signal/new',
              title: 'Create New Signal Bot',
            },
          }
        : {}),
    }),
  });

  // V2 sidebar: ahead of the hedge bots (they live in "More" by default).
  registerNavigationGroup(
    {
      id: 'signalBots',
      label: 'Signal Bots',
      href: '/signal',
      icon: <SignalIcon />,
      useIsVisible: useSignalBotsNavVisible,
      useBadge: useSignalBotsNavBadge,
    },
    { before: 'hedgeDcaBots' }
  );
}
