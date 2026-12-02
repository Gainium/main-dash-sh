/**
 * Alert messages a Signal Bot accepts on `/trade_signal` (main-app spec 347
 * §Input mode 1 and 2). The uuid is the CONTAINER's uuid — the only credential
 * the endpoint accepts for a Signal Bot; leg uuids are refused.
 *
 * Kept as pure string builders so the exact text the user pastes into
 * TradingView is unit tested: a wrong key here silently matches nothing.
 */
import { WebhookActionEnum } from '@/types/webhook';

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** One alert on the strategy, built only from TradingView placeholders. */
export const buildStrategyAlertMessage = (uuid: string): string =>
  pretty({
    uuid,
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
    tooltip:
      'Opens a long deal, or adds to the open one. A short deal on the pair is closed first when reversing is on. Optional "size": quote amount.',
  },
  {
    action: WebhookActionEnum.exitLong,
    label: 'Exit long',
    short: false,
    tooltip:
      'Closes the long deal. Optional "size": percent of the position to reduce.',
  },
  {
    action: WebhookActionEnum.enterShort,
    label: 'Enter short',
    short: true,
    tooltip:
      'Opens a short deal, or adds to the open one. A long deal on the pair is closed first when reversing is on. Optional "size": quote amount.',
  },
  {
    action: WebhookActionEnum.exitShort,
    label: 'Exit short',
    short: true,
    tooltip:
      'Closes the short deal. Optional "size": percent of the position to reduce.',
  },
];

/**
 * A manual action payload. `symbol` defaults to TradingView's `{{ticker}}` so
 * one message works for every pair of the bot.
 */
export const buildManualActionMessage = (
  uuid: string,
  action: SignalManualAction,
  symbol = '{{ticker}}'
): string =>
  pretty({
    uuid,
    action,
    symbol,
    signal_id: '{{timenow}}',
  });

/** The manual actions to offer: short ones only when shorting is allowed. */
export const visibleManualActions = (allowShort: boolean) =>
  SIGNAL_MANUAL_ACTIONS.filter((a) => allowShort || !a.short);
