import type { DealOrderBlock } from '@/types';

/** Only an open deal can have an order the bot is still trying to place. */
export const activeDealOrderBlock = (deal: {
  status?: string;
  orderBlocked?: DealOrderBlock;
}): DealOrderBlock | undefined =>
  deal.status === 'open' && deal.orderBlocked?.reason
    ? deal.orderBlocked
    : undefined;

/** "grid buy at 108.37", "take profit sell", "DCA buy at 0.0928". */
export const dealOrderBlockedOrder = (block: DealOrderBlock): string => {
  const side = block.side ? block.side.toLowerCase() : '';
  const what = [block.orderType || 'order', side].filter(Boolean).join(' ');
  return block.price ? `${what} at ${block.price}` : what;
};

/** Headline: which order the exchange refuses. */
export const dealOrderBlockedTitle = (block: DealOrderBlock): string =>
  `Exchange refuses the ${dealOrderBlockedOrder(block)}`;

/** Tooltip text for places with no room for the notice (a table cell). */
export const dealOrderBlockedSummary = (block: DealOrderBlock): string => {
  if (!block?.reason) {
    return '';
  }
  const parts = [`${dealOrderBlockedTitle(block)}.`, block.reason];
  if (block.attempts && block.attempts > 1) {
    parts.push(`${block.attempts} attempts.`);
  }
  parts.push('The bot keeps retrying it.');
  return parts.join(' ');
};
