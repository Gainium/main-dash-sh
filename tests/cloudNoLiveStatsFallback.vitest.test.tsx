/**
 * Runner note: Vitest, run from the parent:
 * `npx vitest run core/tests/cloudNoLiveStatsFallback.vitest.test.tsx`
 *
 * The cloud server does not refresh a DCA / combo bot's `liveStats`, so the
 * cloud dashboard must never show it: an open position that cannot be priced
 * has NO unrealized P&L (not the saved one, and not $0.00). Self-hosted
 * servers refresh it, so there it stays the fallback.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mode = vi.hoisted(() => ({ cloud: true, live: false }));
vi.mock('@/config/mode', () => ({
  get IS_CLOUD() {
    return mode.cloud;
  },
  get IS_SH() {
    return !mode.cloud;
  },
  get MODE() {
    return mode.cloud ? 'cloud' : 'sh';
  },
}));
vi.mock('@/hooks/useLatestPrices', () => ({
  useLatestPrices: () => [],
  usePricesLive: () => mode.live,
}));

import { splitBankedOpenDealProfit, transformDcaBotToBot } from '@/types/dcaBot';
import { computeHedgeUnPnl } from '@/utils/bots/hedge/computeHedgeUnPnl';
import {
  hedgeLegUnrealized,
  sumKnown,
} from '@/utils/bots/hedge/hedgeUnrealized';
import { tradingListBotMetrics, tradingListBotValueUsd } from '@/utils/bots/tradingListBot';
import HedgeOverviewPanel from '@/components/bots/panels/HedgeOverviewPanel';
import { ProfitAndPerc } from '@/components/ui/chip/ProfitAndPerc';
import {
  aggregateColumnValues,
} from '@/components/ui/data-table/column-totals';
import {
  buildBotStatsBreakdown,
  buildBotStatsHeadline,
} from '@/components/widgets/bots/stats/botStatsViewModel';

vi.mock('@/components/widgets/bots/drawer/DrawerWidgetRenderer', () => ({
  default: () => null,
}));

const LIVE_STATS = {
  value: 77.77,
  relativeValue: 7.77,
  currentCost: 999.99,
  maxCost: 5555,
  avgDaily: 33.33,
  avgDailyRelative: 0.3333,
  annualizedReturn: 4444,
};

const makeBot = (over: Record<string, unknown> = {}, strategy = 'LONG') =>
  ({
    _id: `bot-${strategy}`,
    uuid: 'bot',
    exchange: 'binance',
    exchangeUUID: 'ex',
    status: 'open',
    created: Date.now(),
    symbol: [
      {
        key: 'BTCUSDT',
        value: { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT' },
      },
    ],
    settings: {
      name: 'b',
      pair: ['BTCUSDT'],
      strategy,
      futures: true,
      coinm: false,
      profitCurrency: 'quote',
    },
    usage: {
      current: { base: 1, quote: 100 },
      max: { base: 2, quote: 200 },
      currentUsd: 100,
      maxUsd: 200,
    },
    liveStats: LIVE_STATS,
    profit: { total: 10, totalUsd: 10 },
    workingShift: [{ start: 0, end: 10 * 86400000 }],
    initialBalances: {
      base: [{ key: 'BTC', value: 1 }],
      quote: [{ key: 'USDT', value: 100 }],
    },
    currentBalances: {
      base: [{ key: 'BTC', value: 1 }],
      quote: [{ key: 'USDT', value: 0 }],
    },
    deals: { all: 1, active: 1 },
    dealsInBot: { all: 1, active: 1 },
    ...over,
  }) as never;

const comboBot = (over: Record<string, unknown> = {}) =>
  makeBot({
    dealsStatsForBot: [
      {
        symbol: 'BTCUSDT',
        avgPrice: 100,
        currentBalances: { base: 1, quote: 0 },
        initialBalances: { base: 0, quote: 100 },
        usage: { current: { base: 1, quote: 100 }, max: { base: 2, quote: 200 } },
        profit: { total: 5, totalUsd: 5 },
        feePaid: { base: 0, quote: 0 },
      },
    ],
    ...over,
  });

const price = (symbol: string, exchange: string, p: number) =>
  ({ symbol, pair: symbol, exchange, price: p, time: 0 }) as never;
/** Prices are loaded, but none for this bot's venue / pair. */
const OTHER = [price('ETHUSDT', 'kraken', 3000), price('USDCUSDT', 'binance', 1)];
const PRICED = [price('BTCUSDT', 'binance', 110)];

