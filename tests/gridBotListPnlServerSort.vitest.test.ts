/**
 * Spec 175 (main-dash-redesign specs/): large accounts sort the grid bot list by
 * Net P&L on the server, and the visible page reads in the order of the live
 * values on screen. Unrealized P&L does the same on `liveStats.unrealizedPnl`,
 * which main-app saves with the grid live stats (main-app-sh spec 327).
 *
 * Run from the parent: NODE_ENV=development npx vitest run core/tests/gridBotListPnlServerSort.vitest.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  createTable,
  getCoreRowModel,
  getSortedRowModel,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { resortsServerPage, withServerFields } from '@/components/ui/data-table/serverSide';
import { tableQueryToServerBotQuery, toBotDataGridInput } from '@/lib/botList/serverBotQuery';
import { DCA_BOT_SERVER_FIELDS, GRID_BOT_SERVER_FIELDS } from '@/lib/botList/botListServerFields';

describe('spec 175: grid list P&L columns sort on the server', () => {
  it('§2.1 Net P&L (valueChange) sorts by the stored liveStats.valueChange, live', () => {
    expect(GRID_BOT_SERVER_FIELDS.valueChange).toEqual({ sort: 'liveStats.valueChange', liveSort: true });
  });

  it('§2.2 Unrealized P&L sorts by the stored liveStats.unrealizedPnl, live; biggest losses first', () => {
    expect(GRID_BOT_SERVER_FIELDS.unrealizedPnl).toEqual({ sort: 'liveStats.unrealizedPnl', liveSort: true });
    const q = tableQueryToServerBotQuery(
      { pageIndex: 0, pageSize: 50, sorting: [{ id: 'unrealizedPnl', desc: false }], columnFilters: [], globalFilter: '' },
      GRID_BOT_SERVER_FIELDS
    );
    expect(toBotDataGridInput(q).sortModel).toEqual([{ field: 'liveStats.unrealizedPnl', sort: 'desc' }]);
    const columns = withServerFields<ColumnDef<{ id: string }>>([{ id: 'unrealizedPnl' }], GRID_BOT_SERVER_FIELDS);
    expect(resortsServerPage([{ id: 'unrealizedPnl', desc: false }], columns)).toBe(true);
  });

  it('§2.3 biggest losses first: ascending Net P&L goes to the server inverted', () => {
    const q = tableQueryToServerBotQuery(
      { pageIndex: 0, pageSize: 50, sorting: [{ id: 'valueChange', desc: false }], columnFilters: [], globalFilter: '' },
      GRID_BOT_SERVER_FIELDS
    );
    expect(q.sort).toEqual({ field: 'liveStats.valueChange', direction: 'asc' });
    expect(toBotDataGridInput(q).sortModel).toEqual([{ field: 'liveStats.valueChange', sort: 'desc' }]);
  });

  it('§2.4 the returned page is re-ordered by the live value on screen', () => {
    type Row = { id: string; live: number };
    // server order (by the value saved up to a minute ago); live values disagree
    const page: Row[] = [
      { id: 'a', live: -40 },
      { id: 'b', live: -90 },
      { id: 'c', live: -10 },
    ];
    const columns = withServerFields<ColumnDef<Row>>(
      [{ id: 'valueChange', accessorFn: (r) => r.live }],
      GRID_BOT_SERVER_FIELDS
    );
    const sorting: SortingState = [{ id: 'valueChange', desc: false }];
    expect(resortsServerPage(sorting, columns)).toBe(true);
    const table = createTable<Row>({
      data: page,
      columns,
      state: { sorting },
      onStateChange: () => {},
      renderFallbackValue: null,
      getCoreRowModel: getCoreRowModel(),
      getSortedRowModel: getSortedRowModel(),
      manualPagination: true,
      manualSorting: !resortsServerPage(sorting, columns),
    });
    expect(table.getRowModel().rows.map((r) => r.original.id)).toEqual(['b', 'a', 'c']);
  });

  it('§2.5 the grid map gains exactly the Net P&L and Unrealized P&L columns', () => {
    expect(Object.keys(GRID_BOT_SERVER_FIELDS).sort()).toEqual(
      ['budget', 'created', 'name', 'status', 'totalProfit', 'unrealizedPnl', 'valueChange'].sort()
    );
  });

  it('§3 DCA / Combo sort Unrealized P&L on the computed key, not a stored field (main-app-sh spec 330)', () => {
    expect(DCA_BOT_SERVER_FIELDS.unPnl).toEqual({ sort: 'liveUnrealizedPnl', liveSort: true });
    expect(Object.keys(DCA_BOT_SERVER_FIELDS).sort()).toEqual(
      ['created', 'deals', 'name', 'status', 'strategy', 'totalProfitUsd', 'unPnl'].sort()
    );
  });
});
