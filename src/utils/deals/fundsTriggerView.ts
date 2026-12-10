import type { FundsTrigger } from '@/types';

/**
 * A deal's add / reduce funds trigger in one shape. GraphQL returns it
 * flattened (qty, executionMode, trailing…); a live deal update carries the
 * stored document (settings.qty, settings.execution.mode, trail.*). Both
 * reach the same views, so every reader goes through this.
 */
export const fundsTriggerView = (t: FundsTrigger): FundsTrigger => {
  const trail = t.trail ?? null;
  return {
    ...t,
    qty: t.qty ?? t.settings?.qty ?? null,
    asset: t.asset ?? t.settings?.asset ?? null,
    type: t.type ?? t.settings?.type ?? null,
    executionMode: t.executionMode ?? t.settings?.execution?.mode ?? 'market',
    trailing: t.trailing ?? !!trail,
    trailPerc: t.trailPerc ?? trail?.perc ?? null,
    trailTrigger: t.trailTrigger ?? trail?.trigger ?? null,
    trailStartedAt: t.trailStartedAt ?? trail?.startedAt ?? null,
    trailExpireMin: t.trailExpireMin ?? trail?.expireMin ?? null,
  };
};
