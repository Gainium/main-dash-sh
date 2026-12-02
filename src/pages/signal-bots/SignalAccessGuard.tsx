/**
 * Route guard for the Signal Bot pages: renders the page only when the user
 * may use Signal Bots (`!IS_CLOUD || signalBotsAccess`), else sends them to
 * the bot list. While the access query is in flight nothing is rendered.
 */
import React from 'react';
import { Navigate } from 'react-router-dom';

import { useSignalBotsAccess } from '@/hooks/useSignalBots';

export const SignalAccessGuard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { allowed, isLoading } = useSignalBotsAccess();
  if (isLoading) return null;
  if (!allowed) return <Navigate to="/bot" replace />;
  return <>{children}</>;
};

export default SignalAccessGuard;
