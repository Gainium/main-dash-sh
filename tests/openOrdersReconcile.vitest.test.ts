// An open-order list drops orders a complete, freshly fetched snapshot no
// longer returns (a cancel or fill event the page missed), and keeps orders
// updated after the snapshot was taken.
import { beforeEach, describe, expect, it } from 'vitest';
import { useOrderStore } from '../src/stores/live/orderStore';
import type { OrderData } from '../src/types';

const BOT = 'bot-1';
const order = (clientOrderId: string, updateTime: number) =>
  ({ clientOrderId, status: 'NEW', price: '1', side: 'SELL', updateTime }) as unknown as OrderData;

describe('reconcileOpenOrders', () => {
  beforeEach(() => {
    useOrderStore.setState({ orders: { new: {}, filled: {} } });
  });

  it('drops stored open orders the snapshot no longer returns', () => {
    const snapshotAt = 1_000_000_000;
    const old = snapshotAt - 10 * 60 * 1000;
    useOrderStore
      .getState()
      .updateOrders(BOT, [order('cancelled-missed', old), order('live', old)], 'new');

    useOrderStore.getState().reconcileOpenOrders(BOT, ['live'], snapshotAt);

    expect(Object.keys(useOrderStore.getState().orders.new[BOT] ?? {})).toEqual(['live']);
  });

  it('keeps an order updated after the snapshot (placed while it was in flight)', () => {
    const snapshotAt = 1_000_000_000;
    useOrderStore
      .getState()
      .updateOrders(BOT, [order('placed-after', snapshotAt + 5_000)], 'new');

    useOrderStore.getState().reconcileOpenOrders(BOT, [], snapshotAt);

    expect(Object.keys(useOrderStore.getState().orders.new[BOT] ?? {})).toEqual(['placed-after']);
  });

  it('leaves other bots and filled orders alone', () => {
    const snapshotAt = 1_000_000_000;
    const old = snapshotAt - 10 * 60 * 1000;
    const s = useOrderStore.getState();
    s.updateOrders('other-bot', [order('o', old)], 'new');
    s.updateOrders(BOT, [order('f', old)], 'filled');

    useOrderStore.getState().reconcileOpenOrders(BOT, [], snapshotAt);

    const after = useOrderStore.getState().orders;
    expect(Object.keys(after.new['other-bot'] ?? {})).toEqual(['o']);
    expect(Object.keys(after.filled[BOT] ?? {})).toEqual(['f']);
  });
});
