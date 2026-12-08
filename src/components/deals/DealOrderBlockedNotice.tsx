import React from 'react';
import { AlertCircle } from 'lucide-react';

import { Alert, AlertTitle } from '@/components/ui/alert';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  dealOrderBlockedSummary,
  dealOrderBlockedTitle,
} from '@/lib/utils/dealOrderBlocked';
import type { DealOrderBlock } from '@/types';

/**
 * The open deal the bot's error is about: one of its orders the exchange keeps
 * refusing (for funds, or a grid order that cannot be placed), which the bot
 * keeps retrying. Without it a multi-pair bot showed an error while every deal
 * looked healthy. The full bot message is in the tooltip.
 */
export const DealOrderBlockedNotice: React.FC<{
  orderBlocked?: DealOrderBlock;
  className?: string;
}> = ({ orderBlocked, className }) => {
  if (!orderBlocked?.reason) {
    return null;
  }
  return (
    <Alert
      variant="destructive"
      className={cn('bg-destructive/10 p-2 md:p-2.5', className)}
      data-testid="deal-order-blocked"
    >
      <AlertCircle className="size-4" />
      <AlertTitle className="flex items-center gap-1 text-sm font-medium leading-snug text-foreground">
        {dealOrderBlockedTitle(orderBlocked)}
        {orderBlocked.subType ? ` - ${orderBlocked.subType}` : ''}
        <Tooltip tooltip={dealOrderBlockedSummary(orderBlocked)}>
          <InfoIcon className="size-3" />
        </Tooltip>
      </AlertTitle>
    </Alert>
  );
};

export default DealOrderBlockedNotice;