const idle = { usage: { current: { base: 0, quote: 0 }, max: { base: 2, quote: 200 } } };

beforeEach(() => {
  mode.cloud = true;
  mode.live = false;
});
afterEach(cleanup);

const KINDS = [
  ['DCA', false, makeBot],
  ['combo', true, comboBot],
] as const;

describe.each(KINDS)('%s bot', (_name, combo, make) => {
  const run = (bot: never, prices: unknown[]) =>
    transformDcaBotToBot(bot, [], prices as never, combo, []);

  test('cloud, no prices loaded: no profit and no cost, pending', () => {
    const out = run(make(), []);
    expect(out.unPnl).toBeUndefined();
    expect(out.unPnlPerc).toBeUndefined();
    expect(out.unPnlFriendly).toBeUndefined();
    expect(out.currentValue).toBeUndefined();
    expect(out.currentValueFriendly).toBe('N/A');
    expect(out.positionValue).toBeUndefined();
    expect(out.unPnlPending).toBe(true);
  });

  test('cloud, no price for this pair: no profit, cost from the USD rate', () => {
    const out = run(make(), OTHER);
    expect(out.unPnl).toBeUndefined();
    expect(out.unPnlPerc).toBeUndefined();
    expect(out.currentValue).toBe(100);
    expect(out.unPnlPending).toBe(true);
  });

  test('cloud, priced (also from the persisted snapshot): a value as before', () => {
    const out = run(make(), PRICED);
    expect(typeof out.unPnl).toBe('number');
    expect(out.unPnl).toBeGreaterThan(0);
    expect(out.currentValue).toBe(100);
    // Nothing fetched this session: priced from the saved prices, so pending.
    expect(out.unPnlPending).toBe(true);
  });

  test.each([[[]], [OTHER], [PRICED]])('no open position stays 0', (prices) => {
    for (const cloud of [true, false]) {
      mode.cloud = cloud;
      const out = run(make(idle), prices);
      expect(out.unPnl).toBe(0);
      expect(out.unPnlPerc).toBe(0);
      expect(out.currentValue).toBe(0);
      expect(out.unPnlPending).toBe(false);
    }
  });

  test('self-hosted keeps the server value in both cases', () => {
    mode.cloud = false;
    const none = run(make(), []);
    expect([none.unPnl, none.unPnlPerc, none.currentValue]).toEqual([
      77.77, 7.77, 999.99,
    ]);
    const other = run(make(), OTHER);
    expect([other.unPnl, other.unPnlPerc, other.currentValue]).toEqual([
      77.77, 7.77, 100,
    ]);
  });

  test('the priced value is the same in both builds', () => {
    const cloud = run(make(), PRICED);
    mode.cloud = false;
    const sh = run(make(), PRICED);
    expect([cloud.unPnl, cloud.unPnlPerc]).toEqual([sh.unPnl, sh.unPnlPerc]);
  });

  test('Trading page: cards and the Value column', () => {
    const bot = make();
    const none = tradingListBotMetrics(bot, [], combo ? 'combo' : 'dca');
    expect(none.unPnl).toBeUndefined();
    expect(none.unPnlPerc).toBeUndefined();
    expect(none.unPnlPending).toBe(true);
    expect(none.currentValue).toBe(100);
    expect(none.maxValue).toBe(200);
    // avg daily comes from the bot's own profit, never the saved stats.
    expect(none.avgDaily).toBeCloseTo(1);
    expect(tradingListBotMetrics(bot, OTHER as never, combo ? 'combo' : 'dca').unPnl).toBeUndefined();
    expect(tradingListBotMetrics(bot, PRICED as never, combo ? 'combo' : 'dca').unPnl).toBeGreaterThan(0);
    const noUsd = make({
      usage: { current: { base: 1, quote: 0 }, max: { base: 2, quote: 0 } },
      settings: { ...(bot as { settings?: object }).settings, futures: false, strategy: 'SHORT' },
    });
    expect(tradingListBotValueUsd(noUsd)).toBeUndefined();

    mode.cloud = false;
    const sh = tradingListBotMetrics(bot, [], combo ? 'combo' : 'dca');
    expect(sh.unPnl).toBe(77.77);
    expect(sh.avgDaily).toBe(33.33);
    expect(tradingListBotValueUsd(noUsd)).toBe(999.99);
  });
});

