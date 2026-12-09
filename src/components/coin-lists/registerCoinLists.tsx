/**
 * Coin Lists nav registration (main-app spec 404 / 395). Call once at boot
 * from `main.tsx` (sh and cloud). While Coin Lists is in beta the entries show
 * for users with access and, while the beta is self-serve, for everyone (the
 * page offers Join), with a Beta chip. On self-hosted it is always shown.
 *
 * Registered at boot rather than listed in the nav configs because the access
 * hook reaches the auth/ui stores, and `uiStore` imports the V2 nav config.
 */
import { ListFilter } from 'lucide-react';

import { registerNavigationItem } from '@/components/layout/navigationConfig';
import { registerNavigationGroup } from '@/components/layout/NavigationSidebarV2/navigationConfig';
import {
  betaBadge,
  useBetaFeature,
  useBetaNavVisible,
} from '@/hooks/useBetaProgram';

export const COIN_LISTS_BETA_KEY = 'coinLists';

const useCoinListsNavVisible = () => useBetaNavVisible(COIN_LISTS_BETA_KEY);
const useCoinListsNavBadge = () =>
  betaBadge(useBetaFeature(COIN_LISTS_BETA_KEY).feature);

let registered = false;

export function registerCoinLists(): void {
  if (registered) return;
  registered = true;

  registerNavigationItem({
    before: 'global-variables',
    build: () => ({
      id: 'coin-lists',
      icon: <ListFilter className="w-4 h-4" />,
      label: 'Coin Lists',
      href: '/coin-lists',
      useIsVisible: useCoinListsNavVisible,
      useBadge: useCoinListsNavBadge,
    }),
  });

  registerNavigationGroup(
    {
      id: 'coinLists',
      label: 'Coin Lists',
      href: '/coin-lists',
      icon: <ListFilter />,
      useIsVisible: useCoinListsNavVisible,
      useBadge: useCoinListsNavBadge,
    },
    { before: 'help' }
  );
}
