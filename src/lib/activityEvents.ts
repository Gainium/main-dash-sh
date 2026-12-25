/**
 * One description of "something that happened" for every event list in the
 * app — the bot and deal Events feeds, the Signal Bot log and the Trades
 * fills timeline — so they all say the same things the same way: what kind of
 * order, how much of which coin at what price, the P&L of a close, the text of
 * a warning or an error.
 *
 * This module is the pure half (no JSX): the facts and the parsers that pull
 * them out of a bot event. `components/activity/ActivityEvent.tsx` renders
 * them.
 */
import type { BotEvent } from '@/hooks/useBotEvents';
import type { OrderData } from '@/types';
import {
  classifyBotEvent,
  type EventIconKey,
  type EventVariant,
} from '@/lib/botEventTaxonomy';

export type ActivitySide = 'BUY' | 'SELL';

export type ActivityAction =
  'placed' | 'filled' | 'partial' | 'cancelled' | 'expired';

/** What an order event says about the order. Absent fields are unknown. */
export interface ActivityOrderFacts {
  side: ActivitySide | null;
  action: ActivityAction;
  /** "Base order", "DCA order", "Take profit", "Grid order", … */
  role?: string | null;
  /** Exchange order type as sent ("LIMIT", "MARKET"). */
  orderType?: string | null;
  qty?: number | null;
  price?: number | null;
  /** qty × price, in the quote asset. */
  value?: number | null;
  reduceOnly?: boolean;
}

const ACTION_WORD: Record<ActivityAction, string> = {
  placed: 'placed',
  filled: 'filled',
  partial: 'partially filled',
  cancelled: 'cancelled',
  expired: 'expired',
};

/** "Buy filled", "Sell placed", "Order cancelled". */
export const orderHeadline = (
  side: ActivitySide | null,
  action: ActivityAction
): string =>
  `${side ? (side === 'BUY' ? 'Buy' : 'Sell') : 'Order'} ${ACTION_WORD[action]}`;

/** "Market", "Limit", "Stop market" from an exchange order type. */
export const orderTypeLabel = (type: string | null | undefined): string => {
  const t = (type ?? '').trim();
  if (!t) return '';
  const words = t.replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** An order's role, by the order's `typeOrder`. */
const ORDER_ROLE_LABEL: Record<string, string> = {
  dealStart: 'Base order',
  dealRegular: 'DCA order',
  dealTP: 'Take profit',
  stop: 'Stop loss',
  dealGrid: 'Grid order',
  regular: 'Grid order',
  swap: 'Swap',
  stab: 'Rebalance',
  rebalance: 'Rebalance',
  split: 'Split',
  fee: 'Fee',
  liquidation: 'Liquidation',
  br: 'Reduce',
  hedge: 'Hedge',
  funding: 'Funding',
};

/**
 * A fill's role. A stop loss, a take profit and a partial reduction share
 * `dealTP`; one that does not say which it was is never given a guess.
 */
export const fillRoleLabel = (o: {
  typeOrder: string;
  sl?: boolean | null;
  reduceFunds?: boolean | null;
}): string => {
  if (o.typeOrder === 'dealTP') {
    if (o.reduceFunds) return 'Reduce';
    if (typeof o.sl !== 'boolean') return 'Closing order';
    if (o.sl) return 'Stop loss';
  }
  return ORDER_ROLE_LABEL[o.typeOrder] ?? o.typeOrder;
};

/**
 * The order's role, read from the bot's client order id prefix. Only prefixes
 * whose meaning is certain are mapped; anything else gets no role rather than
 * a guess.
 */
const ROLE_BY_PREFIX: Record<string, string> = {
  'D-BO': 'Base order',
  'D-RO': 'DCA order',
  // A take profit and a stop loss share these; `sl` tells them apart.
  'D-TP': 'Closing order',
  'D-MTP': 'Closing order',
  'GRID-BO': 'Base order',
  'GRID-RO': 'Grid order',
  'GRID-STAB': 'Rebalance',
};

export const orderRoleFromId = (
  orderId: string | null | undefined
): string | null => {
  const m = /^([A-Z]+-[A-Z]+)-/.exec(orderId ?? '');
  return (m && ROLE_BY_PREFIX[m[1] ?? '']) ?? null;
};

/** The order's role: by its `sl` flag when known, else by its id. */
const orderRole = (
  orderId: string | null | undefined,
  sl: boolean | undefined
): string | null =>
  sl === undefined
    ? orderRoleFromId(orderId)
    : sl
      ? 'Stop loss'
      : 'Take profit';

/** A closing order's `sl` flag by client order id; undefined when unknown. */
export type ClosingOrderSlLookup = (orderId: string) => boolean | undefined;

/**
 * Looks the flag up in a deal's orders, for events written without it. Only
 * orders that close the deal and state `sl` count.
 */
export const closingOrderSlById = (
  orders: readonly OrderData[]
): ClosingOrderSlLookup => {
  const byId = new Map<string, boolean>();
  for (const o of orders) {
    if (
      o.typeOrder === 'dealTP' &&
      !o.reduceFundsId &&
      typeof o.sl === 'boolean'
    ) {
      byId.set(o.clientOrderId, o.sl);
    }
  }
  return (orderId) => byId.get(orderId);
};

const toNumber = (raw: string | undefined): number | null => {
  if (raw === undefined) return null;
  const n = Number(raw.trim());
  return raw.trim() !== '' && Number.isFinite(n) ? n : null;
};

const toSide = (raw: string | undefined): ActivitySide | null => {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'buy' || s === 'long') return 'BUY';
  if (s === 'sell' || s === 'short') return 'SELL';
  return null;
};

