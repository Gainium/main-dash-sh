/**
 * The one way the app shows "something that happened" — a fill, an order a
 * bot placed, a deal close, a warning, an error, a signal. Every event list
 * (bot and deal Events, the Signal Bot log, the Trades timeline) maps its rows
 * to an {@link ActivityRow} and renders it with these pieces, so the same
 * event reads the same everywhere:
 *
 *   headline (Buy filled · Deal closed · Bot warning)        pair
 *   0.00045 BTC @ 44,725.11 USDT = 20.13 USDT  Fee …  [Limit] [Grid order]
 *   P&L +$12.06  /  the warning or error text as written
 *   bot · exchange · order and deal ids · View details
 *
 * The facts come from `lib/activityEvents.ts`.
 */
import { Copy, ExternalLink, Eye } from 'lucide-react';
import React, { useCallback, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BotTypeChip, ExchangeChip } from '@/components/ui/chip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import CoinPair from '@/components/widgets/shared/CoinPair';
import {
  ACTIVITY_VARIANT_TEXT,
  orderTypeLabel,
  type ActivityOrderFacts,
} from '@/lib/activityEvents';
import type { EventVariant } from '@/lib/botEventTaxonomy';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { copyToClipboard } from '@/lib/webhookUtils';
import { useUIStore } from '@/stores/uiStore';
import type { BotTypesEnum } from '@/types';
import { formatAssetAmount, formatPairPrice } from '@/utils/formatters';
import { extractPairAssets } from '@/utils/pairs';
import { formatUsdAsReporting } from '@/utils/reportingCurrency';

/** The bot an event belongs to, when the list spans several bots. */
export interface ActivityBotRef {
  name: string;
  type?: BotTypesEnum | null;
  /** Chip text instead of the type's own ("Signal"). */
  typeLabel?: string;
  /** Opened in a new tab from the bot name. */
  href?: string;
}

/** One event, as every event list hands it to the shared renderer. */
export interface ActivityRow {
  id: string;
  /** When it happened (ISO string or epoch ms). */
  created: string | number;
  icon: React.ComponentType<{ className?: string }>;
  variant: EventVariant;
  /** What happened: "Buy filled", "Deal closed", "Bot warning". */
  title: string;
  /** A short outcome beside the headline ("Executed", "Refused · Test"). */
  label?: string | undefined;
  /** Exchange symbol (e.g. `BTCUSDT`) — or give base / quote. */
  symbol?: string | null | undefined;
  baseAsset?: string | undefined;
  quoteAsset?: string | undefined;
  /** The order, for order and fill events. Fee / slippage already rendered. */
  order?:
    | (ActivityOrderFacts & {
        fee?: React.ReactNode;
        slippage?: React.ReactNode;
      })
    | undefined;
  /** Deal P&L in USD (closes). */
  pnl?: number | undefined;
  /** Text shown as written (warnings, errors, anything not parsed). */
  description?: string | null | undefined;
  /** Extra line under the text (e.g. a lag), already styled. */
  note?: React.ReactNode;
  bot?: ActivityBotRef | undefined;
  /** Exchange connection uuid, for the exchange chip. */
  exchangeUUID?: string | null | undefined;
  /** Order / deal ids, each a copyable chip. */
  ids?: { id: string; label: string }[];
  /** The "View details" dialog: its title and body. */
  details?: { title: React.ReactNode; content: React.ReactNode } | undefined;
  /** Dims the row (e.g. a test entry). */
  muted?: boolean;
  /** Test id on the row (table and timeline). */
  testId?: string;
}

