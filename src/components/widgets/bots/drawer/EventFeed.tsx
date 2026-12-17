/**
 * The list body of an events-style feed — the bot and deal Events widgets,
 * and the Signal Bot's signal history: a DataTable with a Time / Event / Pair /
 * Order-deal / Description table view and a timeline view, "Load more" pinned
 * at the bottom, and the empty state. Until the user picks a view, a feed
 * narrower than 500px (a drawer, a phone) opens on the timeline.
 *
 * Callers map their rows to {@link EventFeedRow}; everything visual lives here
 * so both feeds look and behave the same.
 */
import type { ColumnDef } from '@tanstack/react-table';
import { Clock, Copy, Eye, Filter } from 'lucide-react';
import React, { useCallback, useMemo, useState } from 'react';

import { copyToClipboard } from '@/lib/webhookUtils';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import type { EventVariant } from '@/lib/botEventTaxonomy';
import { useContainerWidth } from '@/hooks/useContainerWidth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  DataTable,
  type DataTableTimelineView,
} from '@/components/ui/data-table/data-table';
import type { TimelineItem } from '@/components/ui/timeline';
import CoinPair from '../../shared/CoinPair';
import {
  VARIANT_TEXT,
  formatEventDateTime,
  formatEventTime,
  formatEventTimeLabel,
} from './eventFeedFormat';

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
      className="flex h-4 cursor-pointer items-center gap-1 px-1 py-0 font-mono text-xs hover:bg-muted"
    >
      {short}
      <Copy className="h-2.5 w-2.5 opacity-60" />
    </Badge>
  );
};

/** Event message: clamped to 2 lines, click to expand/collapse the full text. */
export const ExpandableMessage: React.FC<{ text: string }> = ({ text }) => {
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
        'cursor-pointer text-xs text-muted-foreground transition-colors hover:text-foreground/80',
        expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'
      )}
    >
      {text}
    </div>
  );
};

/** "View Details" — the row's full record in a dialog. */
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
        View Details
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

/** One row of an events-style feed. */
export interface EventFeedRow {
  id: string;
  /** When it happened (ISO string or epoch ms). */
  created: string | number;
  icon: React.ComponentType<{ className?: string }>;
  variant: EventVariant;
  title: string;
  /** Second line under the title (e.g. an outcome), coloured by `variant`. */
  label?: string | undefined;
  /** Exchange symbol (e.g. `BTCUSDT`), rendered with CoinPair. */
  symbol?: string | null | undefined;
  /** Order / deal ids, each a copyable chip. */
  ids?: { id: string; label: string }[];
  /** Free text, clamped to two lines (click expands). */
  description?: string | null | undefined;
  /** Extra line under the description (e.g. a lag), already styled. */
  note?: React.ReactNode;
  /** The "View Details" dialog: its title and body. */
  details?: { title: React.ReactNode; content: React.ReactNode } | undefined;
  /** Dims the row (e.g. a test entry). */
  muted?: boolean;
  /** Test id on the row (table and timeline). */
  testId?: string;
}

export interface EventFeedProps {
  rows: EventFeedRow[];
  /** Rows the server holds for the current filters. */
  total: number;
  isLoading: boolean;
  isFiltered: boolean;
  onLoadMore: () => void;
  /** Plural noun for the empty state and Load more ("events", "signals"). */
  noun?: string;
  /** Empty state text when nothing is filtered. */
  emptyHint?: string;
  /** Saves this feed's view (table or timeline) and columns. */
  tableId?: string;
}

/** The feed's count line: "12 events" / "3 signals match". */
export const EventFeedCount: React.FC<{
  total: number;
  isFiltered: boolean;
  singular: string;
  plural: string;
}> = ({ total, isFiltered, singular, plural }) => (
  <div className="mb-1 text-xs text-muted-foreground">
    {total.toLocaleString()} {total !== 1 ? plural : singular}
    {isFiltered ? ' match' : ''}
  </div>
);

const toTimelineItem = (row: EventFeedRow): TimelineItem => {
  const Icon = row.icon;
  const badge =
    row.symbol || row.ids?.length ? (
      <div className="flex items-center gap-1">
        {row.symbol && (
          <CoinPair
            pair={row.symbol}
            iconSize="sm"
            layout="horizontal"
            showText
          />
        )}
        {row.ids?.[0] ? (
          <CopyableId id={row.ids[0].id} label={row.ids[0].label} />
        ) : null}
      </div>
    ) : undefined;
  const time = formatEventTimeLabel(row.created);
  return {
    id: row.id,
    title: row.title,
    content:
      row.description || row.note ? (
        <div data-testid={row.testId}>
          {row.description ? (
            <ExpandableMessage text={row.description} />
          ) : null}
          {row.note}
        </div>
      ) : undefined,
    timestamp: formatEventTime(row.created),
    icon: <Icon className="h-full w-full" />,
    variant: row.variant,
    badge,
    metadata: row.details ? (
      <EventDetailsDialog title={row.details.title}>
        {row.details.content}
      </EventDetailsDialog>
    ) : undefined,
    ...(row.muted ? { className: 'opacity-70' } : {}),
    ...(time ? { time } : {}),
    ...(row.label ? { label: row.label } : {}),
  };
};

