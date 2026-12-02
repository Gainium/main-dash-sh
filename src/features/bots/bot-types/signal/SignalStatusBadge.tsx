import { AlertTriangle } from 'lucide-react';
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import type { SignalBot } from '@/types/signalBot';

import {
  isSignalBotRunning,
  legProblemLabel,
  legProblemReason,
  signalLegProblem,
} from './signalBotStatus';

/**
 * Running / Stopped / Error / Archived badge for a Signal Bot container. A
 * running bot with a side that did not start (or stopped on an error) shows
 * which side is down instead of "Running", with the reason in the tooltip.
 */
export const SignalStatusBadge: React.FC<{
  bot: Pick<SignalBot, 'status' | 'legProblem'>;
}> = ({ bot }) => {
  const problem = signalLegProblem(bot);
  if (problem) {
    return (
      <Tooltip tooltip={legProblemReason(problem)}>
        <Badge
          variant={problem.status === 'error' ? 'error' : 'warning'}
          className="gap-1 whitespace-nowrap"
          data-testid="signal-leg-problem"
        >
          <AlertTriangle className="h-3 w-3" />
          {legProblemLabel(problem)}
        </Badge>
      </Tooltip>
    );
  }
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
