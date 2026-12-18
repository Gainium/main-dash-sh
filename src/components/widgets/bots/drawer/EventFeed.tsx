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
import { Clock, Filter } from 'lucide-react';
import React, { useMemo } from 'react';

import { cn } from '@/lib/utils';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { useContainerWidth } from '@/hooks/useContainerWidth';
import { Button } from '@/components/ui/button';
import {
  DataTable,
  type DataTableTimelineView,
} from '@/components/ui/data-table/data-table';
import {
  ActivityDetails,
  ActivityFooter,
  ActivityLabel,
  ActivityPair,
  CopyableId,
  type ActivityRow,
} from '@/components/activity/ActivityEvent';
import { activityTimelineItem } from '@/components/activity/activityTimelineItem';
import { ACTIVITY_VARIANT_TEXT } from '@/lib/activityEvents';
import { formatEventDateTime } from './eventFeedFormat';

export {
  CopyableId,
  EventDetailsDialog,
  EventDetailsPre,
  ExpandableMessage,
} from '@/components/activity/ActivityEvent';

/** One row of an events-style feed: the shared activity row. */
export type EventFeedRow = ActivityRow;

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

/** Feeds narrower than this open on the timeline. */
const NARROW_FEED = 500;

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
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                ACTIVITY_VARIANT_TEXT[r.variant]
              )}
            />
            <span className="truncate font-medium">{r.title}</span>
          </div>
          <ActivityLabel row={r} />
        </div>
      );
    },
  },
  {
    id: 'pair',
    header: 'Pair',
    size: 140,
    cell: ({ row }) => <ActivityPair row={row.original} />,
  },
  {
    id: 'description',
    header: 'Details',
    size: 360,
    cell: ({ row }) => {
      const r = row.original;
      return (
        <div
          className={cn('space-y-1 whitespace-normal', r.muted && 'opacity-70')}
        >
          <ActivityDetails row={r} />
          <ActivityFooter row={r} hideIds />
        </div>
      );
    },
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
  const timeZone = useAccountTimeZone();
  const timelineView = useMemo<DataTableTimelineView<EventFeedRow>>(
    () => ({
      item: (row) => activityTimelineItem(row, timeZone),
      time: (row) => row.created,
      timeZone,
    }),
    [timeZone]
  );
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
            timelineView={timelineView}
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
