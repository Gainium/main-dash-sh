import type React from 'react';

/** A hook a nav entry can carry to compute its badge at runtime (e.g. a beta tag). */
export type NavBadgeHook<B> = () => B | undefined;

const useNoBadge = () => undefined;

/**
 * Renders `render(badge)` for the entry's static `badge`, or the one its
 * `useBadge` hook returns. One component per entry, so the hook never changes
 * the hook order of the sidebar that lists the entries.
 */
export function NavBadgeGate<B>({
  badge,
  useBadge,
  render,
}: {
  badge?: B | undefined;
  useBadge?: NavBadgeHook<B> | undefined;
  render: (badge: B) => React.ReactNode;
}): React.ReactElement | null {
  const dynamic = (useBadge ?? useNoBadge)() as B | undefined;
  const b = dynamic ?? badge;
  return b ? <>{render(b)}</> : null;
}