/** Truncated, click-to-copy id chip with a trailing copy icon (full id copied). */
export const CopyableId: React.FC<{ id: string; label?: string }> = ({
  id,
  label = 'ID',
}) => {
  const short = id.length > 12 ? `${id.slice(0, 10)}…` : id;
  const handleCopy = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      const ok = await copyToClipboard(id);
      if (ok) {
        toast.success(`${label} copied`);
      } else {
        toast.error(`Failed to copy ${label}`);
      }
    },
    [id, label]
  );
  return (
    <Badge
      variant="outline"
      onClick={handleCopy}
      title={`Copy ${label.toLowerCase()}: ${id}`}
      className="flex h-5 cursor-pointer items-center gap-1 px-1.5 py-0 font-mono text-xs font-normal text-muted-foreground hover:bg-muted"
    >
      {short}
      <Copy className="h-2.5 w-2.5 opacity-60" />
    </Badge>
  );
};

/** Event message: clamped to 2 lines, click to expand/collapse the full text. */
export const ExpandableMessage: React.FC<{
  text: string;
  className?: string;
}> = ({ text, className }) => {
  const [expanded, setExpanded] = useState(false);
  if (!text) {
    return null;
  }
  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        setExpanded((v) => !v);
      }}
      title={expanded ? 'Click to collapse' : 'Click to read full message'}
      className={cn(
        'cursor-pointer text-xs transition-colors hover:text-foreground/80',
        expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2',
        className ?? 'text-muted-foreground'
      )}
    >
      {text}
    </div>
  );
};

/** "View details" — the row's full record in a dialog. */
export const EventDetailsDialog: React.FC<{
  title: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, children }) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button
        variant="ghost"
        size="sm"
        className="h-5 px-2 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <Eye className="mr-1 h-3 w-3" />
        View details
      </Button>
    </DialogTrigger>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <ScrollArea className="max-h-[70vh]">{children}</ScrollArea>
    </DialogContent>
  </Dialog>
);

/** A JSON (or any text) block, as the details dialogs show it. */
export const EventDetailsPre: React.FC<{ text: string }> = ({ text }) => (
  <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-md text-xs">
    {text}
  </pre>
);

const assetsOf = (row: ActivityRow) => {
  if (row.baseAsset && row.quoteAsset) {
    return { base: row.baseAsset, quote: row.quoteAsset };
  }
  if (row.symbol) {
    if (row.symbol.includes('/')) {
      const [base = '', quote = ''] = row.symbol.split('/');
      return { base, quote };
    }
    const { baseAsset, quoteAsset } = extractPairAssets(row.symbol);
    if (baseAsset && quoteAsset) return { base: baseAsset, quote: quoteAsset };
  }
  return { base: '', quote: '' };
};

/** The pair chip (or nothing). */
export const ActivityPair: React.FC<{ row: ActivityRow }> = ({ row }) => {
  if (row.baseAsset && row.quoteAsset) {
    return (
      <CoinPair
        baseAsset={row.baseAsset}
        quoteAsset={row.quoteAsset}
        iconSize="sm"
        layout="horizontal"
        showText
        textVariant="symbol"
      />
    );
  }
  if (row.symbol) {
    return (
      <CoinPair pair={row.symbol} iconSize="sm" layout="horizontal" showText />
    );
  }
  return null;
};

/** The outcome beside a headline, in the event's colour. */
export const ActivityLabel: React.FC<{ row: ActivityRow }> = ({ row }) =>
  row.label ? (
    <span
      className={cn('text-xs font-medium', ACTIVITY_VARIANT_TEXT[row.variant])}
    >
      {row.label}
    </span>
  ) : null;

const money = (v: number) =>
  v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** What the order did: amount, price, value, costs, then its kind. */
