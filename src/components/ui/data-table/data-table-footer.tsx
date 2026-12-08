import { flexRender, type Table } from '@tanstack/react-table';
import { clsx } from 'clsx';
import { ChevronDown, Sigma } from 'lucide-react';
import React from 'react';
import { useTableCustomState } from '../../../stores/tablePreferencesStore';
import { Badge } from '../badge';
import { Tooltip } from '../tooltip';
import { formatCount } from '../../../lib/largeAccount/largeAccount';
import type { ServerColumnTotal } from './serverSide';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../dropdown-menu';
import {
  aggregateColumnValues,
  isColumnTotalOn,
  isTotalsRowShown,
  toggleColumnTotal,
  TOTALS_CHOICES_KEY,
  type AggregationType,
  type TotalsChoice,
} from './column-totals';

interface DataTableFooterProps<TData> {
  /** Table id used to persist the per-column totals aggregation choice. */
  tableId: string;
  table: Table<TData>;
  pinnedColumns: {
    left: string[];
    right: string[];
  };
  getColumnWidth: (columnId: string) => number;
  calculateStickyPosition: (
    columnId: string,
    pinnedState: 'left' | 'right' | false
  ) => React.CSSProperties;
  /**
   * Server-paged table: the rows are one page of a larger filtered set. A
   * column total comes from `serverTotals` (the whole filtered set) when the
   * server provides it; otherwise it covers only this page and says so
   * ("Page total"), never an unlabelled page-only sum.
   */
  serverMode?: boolean;
  serverTotals?: Record<string, ServerColumnTotal> | null;
  serverRowCount?: number;
}

type ColumnTotalsMeta<TData> = {
  enableTotalsRow?: boolean;
  totalsDefaultAggregation?: AggregationType;
  /**
   * Optional override to compute totals from a different value than the column accessor.
   * Useful when the cell shows one value (e.g., token amount) but totals should sum another (e.g., USD).
   */
  totalsValueFn?: (row: TData) => number;
  /**
   * Rows of this column may have no value (no live price). The footer then
   * says how many rows its figure covers, and shows a dash when none do.
   */
  totalsMayLackValues?: boolean;
};

const visibleTotalsColumnIdsOf = <TData,>(table: Table<TData>): string[] =>
  table
    .getVisibleLeafColumns()
    .filter((column) =>
      Boolean(
        (column.columnDef.meta as ColumnTotalsMeta<TData> | undefined)
          ?.enableTotalsRow
      )
    )
    .map((column) => column.id);

/**
 * Σ after a column's name in the Columns menu: turns that column's total on or
 * off. Rendered only for columns that can be totalled. Clicks stay on the icon,
 * so they don't toggle the column's visibility.
 */
export function ColumnTotalToggle({
  tableId,
  columnId,
  columnName,
}: {
  tableId: string;
  columnId: string;
  columnName: string;
}) {
  const [choices, setChoices] = useTableCustomState<
    Record<string, TotalsChoice>
  >(tableId, TOTALS_CHOICES_KEY, {});
  const on = isColumnTotalOn(choices, columnId);
  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  return (
    <Tooltip
      tooltip={on ? `Hide ${columnName} total` : `Show ${columnName} total`}
      side="right"
      delay={300}
      // Above the Columns menu it lives in (dropdowns sit at z-[10010]).
      className="z-[10020]"
    >
      <button
        type="button"
        aria-label={on ? `Hide ${columnName} total` : `Show ${columnName} total`}
        aria-pressed={on}
        data-testid={`column-total-toggle-${columnId}`}
        className={clsx(
          'ml-auto pl-3 flex items-center shrink-0 rounded-sm transition-colors',
          on
            ? 'text-primary'
            : 'text-muted-foreground/40 hover:text-muted-foreground'
        )}
        onPointerDown={stop}
        onPointerUp={stop}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            stop(e);
            setChoices(toggleColumnTotal(choices, columnId));
          }
        }}
        onClick={(e) => {
          stop(e);
          setChoices(toggleColumnTotal(choices, columnId));
        }}
      >
        <Sigma className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  );
}