test('combo: banked grid profit stays Realized without a fabricated Unrealized', () => {
  const out = transformDcaBotToBot(comboBot(), [], [], true, []);
  const split = splitBankedOpenDealProfit(out);
  expect(split.unrealizedUsd).toBeUndefined();
  expect(split.unrealizedPerc).toBeUndefined();
  expect(split.realizedUsd).toBe(15);
});

describe('stats tab', () => {
  const stats = {
    numerical: {
      general: {}, deals: {}, profit: { grossProfit: {}, maxDealProfit: {}, avgDealProfit: {}, maxRunUp: {}, maxConsecutiveProfit: {} },
      loss: { grossLoss: {}, maxDealLoss: {}, avgDealLoss: {}, maxDrawdown: {} },
      usage: {}, ratios: {},
    },
    duration: { general: {}, profit: {}, loss: {} },
  } as never;
  test('open P&L has no value rather than 0', () => {
    const bot = transformDcaBotToBot(makeBot(), [], [], false, []);
    expect(buildBotStatsHeadline(stats, bot as never)).toMatchObject({
      openPnlPerc: null,
      openPnlUsd: null,
    });
    expect(buildBotStatsBreakdown(stats, bot as never).general.openPnlPerc).toBeNull();
    const closed = transformDcaBotToBot(makeBot(idle), [], [], false, []);
    expect(buildBotStatsHeadline(stats, closed as never)).toMatchObject({
      openPnlPerc: 0,
      openPnlUsd: 0,
    });
  });
});

describe('table totals', () => {
  test('rows without a value are left out, and a column of them has no total', () => {
    expect(aggregateColumnValues([undefined, 5, -2], 'sum')).toEqual({
      value: 3, covered: 2, count: 3,
    });
    expect(aggregateColumnValues([undefined, undefined], 'sum')).toEqual({
      value: undefined, covered: 0, count: 2,
    });
    expect(aggregateColumnValues([], 'sum').value).toBe(0);
    expect(aggregateColumnValues([4, undefined], 'average').value).toBe(4);
  });
});

