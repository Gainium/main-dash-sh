/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/profitSplit.vitest.test.tsx
 *
 * Profit currency "Both": the amounts shown in the form, the control itself,
 * and what reaches the bot and the deal mutations.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/config/mode", () => ({
  MODE: "cloud",
  IS_CLOUD: true,
  IS_SH: false,
}));
const feed = vi.hoisted(() => ({
  prices: [] as { symbol: string; price: number; exchange: string }[],
}));
vi.mock("@/hooks/useLatestPrices", () => ({
  useLatestPrices: () => feed.prices,
}));

import { mapFromDataToDealSettings } from "@/components/deals/dealEditSettingsDiff";
import {
  DCA_FORM_DEFAULTS,
  SHARED_FORM_DEFAULTS,
} from "@/contexts/bots/form/formDefaults";
import { ProfitCurrencyField } from "@/features/bots/shared/components/ProfitCurrencyField";
import { BotTypesEnum, StrategyEnum } from "@/types";
import type { BotFormData } from "@/types/bots/form";
import {
  plainAmount,
  previewProfitSplit,
  suggestedSize,
} from "@/utils/bots/dca/profit-split";

const BTC = {
  long: true,
  share: 50,
  size: 700,
  inBase: false,
  price: 50000,
  tp: 0.02,
  fee: 0.001,
  step: 0.00001,
};

const form = (dca: Record<string, unknown> = {}, pair = ["BTCUSDT"]) =>
  ({
    ...SHARED_FORM_DEFAULTS,
    type: BotTypesEnum.dca,
    pair,
    pairMetadata: Object.fromEntries(
      pair.map((p) => [
        p,
        {
          pair: p,
          exchange: "binance",
          baseAsset: { name: p.replace("USDT", "") },
          quoteAsset: { name: "USDT" },
        },
      ]),
    ),
    pairPrecisionMap: Object.fromEntries(
      pair.map((p) => [p, { baseStep: p === "BTCUSDT" ? 0.00001 : 0.0001 }]),
    ),
    userFee: null,
    dca: {
      ...DCA_FORM_DEFAULTS,
      baseOrderSize: "700",
      orderSizeType: "quote",
      tpPerc: "2",
      profitSplitBase: "50",
      ...dca,
    },
  }) as unknown as BotFormData;

const preview = (input: Parameters<typeof previewProfitSplit>[0]) => {
  const p = previewProfitSplit(input);
  if (!p) throw new Error("no preview for this input");
  return p;
};

describe("previewProfitSplit", () => {
  it("splits what a 2% deal makes", () => {
    const p = preview(BTC);
    expect(p.base).toBeCloseTo(0.00014, 8);
    expect(p.base * 51102 + p.quote).toBeGreaterThan(13);
    expect(p.base * 51102 + p.quote).toBeLessThan(14.5);
  });

  it("the size it suggests is one that splits", () => {
    for (const long of [true, false])
      for (const share of [10, 50, 90]) {
        const small = preview({ ...BTC, long, share, size: 10 });
        expect(small.base).toBe(0);
        const size = Number(suggestedSize(small.minSize).replace(/,/g, ""));
        expect(
          preview({ ...BTC, long, share, size: size + 1 }).base,
        ).toBeGreaterThan(0);
        const good = Number(suggestedSize(small.goodSize).replace(/,/g, ""));
        const at = preview({ ...BTC, long, share, size: good });
        expect(Math.abs(at.actualShare - share)).toBeLessThanOrEqual(5.5);
      }
  });

  it("has nothing to say without a price, a step or a gain", () => {
    expect(previewProfitSplit({ ...BTC, price: 0 })).toBeNull();
    expect(previewProfitSplit({ ...BTC, step: 0 })).toBeNull();
    expect(previewProfitSplit({ ...BTC, tp: 0 })).toBeNull();
  });

  it("writes amounts in plain digits", () => {
    expect(plainAmount(-8.33e-9)).toBe("-0.00000001");
    expect(plainAmount(1e-10)).toBe("0");
    expect(plainAmount(0.00014)).toBe("0.00014");
    expect(plainAmount(7.2)).toBe("7.2");
    expect(plainAmount(undefined)).toBe("0");
  });
});

