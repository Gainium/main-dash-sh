/**
 * Runner: Vitest (jsdom) —
 * `NODE_ENV=development npx vitest run core/tests/dataTableMobileDefaultView.vitest.test.tsx`
 * (from the parent repo).
 *
 * `mobileDefaultView` lets a wide table (the dashboard's Latest orders,
 * Portfolio balances, Screener widgets) open as cards on a phone-width screen
 * and stay a table on desktop, until the user picks a view with the toggle.
 * The fallback card (no `cardComponent`) shows every visible column, the first
 * as its heading and the rest as label / value rows.
 */
import React from 'react';
import { describe, expect, test, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/ui/data-table/data-table';
import { useTablePreferencesStore } from '@/stores/tablePreferencesStore';

type Row = { id: string; a: number; b: string; c: number; d: number; e: string; f: string };
const rows: Row[] = [{ id: 'BTC', a: 1, b: 'two', c: 3, d: 4, e: 'five', f: 'six' }];
const columns: ColumnDef<Row, unknown>[] = [
  { accessorKey: 'id', header: 'PAIR' },
  { accessorKey: 'a', header: 'A' },
  { accessorKey: 'b', header: 'B' },
  { accessorKey: 'c', header: 'C' },
  { accessorKey: 'd', header: 'D' },
  { accessorKey: 'e', header: 'E' },
  { accessorKey: 'f', header: 'LAST COLUMN' },
];

const settle = (ms = 50) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

let phone = false;
beforeEach(() => {
  useTablePreferencesStore.getState().resetAllPreferences();
  (globalThis as Record<string, unknown>).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((q: string) => ({
    matches: phone && q.includes('max-width: 767px'),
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

const renderTable = () =>
  render(
    <DataTable
      tableId="mobile-default-view-test"
      columns={columns}
      data={rows}
      enableCardView
      mobileDefaultView="cards"
    />
  );

describe('DataTable mobileDefaultView', () => {
  test('a phone-width screen opens the table as cards', async () => {
    phone = true;
    const { container } = renderTable();
    await settle();
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('.masonry-grid')).not.toBeNull();
  });

  test('desktop keeps the table', async () => {
    phone = false;
    const { container } = renderTable();
    await settle();
    expect(container.querySelector('table')).not.toBeNull();
  });

  test('a view the user picked wins over the phone default', async () => {
    phone = true;
    useTablePreferencesStore
      .getState()
      .setViewMode('mobile-default-view-test', 'table');
    const { container } = renderTable();
    await settle();
    expect(container.querySelector('table')).not.toBeNull();
  });

  test('the fallback card shows every visible column, not just five', async () => {
    phone = true;
    const { container } = renderTable();
    await settle();
    const card = container.querySelector('.masonry-grid') as HTMLElement;
    expect(card.textContent).toContain('BTC');
    expect(card.textContent).toContain('LAST COLUMN');
    expect(card.textContent).toContain('six');
  });
});
