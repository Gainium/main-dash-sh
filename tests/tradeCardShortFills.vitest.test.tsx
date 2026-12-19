/**
 * Runner note: `.vitest.test.tsx` (not `.unit.test.ts`) because this renders the
 * real component in jsdom and mocks modules — Playwright's core suite never
 * collects it. Run from the parent:
 * `npx vitest run core/tests/tradeCardShortFills.vitest.test.tsx`.
 */

/**
 * Bug #553 — "Deal card not updated / the DCA level in the chart has
 * disappeared".
 *
 * The deal card's sparkline picked its averaging-in fills with a hardcoded
 * `o.side === 'BUY'`. A SHORT deal averages in with SELLs, so `fills` came back
 * empty on every short: the running `qty` never left 0, which nulls `tp` for
 * every candle, and `buyFilledHere` never flipped, which nulls `fillMarker` for
 * every candle. The card rendered a bare price line — no fill dots, no TP curve
 * — which is exactly the screenshot on the report.
 *
 * The orders below are the REAL ones from the reporter's open deal
 * `6a7df453d7a57481be857dfa` (Bitget BTC/USDT spot, "Orca - SHORT v3.1"), read
 * from prod via the dashboard GraphQL: three FILLED SELL MARKET orders (1 base
 * + 2 DCA) and NOT ONE resting order. Their quantity-weighted average is
 * 69747.2446, which is the deal's own `avgPrice` — i.e. these three fills ARE
 * the position.
 *
 * The assertion is on the data recharts is handed, because that is what decides
 * whether a dot is drawn: since the card moved to candles, one marker row per
 * fill group, on the fill's own side (`sellMarker` for a short's entries). A
 * long deal is checked alongside so the direction split cannot regress
 * the case that already worked.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ExchangeDataProvider } from '@/contexts/ExchangeDataContext';

// OBSERVATION POINT — `buildDealChartRows`, which the card calls inside its
// `chartData` useMemo, so its return value IS the row set the chart is handed.
//
// Why not read the ComposedChart `data` prop: mocking a node_modules package
// does not take effect in this project's vitest setup (the factory registers
// but the real module still loads), and real recharts renders NOTHING in jsdom
// because ResponsiveContainer measures 0x0. Both routes give a silent empty
// capture. Mocking a first-party source module works reliably here.
//
// `vi.hoisted` because vi.mock factories are hoisted above the imports — a
// factory closing over a plain top-level `const` hits it in the TDZ.
const captured = vi.hoisted(() => ({
  rows: null as Array<Record<string, unknown>> | null,
}));

vi.mock('../src/utils/trades/dealChartSeries', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  const real = actual.buildDealChartRows as (
    args: unknown
  ) => Array<Record<string, unknown>>;
  return {
    ...actual,
    buildDealChartRows: (args: unknown) => {
      const rows = real(args);
      captured.rows = rows;
      return rows;
    },
  };
});

// The three real FILLED SELL MARKET orders on the reporter's deal.
const SHORT_ORDERS = [
  {
    side: 'SELL',
    status: 'FILLED',
    type: 'MARKET',
    typeOrder: 'dealStart',
    price: '62889.14',
    origQty: '0.000524',
    executedQty: '0.000524',
    updateTime: 1786639443733,
    dealId: 'deal-short',
  },
  {
    side: 'SELL',
    status: 'FILLED',
    type: 'MARKET',
    typeOrder: 'dealRegular',
    price: '64183.2',
    origQty: '0.005141',
    executedQty: '0.005141',
    updateTime: 1787025604144,
    dealId: 'deal-short',
  },
  {
    side: 'SELL',
    status: 'FILLED',
    type: 'MARKET',
    typeOrder: 'dealRegular',
    price: '77289.62',
    origQty: '0.004269',
    executedQty: '0.004269',
    updateTime: 1787385602546,
    dealId: 'deal-short',
  },
];

// Same shape, mirrored to the buy side — the long case that already worked.
const LONG_ORDERS = SHORT_ORDERS.map((o, i) => ({
  ...o,
  side: 'BUY',
  dealId: 'deal-long',
  updateTime: o.updateTime + i,
}));

let ordersForTest: Array<Record<string, unknown>> = [];

vi.mock('../src/hooks/useDealOrders', () => ({
  useDealOrders: () => ({ orders: ordersForTest, isLoading: false }),
}));

// A candle every 6h spanning the three fills, so each fill has a candle
// at/after it for its marker to land on.
const FIRST = 1786639443733;
const LAST = 1787385602546;
const STEP = 6 * 60 * 60 * 1000;
const PRICE_SERIES = (() => {
  const pts = [];
  for (let ts = FIRST - STEP; ts <= LAST + STEP; ts += STEP) {
    pts.push({ ts, time: new Date(ts).toISOString(), price: 70000 });
  }
  return pts;
})();

vi.mock('../src/hooks/useDealPriceHistory', () => ({
  useDealPriceHistory: () => ({
    priceData: PRICE_SERIES,
    isLoading: false,
    windowStart: PRICE_SERIES[0].ts,
    windowEnd: PRICE_SERIES[PRICE_SERIES.length - 1].ts,
    intervalMs: STEP,
    zoomLevels: 1,
    windowLabel: 'All',
  }),
}));

// `useDealActions` is left REAL — its mutations are inert without a click, and
// stubbing it means enumerating every export the card imports (the module grows
// them; a partial stub just fails the next time one is added).

const makeTrade = (long: boolean) => ({
  active: true,
  id: long ? 'deal-long' : 'deal-short',
  type: 'DCA' as const,
  symbol: { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT' },
  strategy: long ? 'LONG' : 'SHORT',
  status: 'open',
  exchange: 'bitget',
  botId: 'bot-1',
  side: long ? ('BUY' as const) : ('SELL' as const),
  currentBalance: { base: 0, quote: 0 },
  usage: { current: { base: 0, quote: 0 } },
  levels: { complete: 3, all: 6 },
  avgPrice: 69747.2446486813,
  entryPrice: 62889.14,
});

// Warmed in `beforeAll`, NOT inside a test body. The module graph behind
// TradeCard is large and Vite transforms it lazily on first import, so paying
// for it inside a test bills the whole cold transform to whichever `it()` runs
// first — ~17s here, against vitest's 5s default timeout, while the render
// itself takes ~50ms. That is what made both tests "time out in 5000ms" on a
// clean checkout. A hook carries its own timeout, so the cost is no longer
// charged to a test. (Module scope would be simpler, but top-level await is not
// available at this project's es2020 build target.) The `vi.mock` factories
// above are hoisted above all imports, so they still apply.
let TradeCard: unknown;
// Cards render their deal actions through the surface's provider.
let DealActionsProvider: unknown;

beforeAll(async () => {
  ({ TradeCard } = await import('@/components/trades/TradeCard'));
  ({ DealActionsProvider } = await import(
    '@/features/deals/actions/DealActionsProvider'
  ));
}, 120_000);

async function renderCard(long: boolean) {
  ordersForTest = long ? LONG_ORDERS : SHORT_ORDERS;
  captured.rows = null;

  const host = document.createElement('div');
  document.body.appendChild(host);
  let root: Root | null = null;
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  // SYNCHRONOUS act on purpose. `chartData` is a useMemo evaluated DURING
  // render, so the ComposedChart data prop is captured on the first pass. An
  // `await act(async …)` never settles here: the persisted zustand stores
  // (order/deal) retry their IndexedDB rehydration forever in jsdom, so the
  // microtask queue never drains and the test just times out.
  act(() => {
    root = createRoot(host, {
      onUncaughtError: (e: unknown) => {
        // Surface a render throw instead of failing with a bare null capture.
        console.error('RENDER THREW:', e);
      },
    } as never);
    root.render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(
            ExchangeDataProvider,
            null,
            createElement(
              DealActionsProvider as never,
              null,
              createElement(TradeCard as never, {
                trade: makeTrade(long),
                enableEnhancedView: true,
                showChart: true,
              })
            )
          )
        )
      )
    );
  });
  act(() => {
    root?.unmount();
  });
  host.remove();
  return captured.rows;
}

// Marker rows of one side: a fill group drawn at its own time and price.
const markerCount = (
  data: Array<Record<string, unknown>> | null,
  side: 'buyMarker' | 'sellMarker'
) => (data ?? []).filter((p) => p[side] != null).length;

describe('bug #553 — deal card sparkline marks averaging fills on shorts', () => {
  it('a SHORT deal whose 3 averaging fills are SELLs gets 3 fill markers', async () => {
    const data = await renderCard(false);
    expect(data, 'the chart received no data at all').not.toBeNull();
    // One SELL marker per fill. Before the fix this was 0 — the reported symptom.
    expect(markerCount(data, 'sellMarker')).toBe(3);
    expect(markerCount(data, 'buyMarker')).toBe(0);
  });

  it('a LONG deal still gets its 3 fill markers (no regression)', async () => {
    const data = await renderCard(true);
    expect(data).not.toBeNull();
    expect(markerCount(data, 'buyMarker')).toBe(3);
    expect(markerCount(data, 'sellMarker')).toBe(0);
  });
});
