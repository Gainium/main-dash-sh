/**
 * Signal log of a Signal Bot (main-app spec 347 §Signal log, §Reviewing
 * signals): every signal that reached the bot — accepted, refused, duplicate
 * or test — newest first, paginated, with outcome / pair / problems-only
 * filters and the lag between the signal's timestamp and its arrival. A row
 * opens a drawer with the received message, the plan and the deals it
 * touched.
 */
import { Check, Copy } from 'lucide-react';
import React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AccountDateTimeCell } from '@/components/ui/data-table/AccountDateTimeCell';
import {
  DetailDrawer,
  DetailDrawerBody,
  DetailDrawerContent,
  DetailDrawerHeader,
  DetailDrawerTitle,
} from '@/components/ui/detail-drawer';
import EmptyState from '@/components/ui/empty-state';
import { InlineError } from '@/components/ui/inline-error';
import { MultiSelect } from '@/components/ui/multi-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { useSignalBotLog } from '@/hooks/useSignalBots';
import { copyToClipboard } from '@/lib/webhookUtils';
import type { DCADeals } from '@/types';
import type {
  SignalBot,
  SignalLogEntry,
  SignalLogFilter,
} from '@/types/signalBot';

import { SignalDealDrawer } from './SignalDealDrawer';
import { SignalDirectionBadge } from './SignalDealsTable';
import { signalBotPairs } from './form/signalFormModel';
import {
  SIGNAL_ACTION_LABELS,
  SIGNAL_OUTCOMES,
  formatLag,
  isLagOverLimit,
  outcomeMeta,
  prettyPayload,
} from './signalLogFormat';
import { SIGNAL_TOOLTIPS } from './signalTooltips';
import { useSignalBotDeals } from './useSignalBotDeals';

const PAGE_SIZE = 25;
const ALL_PAIRS = '__all__';

export const SignalOutcomeBadge: React.FC<{
  outcome?: string | null;
  pending?: boolean;
}> = ({ outcome, pending }) => {
  if (pending) return <Badge variant="info">Running</Badge>;
  const o = outcomeMeta(outcome);
  return <Badge variant={o?.variant ?? 'outline'}>{o?.label ?? outcome}</Badge>;
};

const planSteps = (plan: SignalLogEntry['plan']): string[] =>
  Array.isArray(plan) ? plan.filter((p): p is string => !!p) : [];

const isTestEntry = (entry: SignalLogEntry) =>
  !!entry.test || entry.outcome === 'test';

const HeaderWithTip: React.FC<{ label: string; tooltip: string }> = ({
  label,
  tooltip,
}) => (
  <span className="inline-flex items-center gap-1">
    {label}
    <Tooltip tooltip={tooltip}>
      <InfoIcon />
    </Tooltip>
  </span>
);

const LagCell: React.FC<{ lagMs?: number | null; maxAgeSec?: number }> = ({
  lagMs,
  maxAgeSec,
}) => {
  const text = formatLag(lagMs);
  if (!text) return null;
  const over = isLagOverLimit(lagMs, maxAgeSec);
  return (
    <span
      className={`tabular-nums ${over ? 'text-loss font-medium' : ''}`}
      data-testid={over ? 'signal-lag-over' : undefined}
    >
      {text}
    </span>
  );
};

