/**
 * "Last signal" of a Signal Bot ("2m ago · Executed", coloured by outcome,
 * reason in the tooltip) and the unread-problems badge (spec 347 §Reviewing
 * signals).
 */
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import type { SignalLastSignal as LastSignal } from '@/types/signalBot';

import { formatEventTime } from '@/components/widgets/bots/drawer/eventFeedFormat';

import { outcomeMeta, outcomeTextClass, toMs } from './signalLogFormat';
import { SIGNAL_TOOLTIPS } from './signalTooltips';

/** Re-renders every 30 s so "2m ago" stays current (same wording as Events). */
const useNow = (intervalMs = 30_000) => {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};

export const SignalLastSignal: React.FC<{
  last?: LastSignal | null;
  showSymbol?: boolean;
}> = ({ last, showSymbol = false }) => {
  useNow();
  if (!last?.at) {
    return (
      <span className="text-muted-foreground" data-testid="signal-last-none">
        No signals yet
      </span>
    );
  }
  const label = outcomeMeta(last.outcome)?.label ?? last.outcome ?? '';
  const tip = [
    SIGNAL_TOOLTIPS.lastSignal,
    last.symbol ? `Pair: ${last.symbol}.` : '',
    last.reason ? `Reason: ${last.reason}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Tooltip tooltip={tip}>
      <span className="whitespace-nowrap" data-testid="signal-last">
        {showSymbol && last.symbol ? `${last.symbol} · ` : ''}
        {formatEventTime(toMs(last.at) ?? 0)}
        {label ? (
          <>
            {' · '}
            <span className={outcomeTextClass(last.outcome)}>{label}</span>
          </>
        ) : null}
      </span>
    </Tooltip>
  );
};

export const SignalUnreadBadge: React.FC<{ count?: number | null }> = ({
  count,
}) =>
  count && count > 0 ? (
    <Tooltip tooltip={SIGNAL_TOOLTIPS.unreadProblems}>
      <Badge variant="error" data-testid="signal-unread-problems">
        {count > 99 ? '99+' : count}
      </Badge>
    </Tooltip>
  ) : null;

export default SignalLastSignal;
