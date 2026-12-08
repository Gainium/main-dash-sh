import type { DealOrderBlock } from '@/types';

/** Only an open deal can have an order the bot is still trying to place. */
export const activeDealOrderBlock = (deal: {
  status?: string;
  orderBlocked?: DealOrderBlock;
}): DealOrderBlock | undefined =>
  deal.status === 'open' && deal.orderBlocked?.reason
    ? deal.orderBlocked
    : undefined;

/**
 * The status a deal's dot shows: `error` while it has an order the exchange
 * refuses, so the dot never reads healthy next to the refusal (spec 396 §4.8).
 */
export const dealDisplayStatus = (deal: {
  status?: string;
  orderBlocked?: DealOrderBlock;
}): string | undefined =>
  activeDealOrderBlock(deal) ? 'error' : deal.status;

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
  const reason = block.reason.trim();
  const parts = [
    `${dealOrderBlockedTitle(block)}.`,
    /[.!?]$/.test(reason) ? reason : `${reason}.`,
  ];
  if (block.attempts && block.attempts > 1) {
    parts.push(`${block.attempts} attempts.`);
  }
  parts.push('The bot keeps retrying it.');
  return parts.join(' ');
};

/** The dot's tooltip for a deal with a refused order; undefined otherwise. */
export const dealOrderBlockedTooltip = (deal: {
  status?: string;
  orderBlocked?: DealOrderBlock;
}): string | undefined => {
  const block = activeDealOrderBlock(deal);
  return block ? dealOrderBlockedSummary(block) : undefined;
};
