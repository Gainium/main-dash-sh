import React from 'react';
import { usePendingWaiting } from '@/hooks/usePendingWaiting';
import { cn } from '@/lib/utils';
import { Skeleton } from './skeleton';
import { Tooltip } from './tooltip';

/**
 * Stands in for a price or P&L figure there is no value for: a skeleton while
 * the live price feed is still on its way, then a dash (a pair the feed does
 * not carry). Never render 0 for such a figure, 0 is a real result.
 *
 * `waiting` forces the skeleton, for a figure known to have been computed
 * before any price arrived.
 */
export const NoLiveValue: React.FC<{
  waiting?: boolean | undefined;
  className?: string | undefined;
}> = ({ waiting = false, className }) => {
  const feedWaiting = usePendingWaiting(true);
  if (waiting || feedWaiting) {
    return (
      <Skeleton
        data-no-live-value=""
        // The default skeleton is bg-muted, invisible on the bg-muted cards.
        className={cn('inline-block h-4 w-16 bg-foreground/10', className)}
      />
    );
  }
  return (
    <Tooltip tooltip="No live price, so this cannot be calculated.">
      <span data-no-live-value="" className="text-muted-foreground">
        -
      </span>
    </Tooltip>
  );
};
