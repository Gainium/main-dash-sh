/**
 * Spec 206: the order timeline names a closing order for what it was, in the
 * Role column and in the activity view.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  OrderTimeline,
  type OrderTimelineRow,
} from '@/components/trades/OrderTimeline';
import { GraphQlQuery } from '@/lib/api';
import * as activityEvents from '@/lib/activityEvents';

const feed = vi.hoisted(() => ({ rows: [] as unknown[] }));

vi.mock('@/hooks/useGraphQL', () => {
  const answer = {
    isFetching: false,
    data: { status: 'OK', data: { rows: feed.rows, next: null } },
  };
  return { useGraphQL: () => answer };
});
vi.mock('@/hooks/useAccountTimeZone', () => ({
  useAccountTimeZone: () => 'UTC',
}));
const noPrices = vi.hoisted(() => [] as unknown[]);
vi.mock('@/hooks/useLatestPrices', () => ({
  useLatestPrices: () => noPrices,
}));
// Both views of every row, without the table around them.
vi.mock('@/components/activity/activityTimelineItem', () => ({
  activityTimelineItem: (row: { order: { role: string } }) => row.order.role,
}));
type Row = { id: string };
type Column = {
  accessorKey?: string;
  cell: (c: { row: { original: Row } }) => ReactNode;
};
vi.mock('@/components/ui/data-table/data-table', () => ({
  DataTable: (p: {
    columns: Column[];
    data: Row[];
    timelineView: { item: (r: Row) => ReactNode };
  }) => {
    const role = p.columns.find((c) => c.accessorKey === 'typeOrder');
    return p.data.map((r) => (
      <div key={r.id}>
        <div data-testid={`${r.id}-table`}>
          {role?.cell({ row: { original: r } })}
        </div>
        <div data-testid={`${r.id}-activity`}>{p.timelineView.item(r)}</div>
      </div>
    ));
  },
}));

const fill = (id: string, over: Partial<OrderTimelineRow>) => ({
  id,
  time: 1,
  botId: 'b',
  botName: '',
  botKind: 'dca',
  symbol: 'BTCUSDT',
  baseAsset: 'BTC',
  quoteAsset: 'USDT',
  side: 'BUY',
  type: 'MARKET',
  typeOrder: 'dealTP',
  sl: null,
  reduceFunds: false,
  status: 'FILLED',
  partial: false,
  price: 1,
  qty: 1,
  value: 1,
  fee: null,
  feeQuote: null,
  slippageBps: null,
  ...over,
});

const CASES: [string, Partial<OrderTimelineRow>, string][] = [
  ['stop-loss', { sl: true }, 'Stop loss'],
  ['take-profit', { sl: false }, 'Take profit'],
  ['unknown', { sl: null }, 'Closing order'],
  ['reduction', { reduceFunds: true }, 'Reduce'],
  ['reduction-with-sl', { reduceFunds: true, sl: true }, 'Reduce'],
  ['base', { typeOrder: 'dealStart' }, 'Base order'],
  ['dca', { typeOrder: 'dealRegular' }, 'DCA order'],
  ['standalone-reduce', { typeOrder: 'br' }, 'Reduce'],
  ['liquidation', { typeOrder: 'liquidation' }, 'Liquidation'],
  ['unmapped', { typeOrder: 'someNewType' }, 'someNewType'],
];
feed.rows.push(...CASES.map(([id, over]) => fill(id, over)));

afterEach(cleanup);

describe('spec 206: the role of a fill', () => {
  it.each(CASES)('§1.1 §1.2 %s, in both views', (id, _over, label) => {
    render(<OrderTimeline paperContext={false} />);
    for (const view of ['table', 'activity']) {
      expect(
        within(screen.getByTestId(`${id}-${view}`)).getByText(label)
      ).toBeTruthy();
    }
  });

  it('§1.1 a row from a backend that states no flag is not given a guess', () => {
    expect(activityEvents.fillRoleLabel({ typeOrder: 'dealTP' })).toBe(
      'Closing order'
    );
  });

  it('§1.3 the timeline query asks for the flags', () => {
    const { query } = GraphQlQuery.getOrderTimeline({});
    expect(query).toMatch(/^\s*sl$/m);
    expect(query).toMatch(/^\s*reduceFunds$/m);
  });
});
