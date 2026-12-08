/**
 * Route guard for the Signal Bot pages (main-app spec 347 / 395).
 *
 * - May use Signal Bots (`!IS_CLOUD || signalBotsAccess`) → the page.
 * - No access while the beta is self-serve → the Join page.
 * - No access otherwise → the bot list.
 * - `live` set, in live, and a paper-only tester → the paper-only state with
 *   a button that switches to paper (the form then opens in paper).
 *
 * While the access queries are in flight nothing is rendered.
 */
import React from 'react';
import { Navigate } from 'react-router-dom';

import { BetaJoin, BetaPaperOnly } from '@/components/beta/BetaGate';
import MainLayout from '@/components/layout/MainLayout';
import { useBetaFeature } from '@/hooks/useBetaProgram';
import { useSignalBotsAccess } from '@/hooks/useSignalBots';
import { useUIStore } from '@/stores/uiStore';

export const SIGNAL_BETA_KEY = 'signal';

export const SignalAccessGuard: React.FC<{
  children: React.ReactNode;
  /** Create / edit pages: refuse live for a paper-only tester. */
  live?: 'create' | 'edit';
}> = ({ children, live }) => {
  const { allowed, isLoading } = useSignalBotsAccess();
  const { feature, isLoading: betaLoading } = useBetaFeature(SIGNAL_BETA_KEY);
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);
  if (isLoading || betaLoading) return null;
  if (!allowed) {
    if (feature?.status === 'beta' && feature.selfServe) {
      return (
        <MainLayout pageTitle="Signal Bots" activePage="/signal">
          <BetaJoin feature={feature} refreshKeys={['signalBotsAccess']} />
        </MainLayout>
      );
    }
    return <Navigate to="/bot" replace />;
  }
  if (live && isLiveTrading && feature && !feature.liveAllowed) {
    return (
      <MainLayout pageTitle="Signal Bots" activePage="/signal">
        <BetaPaperOnly
          feature={feature}
          actionLabel={live === 'create' ? 'Create in paper' : 'Switch to paper'}
        />
      </MainLayout>
    );
  }
  return <>{children}</>;
};

export default SignalAccessGuard;
