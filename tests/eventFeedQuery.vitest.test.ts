import { describe, expect, it } from 'vitest';

import {
  dateRangeOfColumn,
  eventFeedFilterStatus,
  eventFeedQueryFromTable,
} from '@/lib/eventFeedQuery';

const opts = {
  typeOptions: [
    { value: 'orders', label: 'Orders' },
    { value: 'errors', label: 'Errors' },
    { value: 'warnings', label: 'Warnings' },
  ],
  pairOptions: [
    { value: 'BTCUSDT', label: 'BTC/USDT' },
    { value: 'ETHUSDT', label: 'ETH/USDT' },
  ],
  timeZone: 'UTC',
  multiPair: true,
};

const q = (
  columnFilters: { id: string; value: unknown }[],
  globalFilter = ''
) => ({
  pageIndex: 2,
  pageSize: 25,
  sorting: [],
  columnFilters,
  globalFilter,
});

describe('eventFeedQueryFromTable', () => {
  it('maps page, search, types and pairs by label', () => {
    const r = eventFeedQueryFromTable(
      q(
        [
          {
            id: 'event',
            value: [{ operator: 'isAnyOf', value: ['Errors', 'Warnings'] }],
          },
          { id: 'pair', value: [{ operator: 'isAnyOf', value: ['ETH/USDT'] }] },
        ],
        ' boom '
      ),
      opts
    );
    expect(r).toEqual({
      page: 2,
      pageSize: 25,
      search: 'boom',
      types: ['errors', 'warnings'],
      symbols: ['ETHUSDT'],
    });
  });

  it('turns "none of" into the remaining choices', () => {
    const r = eventFeedQueryFromTable(
      q([
        { id: 'event', value: [{ operator: 'isNoneOf', value: ['Orders'] }] },
      ]),
      opts
    );
    expect(r.types).toEqual(['errors', 'warnings']);
  });

  it('turns a date range into inclusive epoch bounds', () => {
    const r = eventFeedQueryFromTable(
      q([
        {
          id: 'time',
          value: [{ operator: 'between', value: ['2026-12-01', '2026-12-02'] }],
        },
      ]),
      opts
    );
    expect(r.from).toBe(Date.UTC(2026, 11, 1));
    expect(r.to).toBe(Date.UTC(2026, 11, 3) - 1);
  });

  it('marks several pairs unavailable when the server takes only one', () => {
    const f = { operator: 'isAnyOf', value: ['BTC/USDT', 'ETH/USDT'] };
    expect(
      eventFeedFilterStatus('pair', f, { ...opts, multiPair: false })
    ).toBe('unavailable');
    expect(eventFeedFilterStatus('pair', f, opts)).toBe('applied');
    expect(eventFeedFilterStatus('description', f, opts)).toBe('unavailable');
  });
});

describe('dateRangeOfColumn', () => {
  it('reads only the named column', () => {
    expect(
      dateRangeOfColumn(
        [
          {
            id: 'time',
            value: [{ operator: 'onOrAfter', value: '2026-12-01' }],
          },
          {
            id: 'other',
            value: [{ operator: 'onOrBefore', value: '2026-12-05' }],
          },
        ],
        'time',
        'UTC'
      )
    ).toEqual({ from: Date.UTC(2026, 11, 1) });
  });
});