export interface ParsedOrderEvent extends ActivityOrderFacts {
  orderId: string | null;
}

// The bot writes these two shapes (main-app `bot/main.ts`):
//   Order created, orderId: X, symbol: S, side: SELL, quantity: Q, price: P,
//     type: LIMIT[, reduce: true, position side: LONG][, sl: true]
//   Order filled: X[ (sl: true)]
// `sl` is there for an order that closes a deal; older events lack it.
const CREATED_RE =
  /^Order created, orderId:\s*([^,]*),\s*symbol:\s*[^,]*,\s*side:\s*([^,]*),\s*quantity:\s*([^,]*),\s*price:\s*([^,]*),\s*type:\s*([^,]*)(?:,\s*reduce:\s*(true|false))?/i;
const FILLED_RE = /^Order filled:\s*(\S+)/i;
const SL_RE = /[\s(]sl:\s*(true|false)\)?$/i;

const slFromText = (desc: string): boolean | undefined => {
  const m = SL_RE.exec(desc);
  return m ? m[1]?.toLowerCase() === 'true' : undefined;
};

/** The order facts in an "Order" event's text, or null when it has none. */
export const parseOrderDescription = (
  description: string | null | undefined,
  closingOrderSl?: ClosingOrderSlLookup
): ParsedOrderEvent | null => {
  const desc = (description ?? '').trim();
  const roleOf = (orderId: string | null) =>
    orderRole(
      orderId,
      slFromText(desc) ?? (orderId ? closingOrderSl?.(orderId) : undefined)
    );
  const created = CREATED_RE.exec(desc);
  if (created) {
    const orderId = (created[1] ?? '').trim() || null;
    const qty = toNumber(created[3]);
    // Market orders carry no price ("price: undefined").
    const price = toNumber(created[4]);
    return {
      orderId,
      side: toSide(created[2]),
      action: 'placed',
      role: roleOf(orderId),
      orderType: (created[5] ?? '').trim() || null,
      qty,
      price: price && price > 0 ? price : null,
      value: qty !== null && price ? qty * price : null,
      reduceOnly: created[6] === 'true',
    };
  }
  const filled = FILLED_RE.exec(desc);
  if (filled) {
    const orderId = filled[1] ?? '';
    return {
      orderId,
      side: null,
      action: 'filled',
      role: roleOf(orderId),
    };
  }
  return null;
};

