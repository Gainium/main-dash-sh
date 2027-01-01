/**
 * Runner note: renders real components in jsdom, so it is a Vitest file. Run
 * from the parent: `npx vitest run core/tests/adaptiveCloseCut.vitest.test.tsx`.
 *
 * Adaptive Close sells what the exchange balance allows when it is too low to
 * close the whole deal. The backend records the intended and the actual size
 * on the order (`acBefore` / `acAfter`) and on the deal (`ac`); the dashboard
 * must show when a close was cut, and nothing otherwise.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import { queryClient } from '@/lib/queryClient';
import { adaptiveCloseCutText } from '@/lib/utils/adaptiveCloseCut';
import { dcaDealToOpenTrade } from '@/lib/utils/dcaDealToOpenTrade';
import { comboDealToOpenTrade } from '@/lib/utils/comboDealToOpenTrade';
import { orderDataToViewOrder } from '@/utils/orders/viewOrder';
import { DEFAULT_EXPERIMENTAL_TOGGLES } from '@/utils/bots/dca/experimental-toggles';
import { AdaptiveCloseCutBadge } from '@/components/trades/AdaptiveCloseCutBadge';
import { DealActionsContext } from '@/features/deals/actions/dealActionsContext';
import { TradeDetailContent } from '@/components/trades/TradeDetailContent';
import { TradeCard } from '@/components/trades/TradeCard';
import { DealOrdersDialog } from '@/components/widgets/shared/DealOrdersDialog';
import type { DCADeals, OrderData } from '@/types';

vi.mock('@/contexts/ExchangeDataContext', async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  useExchangeDataContext: () => ({}),
  useTradingPairsFromContext: () => ({ pairsByExchange: {} }),
  useExchangesFromContext: () => ({ exchanges: [] }),
  useTransformedExchangesFromContext: () => ({ exchanges: [] }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TEXT = 'Reduced by Adaptive Close: 42.1 of 58.7 (-28%)';
const ICON = '[data-testid="adaptive-close-cut"]';

describe('adaptiveCloseCutText (spec 222 §3.2)', () => {
  it('names the intended size, the actual size and the percent', () => {
    expect(adaptiveCloseCutText(58.7, 42.1)).toBe(TEXT);
  });
  it.each([
    [null, null],
    [undefined, undefined],
    [58.7, null],
    [null, 42.1],
    [58.7, 58.7],
    [42.1, 58.7],
    [0, 0],
    [NaN, 1],
    [58.7, NaN],
  ])('shows nothing for %s -> %s', (before, after) => {
    expect(adaptiveCloseCutText(before, after)).toBeNull();
  });
  it('keeps small sizes readable and never rounds a partial close to 100%', () => {
    expect(adaptiveCloseCutText(0.00005, 0.00002)).toBe(
      'Reduced by Adaptive Close: 0.00002 of 0.00005 (-60%)'
    );
    expect(adaptiveCloseCutText(1000, 999)).toBe(
      'Reduced by Adaptive Close: 999 of 1000 (less than 1%)'
    );
    expect(adaptiveCloseCutText(1000, 1)).toContain('(-99%)');
    expect(adaptiveCloseCutText(10, 0)).toContain('0 of 10 (-100%)');
  });
});

describe('Adaptive Close setting (spec 222 §3.1)', () => {
  it('says what the setting does', () => {
    expect(
      DEFAULT_EXPERIMENTAL_TOGGLES.find((t) => t.id === 'adaptiveClose')?.description
    ).toBe(
      'If your exchange balance is too low to close the whole deal, closes as much as the available balance allows. The rest is not closed.'
    );
  });
});

const rawDeal = {
  _id: 'deal-1',
  botName: 'Bot',
  status: 'closed',
  strategy: 'LONG',
  exchange: 'binance',
  exchangeUUID: 'ex-1',
  symbol: { symbol: 'XUSDT', baseAsset: 'X', quoteAsset: 'USDT' },
  createTime: Date.now() - 3_600_000,
  closeTime: Date.now(),
  levels: { complete: 1, all: 1 },
  profit: { total: 24.28, totalUsd: 24.28, pureBase: 0, pureQuote: 24.28 },
  usage: { current: { base: 0, quote: 13 }, max: { base: 0, quote: 13 }, currentUsd: 13 },
  settings: { futures: false, coinm: false },
  ac: { before: 58.7, after: 42.1 },
} as unknown as DCADeals;

const rawOrder = (side: 'BUY' | 'SELL', acBefore?: number, acAfter?: number) =>
  ({
    clientOrderId: `o-${side}`,
    symbol: 'XUSDT',
    baseAsset: 'X',
    quoteAsset: 'USDT',
    side,
    status: 'FILLED',
    typeOrder: 'dealTP',
    price: '0.6415',
    origQty: '42.1',
    executedQty: '42.1',
    updateTime: Date.now(),
    acBefore,
    acAfter,
  }) as unknown as OrderData;

describe('view mappings carry the cut (spec 222 §3.3, §3.4)', () => {
  it('deal mappers', () => {
    expect(dcaDealToOpenTrade(rawDeal).ac).toEqual(rawDeal.ac);
    expect(comboDealToOpenTrade(rawDeal as never).ac).toEqual(rawDeal.ac);
  });
  it.each(['BUY', 'SELL'] as const)('a %s order', (side) => {
    expect(orderDataToViewOrder(rawOrder(side, 58.7, 42.1))).toMatchObject({
      acBefore: 58.7,
      acAfter: 42.1,
    });
  });
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});
function render(el: ReactElement): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  const r = createRoot(host);
  root = r;
  act(() => {
    r.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(MemoryRouter, null, el)
      )
    );
  });
  return host;
}

const trade = (over: Partial<DCADeals> = {}) => ({
  ...dcaDealToOpenTrade({ ...rawDeal, ...over } as DCADeals),
  type: 'DCA' as const,
  botId: undefined, // no cost waterfall fetch in jsdom
});
const detail = (over: Partial<DCADeals>, orders: OrderData[] = []) =>
  render(
    createElement(TradeDetailContent, {
      trade: trade(over) as never,
      pendingOrders: [],
      completedOrders: orders.map((o) => orderDataToViewOrder(o)),
      isLoadingOrders: false,
    })
  );
const card = (over: Partial<DCADeals>, enhanced: boolean) =>
  render(
    createElement(
      DealActionsContext.Provider,
      { value: {} as never },
      createElement(TradeCard, {
        trade: trade(over) as never,
        enableEnhancedView: enhanced,
      })
    )
  );
const labels = (el: ParentNode) =>
  [...el.querySelectorAll(ICON)].map((n) => n.getAttribute('aria-label'));

describe('deals (spec 222 §3.4)', () => {
  it('details', () => {
    expect(labels(detail({}))).toEqual([TEXT]);
  });
  it.each([true, false])('card (enhanced view: %s)', (enhanced) => {
    expect(labels(card({}, enhanced))).toEqual([TEXT]);
  });
  it('a short deal reads the same', () => {
    expect(labels(card({ strategy: 'SHORT' } as never, false))).toEqual([TEXT]);
  });
  it.each([null, undefined, { before: 5, after: 5 }])(
    'nothing for ac = %j',
    (ac) => {
      expect(labels(detail({ ac } as never))).toEqual([]);
      act(() => root?.unmount());
      expect(labels(card({ ac } as never, false))).toEqual([]);
    }
  );
});

describe('order rows (spec 222 §3.3)', () => {
  it.each(['BUY', 'SELL'] as const)('deal orders dialog, %s close', (side) => {
    render(
      createElement(DealOrdersDialog, {
        open: true,
        onClose: () => {},
        dealId: 'deal-1',
        botId: 'bot-1',
        symbol: 'XUSDT',
        exchange: 'binance',
        orders: [
          orderDataToViewOrder(rawOrder(side, 58.7, 42.1)),
          { ...orderDataToViewOrder(rawOrder(side)), clientOrderId: 'uncut' },
        ],
      })
    );
    expect(labels(document.body)).toEqual([TEXT]);
  });
});

describe('the icon (spec 222 §3.5)', () => {
  it('opens its text on hover and keeps a tap from reaching the row', () => {
    const onRow = vi.fn();
    const el = render(
      createElement(
        'div',
        { onClick: onRow },
        createElement(AdaptiveCloseCutBadge, { before: 58.7, after: 42.1 })
      )
    );
    const icon = el.querySelector(ICON) as HTMLElement;
    act(() => {
      icon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(TEXT);
    act(() => icon.click());
    expect(onRow).not.toHaveBeenCalled();
  });
});
