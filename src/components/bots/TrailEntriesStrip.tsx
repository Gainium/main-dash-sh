import { TrendingDown, TrendingUp } from 'lucide-react';
import type { BotTrailEntry } from '@/types';
import { formatNumber } from '@/utils/numberFormatter';
import { Badge } from '../ui/badge';

/**
 * Spec 408 §4.1: base orders trailing before their deal starts — the
 * Waiting list of the bot's deals. No deal exists yet and nothing is on the
 * exchange, so without this a waiting bot looks idle.
 */
export const TrailEntriesStrip = ({
  entries,
  long,
}: {
  entries: BotTrailEntry[] | null | undefined;
  long: boolean;
}) => {
  if (!entries?.length) {
    return null;
  }
  return (
    <div className="space-y-xs pb-sm" data-testid="bot-trail-entries">
      {entries.map((e) => (
        <div
          key={e.symbol}
          className="flex flex-wrap items-center gap-xs rounded-lg border border-dashed border-border/70 bg-muted/10 px-sm py-xs text-sm"
          data-testid="bot-trail-entry"
        >
          {long ? (
            <TrendingUp className="h-4 w-4 text-success" />
          ) : (
            <TrendingDown className="h-4 w-4 text-destructive" />
          )}
          <span className="font-medium">Trailing base order</span>
          <span className="text-muted-foreground">{e.symbol}</span>
          {e.trigger ? (
            <span className="text-muted-foreground">
              · {long ? 'buy' : 'sell'} when price {long ? '≥' : '≤'}{' '}
              <span className="font-mono text-foreground">
                {formatNumber(e.trigger, true)}
              </span>
            </span>
          ) : null}
          {e.expiresAt ? (
            <span className="text-muted-foreground">
              · until{' '}
              {new Date(e.expiresAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          ) : null}
          <Badge variant="outline" className="text-xs">
            Not on exchange
          </Badge>
        </div>
      ))}
    </div>
  );
};
