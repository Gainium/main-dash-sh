/**
 * A Signal Bot log entry as a row of the events-style feed (`EventFeed`):
 * outcome icon and colour, action as the title, the reason as the
 * description, the lag as a note, and "View Details" with the times, plan,
 * deal links and the received message.
 */
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle,
  Copy as CopyIcon,
  FlaskConical,
  Info,
  Loader2,
  MinusCircle,
} from 'lucide-react';
import React from 'react';

import type { EventFeedRow } from '@/components/widgets/bots/drawer/EventFeed';
import type { EventVariant } from '@/lib/botEventTaxonomy';
import type { DCADeals } from '@/types';
import type { SignalLogEntry } from '@/types/signalBot';

import {
  SIGNAL_ACTION_LABELS,
  formatLag,
  isLagOverLimit,
  outcomeMeta,
} from '../signalLogFormat';
import { SignalLogDetails } from './SignalLogDetails';

const OUTCOME_ICON: Record<string, React.ComponentType<{ className?: string }>> =
  {
    executed: CheckCircle,
    partial: AlertTriangle,
    noop: MinusCircle,
    duplicate: CopyIcon,
    refused: Ban,
    failed: AlertCircle,
    test: FlaskConical,
  };

const OUTCOME_VARIANT: Record<string, EventVariant> = {
  executed: 'success',
  partial: 'warning',
  noop: 'default',
  duplicate: 'default',
  refused: 'error',
  failed: 'error',
  test: 'info',
};

const isTestEntry = (entry: SignalLogEntry) =>
  !!entry.test || entry.outcome === 'test';

/** One log entry as an events-feed row. */
export function signalLogRow(
  entry: SignalLogEntry,
  ctx: {
    deals: DCADeals[];
    maxAgeSec?: number | undefined;
    onOpenDeal?: ((deal: DCADeals) => void) | undefined;
  }
): EventFeedRow {
  const running = !entry.finishedAt && !entry.outcome;
  const outcome = running ? '' : String(entry.outcome ?? '');
  const test = isTestEntry(entry);
  const lag = formatLag(entry.lagMs);
  const over = isLagOverLimit(entry.lagMs, ctx.maxAgeSec);
  const outcomeLabel = running
    ? 'Running'
    : (outcomeMeta(outcome)?.label ?? outcome);
  const action = entry.action
    ? (SIGNAL_ACTION_LABELS[entry.action] ?? entry.action)
    : 'Signal';
  return {
    id: entry._id,
    created: entry.receivedAt ?? 0,
    icon: running ? Loader2 : (OUTCOME_ICON[outcome] ?? Info),
    variant: running ? 'info' : (OUTCOME_VARIANT[outcome] ?? 'default'),
    title: action,
    label:
      test && outcome !== 'test' ? `${outcomeLabel} · Test` : outcomeLabel,
    symbol: entry.symbol,
    ids: (entry.dealIds ?? []).map((id) => ({ id, label: 'Deal ID' })),
    description: entry.reason,
    note: lag ? (
      <div
        className={over ? 'text-xs font-medium text-loss' : 'text-xs text-muted-foreground'}
        data-testid={over ? 'signal-lag-over' : undefined}
      >
        Lag {lag}
      </div>
    ) : undefined,
    details: {
      title: `${action}${entry.symbol ? ` · ${entry.symbol}` : ''}`,
      content: (
        <SignalLogDetails
          entry={entry}
          deals={ctx.deals}
          maxAgeSec={ctx.maxAgeSec}
          onOpenDeal={ctx.onOpenDeal}
        />
      ),
    },
    muted: test,
    testId: 'signal-log-row',
  };
}