describe("ProfitCurrencyField", () => {
  let host: HTMLDivElement;
  let root: Root;
  let updates: [string, unknown][];
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    updates = [];
    feed.prices = [
      { symbol: "BTCUSDT", price: 50000, exchange: "binance" },
      { symbol: "ETHUSDT", price: 2000, exchange: "binance" },
    ];
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const render = (formData: BotFormData, allowBoth = true) => {
    act(() =>
      root.render(
        <ProfitCurrencyField
          formData={formData}
          updateFormData={(k, v) => updates.push([k, v])}
          baseAsset="BTC"
          quoteAsset="USDT"
          allowBoth={allowBoth}
        />,
      ),
    );
    return host.textContent ?? "";
  };
  const click = (label: string) => {
    const el = [...host.querySelectorAll("button,[role=radio]")].find(
      (b) => b.textContent === label,
    ) as HTMLElement;
    act(() => el.click());
  };

  it("offers Both only where the engine splits", () => {
    expect(render(form({ profitSplitBase: "0" }))).toContain("Both");
    expect(render(form(), false)).not.toContain("Both");
  });

  it("Both turns the split on in the currency the capital returns in", () => {
    render(form({ profitSplitBase: "0", profitCurrency: "base" }));
    click("Both");
    expect(updates).toEqual([
      ["profitCurrency", "quote"],
      ["profitSplitBase", "50"],
    ]);
  });

  it("picking one currency turns it off", () => {
    render(form());
    click("BTC");
    expect(updates).toEqual([
      ["profitSplitBase", "0"],
      ["profitCurrency", "base"],
    ]);
  });

  it("a direction change keeps Both valid", () => {
    render(form({ strategy: StrategyEnum.short, profitCurrency: "quote" }));
    expect(updates).toContainEqual(["profitCurrency", "base"]);
  });

  it("shows the amounts, and warns on a size too small to split", () => {
    expect(render(form())).toMatch(
      /About 0\.00014 BTC \+ [\d.]+ USDT per deal/,
    );
    expect(render(form({ baseOrderSize: "20" }))).toMatch(
      /Too small to split\. Use \d+ USDT or more/,
    );
  });

  it("names the pairs that cannot split", () => {
    const pair = ["BTCUSDT", "ETHUSDT"];
    expect(render(form({}, pair))).toContain("Split works on all 2 pairs");
    expect(render(form({ baseOrderSize: "20" }, pair))).toMatch(
      /Too small on BTC\. Use \d+ USDT or more/,
    );
  });

  it("several targets are an error, an indicator close has no estimate", () => {
    expect(
      render(
        form({
          useMultiTp: true,
          multiTp: [
            { uuid: "a", target: "1", amount: "50" },
            { uuid: "b", target: "2", amount: "50" },
          ],
        }),
      ),
    ).toContain("Use a single take profit target with Both");
    expect(render(form({ dealCloseCondition: "techInd" }))).toContain(
      "Amounts are set at the closing price",
    );
  });
});

describe("deal edit payload", () => {
  const deal = (own: Record<string, unknown>) =>
    ({ ...DCA_FORM_DEFAULTS, profitSplitBase: undefined, ...own }) as never;

  it("a deal without the field does not read as changed", () => {
    expect(
      mapFromDataToDealSettings(
        form({ profitSplitBase: "0" }),
        false,
        false,
        deal({}),
      ),
    ).not.toHaveProperty("profitSplitBase");
  });

  it("turning it on and off reaches the mutation", () => {
    expect(
      mapFromDataToDealSettings(form(), false, false, deal({})),
    ).toHaveProperty("profitSplitBase", "50");
    expect(
      mapFromDataToDealSettings(
        form({ profitSplitBase: "0" }),
        false,
        false,
        deal({ profitSplitBase: "50" }),
      ),
    ).toHaveProperty("profitSplitBase", "0");
  });
});
