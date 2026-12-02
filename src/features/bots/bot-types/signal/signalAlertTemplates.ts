/**
 * Alert messages a Signal Bot accepts on `/trade_signal` (main-app spec 347
 * §Input mode 1 and 2). The uuid is the CONTAINER's uuid (leg uuids are
 * refused) and every message carries the bot's `secret` right after it: a
 * missing or wrong secret is refused. Without the secret (not the owner) the
 * templates show `SIGNAL_SECRET_PLACEHOLDER` instead.
 *
 * Kept as pure string builders so the exact text the user pastes into
 * TradingView is unit tested: a wrong key here silently matches nothing.
 */
import { WebhookActionEnum } from '@/types/webhook';

import { SIGNAL_ACTION_TOOLTIPS } from './signalTooltips';

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** Shown in place of the secret when it is not available. */
export const SIGNAL_SECRET_PLACEHOLDER = '<secret>';

const secretOrPlaceholder = (secret: string | null | undefined) =>
  secret || SIGNAL_SECRET_PLACEHOLDER;

/** One alert on the strategy, built only from TradingView placeholders. */
export const buildStrategyAlertMessage = (
  uuid: string,
  secret?: string | null
): string =>
  pretty({
    uuid,
    secret: secretOrPlaceholder(secret),
    action: WebhookActionEnum.strategy,
    exchange: '{{exchange}}',
    symbol: '{{ticker}}',
    price: '{{close}}',
    signal_id: '{{strategy.order.id}}-{{timenow}}',
    timestamp: '{{timenow}}',
    strategy: {
      order_action: '{{strategy.order.action}}',
      prev_market_position: '{{strategy.prev_market_position}}',
      market_position: '{{strategy.market_position}}',
      prev_market_position_size: '{{strategy.prev_market_position_size}}',
      market_position_size: '{{strategy.market_position_size}}',
      order_contracts: '{{strategy.order.contracts}}',
    },
  });

export type SignalManualAction =
  | WebhookActionEnum.enterLong
  | WebhookActionEnum.exitLong
  | WebhookActionEnum.enterShort
  | WebhookActionEnum.exitShort;

export const SIGNAL_MANUAL_ACTIONS: {
  action: SignalManualAction;
  label: string;
  short: boolean;
  tooltip: string;
}[] = [
  {
    action: WebhookActionEnum.enterLong,
    label: 'Enter long',
    short: false,
    tooltip: SIGNAL_ACTION_TOOLTIPS.enterLong,
  },
  {
    action: WebhookActionEnum.exitLong,
    label: 'Exit long',
    short: false,
    tooltip: SIGNAL_ACTION_TOOLTIPS.exitLong,
  },
  {
    action: WebhookActionEnum.enterShort,
    label: 'Enter short',
    short: true,
    tooltip: SIGNAL_ACTION_TOOLTIPS.enterShort,
  },
  {
    action: WebhookActionEnum.exitShort,
    label: 'Exit short',
    short: true,
    tooltip: SIGNAL_ACTION_TOOLTIPS.exitShort,
  },
];

/**
 * A manual action payload. `symbol` defaults to TradingView's `{{ticker}}` so
 * one message works for every pair of the bot.
 */
export const buildManualActionMessage = (
  uuid: string,
  action: SignalManualAction,
  symbol = '{{ticker}}',
  secret?: string | null
): string =>
  pretty({
    uuid,
    secret: secretOrPlaceholder(secret),
    action,
    symbol,
    signal_id: '{{timenow}}',
  });

/** The manual actions to offer: short ones only when shorting is allowed. */
export const visibleManualActions = (allowShort: boolean) =>
  SIGNAL_MANUAL_ACTIONS.filter((a) => allowShort || !a.short);

/** Sample values for a test signal (what TradingView would fill in). */
export interface TestSignalSample {
  uuid: string;
  /** The bot's webhook secret (a test without it is refused like any signal). */
  secret?: string | null;
  symbol: string;
  exchange?: string;
  price?: number;
  /** Clock for `timestamp` / `signal_id`; injectable for tests. */
  now?: Date;
}

/** A unique, recognisable `signal_id` for a test run. */
const testSignalId = (now: Date) => `test-${now.getTime()}`;

/**
 * The strategy template with its placeholders replaced by a sample in which
 * the strategy goes long from flat, plus `"test": true` — the server plans it
 * against the bot's current state and trades nothing.
 */
export const buildStrategyTestPayload = ({
  uuid,
  secret,
  symbol,
  exchange,
  price,
  now = new Date(),
}: TestSignalSample): Record<string, unknown> => ({
  uuid,
  secret: secretOrPlaceholder(secret),
  action: WebhookActionEnum.strategy,
  exchange: (exchange ?? '').toUpperCase(),
  symbol,
  ...(price !== undefined && Number.isFinite(price) && price > 0
    ? { price: String(price) }
    : {}),
  signal_id: testSignalId(now),
  timestamp: now.toISOString(),
  strategy: {
    order_action: 'buy',
    prev_market_position: 'flat',
    market_position: 'long',
    prev_market_position_size: '0',
    market_position_size: '1',
    order_contracts: '1',
  },
  test: true,
});

/** A manual action with a real pair and `"test": true`. */
export const buildManualTestPayload = (
  action: SignalManualAction,
  { uuid, secret, symbol, now = new Date() }: TestSignalSample
): Record<string, unknown> => ({
  uuid,
  secret: secretOrPlaceholder(secret),
  action,
  symbol,
  signal_id: testSignalId(now),
  timestamp: now.toISOString(),
  test: true,
});
