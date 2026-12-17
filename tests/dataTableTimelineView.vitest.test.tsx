/**
 * Runner: Vitest (jsdom) —
 * `NODE_ENV=development npx vitest run core/tests/dataTableTimelineView.vitest.test.tsx`
 * (from the parent repo).
 *
 * `timelineView` gives a DataTable a timeline view: its rows as timeline
 * items, in the table's order, with a day separator wherever the day changes.
 * The view toggle offers it; a saved view the table no longer offers falls
 * back to the table. `withDaySeparators` is the shared day grouping the
 * notification views use too.
 */
import React from 'react';
import { describe, expect, test, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  DataTable,
  type DataTableTimelineView,
} from '@/components/ui/data-table/data-table';
import {
  timelineDayLabel,
  withDaySeparators,
} from '@/components/ui/timelineDays';
import { useTablePreferencesStore } from '@/stores/tablePreferencesStore';

type Row = { id: string; name: string; at: number };
const DAY = 24 * 60 * 60 * 1000;
const noon = new Date();
noon.setHours(12, 0, 0, 0);
const today = noon.getTime();
const rows: Row[] = [
  { id: '1', name: 'First fill', at: today },
  { id: '2', name: 'Second fill', at: today - 60_000 },
  { id: '3', name: 'Yesterday fill', at: today - DAY },
];
const columns: ColumnDef<Row, unknown>[] = [
  { accessorKey: 'name', header: 'Name' },
];
const timelineView: DataTableTimelineView<Row> = {
  item: (r) => ({ id: r.id, title: r.name, timestamp: '' }),
  time: (r) => r.at,
};

const settle = (ms = 50) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

beforeEach(() => {
  useTablePreferencesStore.getState().resetAllPreferences();
  (globalThis as Record<string, unknown>).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const TABLE_ID = 'timeline-view-test';
const renderTable = (props: Partial<React.ComponentProps<typeof DataTable<Row, unknown>>> = {}) =>
  render(
    <DataTable<Row, unknown>
      tableId={TABLE_ID}
      columns={columns}
      data={rows}
      timelineView={timelineView}
      {...props}
    />
  );

describe('withDaySeparators', () => {
  test('puts one separator before each day, keeping row order', () => {
    const items = withDaySeparators(
      rows,
      (r) => r.at,
      (r) => ({ id: r.id, title: r.name, timestamp: '' })
    );
    expect(items.map((i) => (i.isDaySeparator ? 'day' : i.id))).toEqual([
      'day',
      '1',
      '2',
      'day',
      '3',
    ]);
    expect(items[0]?.title).toBe(timelineDayLabel(today));
  });

  test('shows the year only for another year', () => {
    expect(timelineDayLabel(today)).not.toContain(
      String(new Date().getFullYear())
    );
    expect(timelineDayLabel(Date.UTC(2001, 5, 15))).toContain('2001');
  });
});

describe('DataTable timelineView', () => {
  test('opens as a table and offers the timeline', async () => {
    const { container, getAllByTitle } = renderTable();
    await settle();
    expect(container.querySelector('table')).not.toBeNull();
    expect(getAllByTitle('Switch to timeline view').length).toBeGreaterThan(0);
  });

  test('the toggle shows the rows as a timeline with day separators', async () => {
    const { container, getAllByTitle } = renderTable();
    await settle();
    fireEvent.click(getAllByTitle('Switch to timeline view')[0] as HTMLElement);
    await settle();
    expect(container.querySelector('table')).toBeNull();
    const text = container.textContent ?? '';
    expect(text).toContain('First fill');
    expect(text).toContain('Yesterday fill');
    expect(text).toContain(timelineDayLabel(today));
    expect(text).toContain(timelineDayLabel(today - DAY));
    expect(useTablePreferencesStore.getState().preferences[TABLE_ID]?.viewMode).toBe(
      'timeline'
    );
  });

  test('a row without its own click opens onRowClick', async () => {
    const clicked: string[] = [];
    const { getAllByTitle, getByText } = renderTable({
      defaultView: 'timeline',
      onRowClick: (r) => clicked.push(r.id),
    });
    await settle();
    expect(getAllByTitle('Switch to table view').length).toBeGreaterThan(0);
    fireEvent.click(getByText('Second fill'));
    expect(clicked).toEqual(['2']);
  });

  test('a saved timeline view falls back to the table when not offered', async () => {
    useTablePreferencesStore.getState().setViewMode(TABLE_ID, 'timeline');
    const { container } = renderTable({ timelineView: undefined });
    await settle();
    expect(container.querySelector('table')).not.toBeNull();
  });

  test('with cards and timeline the toggle is a menu of views', async () => {
    const { getAllByTitle } = renderTable({ enableCardView: true });
    await settle();
    expect(getAllByTitle('Change view').length).toBeGreaterThan(0);
  });
});
