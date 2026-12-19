/**
 * Runner note: Vitest (jsdom), run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/gridChartLiveOrdersOnlyOpen.vitest.test.tsx`
 *
 * Spec 195 §1.6 (parent repo `specs/195.grid-edit-preview-anchor-and-live-overlay.md`).
 *
 * The grid chart draws the order store's `new` bucket as live "Buy"/"Sell"
 * lines. The backend's getBotOrders answers every status other than 'NEW'
 * with FILLED orders, so an order list fetched with any other status ('open',
 * 'completed', '') must not land in `new` — it did, and every past fill was
 * drawn as a live order, stacked several deep per level.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import { BotTypesEnum, type OrderData } from '@/types';
import { useOrderStore } from '@/stores/live';
import { useBotOrders } from '@/hooks/useBotOrders';
import { toLiveOrderLines } from '@/components/widgets/bots/liveOrderOverlay';
import { gridOrdersQueryStatus } from '@/hooks/bots/grid/useGridPage';

const BOT = 'grid-1';

const order = (
  id: string,
  status: string,
  side: 'BUY' | 'SELL',
  price: string,
  qty: string,
  t = 1_000
): OrderData =>
  ({
    clientOrderId: id,
    botId: BOT,
    typeOrder: 'regular',
    status,
    side,
    price,
    origQty: qty,
    executedQty: status === 'FILLED' ? qty : '0',
    time: t,
    transactTime: t,
    updateTime: t,
    symbol: 'LINK-USD',
    baseAsset: 'LINK',
    quoteAsset: 'USD',
    exchange: 'coinbase',
    type: 'LIMIT',
  }) as unknown as OrderData;

// The current cycle's fills: several at each level, as on a busy grid bot.
const filled: OrderData[] = [
  order('F-1', 'FILLED', 'SELL', '7.788', '20'),
  order('F-2', 'FILLED', 'SELL', '7.788', '20'),
  order('F-3', 'FILLED', 'BUY', '7.748', '20.01'),
  order('F-4', 'FILLED', 'BUY', '7.748', '20.01'),
  order('F-5', 'FILLED', 'SELL', '7.828', '20.31'),
];
const open: OrderData[] = [
  order('N-1', 'NEW', 'BUY', '7.708', '20.04'),
  order('N-2', 'NEW', 'SELL', '7.828', '20.03'),
  order('P-1', 'PARTIALLY_FILLED', 'SELL', '7.868', '20.06'),
];

// Answers like main-app's getBotOrders: 'NEW' → NEW + PARTIALLY_FILLED,
// anything else → FILLED.
const results = new Map<string, unknown>();
const ok = (data: unknown) => ({
  data: { status: 'OK', reason: null, data, __fetchedAt: Date.now() },
  isLoading: false,
  isError: false,
  error: null,
  refetch: async () => undefined,
});
vi.mock('@/hooks/useGraphQL', () => ({
  useGraphQL: (
    key: string,
    gql: { variables?: { input?: { page?: number; status?: string } } }
  ) => {
    const input = gql.variables?.input ?? {};
    const k = `${key}:${input.status}:${input.page}`;
    if (!results.has(k)) {
      const rows = input.status === 'NEW' ? open : filled;
      results.set(k, ok({ orders: rows, total: rows.length, page: 0 }));
    }
    return results.get(k);
  },
}));

const settle = async (ms = 500) => {
  for (let t = 0; t < ms; t += 25) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
  }
};

const ids = (bucket?: Record<string, OrderData>) =>
  Object.keys(bucket ?? {}).sort();

describe('Grid chart live orders are open orders only (spec 195 §1.6)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    results.clear();
    useOrderStore.setState({
      orders: { new: {}, filled: {} },
      _hasHydrated: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      root = createRoot(container);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const mountWith = (status: string | undefined) => {
    const Harness = () => {
      useBotOrders(BOT, BotTypesEnum.grid, status ? { status } : {});
      return null;
    };
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(Harness)));
    });
  };

  for (const status of ['open', 'completed', undefined]) {
    it(`§1.6a a fetch with status ${JSON.stringify(status)} files its FILLED answer as filled, not open`, async () => {
      mountWith(status);
      await settle();
      const { orders } = useOrderStore.getState();
      expect(ids(orders.new[BOT])).toEqual([]);
      expect(ids(orders.filled[BOT])).toEqual(['F-1', 'F-2', 'F-3', 'F-4', 'F-5']);
    });
  }

  it('§1.6b a fill already stored as open (older session) leaves the open bucket once fetched as FILLED', async () => {
    useOrderStore.setState({
      orders: { new: { [BOT]: { 'F-1': filled[0] as OrderData, 'N-1': open[0] as OrderData } }, filled: {} },
    });
    mountWith('completed');
    await settle();
    const { orders } = useOrderStore.getState();
    expect(ids(orders.new[BOT])).toEqual(['N-1']);
    expect(ids(orders.filled[BOT])).toContain('F-1');
  });

  it('§1.6c the open-order fetch keeps NEW and PARTIALLY_FILLED orders open', async () => {
    mountWith('NEW');
    await settle();
    expect(ids(useOrderStore.getState().orders.new[BOT])).toEqual(['N-1', 'N-2', 'P-1']);
  });

  it('§1.6d the grid page asks the backend for what each tab names', () => {
    expect(gridOrdersQueryStatus('open')).toBe('NEW');
    expect(gridOrdersQueryStatus('completed')).toBe('FILLED');
  });

  it('§1.6e only NEW / PARTIALLY_FILLED orders become live chart lines', () => {
    const record = Object.fromEntries(
      [...filled, ...open].map((o) => [o.clientOrderId, o])
    );
    const lines = toLiveOrderLines(record);
    expect(lines.map((l) => `${l.label} ${l.qty} @ ${l.price}`).sort()).toEqual([
      'Buy 20.04 @ 7.708',
      'Sell 20.03 @ 7.828',
      'Sell 20.06 @ 7.868',
    ]);
  });
});
