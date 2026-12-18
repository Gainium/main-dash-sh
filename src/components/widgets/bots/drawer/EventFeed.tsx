/**
 * An events-style feed — the bot and deal Events widgets, and the Signal
 * Bot's signal history: a server-paged DataTable with a table view and a
 * timeline view. Search, filters (time, type, pair), pages, export and
 * refresh are the table's own; this component turns the table's query into
 * the feed's server query (`onQueryChange`). Until the user picks a view, a
 * feed narrower than 500px (a drawer, a phone) opens on the timeline.
 *
 * Callers map their rows to {@link EventFeedRow} (the shared activity row);
 * the rendering is `components/activity`, so every feed reads the same.
 */
import type { ColumnDef } from '@tanstack/react-table';
import { Clock, Filter } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { useAccountTimeZone } from '@/hooks/useAccountTimeZone';
import { useContainerWidth } from '@/hooks/useContainerWidth';
import { useServerTableQuery } from '@/hooks/useServerTableQuery';
import {
  DataTable,
  type DataTableTimelineView,
} from '@/components/ui/data-table/data-table';
import type { DataTableServerSide } from '@/components/ui/data-table/serverSide';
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
import {
  eventFeedFilterStatus,
  eventFeedQueryFromTable,
  isEventFeedFiltered,
  type EventFeedOption,
  type EventFeedQuery,
  type EventFeedQueryOptions,
} from '@/lib/eventFeedQuery';
import { useTablePreferencesStore } from '@/stores/tablePreferencesStore';
import { formatEventDateTime } from './eventFeedFormat';

export {
  CopyableId,
  EventDetailsDialog,
  EventDetailsPre,
  ExpandableMessage,
} from '@/components/activity/ActivityEvent';
export type { EventFeedOption, EventFeedQuery } from '@/lib/eventFeedQuery';

/** One row of an events-style feed: the shared activity row. */
export type EventFeedRow = ActivityRow;

export interface EventFeedProps {
  /** The current page of rows. */
  rows: EventFeedRow[];
  /** Rows the server holds for the current filters. */
  total: number;
  /** A page request is in flight (the previous page stays on screen). */
  isFetching?: boolean;
  /** Saves this feed's view and columns. Search and filters start empty. */
  tableId: string;
  /** Header (and filter name) of the event column. */
  eventHeader?: string;
  /** The choices the event column filters by (event types, outcomes). */
  typeOptions: readonly EventFeedOption[];
  /** The pairs the pair column filters by (value = exchange symbol). */
  pairOptions: readonly EventFeedOption[];
  /** The server takes several pairs at once. */
  multiPair?: boolean;
  /** Types the feed opens filtered to (a deep link). */
  initialTypes?: readonly string[];
  /** Called with the server query whenever page, search or filters change. */
  onQueryChange: (query: EventFeedQuery) => void;
  /** The table's Export: the whole filtered set, from the server. */
  onExport?: (format: 'csv' | 'json', query: EventFeedQuery) => unknown;
  /** The table's Refresh. */
  onRefresh?: () => unknown;
  /** Extra toolbar controls (e.g. a "Problems only" switch). */
  toolbarActions?: React.ReactNode;
  /** Plural noun for the empty state ("events", "signals"). */
  noun?: string;
  /** Empty state text when nothing is filtered. */
  emptyHint?: string;
}

/** Feeds narrower than this open on the timeline. */
const NARROW_FEED = 500;

