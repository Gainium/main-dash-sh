import { AlertTriangle } from 'lucide-react';
import React from 'react';

import { Chip } from '@/components/ui/chip';
import { Tooltip } from '@/components/ui/tooltip';
import type { SignalBot } from '@/types/signalBot';

import {
  legProblemLabel,
  legProblemReason,
  signalLegProblem,
} from './signalBotStatus';

/**
 * Shown next to the standard status chip of a running Signal Bot when one of
 * its sides did not start (or stopped on an error): which side is down, the
 * reason in the tooltip. Nothing when both sides run or the bot is stopped.
 */
export const SignalLegProblemChip: React.FC<{
  bot: Pick<SignalBot, 'status' | 'legProblem'>;
  size?: 'xs' | 'sm';
}> = ({ bot, size = 'xs' }) => {
  const problem = signalLegProblem(bot);
  if (!problem) return null;
  return (
    <Tooltip tooltip={legProblemReason(problem)}>
      <Chip
        variant={problem.status === 'error' ? 'error' : 'warning'}
        chipStyle="soft"
        size={size}
        className="whitespace-nowrap"
        data-testid="signal-leg-problem"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" />
        {legProblemLabel(problem)}
      </Chip>
    </Tooltip>
  );
};

export default SignalLegProblemChip;
