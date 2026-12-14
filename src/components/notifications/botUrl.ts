import {
  isAsterAgentNoticeText,
  isAsterAgentRejection,
  isHyperliquidAgentRejection,
} from '@/utils/hyperliquidRenewal';
import { isHyperliquidBuilderFeeRejection } from '@/utils/hyperliquidBuilderFee';

/** The system notice a builder-fee re-check writes (Hyperliquid, Aster). */
const isBuilderFeeNotice = (n: {
  botId?: string | undefined;
  message?: string | undefined;
}) =>
  n.botId === 'system' &&
  /approves Gainium's builder fee/.test(`${n.message ?? ''}`);

/** The system notice the Hyperliquid API-wallet expiry sync writes. */
const isHyperliquidAgentNotice = (n: {
  botId?: string | undefined;
  message?: string | undefined;
}) =>
  n.botId === 'system' && /Hyperliquid API wallet/.test(`${n.message ?? ''}`);

/** The system notice the Aster API-wallet expiry sync writes. */
const isAsterAgentNotice = (n: {
  botId?: string | undefined;
  message?: string | undefined;
}) => n.botId === 'system' && isAsterAgentNoticeText(n.message);

/** Aster's notices and refusals name Aster; Hyperliquid's never do. */
const namesAster = (message?: string) => /\bAster\b/.test(`${message ?? ''}`);

/**
 * Where a bot notification leads: the bot it belongs to, or null for system
 * rows. An API-wallet expiry notice — and a bot message carrying the venue's
 * refusal of an expired wallet — leads to the renewal instead, because
 * renewing is the one thing that fixes it. The same for a builder-fee notice
 * or refusal and the re-approval.
 */
export function botUrlFor(notification: {
  botId?: string | undefined;
  botType?: string | undefined;
  message?: string | undefined;
}): string | null {
  if (
    isBuilderFeeNotice(notification) ||
    isHyperliquidBuilderFeeRejection(notification.message)
  ) {
    return `/exchanges?builderFee=${
      namesAster(notification.message) ? 'aster' : 'hyperliquid'
    }`;
  }
  if (
    isAsterAgentNotice(notification) ||
    isAsterAgentRejection(notification.message)
  ) {
    return '/exchanges?renew=aster';
  }
  if (
    isHyperliquidAgentNotice(notification) ||
    isHyperliquidAgentRejection(notification.message)
  ) {
    return '/exchanges?renew=hyperliquid';
  }
  if (!notification.botId || notification.botId === 'system') return null;
  switch (notification.botType) {
    case 'hedgeCombo':
      return `/hedge/combo/view/${notification.botId}`;
    case 'hedgeDca':
      return `/hedge/bot/view/${notification.botId}`;
    case 'grid':
      return `/grid/view/${notification.botId}`;
    case 'combo':
      return `/combo/view/${notification.botId}`;
    default:
      return `/bot/view/${notification.botId}`;
  }
}
