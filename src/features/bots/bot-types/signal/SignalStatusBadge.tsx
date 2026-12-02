import React from 'react';

import { Badge } from '@/components/ui/badge';
import type { SignalBot } from '@/types/signalBot';

import { isSignalBotRunning } from './signalBotStatus';

/** Running / Stopped / Error / Archived badge for a Signal Bot container. */
export const SignalStatusBadge: React.FC<{
  bot: Pick<SignalBot, 'status'>;
}> = ({ bot }) => {
  if (bot.status === 'error') return <Badge variant="error">Error</Badge>;
  if (bot.status === 'archive') {
    return <Badge variant="outline">Archived</Badge>;
  }
  return isSignalBotRunning(bot) ? (
    <Badge variant="success">Running</Badge>
  ) : (
    <Badge variant="secondary">Stopped</Badge>
  );
};

export default SignalStatusBadge;
