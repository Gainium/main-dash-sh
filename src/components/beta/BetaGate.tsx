/**
 * Self-serve feature betas (main-app spec 395) — the states a beta feature's
 * pages show instead of the feature: Join (no access yet) and paper-only
 * (a self-serve tester in live).
 */
import { FlaskConical } from 'lucide-react';
import React from 'react';

import EmptyState from '@/components/ui/empty-state';
import { useJoinBeta, type BetaFeatureState } from '@/hooks/useBetaProgram';
import { usePaperContext } from '@/hooks/usePaperContext';
import { toast } from '@/lib/toast';

export const BetaJoin: React.FC<{
  feature: BetaFeatureState;
  /** Feature access queries to refresh after joining. */
  refreshKeys?: string[];
}> = ({ feature, refreshKeys = [] }) => {
  const join = useJoinBeta(refreshKeys);
  const { isLiveTrading, setLiveTrading } = usePaperContext();
  return (
    <EmptyState
      size="page"
      icon={<FlaskConical className="h-10 w-10" />}
      title={`${feature.label} beta`}
      description="Paper trading only during the beta"
      action={{
        label: join.isPending ? 'Joining…' : 'Join beta',
        onClick: () =>
          join.mutate(feature.key, {
            onSuccess: () => {
              if (isLiveTrading) setLiveTrading(false);
              toast.success(`You joined the ${feature.label} beta`);
            },
            onError: (e) => toast.error((e as Error).message),
          }),
      }}
    />
  );
};

export const BetaPaperOnly: React.FC<{
  feature: BetaFeatureState;
  actionLabel?: string;
}> = ({ feature, actionLabel = 'Switch to paper' }) => {
  const { setLiveTrading } = usePaperContext();
  return (
    <EmptyState
      size="page"
      icon={<FlaskConical className="h-10 w-10" />}
      title={`${feature.label} are paper-only during the beta`}
      action={{ label: actionLabel, onClick: () => setLiveTrading(false) }}
    />
  );
};