export function DataTableFooter<TData>({
  tableId,
  table,
  pinnedColumns,
  getColumnWidth,
  calculateStickyPosition,
  serverMode = false,
  serverTotals = null,
  serverRowCount,
}: DataTableFooterProps<TData>) {
  // Track aggregation type per column, persisted per-table in local storage so
  // the selection (total, average, min, max) survives remounts and sessions.
  const [columnAggregations, setColumnAggregations] = useTableCustomState<
    Record<string, TotalsChoice>
  >(tableId, TOTALS_CHOICES_KEY, {});

  const setAggregation = (columnId: string, type: TotalsChoice) =>
    setColumnAggregations({ ...columnAggregations, [columnId]: type });

  const visibleTotalsColumnIds = visibleTotalsColumnIdsOf(table);

  // No row when no visible column has a total on.
  if (!isTotalsRowShown(visibleTotalsColumnIds, columnAggregations))
    return null;

  const getAggregationLabel = (type: TotalsChoice): string => {
    switch (type) {
      case 'none':
        return 'None';
      case 'sum':
        return 'Total';
      case 'average':
        return 'Average';
      case 'min':
        return 'Min';
      case 'max':
        return 'Max';
      case 'count':
        return 'Count';
      default:
        return 'Total';
    }
  };

  const calculateAggregation = (
    columnId: string,
    type: AggregationType,
    columnMeta: ColumnTotalsMeta<TData>
  ) =>
    aggregateColumnValues(
      table
        .getFilteredRowModel()
        .rows.map((row) =>
          typeof columnMeta.totalsValueFn === 'function'
            ? columnMeta.totalsValueFn(row.original)
            : row.getValue(columnId)
        ),
      type
    );

  return (
    <tfoot className="bg-background border-t-2 border-border sticky bottom-0 z-20">
      {table.getFooterGroups().map((footerGroup) => (
        <tr key={footerGroup.id} className="border-t border-border">
          {footerGroup.headers.map((header) => {
            const columnId = header.column.id;
            const isPinnedLeft = pinnedColumns.left.includes(columnId);
            const isPinnedRight = pinnedColumns.right.includes(columnId);
            const isPinned = isPinnedLeft
              ? 'left'
              : isPinnedRight
                ? 'right'
                : false;

            // Calculate sticky position for pinned columns
            const stickyPosition = calculateStickyPosition(columnId, isPinned);

            // Get the column definition meta to check for totals support
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const columnDef = header.column.columnDef as any;
            const columnMeta =
              (columnDef.meta as ColumnTotalsMeta<TData> | undefined) ?? {};
            const hasAggregation = Boolean(columnMeta.enableTotalsRow);

            // Determine default aggregation type
            const defaultAggregation =
              columnMeta.totalsDefaultAggregation ??
              (columnDef.aggregationFn === 'mean' ? 'average' : 'sum');

            // Get current aggregation type or default
            const currentAggregation =
              columnAggregations[columnId] ?? defaultAggregation;
            const isNone = currentAggregation === 'none';
            const serverTotal =
              serverMode && currentAggregation === 'sum'
                ? serverTotals?.[columnId]
                : undefined;
            const pageTotal =
              hasAggregation && !serverTotal && !isNone
                ? calculateAggregation(columnId, currentAggregation, columnMeta)
                : undefined;
            const partial =
              columnMeta.totalsMayLackValues &&
              pageTotal &&
              pageTotal.covered > 0 &&
              pageTotal.covered < pageTotal.count
                ? pageTotal
                : undefined;

            return (
              <th
                key={header.id}
                className={clsx(
                  'px-3 py-3 text-xs font-semibold text-foreground text-left overflow-hidden',
                  isPinned === 'left' && 'bg-background border-r border-border',
                  isPinned === 'right' &&
                    'bg-background border-l border-border',
                  !isPinned && 'bg-background'
                )}
                style={{
                  position: isPinned ? 'sticky' : 'relative',
                  ...stickyPosition,
                  zIndex: isPinned ? 10 : 1,
                  width: `${getColumnWidth(columnId)}px`,
                  minWidth: '80px',
                  maxWidth: `${getColumnWidth(columnId)}px`,
                }}
              >
                {header.isPlaceholder ? null : hasAggregation ? (
                  <div className="flex items-center gap-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Badge
                          variant="secondary"
                          className={clsx(
                            'text-xs px-2 py-0.5 h-5 cursor-pointer hover:bg-secondary/80 transition-colors flex items-center gap-1',
                            isNone && 'opacity-50 font-normal'
                          )}
                          data-testid={`footer-aggregation-${columnId}`}
                        >
                          {getAggregationLabel(currentAggregation)}
                          <ChevronDown className="h-3 w-3" />
                        </Badge>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuItem
                          onClick={() => setAggregation(columnId, 'sum')}
                        >
                          Total (Sum)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setAggregation(columnId, 'average')}
                        >
                          Average
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setAggregation(columnId, 'min')}
                        >
                          Minimum
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setAggregation(columnId, 'max')}
                        >
                          Maximum
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setAggregation(columnId, 'none')}
                        >
                          None
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {serverMode &&
                      !isNone &&
                      !(currentAggregation === 'sum' && serverTotals?.[columnId]) && (
                        <Tooltip
                          tooltip={`Only the ${formatCount(
                            table.getRowModel().rows.length
                          )} rows on this page${
                            serverRowCount
                              ? ` of ${formatCount(serverRowCount)}`
                              : ''
                          }. The full filtered set is on our servers.`}
                          side="top"
                          delay={150}
                        >
                          <span
                            className="text-xs font-normal text-muted-foreground whitespace-nowrap cursor-help"
                            data-testid="footer-page-total"
                          >
                            Page
                          </span>
                        </Tooltip>
                      )}
                    {serverMode &&
                      currentAggregation === 'sum' &&
                      serverTotals?.[columnId]?.coverage &&
                      (serverTotals[columnId].coverage?.covered ?? 0) <
                        (serverTotals[columnId].coverage?.count ?? 0) && (
                        <Tooltip
                          tooltip="Some deals could not be priced in USD and are not in this total."
                          side="top"
                          delay={150}
                        >
                          <span
                            className="text-xs font-normal text-muted-foreground whitespace-nowrap cursor-help"
                            data-testid="footer-partial-total"
                          >
                            {formatCount(serverTotals[columnId].coverage?.covered ?? 0)} of{' '}
                            {formatCount(serverTotals[columnId].coverage?.count ?? 0)} priced
                          </span>
                        </Tooltip>
                      )}
                    {partial && (
                      <Tooltip
                        tooltip="Rows without a live price have no value and are not in this figure."
                        side="top"
                        delay={150}
                      >
                        <span
                          className="text-xs font-normal text-muted-foreground whitespace-nowrap cursor-help"
                          data-testid="footer-partial-page-total"
                        >
                          {formatCount(partial.covered)}/{formatCount(partial.count)}
                        </span>
                      </Tooltip>
                    )}
                    {!isNone && (
                    <span>
                      {flexRender(() => {
                        const value = serverTotal
                          ? serverTotal.value
                          : pageTotal?.value;
                        if (
                          value === undefined &&
                          columnMeta.totalsMayLackValues
                        ) {
                          return (
                            <span className="text-muted-foreground">-</span>
                          );
                        }
                        // Use the column's cell formatting if available
                        return columnDef.footerValue
                          ? columnDef.footerValue(value ?? 0)
                          : (value ?? 0).toFixed(2);
                      }, header.getContext())}
                    </span>
                    )}
                  </div>
                ) : null}
              </th>
            );
          })}
        </tr>
      ))}
    </tfoot>
  );
}
