import { describe, expect, test } from 'vitest';

import { transformGridBotToBot, type GridBot } from '@/types/gridBot';

/**
 * Spec 174 (grid futures P&L percentages on one basis).
 *
 * A futures grid's Net PnL % has always divided by the margin the bot put up
 * (initial value ÷ leverage). Realized %, Unrealized %, free-profit % and the
 * avg-daily / annualized % divided by the full initial value instead, so on a
 * 25x bot the Net chip read 25 times larger than the Realized chip next to it.
 * Every % of a futures grid now divides by the margin; spot grids keep
 * dividing by the initial value.
 *
 * Fixtures carry the initial balances, prices, USD rate and leverage of real
 * futures grids (a 25x, a 5x and a 20x Bybit USDT-M bot), set running with an
 * open position so the transform prices them live.
 */

type Fixture = {
  pair: string;
  base: number;
  quote: number;
  initialPrice: number;
  leverage: number;
  realized: number;
  price: number;
  position: { qty: number; price: number; side: 'LONG' | 'SHORT' };
};

const USD_RATE = 0.99878;
const DAY = 24 * 60 * 60 * 1000;

const FIXTURES: Record<string, Fixture> = {
  // 25x
  BIGTIME: {
    pair: 'BIGTIMEUSDT',
    base: 3034,
    quote: 25.151245,
    initialPrice: 0.006753,
    leverage: 25,
    realized: 0.12,
    price: 0.0069,
    position: { qty: 1500, price: 0.0068, side: 'LONG' },
  },
  // 5x
  EVAA: {
    pair: 'EVAAUSDT',
    base: 7.4,
    quote: 25.42829,
    initialPrice: 2.8022,
    leverage: 5,
    realized: 0.05,
    price: 2.85,
    position: { qty: 4, price: 2.82, side: 'LONG' },
  },
  // 20x — its realized 0.3355 read as ≈0.86% beside a ≈15% Net chip.
  NESA: {
    pair: 'NESAUSDT',
    base: 74,
    quote: 21.5061,
    initialPrice: 0.2366,
    leverage: 20,
    realized: 0.3355305652080855,
    price: 0.24,
    position: { qty: 40, price: 0.238, side: 'LONG' },
  },
};

const makeBot = (
  f: Fixture,
  over: { futures?: boolean; status?: string } = {}
): GridBot => {
  const futures = over.futures ?? true;
  const now = Date.now();
  return {
    _id: `g-${f.pair}`,
    exchange: futures ? 'bybitLinear' : 'bybit',
    status: over.status ?? 'open',
    symbol: {
      symbol: f.pair,
      baseAsset: f.pair.replace(/USDT$/, ''),
      quoteAsset: 'USDT',
    },
    settings: {
      pair: f.pair,
      futures,
      leverage: f.leverage,
      marginType: futures ? 'cross' : undefined,
      profitCurrency: 'quote',
      budget: 50,
    },
    initialBalances: { base: f.base, quote: f.quote },
    initialPrice: f.initialPrice,
    usdRate: USD_RATE,
    currentBalances: { base: f.base, quote: f.quote },
    lastPrice: f.price,
    lastUsdRate: USD_RATE,
    position: f.position,
    profit: {
      total: f.realized,
      totalUsd: f.realized,
      freeTotal: f.realized,
      freeTotalUsd: f.realized,
    },
    workingShift: [{ start: now - 4 * DAY }],
    stats: {
      drawdownPercent: 0,
      runUpPercent: 0,
      timeInLoss: 0,
      timeInProfit: 0,
      timeCountStart: now,
      currentCount: 'profit',
    },
    usage: {
      current: { base: 0, quote: 0 },
      max: { base: 0, quote: 0 },
    },
    created: new Date(now - 4 * DAY).toISOString(),
  } as unknown as GridBot;
};

const prices = (f: Fixture, futures = true) => [
  {
    symbol: f.pair,
    exchange: futures ? 'bybitLinear' : 'bybit',
    price: f.price,
  },
];

type Out = {
  valueChange: string;
  valueChangeUsdNumber: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPerc?: number;
  fullProfitPerc: number;
  profitPerc: number;
  avgDaily: number;
  avgDailyPerc: number;
  annualizedReturn: number;
  pnlLeverage?: number;
};

