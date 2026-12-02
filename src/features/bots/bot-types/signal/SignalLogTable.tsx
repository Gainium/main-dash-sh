/**
 * Signal log of a Signal Bot (main-app spec 347 §Signal log): every accepted
 * or refused signal with its plan and outcome, newest first, paginated.
 */
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AccountDateTimeCell } from '@/components/ui/data-table/AccountDateTimeCell';
import EmptyState from '@/components/ui/empty-state';
import { InlineError } from '@/components/ui/inline-error';
import { useSignalBotLog } from '@/hooks/useSignalBots';
import type { SignalLogEntry } from '@/types/signalBot';

const PAGE_SIZE = 25;

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

const OUTCOME: Record<string, { label: string; variant: BadgeVariant }> = {
  executed: { label: 'Executed', variant: 'success' },
  partial: { label: 'Partial', variant: 'warning' },
  noop: { label: 'No action', variant: 'secondary' },
  duplicate: { label: 'Duplicate', variant: 'secondary' },
  refused: { label: 'Refused', variant: 'error' },
  failed: { label: 'Failed', variant: 'error' },
};

const ACTION_LABEL: Record<string, string> = {
  strategy: 'Strategy',
  enterLong: 'Enter long',
  exitLong: 'Exit long',
  enterShort: 'Enter short',
  exitShort: 'Exit short',
};

export const SignalOutcomeBadge: React.FC<{
  outcome?: string | null;
  pending?: boolean;
}> = ({ outcome, pending }) => {
  if (pending) return <Badge variant="info">Running</Badge>;
  const o = outcome ? OUTCOME[outcome] : undefined;
  return <Badge variant={o?.variant ?? 'outline'}>{o?.label ?? outcome}</Badge>;
};

const planText = (plan: SignalLogEntry['plan']): string =>
  Array.isArray(plan) ? plan.filter(Boolean).join(' → ') : '';

export const SignalLogTable: React.FC<{ botId: string }> = ({ botId }) => {
  const [page, setPage] = React.useState(0);
  const { entries, total, isLoading, error } = useSignalBotLog(
    botId,
    page,
    PAGE_SIZE
  );
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (error) {
    return <InlineError title="Could not load the signal log" message={error} />;
  }
  if (!isLoading && entries.length === 0 && page === 0) {
    return <EmptyState size="widget" title="No signals received yet" />;
  }

  return (
    <div className="flex flex-col gap-sm" data-testid="signal-log-table">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground border-b border-border">
              <th className="py-xs pr-sm font-medium">Time</th>
              <th className="py-xs pr-sm font-medium">Pair</th>
              <th className="py-xs pr-sm font-medium">Action</th>
              <th className="py-xs pr-sm font-medium">Plan</th>
              <th className="py-xs pr-sm font-medium">Outcome</th>
              <th className="py-xs pr-sm font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry._id} className="border-b border-border/50 align-top">
                <td className="py-xs pr-sm whitespace-nowrap">
                  <AccountDateTimeCell value={entry.receivedAt} />
                </td>
                <td className="py-xs pr-sm font-medium">{entry.symbol}</td>
                <td className="py-xs pr-sm whitespace-nowrap">
                  {entry.action
                    ? (ACTION_LABEL[entry.action] ?? entry.action)
                    : ''}
                </td>
                <td className="py-xs pr-sm">{planText(entry.plan)}</td>
                <td className="py-xs pr-sm">
                  <SignalOutcomeBadge
                    outcome={entry.outcome}
                    pending={!entry.finishedAt && !entry.outcome}
                  />
                </td>
                <td className="py-xs pr-sm text-muted-foreground">
                  {entry.reason ?? ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <div className="flex items-center justify-end gap-xs text-sm">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </Button>
          <span className="tabular-nums text-muted-foreground">
            {page + 1} / {pages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page + 1 >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
};

export default SignalLogTable;
