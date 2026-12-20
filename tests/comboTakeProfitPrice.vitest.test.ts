import { describe, expect, test } from "vitest";

import {
  comboStopLossPrice,
  comboTakeProfitPrice,
  comboTakeProfitReach,
} from "@/utils/bots/dca/combo-take-profit";
import { buildDealExitLines } from "@/utils/bots/dca/deal-exit-lines";
import type { DCABotSettings, DCADeals } from "@/types";

/**
 * A combo take profit closes the whole deal at a price the engine solves from
 * the deal's P&L. The chart draws that price, and leaves out planned grid
 * levels the deal closes before reaching. The expected prices below come from
 * the engine's own `comboPriceForTarget`.
 */
const settings = {
  strategy: "LONG",
  futures: true,
  coinm: false,
  useTp: true,
  tpPerc: "5",
  dealCloseCondition: "tp",
  trailingTp: false,
  comboTpBase: "filled",
} as unknown as DCABotSettings;

const deal = {
  _id: "deal-1",
  status: "open",
  strategy: "LONG",
  symbol: { symbol: "ZECUSDC", baseAsset: "ZEC", quoteAsset: "USDC" },
  avgPrice: 690,
  initialBalances: { base: 0, quote: 4000 },
  currentBalances: { base: 2, quote: 2500 },
  profit: { total: 200 },
  funding: { total: -5 },
  feePaid: { base: 0, quote: 4 },
  usage: {
    max: { base: 0, quote: 4000 },
    current: { base: 0, quote: 1700 },
  },
  settings: {},
} as unknown as DCADeals;

const levels = [706, 719, 732, 745, 757, 769, 781, 793, 805, 900, 1022].map(
  (price) => ({ price, qty: 0.1 }),
);

describe("combo take profit price", () => {
  test("long: target, fees and funding over the position left", () => {
    // (85 + 4 - 200 + 5 + 1700) / (2 * 0.9998)
    expect(comboTakeProfitPrice(deal, settings, 0.0002)).toBeCloseTo(797.16, 2);
  });

  test("none with take profit off, trailing, or another close condition", () => {
    for (const s of [
      { useTp: false },
      { trailingTp: true },
      { dealCloseCondition: "techInd" },
    ]) {
      const merged = { ...settings, ...s } as DCABotSettings;
      expect(comboTakeProfitPrice(deal, merged, 0.0002)).toBe(0);
      expect(comboTakeProfitReach(deal, merged, 0.0002, levels)).toBeNull();
    }
  });

  test("reach moves out as levels fill, and stops before the next level", () => {
    const now = comboTakeProfitPrice(deal, settings, 0.0002);
    const reach = comboTakeProfitReach(deal, settings, 0.0002, levels) ?? 0;
    expect(reach).toBeGreaterThan(now);
    // 805 is past today's price but fills before the deal closes; 900 does not.
    expect(levels.filter((l) => l.price <= reach).at(-1)?.price).toBe(805);
  });

  test("unbounded when the grid sells the whole position first", () => {
    expect(
      comboTakeProfitReach(deal, settings, 0.0002, [{ price: 700, qty: 2 }]),
    ).toBeNull();
  });

  test("short: the mirror, below the entry", () => {
    const short = {
      ...deal,
      strategy: "SHORT",
      initialBalances: { base: 4, quote: 0 },
      currentBalances: { base: 2, quote: 1400 },
      profit: { total: 0 },
      funding: { total: 0 },
      feePaid: { base: 0, quote: 0 },
    } as unknown as DCADeals;
    const s = { ...settings, strategy: "SHORT" } as DCABotSettings;
    expect(comboTakeProfitPrice(short, s, 0)).toBeCloseTo(657.5, 6);
    const reach = comboTakeProfitReach(short, s, 0, [
      { price: 690, qty: 0.1 },
      { price: 660, qty: 0.1 },
      { price: 600, qty: 0.1 },
    ]);
    expect(reach).not.toBeNull();
    expect(reach).toBeLessThan(657.5);
    expect(reach).toBeGreaterThan(600);
  });
});

test("the deal chart draws it once, labelled with the percentage", () => {
  const tp = (isCombo: boolean) =>
    buildDealExitLines(deal, settings, 0.0005, [797.2], {
      isCombo,
      makerFee: 0.0002,
    }).filter((l) => l.label?.startsWith("Take profit"));
  expect(tp(true)).toHaveLength(1);
  expect(tp(true)[0]).toMatchObject({
    label: "Take profit (5%)",
    side: "SELL",
  });
  expect(tp(true)[0].grey).toBeUndefined();
  expect(tp(false)).toHaveLength(0);
});

describe("combo stop loss price", () => {
  const withSl = { ...settings, useSl: true, slPerc: "-10" } as DCABotSettings;

  test("solved from the P&L over usage, as the engine does", () => {
    // (-170 + 4 - 200 + 5 + 1700) / (2 * 0.9998)
    expect(comboStopLossPrice(deal, withSl, 0.0002)).toBeCloseTo(669.63, 2);
    expect(comboStopLossPrice(deal, settings, 0.0002)).toBe(0);
  });

  test("is the one stop line on a combo chart", () => {
    const lines = buildDealExitLines(deal, withSl, 0.001, [], {
      isCombo: true,
      makerFee: 0.0002,
    }).filter((l) => l.label?.startsWith("Stop loss"));
    expect(lines).toHaveLength(1);
    expect(lines[0].price).toBeCloseTo(669.63, 2);
  });
});