describe('hedge bots', () => {
  const hedge = (isCombo: boolean, shortOver = {}) => {
    const make = isCombo ? comboBot : makeBot;
    const short = make(shortOver) as { settings?: object };
    return {
      _id: 'h',
      bots: [
        make(),
        { ...short, _id: 'bot-SHORT', settings: { ...short.settings, strategy: 'SHORT' } },
      ],
    } as never;
  };

  test.each([false, true])('cloud: no combined value (combo %s)', (isCombo) => {
    const none = computeHedgeUnPnl(hedge(isCombo), [], [], isCombo, []);
    expect(none.unPnl).toBeUndefined();
    expect(none.unPnlPerc).toBeUndefined();
    expect(none.currentValue).toBeUndefined();
    expect(none.legCost).toEqual({ long: undefined, short: undefined });
    expect(none.legUnPnl).toEqual({ long: undefined, short: undefined });

    const other = computeHedgeUnPnl(hedge(isCombo), OTHER as never, [], isCombo, []);
    expect(other.unPnl).toBeUndefined();
    expect(other.currentValue).toBe(200);
  });

  test.each([false, true])('cloud: one unpriced leg is enough (combo %s)', (isCombo) => {
    const r = computeHedgeUnPnl(hedge(isCombo, idle), [], [], isCombo, []);
    expect(r.unPnl).toBeUndefined();
    expect(r.legUnPnl).toEqual({ long: undefined, short: 0 });
  });

  test.each([false, true])('self-hosted: server values summed (combo %s)', (isCombo) => {
    mode.cloud = false;
    const r = computeHedgeUnPnl(hedge(isCombo), [], [], isCombo, []);
    expect(r.unPnl).toBeCloseTo(155.54);
    expect(r.currentValue).toBeCloseTo(1999.98);
  });

  test('list: an open leg whose deals have no value is not $0.00', () => {
    const leg = makeBot();
    const byLeg = new Map([['other', 1]]);
    expect(hedgeLegUnrealized(leg, byLeg, new Set())).toBeUndefined();
    expect(hedgeLegUnrealized(makeBot(idle), byLeg, new Set())).toBe(0);
    expect(hedgeLegUnrealized(undefined, byLeg, new Set())).toBe(0);
    const known = new Map([['bot-LONG', 4]]);
    expect(hedgeLegUnrealized(leg, known, new Set())).toBe(4);
    expect(hedgeLegUnrealized(leg, known, new Set(['bot-LONG']))).toBeUndefined();
    mode.cloud = false;
    expect(hedgeLegUnrealized(leg, byLeg, new Set())).toBe(0);
    expect(hedgeLegUnrealized(leg, known, new Set(['bot-LONG']))).toBe(4);
  });

  test('sumKnown', () => {
    expect(sumKnown([1, 2])).toBe(3);
    expect(sumKnown([1, undefined])).toBeUndefined();
    expect(sumKnown([])).toBe(0);
  });

  test('Overview shows no value, never $0.00', () => {
    const legs = [makeBot(), makeBot({}, 'SHORT')].map((b) =>
      transformDcaBotToBot(b, [], [], false, [])
    );
    const view = render(
      <HedgeOverviewPanel
        longBot={legs[0]}
        shortBot={legs[1]}
        totalProfitUsd={10}
      />
    );
    const tile = (label: string) =>
      [...view.container.querySelectorAll('.rounded-lg.bg-muted')].find((n) =>
        n.textContent?.startsWith(label)
      ) as HTMLElement;
    for (const label of ['Cost', 'Unrealized PnL']) {
      expect(tile(label).querySelector('[data-no-live-value]')).not.toBeNull();
      expect(tile(label).textContent).not.toMatch(/\d/);
    }
  });
});

describe('table footer', () => {
  const footer = async (values: Array<number | undefined>) => {
    const { useReactTable, getCoreRowModel, getFilteredRowModel } =
      await import('@tanstack/react-table');
    const { DataTableFooter } = await import(
      '@/components/ui/data-table/data-table-footer'
    );
    const data = values.map((unPnl) => ({ unPnl }));
    const columns = [
      {
        accessorKey: 'unPnl',
        header: 'u',
        meta: { enableTotalsRow: true, totalsMayLackValues: true },
        footerValue: (v: number) => `$${v.toFixed(2)}`,
      },
    ];
    const Host = () => {
      const table = useReactTable({
        data,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
      });
      return (
        <table>
          <DataTableFooter
            tableId="t"
            table={table}
            pinnedColumns={{ left: [], right: [] }}
            getColumnWidth={() => 100}
            calculateStickyPosition={() => ({})}
          />
        </table>
      );
    };
    return render(<Host />).container.textContent;
  };
  test('says how many rows it covers; a dash when none', async () => {
    expect(await footer([undefined, 5])).toContain('1/2$5.00');
    cleanup();
    const none = await footer([undefined, undefined]);
    expect(none).not.toContain('$');
    expect(none).toContain('-');
    cleanup();
    expect(await footer([2, 5])).toBe('Total$7.00');
    cleanup();
    expect(await footer([])).toBe('Total$0.00');
  });
});

describe('a figure with no value', () => {
  test('skeleton while prices are on their way, a dash once they are in', () => {
    const { container, rerender } = render(
      <ProfitAndPerc value={undefined} percentage={undefined} privacyMode={false} />
    );
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
    expect(container.textContent).toBe('');
    mode.live = true;
    rerender(
      <ProfitAndPerc value={undefined} percentage={undefined} privacyMode={false} size="sm" />
    );
    expect(screen.getByText('-')).toBeTruthy();
    expect(container.querySelector('.animate-pulse')).toBeNull();
  });
});