const run = (bot: GridBot, f: Fixture, futures = true) =>
  transformGridBotToBot(
    bot,
    prices(f, futures) as never,
    []
  ) as unknown as Out;

const iv = (f: Fixture) => (f.base * f.initialPrice + f.quote) * USD_RATE;
const round2 = (v: number) => Math.round(v * 100) / 100;

describe('futures grid P&L % share the margin basis (spec 174)', () => {
  for (const [name, f] of Object.entries(FIXTURES)) {
    describe(`${name} ${f.leverage}x`, () => {
      const out = run(makeBot(f), f);
      const margin = iv(f) / f.leverage;

      // §2.1 — Net PnL % keeps its margin basis, unchanged.
      test('Net % is Net ÷ (initial value ÷ leverage)', () => {
        const netUsd = f.realized + f.position.qty * (f.price - f.position.price);
        expect(+out.valueChange).toBeCloseTo((netUsd / margin) * 100, 1);
      });

      // §2.2 — Realized % on the margin basis.
      test('Realized % is realized ÷ margin', () => {
        expect(out.fullProfitPerc).toBeCloseTo(
          round2((f.realized / margin) * 100),
          2
        );
      });

      // §2.2 — free profit % on the margin basis.
      test('free-profit % is free profit ÷ margin', () => {
        expect(out.profitPerc).toBeCloseTo(
          round2((round2(f.realized) / margin) * 100),
          2
        );
      });

      // §2.3 — Unrealized % on the margin basis, from the transform.
      test('Unrealized % is unrealized ÷ margin', () => {
        expect(out.unrealizedPnlPerc).toBeCloseTo(
          round2((out.unrealizedPnlUsd / margin) * 100),
          2
        );
      });

      // §2.4 — Realized % + Unrealized % ≈ Net %, so the row adds up.
      test('Realized % + Unrealized % ≈ Net %', () => {
        expect(
          (out.fullProfitPerc ?? 0) + (out.unrealizedPnlPerc ?? 0)
        ).toBeCloseTo(+out.valueChange, 0);
      });

      // §2.5 — avg daily % and annualized on the margin basis.
      test('avg daily % and annualized divide by margin', () => {
        expect(out.avgDailyPerc).toBeCloseTo(
          round2((out.avgDaily / margin) * 100),
          2
        );
        expect(out.annualizedReturn).toBeCloseTo(
          round2((out.avgDaily / margin) * 365 * 100),
          1
        );
      });

      // §2.6 — the leverage the chip label shows.
      test('carries the leverage for the chip label', () => {
        expect(out.pnlLeverage).toBe(f.leverage);
      });
    });
  }

  // §2.2 with the reporter's own numbers: 0.3355 realized on a 20x bot with
  // ≈38.97 initial value is 17.22% of its margin, not 0.86%.
  test('NESA 20x realized reads 17.22%, not 0.86%', () => {
    const out = run(makeBot(FIXTURES.NESA), FIXTURES.NESA);
    expect(out.fullProfitPerc).toBeCloseTo(17.22, 2);
  });
});

describe('spot grids keep the initial-value basis (spec 174 §2.7)', () => {
  const f = FIXTURES.NESA;
  // A spot bot can still carry a stale `leverage` in its settings.
  const out = run(makeBot(f, { futures: false }), f, false);

  test('Realized % is realized ÷ initial value', () => {
    expect(out.fullProfitPerc).toBeCloseTo(
      round2((f.realized / iv(f)) * 100),
      2
    );
  });

  test('avg daily % is avg daily ÷ initial value', () => {
    expect(out.avgDailyPerc).toBeCloseTo(
      round2((out.avgDaily / iv(f)) * 100),
      2
    );
  });

  test('Unrealized % is unrealized ÷ initial value', () => {
    expect(out.unrealizedPnlPerc).toBeCloseTo(
      round2((out.unrealizedPnlUsd / iv(f)) * 100),
      2
    );
  });

  test('no leverage label', () => {
    expect(out.pnlLeverage).toBeUndefined();
  });
});