const buildColumns = (
  eventHeader: string,
  typeOptions: readonly EventFeedOption[],
  pairOptions: readonly EventFeedOption[]
): ColumnDef<EventFeedRow>[] => [
  {
    id: 'time',
    header: 'Time',
    size: 150,
    accessorFn: (row) => row.created,
    meta: { filterType: 'date' },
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
    header: eventHeader,
    size: 180,
    accessorFn: (row) => row.title,
    meta: {
      filterType: 'array',
      filterOptions: typeOptions.map((o) => o.label),
    },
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
    accessorFn: (row) => row.symbol ?? '',
    meta: {
      filterType: 'array',
      filterOptions: pairOptions.map((o) => o.label),
    },
    cell: ({ row }) => <ActivityPair row={row.original} />,
  },
  {
    id: 'description',
    header: 'Details',
    size: 360,
    enableColumnFilter: false,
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
    enableColumnFilter: false,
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
  isFetching,
  tableId,
  eventHeader = 'Event',
  typeOptions,
  pairOptions,
  multiPair,
  initialTypes,
  onQueryChange,
  onExport,
  onRefresh,
  toolbarActions,
  noun = 'events',
  emptyHint = 'Events will appear here as they occur.',
}) => {
  // One table id serves every bot's feed (it keeps the view and columns), so
  // search, filters and page start fresh for each feed, before the table and
  // the query hook read them.
  useState(() => {
    const prefs = useTablePreferencesStore.getState();
    const labels = (initialTypes ?? [])
      .map((t) => typeOptions.find((o) => o.value === t)?.label)
      .filter((l): l is string => !!l);
    prefs.setGlobalFilter(tableId, '');
    prefs.setColumnFilters(
      tableId,
      labels.length
        ? [{ id: 'event', value: [{ operator: 'isAnyOf', value: labels }] }]
        : []
    );
    const size = prefs.preferences[tableId]?.pagination?.pageSize ?? 10;
    prefs.setPagination(tableId, { pageIndex: 0, pageSize: size });
    return true;
  });

  const timeZone = useAccountTimeZone();
  const queryOptions = useMemo<EventFeedQueryOptions>(
    () => ({ typeOptions, pairOptions, timeZone, multiPair: !!multiPair }),
    [typeOptions, pairOptions, timeZone, multiPair]
  );
  const { fetchQuery, onQueryChange: onTableQueryChange } =
    useServerTableQuery(tableId);
  const query = useMemo(
    () => eventFeedQueryFromTable(fetchQuery, queryOptions),
    [fetchQuery, queryOptions]
  );
  const onQueryChangeRef = useRef(onQueryChange);
  onQueryChangeRef.current = onQueryChange;
  useEffect(() => {
    onQueryChangeRef.current(query);
  }, [query]);

  const serverSide = useMemo<DataTableServerSide>(
    () => ({
      rowCount: total,
      isFetching: !!isFetching,
      onQueryChange: onTableQueryChange,
      filterStatus: (columnId, filter) =>
        eventFeedFilterStatus(columnId, filter, queryOptions),
    }),
    [total, isFetching, onTableQueryChange, queryOptions]
  );

  const columns = useMemo(
    () => buildColumns(eventHeader, typeOptions, pairOptions),
    [eventHeader, typeOptions, pairOptions]
  );

  const timelineView = useMemo<DataTableTimelineView<EventFeedRow>>(
    () => ({
      item: (row) => activityTimelineItem(row, timeZone),
      time: (row) => row.created,
      timeZone,
    }),
    [timeZone]
  );

  const isFiltered = isEventFeedFiltered(query);
  const emptyContent = useMemo(() => {
    const EmptyIcon = isFiltered ? Filter : Clock;
    return (
      <div className="py-8 text-center text-muted-foreground">
        <EmptyIcon className="mx-auto mb-2 h-8 w-8 opacity-50" />
        <p className="font-medium">
          {isFiltered ? `No ${noun} match these filters` : `No ${noun} yet`}
        </p>
        {isFiltered ? null : <p className="text-sm">{emptyHint}</p>}
      </div>
    );
  }, [isFiltered, noun, emptyHint]);

  const queryRef = useRef(query);
  queryRef.current = query;
  const handleExport = useMemo(
    () =>
      onExport
        ? async (format: 'csv' | 'json') => {
            await onExport(format, queryRef.current);
          }
        : undefined,
    [onExport]
  );

  // Measured before the table mounts, so it opens in its view instead of
  // switching after the first paint.
  const [boxRef, boxWidth] = useContainerWidth();

  return (
    <div ref={boxRef} className="h-full min-h-0">
      {boxWidth > 0 && (
        <DataTable<EventFeedRow, unknown>
          tableId={tableId}
          columns={columns}
          data={rows}
          getRowId={(row) => row.id}
          serverSide={serverSide}
          enableSorting={false}
          enableQuickFilterBar
          enableColumnReordering={false}
          enableGrouping={false}
          enableExport={!!handleExport}
          enableUrlSync={false}
          {...(handleExport ? { onExport: handleExport } : {})}
          {...(onRefresh ? { onRefresh } : {})}
          {...(toolbarActions ? { customToolbarActions: toolbarActions } : {})}
          timelineView={timelineView}
          defaultView={boxWidth < NARROW_FEED ? 'timeline' : 'table'}
          emptyContent={emptyContent}
          emptyReplacesBody
          className="h-full"
        />
      )}
    </div>
  );
};

export default EventFeed;
