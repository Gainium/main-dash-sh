import { describe, expect, test } from "vitest";

import { calculateCurrentStats, type GridBot } from "@/types/gridBot";

/**
 * Spec 218: a spot grid's drawdown and run-up are measured on the value the
 * dashboard shows, and the bot's percentage triggers use.
 */

/** Ten coins and 100 at a price of 10: a start value of 200. */
const makeBot = (id: string, over: Record<string, unknown> = {}): GridBot =>
  ({
    _id: id,
    status: "open",
    exchange: "paperBybit",
    settings: { pair: "AAAUSDT", profitCurrency: "quote" },
    initialBalances: { base: 10, quote: 100 },
    initialPrice: 10,
    currentBalances: { base: 10, quote: 100 },
    profit: { total: 0, totalUsd: 0, freeTotal: 0, freeTotalUsd: 0 },
    stats: {
      drawdownPercent: 0,
      runUpPercent: 0,
      timeInLoss: 0,
      timeInProfit: 0,
      trackTime: 0,
      timeCountStart: 0,
    },
    ...over,
  }) as unknown as GridBot;

describe("current stats of a spot grid", () => {
  test("§1 starting coins sold at a gain are in the run-up once", () => {
    const s = calculateCurrentStats(
      makeBot("gain", {
        currentBalances: { base: 8, quote: 124 },
        profit: { total: 7, totalUsd: 7, freeTotal: 3, freeTotalUsd: 3 },
      }),
      12,
    );
    expect(s.runUpPercent).toBeCloseTo(0.115, 9);
  });

  test("§1 a restarted grid: only what was booked since is in the balances", () => {
    const s = calculateCurrentStats(
      makeBot("restarted", {
        currentBalances: { base: 5, quote: 150 },
        profit: { total: 48, totalUsd: 48, freeTotal: 3, freeTotalUsd: 3 },
        bookedSinceBaseline: 5,
      }),
      0.5,
    );
    expect(s.drawdownPercent).toBeCloseTo(0.0225, 9);
  });

  test("§2 futures are measured as before", () => {
    const s = calculateCurrentStats(
      makeBot("futures", {
        exchange: "bybitLinear",
        settings: {
          pair: "AAAUSDT",
          profitCurrency: "quote",
          marginType: "inherit",
        },
        position: { side: "LONG", qty: 1, price: 10 },
        profit: { total: 45, totalUsd: 45, freeTotal: 5, freeTotalUsd: 5 },
      }),
      12,
    );
    expect(s.runUpPercent).toBeCloseTo(0.235, 9);
  });
});