/**
 * A deal close's P&L in USD from "Deal closed, id: X, profit: 12.5$".
 * `null` when the text has no number (e.g. "profit: unknown - …").
 */
export const parseDealProfit = (
  description: string | null | undefined
): number | null => {
  const m = /profit:\s*(-?\d+(?:\.\d+)?(?:e-?\d+)?)\s*\$/i.exec(
    description ?? ''
  );
  return m ? toNumber(m[1]) : null;
};

/** Lower-cases a label for mid-sentence use, keeping acronyms ("UUID viewed" stays). */
const midSentence = (label: string): string =>
  label
    .split(' ')
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase()))
    .join(' ');

/** "Deal" + "Closed" → "Deal closed"; "Bot warning" + "Warning" → "Bot warning"; "Webhook" + "UUID viewed" → "Webhook UUID viewed". */
export const joinHeadline = (title: string, label?: string): string => {
  if (!label) return title;
  return title.toLowerCase().includes(label.toLowerCase())
    ? title
    : `${title} ${midSentence(label)}`;
};

/** A bot event as display facts. */
export interface BotEventActivity {
  title: string;
  variant: EventVariant;
  iconKey: EventIconKey;
  order?: ActivityOrderFacts;
  /** Deal P&L in USD (closes only). */
  pnl?: number;
  /** Text to show as written: warnings, errors, anything not parsed. */
  text?: string;
  orderId?: string;
}

const isDealClose = (key: string, title: string, label?: string) =>
  key === 'close dca deal' ||
  key === 'close combo deal' ||
  (title === 'Deal' && label === 'Closed');

/** Turn one stored bot event into the shared display facts. */
export function botEventToActivity(
  event: BotEvent,
  closingOrderSl?: ClosingOrderSlLookup
): BotEventActivity {
  const classified = classifyBotEvent(event);
  const key = (event.event ?? '').trim().toLowerCase();
  const description = (event.description ?? '').trim();
  const base = {
    variant: classified.variant,
    iconKey: classified.iconKey,
  };

  // Warnings and errors are read as written.
  if (event.type === 'error' || event.type === 'warning' || key !== 'order') {
    if (isDealClose(key, classified.title, classified.label)) {
      const pnl = parseDealProfit(description);
      return {
        ...base,
        title: 'Deal closed',
        ...(pnl !== null
          ? { pnl, variant: pnl < 0 ? 'loss' : 'profit' }
          : description
            ? { text: description }
            : {}),
      };
    }
    return {
      ...base,
      title: joinHeadline(classified.title, classified.label),
      ...(description ? { text: description } : {}),
    };
  }

  const parsed = parseOrderDescription(description, closingOrderSl);
  if (!parsed) {
    return {
      ...base,
      title: joinHeadline(classified.title, classified.label),
      ...(description ? { text: description } : {}),
    };
  }
  const { orderId, ...order } = parsed;
  return {
    ...base,
    title: orderHeadline(order.side, order.action),
    order,
    ...(orderId ? { orderId } : {}),
  };
}

/** Text colour per event variant (matches the timeline's icon colours). */
export const ACTIVITY_VARIANT_TEXT: Record<EventVariant, string> = {
  default: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-destructive',
  info: 'text-primary',
  profit: 'text-profit',
  loss: 'text-loss',
};

/** Has the shared details block anything to show? */
export const hasActivityDetails = (row: {
  order?: unknown;
  pnl?: number | undefined;
  description?: string | null | undefined;
  note?: unknown;
}): boolean =>
  !!row.order || row.pnl !== undefined || !!row.description || !!row.note;