const SignalLogDrawer: React.FC<{
  entry: SignalLogEntry;
  deals: DCADeals[];
  maxAgeSec?: number;
  onClose: () => void;
  onOpenDeal: (deal: DCADeals) => void;
}> = ({ entry, deals, maxAgeSec, onClose, onOpenDeal }) => {
  const [copied, setCopied] = React.useState(false);
  const payload = prettyPayload(entry.rawPayload);
  const steps = planSteps(entry.plan);
  const dealIds = entry.dealIds ?? [];
  const lag = formatLag(entry.lagMs);

  const copy = async () => {
    if (!(await copyToClipboard(entry.rawPayload ?? ''))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <DetailDrawer open={true} onOpenChange={(o) => !o && onClose()}>
      <DetailDrawerContent width="md" onClose={onClose}>
        <DetailDrawerHeader>
          <DetailDrawerTitle className="flex flex-wrap items-center gap-xs">
            {entry.symbol}
            {entry.action ? (
              <span className="text-base font-normal text-muted-foreground">
                {SIGNAL_ACTION_LABELS[entry.action] ?? entry.action}
              </span>
            ) : null}
            <SignalOutcomeBadge
              outcome={entry.outcome}
              pending={!entry.finishedAt && !entry.outcome}
            />
            {isTestEntry(entry) && entry.outcome !== 'test' ? (
              <Badge variant="info">Test</Badge>
            ) : null}
          </DetailDrawerTitle>
        </DetailDrawerHeader>
        <DetailDrawerBody>
          <div className="flex flex-col gap-md text-sm" data-testid="signal-log-drawer">
            <dl className="grid grid-cols-[max-content_1fr] gap-x-md gap-y-xs">
              <dt className="text-muted-foreground">Received</dt>
              <dd>
                <AccountDateTimeCell value={entry.receivedAt} />
              </dd>
              {entry.signalAt ? (
                <>
                  <dt className="text-muted-foreground">Signal time</dt>
                  <dd>
                    <AccountDateTimeCell value={entry.signalAt} />
                  </dd>
                </>
              ) : null}
              {lag ? (
                <>
                  <dt className="text-muted-foreground">
                    <HeaderWithTip label="Lag" tooltip={SIGNAL_TOOLTIPS.lag} />
                  </dt>
                  <dd>
                    <LagCell lagMs={entry.lagMs} {...(maxAgeSec !== undefined ? { maxAgeSec } : {})} />
                  </dd>
                </>
              ) : null}
              {entry.signalId ? (
                <>
                  <dt className="text-muted-foreground">Signal id</dt>
                  <dd className="font-mono text-xs break-all">
                    {entry.signalId}
                  </dd>
                </>
              ) : null}
              {entry.reason ? (
                <>
                  <dt className="text-muted-foreground">Reason</dt>
                  <dd>{entry.reason}</dd>
                </>
              ) : null}
            </dl>

            {steps.length ? (
              <div className="flex flex-col gap-xs">
                <HeaderWithTip label="Plan" tooltip={SIGNAL_TOOLTIPS.plan} />
                <ol className="list-decimal pl-md space-y-1">
                  {steps.map((step, i) => (
                    <li key={`${i}-${step}`}>{step}</li>
                  ))}
                </ol>
              </div>
            ) : null}

            {dealIds.length ? (
              <div className="flex flex-col gap-xs">
                <span className="font-medium">Deals</span>
                <ul className="flex flex-col gap-1">
                  {dealIds.map((id) => {
                    const deal = deals.find((d) => d._id === id);
                    return (
                      <li key={id}>
                        {deal ? (
                          <Tooltip tooltip={SIGNAL_TOOLTIPS.openDeal}>
                            <button
                              type="button"
                              className="inline-flex items-center gap-xs text-primary hover:underline"
                              onClick={() => onOpenDeal(deal)}
                              data-testid="signal-log-deal-link"
                            >
                              <SignalDirectionBadge strategy={deal.strategy} />
                              {deal.symbol?.symbol}
                              <span className="text-muted-foreground">
                                <AccountDateTimeCell value={deal.createTime} />
                              </span>
                            </button>
                          </Tooltip>
                        ) : (
                          <span className="font-mono text-xs text-muted-foreground">
                            {id}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {payload ? (
              <div className="flex flex-col gap-xs">
                <div className="flex items-center justify-between gap-xs">
                  <span className="font-medium">Received message</span>
                  <Tooltip tooltip={copied ? 'Copied!' : SIGNAL_TOOLTIPS.copyPayload}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      aria-label="Copy received message"
                      onClick={() => void copy()}
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </Tooltip>
                </div>
                <pre
                  className="overflow-x-auto rounded-lg border border-dashed border-border/60 bg-muted/40 p-sm text-xs font-mono whitespace-pre"
                  data-testid="signal-log-payload"
                >
                  {payload}
                </pre>
              </div>
            ) : null}
          </div>
        </DetailDrawerBody>
      </DetailDrawerContent>
    </DetailDrawer>
  );
};

const SignalLogFilters: React.FC<{
  pairs: string[];
  filter: SignalLogFilter;
  onChange: (next: SignalLogFilter) => void;
}> = ({ pairs, filter, onChange }) => (
  <div className="flex flex-wrap items-center gap-sm" data-testid="signal-log-filters">
    <Tooltip tooltip={SIGNAL_TOOLTIPS.outcomeFilter}>
      <MultiSelect
        options={SIGNAL_OUTCOMES.map((o) => ({ value: o.value, label: o.label }))}
        selected={filter.outcome ?? []}
        onChange={(outcome) => onChange({ ...filter, outcome })}
        placeholder="All outcomes"
        className="w-52"
        maxDisplay={2}
      />
    </Tooltip>
    {pairs.length > 1 ? (
      <Tooltip tooltip={SIGNAL_TOOLTIPS.pairFilter}>
        <Select
          value={filter.symbol || ALL_PAIRS}
          onValueChange={(v) => {
            const { symbol: _omit, ...rest } = filter;
            void _omit;
            onChange(v === ALL_PAIRS ? rest : { ...rest, symbol: v });
          }}
        >
          <SelectTrigger className="w-40" data-testid="signal-log-pair">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_PAIRS}>All pairs</SelectItem>
            {pairs.map((p) => (
              <SelectItem key={p} value={p}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Tooltip>
    ) : null}
    <label className="flex items-center gap-xs text-sm">
      <Switch
        checked={!!filter.problemsOnly}
        onCheckedChange={(problemsOnly) => onChange({ ...filter, problemsOnly })}
        aria-label="Problems only"
        data-testid="signal-log-problems-only"
      />
      Problems only
      <Tooltip tooltip={SIGNAL_TOOLTIPS.problemsOnly}>
        <InfoIcon />
      </Tooltip>
    </label>
  </div>
);

export const SignalLogTable: React.FC<{
  bot: SignalBot;
  /** Bump to refetch (e.g. after a test signal). */
  refreshKey?: number;
}> = ({ bot, refreshKey }) => {
  const [page, setPage] = React.useState(0);
  const [filter, setFilter] = React.useState<SignalLogFilter>({});
  const [openEntry, setOpenEntry] = React.useState<SignalLogEntry | null>(null);
  const [openDeal, setOpenDeal] = React.useState<DCADeals | null>(null);
  const { entries, total, isLoading, error, refetch } = useSignalBotLog(
    bot._id,
    page,
    PAGE_SIZE,
    filter
  );
  const { deals } = useSignalBotDeals(bot);
  const pairs = signalBotPairs(bot);
  const maxAgeSec = bot.signalSettings?.maxSignalAgeSec ?? undefined;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered =
    !!filter.outcome?.length || !!filter.symbol || !!filter.problemsOnly;

  React.useEffect(() => {
    if (refreshKey) void refetch();
  }, [refreshKey, refetch]);

  const changeFilter = (next: SignalLogFilter) => {
    setPage(0);
    setFilter(next);
  };

  let body: React.ReactNode;
  if (error) {
    body = <InlineError title="Could not load the signal log" message={error} />;
  } else if (!isLoading && entries.length === 0 && page === 0) {
    body = (
      <EmptyState
        size="widget"
        title={filtered ? 'No signals match the filters' : 'No signals received yet'}
      />
    );
  } else {
    body = (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground border-b border-border">
              <th className="py-xs pr-sm font-medium">Time</th>
              <th className="py-xs pr-sm font-medium">Pair</th>
              <th className="py-xs pr-sm font-medium">Action</th>
              <th className="py-xs pr-sm font-medium">Plan</th>
              <th className="py-xs pr-sm font-medium">
                <HeaderWithTip label="Outcome" tooltip={SIGNAL_TOOLTIPS.outcome} />
              </th>
              <th className="py-xs pr-sm font-medium text-right">
                <HeaderWithTip label="Lag" tooltip={SIGNAL_TOOLTIPS.lag} />
              </th>
              <th className="py-xs pr-sm font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr
                key={entry._id}
                className="border-b border-border/50 align-top cursor-pointer hover:bg-muted/30"
                onClick={() => setOpenEntry(entry)}
                title={SIGNAL_TOOLTIPS.logRow}
                data-testid="signal-log-row"
              >
                <td className="py-xs pr-sm whitespace-nowrap">
                  <AccountDateTimeCell value={entry.receivedAt} />
                </td>
                <td className="py-xs pr-sm font-medium">{entry.symbol}</td>
                <td className="py-xs pr-sm whitespace-nowrap">
                  {entry.action
                    ? (SIGNAL_ACTION_LABELS[entry.action] ?? entry.action)
                    : ''}
                </td>
                <td className="py-xs pr-sm">{planSteps(entry.plan).join(' → ')}</td>
                <td className="py-xs pr-sm">
                  <span className="inline-flex flex-wrap gap-1">
                    <SignalOutcomeBadge
                      outcome={entry.outcome}
                      pending={!entry.finishedAt && !entry.outcome}
                    />
                    {isTestEntry(entry) && entry.outcome !== 'test' ? (
                      <Badge variant="info">Test</Badge>
                    ) : null}
                  </span>
                </td>
                <td className="py-xs pr-sm text-right whitespace-nowrap">
                  <LagCell
                    lagMs={entry.lagMs}
                    {...(maxAgeSec !== undefined ? { maxAgeSec } : {})}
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
    );
  }

  return (
    <div className="flex flex-col gap-sm" data-testid="signal-log-table">
      <SignalLogFilters pairs={pairs} filter={filter} onChange={changeFilter} />
      {body}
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
      {openEntry ? (
        <SignalLogDrawer
          entry={openEntry}
          deals={deals}
          {...(maxAgeSec !== undefined ? { maxAgeSec } : {})}
          onClose={() => setOpenEntry(null)}
          onOpenDeal={(deal) => {
            setOpenEntry(null);
            setOpenDeal(deal);
          }}
        />
      ) : null}
      {openDeal ? (
        <SignalDealDrawer deal={openDeal} onClose={() => setOpenDeal(null)} />
      ) : null}
    </div>
  );
};

export default SignalLogTable;
