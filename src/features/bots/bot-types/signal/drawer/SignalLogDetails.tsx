/** The "View Details" body of a Signal Bot log entry. */
import React from 'react';

import { AccountDateTimeCell } from '@/components/ui/data-table/AccountDateTimeCell';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { StrategyChip } from '@/components/ui/chip/StrategyChip';
import { EventDetailsPre } from '@/components/widgets/bots/drawer/EventFeed';
import CoinPair from '@/components/widgets/shared/CoinPair';
import type { DCADeals } from '@/types';
import type { SignalLogEntry } from '@/types/signalBot';

import { formatLag, isLagOverLimit, prettyPayload } from '../signalLogFormat';
import { SIGNAL_TOOLTIPS } from '../signalTooltips';

/** The details dialog body: times, lag, reason, plan, deals, received message. */
export const SignalLogDetails: React.FC<{
  entry: SignalLogEntry;
  deals: DCADeals[];
  maxAgeSec?: number | undefined;
  onOpenDeal?: ((deal: DCADeals) => void) | undefined;
}> = ({ entry, deals, maxAgeSec, onOpenDeal }) => {
  const steps = (entry.plan ?? []).filter((p): p is string => !!p);
  const lag = formatLag(entry.lagMs);
  const payload = prettyPayload(entry.rawPayload);
  return (
    <div className="flex flex-col gap-md text-sm" data-testid="signal-log-details">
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
            <dt className="flex items-center gap-1 text-muted-foreground">
              Lag
              <Tooltip tooltip={SIGNAL_TOOLTIPS.lag}>
                <InfoIcon />
              </Tooltip>
            </dt>
            <dd
              className={
                isLagOverLimit(entry.lagMs, maxAgeSec) ? 'text-loss' : undefined
              }
            >
              {lag}
            </dd>
          </>
        ) : null}
        {entry.signalId ? (
          <>
            <dt className="text-muted-foreground">Signal id</dt>
            <dd className="break-all font-mono text-xs">{entry.signalId}</dd>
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
          <span className="flex items-center gap-1 font-medium">
            Plan
            <Tooltip tooltip={SIGNAL_TOOLTIPS.plan}>
              <InfoIcon />
            </Tooltip>
          </span>
          <ol className="list-decimal space-y-1 pl-md">
            {steps.map((step, i) => (
              <li key={`${i}-${step}`}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}

      {entry.dealIds?.length ? (
        <div className="flex flex-col gap-xs">
          <span className="font-medium">Deals</span>
          <ul className="flex flex-col gap-1">
            {entry.dealIds.map((id) => {
              const deal = deals.find((d) => d._id === id);
              if (!deal || !onOpenDeal) {
                return (
                  <li key={id} className="font-mono text-xs text-muted-foreground">
                    {id}
                  </li>
                );
              }
              return (
                <li key={id}>
                  <Tooltip tooltip={SIGNAL_TOOLTIPS.openDeal}>
                    <button
                      type="button"
                      className="inline-flex items-center gap-xs rounded-md px-1 py-0.5 hover:bg-muted"
                      onClick={() => onOpenDeal(deal)}
                      data-testid="signal-log-deal-link"
                    >
                      <StrategyChip strategy={deal.strategy ?? "LONG"} size="xs" />
                      <CoinPair
                        pair={deal.symbol?.symbol ?? ''}
                        iconSize="sm"
                        layout="horizontal"
                        showText
                      />
                      <span className="text-xs text-muted-foreground">
                        <AccountDateTimeCell value={deal.createTime} />
                      </span>
                    </button>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {payload ? (
        <div className="flex flex-col gap-xs" data-testid="signal-log-payload">
          <span className="flex items-center gap-1 font-medium">
            Received message
            <Tooltip tooltip={SIGNAL_TOOLTIPS.copyPayload}>
              <InfoIcon />
            </Tooltip>
          </span>
          <EventDetailsPre text={payload} />
        </div>
      ) : null}
    </div>
  );
};

