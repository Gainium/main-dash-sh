import { useBetaFeature } from '@/hooks/useBetaProgram';
import { useUIStore } from '@/stores/uiStore';

/** Spec 408 §12: the beta that gates the new trailing parts. */
export const TRAILING_BETA_KEY = 'trailingExecution';

/**
 * Whether this user may switch the gated trailing parts on in the current
 * trading mode, and whether they are still in beta (for the badge).
 * Self-hosted reads every feature as released.
 */
export function useTrailingBeta(): { allowed: boolean; beta: boolean } {
  const { feature } = useBetaFeature(TRAILING_BETA_KEY);
  const live = useUIStore((s) => s.isLiveTrading);
  return {
    allowed: !!feature?.access && (!live || feature.liveAllowed),
    beta: feature?.status === 'beta',
  };
}