const OrderLine: React.FC<{
  order: NonNullable<ActivityRow['order']>;
  base: string;
  quote: string;
  hidden: boolean;
}> = ({ order, base, quote, hidden }) => {
  const mask = (s: string) => (hidden ? '***' : s);
  const tags = [
    orderTypeLabel(order.orderType),
    order.role ?? '',
    order.reduceOnly ? 'Reduce only' : '',
  ].filter(Boolean);
  const hasAmounts =
    order.qty != null || order.price != null || order.value != null;
  if (!hasAmounts && tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-sm gap-y-xs text-xs text-muted-foreground">
      {order.qty != null && (
        <span className="font-medium text-foreground">
          {mask(formatAssetAmount(order.qty))} {base}
        </span>
      )}
      {order.price != null && (
        <span>
          @ {formatPairPrice(order.price)} {quote}
        </span>
      )}
      {order.value != null && (
        <span>
          = {mask(money(order.value))} {quote}
        </span>
      )}
      {order.fee && !hidden ? (
        <span className="flex items-center gap-xs">Fee {order.fee}</span>
      ) : null}
      {order.slippage && !hidden ? (
        <span className="flex items-center gap-xs">
          Slippage {order.slippage}
        </span>
      ) : null}
      {tags.map((tag) => (
        <Badge
          key={tag}
          variant="outline"
          className="h-5 px-1.5 py-0 text-xs font-normal text-muted-foreground"
        >
          {tag}
        </Badge>
      ))}
    </div>
  );
};

/**
 * The event's substance: the order line, a close's P&L, or the message as
 * written (in the warning / error colour for those).
 */
export const ActivityDetails: React.FC<{ row: ActivityRow }> = ({ row }) => {
  const hidden = useUIStore((s) => s.privacyMode);
  const { base, quote } = assetsOf(row);
  const textTone =
    row.variant === 'error'
      ? 'text-destructive/90'
      : row.variant === 'warning'
        ? 'text-warning/90'
        : undefined;
  return (
    <div className="min-w-0 space-y-1" data-testid={row.testId}>
      {row.order ? (
        <OrderLine
          order={row.order}
          base={base}
          quote={quote}
          hidden={hidden}
        />
      ) : null}
      {row.pnl !== undefined ? (
        <div className="flex items-center gap-xs text-xs">
          <span className="text-muted-foreground">P&amp;L</span>
          <span
            className={cn(
              'font-medium tabular-nums',
              row.pnl < 0 ? 'text-loss' : 'text-profit'
            )}
          >
            {hidden ? '***' : formatUsdAsReporting(row.pnl, { sign: 'always' })}
          </span>
        </div>
      ) : null}
      {row.description ? (
        <ExpandableMessage
          text={row.description}
          {...(textTone ? { className: textTone } : {})}
        />
      ) : null}
      {row.note}
    </div>
  );
};

/** Where it happened and how to find it: bot, exchange, ids, details. */
export const ActivityFooter: React.FC<{
  row: ActivityRow;
  /** Leave the ids out (a table shows them in their own column). */
  hideIds?: boolean;
}> = ({ row, hideIds }) => {
  const { bot } = row;
  const ids = hideIds ? [] : (row.ids ?? []);
  if (!bot && !row.exchangeUUID && ids.length === 0 && !row.details) {
    return null;
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-xs">
      {bot?.type ? (
        <BotTypeChip
          botType={bot.type}
          size="xs"
          chipStyle="solid"
          {...(bot.typeLabel ? { label: bot.typeLabel } : {})}
        />
      ) : null}
      {bot?.name ? (
        bot.href ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              window.open(bot.href, '_blank');
            }}
            className="flex min-w-0 items-center gap-xs text-xs text-muted-foreground hover:text-foreground"
            title="Open in new tab"
          >
            <span className="truncate">{bot.name}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </button>
        ) : (
          <span className="truncate text-xs text-muted-foreground">
            {bot.name}
          </span>
        )
      ) : null}
      {row.exchangeUUID ? (
        <ExchangeChip
          exchangeId={row.exchangeUUID}
          size="xs"
          chipStyle="ghost"
        />
      ) : null}
      {ids.map((ref) => (
        <CopyableId
          key={`${ref.label}-${ref.id}`}
          id={ref.id}
          label={ref.label}
        />
      ))}
      {row.details ? (
        <EventDetailsDialog title={row.details.title}>
          {row.details.content}
        </EventDetailsDialog>
      ) : null}
    </div>
  );
};
