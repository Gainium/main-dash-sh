import { render, screen } from '@testing-library/react';
import { ArrowDown } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import {
  ActivityDetails,
  type ActivityRow,
} from '@/components/activity/ActivityEvent';
import type { BotEvent } from '@/hooks/useBotEvents';
import {
  botEventToActivity,
  joinHeadline,
  orderHeadline,
  orderRoleFromId,
  parseDealProfit,
  parseOrderDescription,
} from '@/lib/activityEvents';

const event = (over: Partial<BotEvent>): BotEvent => ({
  _id: 'e1',
  botId: 'b1',
  botType: 'grid' as BotEvent['botType'],
  userId: 'u1',
  event: 'Order',
  description: '',
  created: '2026-12-17T10:00:00.000Z',
  ...over,
});

describe('parseOrderDescription', () => {
  it('reads side, amount, price, type and role from an order the bot placed', () => {
    const o = parseOrderDescription(
      'Order created, orderId: GRID-RO-8DFetIx0, symbol: BTCUSDT, side: SELL, quantity: 0.00045, price: 45000, type: LIMIT'
    );
    expect(o).toMatchObject({
      orderId: 'GRID-RO-8DFetIx0',
      side: 'SELL',
      action: 'placed',
      qty: 0.00045,
      price: 45000,
      orderType: 'LIMIT',
      role: 'Grid order',
      reduceOnly: false,
    });
    expect(o?.value).toBeCloseTo(20.25);
  });

  it('keeps a market order without a price and reads reduce-only on futures', () => {
    const o = parseOrderDescription(
      'Order created, orderId: D-TP-abc, symbol: ETHUSDT, side: BUY, quantity: 2, price: undefined, type: MARKET, reduce: true, position side: SHORT'
    );
    expect(o).toMatchObject({
      side: 'BUY',
      price: null,
      value: null,
      orderType: 'MARKET',
      role: 'Closing order',
      reduceOnly: true,
    });
  });

  it('reads a fill by id, and nothing from other text', () => {
    expect(parseOrderDescription('Order filled: D-BO-xyz')).toMatchObject({
      orderId: 'D-BO-xyz',
      action: 'filled',
      side: null,
      role: 'Base order',
    });
    expect(parseOrderDescription('Order cancelled.')).toBeNull();
  });
});

describe('order roles and headlines', () => {
  it('maps only known id prefixes', () => {
    expect(orderRoleFromId('D-RO-1')).toBe('DCA order');
    expect(orderRoleFromId('D-ROA-1')).toBeNull();
    expect(orderRoleFromId('abc')).toBeNull();
  });

  it('says what happened in plain words', () => {
    expect(orderHeadline('BUY', 'filled')).toBe('Buy filled');
    expect(orderHeadline('SELL', 'partial')).toBe('Sell partially filled');
    expect(orderHeadline(null, 'placed')).toBe('Order placed');
    expect(joinHeadline('Deal', 'Closed')).toBe('Deal closed');
    expect(joinHeadline('Bot warning', 'Warning')).toBe('Bot warning');
    expect(joinHeadline('Webhook', 'UUID viewed')).toBe('Webhook UUID viewed');
    expect(joinHeadline('Order', 'Buy Filled')).toBe('Order buy filled');
  });
});

describe('botEventToActivity', () => {
  it('turns a placed order into order facts without repeating the raw text', () => {
    const a = botEventToActivity(
      event({
        description:
          'Order created, orderId: D-TP-gb3dd, symbol: BTCUSDT, side: SELL, quantity: 0.001, price: 46000, type: LIMIT',
      })
    );
    expect(a.title).toBe('Sell placed');
    expect(a.variant).toBe('loss');
    expect(a.order?.qty).toBe(0.001);
    expect(a.text).toBeUndefined();
    expect(a.orderId).toBe('D-TP-gb3dd');
  });

  it('gives a deal close its P&L, coloured by sign', () => {
    expect(parseDealProfit('Deal closed, id: 1, profit: -12.06$')).toBe(-12.06);
    const a = botEventToActivity(
      event({
        event: 'Deal',
        description: 'Deal closed, id: 6b10, profit: -12.062260969507385$',
      })
    );
    expect(a.title).toBe('Deal closed');
    expect(a.pnl).toBeCloseTo(-12.0623);
    expect(a.variant).toBe('loss');
  });

  it('keeps an unknown close P&L as text', () => {
    const a = botEventToActivity(
      event({
        event: 'Deal',
        description:
          'Deal closed, id: 1, profit: unknown - the exchange did not report the fills that closed the position',
      })
    );
    expect(a.pnl).toBeUndefined();
    expect(a.text).toContain('profit: unknown');
  });

  it('shows warnings and errors as written', () => {
    const w = botEventToActivity(
      event({
        event: 'Warning',
        type: 'warning',
        description: 'List "AI coins": not traded on this exchange',
      })
    );
    expect(w.title).toBe('Warning');
    expect(w.text).toBe('List "AI coins": not traded on this exchange');
    const e = botEventToActivity(
      event({
        event: 'Order error',
        type: 'error',
        description: 'Error: Not enough balance (BTCUSDT)',
      })
    );
    expect(e.title).toBe('Order error');
    expect(e.variant).toBe('error');
    expect(e.text).toBe('Error: Not enough balance (BTCUSDT)');
  });
});

describe('ActivityDetails', () => {
  const row = (over: Partial<ActivityRow>): ActivityRow => ({
    id: 'r1',
    created: 0,
    icon: ArrowDown,
    variant: 'loss',
    title: 'Sell placed',
    symbol: 'BTCUSDT',
    ...over,
  });

  it('renders the order line with the coin, the price and its kind', () => {
    render(
      <ActivityDetails
        row={row({
          order: {
            side: 'SELL',
            action: 'placed',
            qty: 0.00045,
            price: 45000,
            value: 20.25,
            orderType: 'LIMIT',
            role: 'Grid order',
          },
        })}
      />
    );
    expect(screen.getByText(/BTC$/)).toBeTruthy();
    expect(screen.getByText(/@ 45,000/)).toBeTruthy();
    expect(screen.getByText('Limit')).toBeTruthy();
    expect(screen.getByText('Grid order')).toBeTruthy();
  });

  it('renders a close P&L with a sign', () => {
    render(<ActivityDetails row={row({ pnl: 12.5, variant: 'profit' })} />);
    expect(screen.getByText('+$12.50')).toBeTruthy();
  });
});