/** Feeds narrower than this open on the timeline. */
const NARROW_FEED = 500;

const TIMELINE_VIEW: DataTableTimelineView<EventFeedRow> = {
  item: toTimelineItem,
  time: (row) => row.created,
};

const COLUMNS: ColumnDef<EventFeedRow>[] = [
  {
    id: 'time',
    header: 'Time',
    size: 150,
    cell: ({ row }) => (
      <span
        className={cn(
          'whitespace-nowrap text-xs tabular-nums text-muted-foreground',
          row.original.muted && 'opacity-70'
        )}
        data-testid={row.original.testId}
      >
        {formatEventDateTime(row.original.created)}
      </span>
    ),
  },
  {
    id: 'event',
    header: 'Event',
    size: 180,
    cell: ({ row }) => {
      const r = row.original;
      const Icon = r.icon;
      return (
        <div className={cn(r.muted && 'opacity-70')}>
          <div className="flex items-center gap-1">
            <Icon
              className={cn('h-3.5 w-3.5 shrink-0', VARIANT_TEXT[r.variant])}
            />
            <span className="truncate">{r.title}</span>
          </div>
          {r.label && (
            <div className={cn('text-xs', VARIANT_TEXT[r.variant])}>
              {r.label}
            </div>
          )}
        </div>
      );
    },
  },
  {
    id: 'pair',
    header: 'Pair',
    size: 140,
    cell: ({ row }) =>
      row.original.symbol ? (
        <CoinPair
          pair={row.original.symbol}
          iconSize="sm"
          layout="horizontal"
          showText
        />
      ) : null,
  },
  {
    id: 'ids',
    header: 'Order / deal',
    size: 150,
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-1">
        {(row.original.ids ?? []).map((ref) => (
          <CopyableId
            key={`${ref.label}-${ref.id}`}
            id={ref.id}
            label={ref.label}
          />
        ))}
      </div>
    ),
  },
  {
    id: 'description',
    header: 'Description',
    size: 360,
    cell: ({ row }) => {
      const r = row.original;
      return (
        <div className={cn('whitespace-normal', r.muted && 'opacity-70')}>
          {r.description ? <ExpandableMessage text={r.description} /> : null}
          {r.note}
          {r.details ? (
            <EventDetailsDialog title={r.details.title}>
              {r.details.content}
            </EventDetailsDialog>
          ) : null}
        </div>
      );
    },
  },
];

export const EventFeed: React.FC<EventFeedProps> = ({
  rows,
  total,
  isLoading,
  isFiltered,
  onLoadMore,
  noun = 'events',
  emptyHint = 'Events will appear here as they occur.',
  tableId = 'bot-event-feed',
}) => {
  const emptyContent = useMemo(() => {
    const EmptyIcon = isFiltered ? Filter : Clock;
    return (
      <div className="text-center py-8 text-muted-foreground">
        <EmptyIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
        <p className="font-medium">
          {isFiltered ? `No ${noun} match these filters` : `No ${noun} yet`}
        </p>
        <p className="text-sm">
          {isFiltered ? 'Widen the time range or clear a filter.' : emptyHint}
        </p>
      </div>
    );
  }, [isFiltered, noun, emptyHint]);
  const canLoadMore = rows.length < total;
  // Measured before the table mounts, so it opens in its view instead of
  // switching after the first paint.
  const [boxRef, boxWidth] = useContainerWidth();

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div ref={boxRef} className="min-h-0 flex-1">
        {boxWidth > 0 && (
          <DataTable<EventFeedRow, unknown>
            tableId={tableId}
            columns={COLUMNS}
            data={rows}
            getRowId={(row) => row.id}
            // The server filters and pages the feed; the table holds only the
            // rows loaded so far, so it neither sorts, searches nor exports.
            enableSorting={false}
            enableGlobalFilter={false}
            enableColumnFilters={false}
            enableColumnReordering={false}
            enableGrouping={false}
            enableExport={false}
            enableUrlSync={false}
            showPagination={false}
            timelineView={TIMELINE_VIEW}
            defaultView={boxWidth < NARROW_FEED ? 'timeline' : 'table'}
            emptyContent={emptyContent}
            emptyReplacesBody
            className="h-full"
          />
        )}
      </div>
      {/* Load more pinned at the bottom of the list, always visible */}
      {canLoadMore && (
        <div className="flex shrink-0 justify-center border-t border-border/40 pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onLoadMore}
            disabled={isLoading}
            className="text-xs"
          >
            {isLoading ? 'Loading…' : `Load more (${rows.length} of ${total})`}
          </Button>
        </div>
      )}
    </div>
  );
};

export default EventFeed;
