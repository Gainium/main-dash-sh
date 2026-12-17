// Vitest (run from the parent):
//   NODE_ENV=development npx vitest run core/tests/dealEditDcaType.vitest.test.ts
//
// Deal edit drawer, DCA tab: switching a deal between Scaled and Custom, and
// what a save sends for the DCA type and the custom ladder.
import { describe, expect, it } from "vitest";

import { buildDealEditSeedSettings } from "@/components/deals/dealEditSeedSettings";
import {
  mapFromDataToDealSettings,
  pickMassEditChanges,
} from "@/components/deals/dealEditSettingsDiff";
import {
  DCA_FORM_DEFAULTS,
  SHARED_FORM_DEFAULTS,
} from "@/contexts/bots/form/formDefaults";
import { buildCustomRowsFromScaledLadder } from "@/features/bots/bot-types/dca/form/sections/DCASettings";
import {
  BotTypesEnum,
  DCAConditionEnum,
  StrategyEnum,
  type DCADeals,
} from "@/types";
import type { BotFormData } from "@/types/bots/form";
import { handleSettingsUpdate } from "@/utils/bots/dca/handle-settings";

const deal = (id: string, settings: Record<string, unknown>) =>
  ({
    _id: id,
    botId: "bot",
    combo: false,
    strategy: "LONG",
    symbol: { symbol: `${id}USDT`, baseAsset: id, quoteAsset: "USDT" },
    settings,
  }) as unknown as DCADeals;

const scaled = (over: Record<string, unknown> = {}) => ({
  dcaCondition: DCAConditionEnum.percentage,
  dcaCustom: [],
  ordersCount: 5,
  step: "2",
  stepScale: "1",
  volumeScale: "1",
  orderSize: "10",
  useDca: true,
  useTp: true,
  tpPerc: "1",
  ...over,
});

const ladder = [
  { uuid: "a", step: "1", size: "10" },
  { uuid: "b", step: "3", size: "20" },
];

/** The form exactly as DealEditDrawer seeds it. */
const seededForm = (trade: DCADeals[]): BotFormData => {
  const slice = { ...DCA_FORM_DEFAULTS, ...buildDealEditSeedSettings(trade) };
  return {
    ...SHARED_FORM_DEFAULTS,
    type: BotTypesEnum.dca,
    exchangeUUID: "exchange-uuid",
    pair: trade.map((t) => t.symbol.symbol),
    dca: slice,
    combo: {},
    grid: {},
    originalBot: { type: BotTypesEnum.dca, settings: { ...slice } },
  } as unknown as BotFormData;
};

/** One updateFormData call as BotFormProvider applies it for a DCA form. */
const update = (form: BotFormData, field: string, value: unknown) => {
  const result = handleSettingsUpdate(form, field as never, value as never);
  return {
    ...form,
    ...result,
    dca: { ...form.dca, [field]: value, ...result.dca },
  } as BotFormData;
};

describe("deal mass edit never sends a DCA change the user did not make", () => {
  const trade = [
    deal(
      "BTC",
      scaled({ dcaCondition: DCAConditionEnum.custom, dcaCustom: ladder }),
    ),
    deal("ETH", scaled()),
  ];

  it("untouched save sends nothing", () => {
    const form = seededForm(trade);
    for (const t of trade) {
      expect(pickMassEditChanges(form, t.settings)).toEqual({});
    }
  });

  it("editing take profit on a mixed selection keeps the custom ladder", () => {
    // handleSettingsUpdate empties `dcaCustom` on any edit while the DCA type
    // is not Custom — and a mixed selection seeds the type `undefined`.
    const form = update(seededForm(trade), "tpPerc", "2");
    for (const t of trade) {
      const sent = pickMassEditChanges(form, t.settings);
      expect(sent).not.toHaveProperty("dcaCustom");
      expect(sent).not.toHaveProperty("dcaCondition");
    }
  });

  it("switching the type sends the type to the deals that differ", () => {
    const form = update(
      seededForm(trade),
      "dcaCondition",
      DCAConditionEnum.percentage,
    );
    expect(pickMassEditChanges(form, trade[0].settings)).toEqual({
      dcaCondition: DCAConditionEnum.percentage,
    });
    expect(pickMassEditChanges(form, trade[1].settings)).toEqual({});
  });
});

describe("single deal edit: Scaled to Custom", () => {
  it("sends the type and the rows", () => {
    let form = seededForm([deal("BTC", scaled())]);
    form = update(form, "dcaCondition", DCAConditionEnum.custom);
    form = update(form, "dcaCustom", ladder);
    const sent = mapFromDataToDealSettings(form, false);
    expect(sent.dcaCondition).toBe(DCAConditionEnum.custom);
    expect(sent.dcaCustom).toEqual(ladder);
  });

  it("a custom deal edits its rows", () => {
    let form = seededForm([
      deal(
        "BTC",
        scaled({ dcaCondition: DCAConditionEnum.custom, dcaCustom: ladder }),
      ),
    ]);
    const next = [...ladder, { uuid: "c", step: "5", size: "40" }];
    form = update(form, "dcaCustom", next);
    const sent = mapFromDataToDealSettings(form, false);
    expect(sent).toEqual({ dcaCustom: next });
  });

  it("back to Scaled sends the type only", () => {
    let form = seededForm([
      deal(
        "BTC",
        scaled({ dcaCondition: DCAConditionEnum.custom, dcaCustom: ladder }),
      ),
    ]);
    form = update(form, "dcaCondition", DCAConditionEnum.percentage);
    form = update(form, "step", "3");
    expect(mapFromDataToDealSettings(form, false)).toEqual({
      dcaCondition: DCAConditionEnum.percentage,
      step: "3",
    });
  });
});

describe("buildCustomRowsFromScaledLadder", () => {
  /** Level prices the engine places for a custom ladder (dcaHelper). */
  const customPrices = (rows: { step: string }[], long: boolean) => {
    const out: number[] = [];
    let price = 100;
    for (const r of rows) {
      price *= long ? 1 - +r.step / 100 : 1 + +r.step / 100;
      out.push(price);
    }
    return out;
  };
  /** Level prices of the scaled ladder: step × stepScale^(i-1) off the start. */
  const scaledPrices = (
    n: number,
    step: number,
    scale: number,
    long: boolean,
  ) => {
    const out: number[] = [];
    let level = 100;
    for (let i = 1; i <= n; i++) {
      level -= (long ? 1 : -1) * 100 * (step / 100) * scale ** (i - 1);
      out.push(level);
    }
    return out;
  };

  it.each([
    [StrategyEnum.long, true],
    [StrategyEnum.short, false],
  ])("reproduces the scaled ladder (%s)", (strategy, long) => {
    const rows = buildCustomRowsFromScaledLadder({
      ordersCount: "4",
      step: "2",
      stepScale: "1.5",
      volumeScale: "2",
      orderSize: "10",
      strategy,
    });
    expect(rows.map((r) => r.size)).toEqual(["10", "20", "40", "80"]);
    const want = scaledPrices(4, 2, 1.5, long);
    customPrices(rows, long).forEach((p, i) => {
      expect(Math.abs(p - want[i]) / want[i]).toBeLessThan(0.0005);
    });
    expect(new Set(rows.map((r) => r.uuid)).size).toBe(4);
  });

  it("stops where a long ladder would reach zero", () => {
    const rows = buildCustomRowsFromScaledLadder({
      ordersCount: "10",
      step: "30",
      stepScale: "1",
      volumeScale: "1",
      orderSize: "10",
      strategy: StrategyEnum.long,
    });
    expect(rows).toHaveLength(3);
  });

  it("returns no rows without a usable step", () => {
    expect(
      buildCustomRowsFromScaledLadder({
        ordersCount: "3",
        step: "",
        stepScale: "1",
        volumeScale: "1",
        orderSize: "10",
        strategy: StrategyEnum.long,
      }),
    ).toEqual([]);
  });
});

describe("deal edit seed: bot-level ATR/ADR spacing", () => {
  const atrBot = {
    scaleDcaType: "atr",
    tpPerc: "3",
    indicators: [
      { uuid: "atr", type: "ATR", indicatorAction: "startDca", section: "dca" },
      { uuid: "rsi", type: "RSI", indicatorAction: "closeDeal", section: "tp" },
    ],
  };

  it("takes the spacing and its indicator from the bot the deal belongs to", () => {
    const d = deal("BTC", scaled({ scaleDcaType: null, tpPerc: "2.5" }));
    const seed = buildDealEditSeedSettings([d], () => atrBot) as Record<
      string,
      unknown
    >;
    expect(seed["scaleDcaType"]).toBe("atr");
    expect(seed["indicators"]).toEqual([atrBot.indicators[0]]);
    // The deal's own values still win.
    expect(seed["tpPerc"]).toBe("2.5");
  });

  it("adds nothing for a bot spaced by percentage", () => {
    const d = deal("BTC", scaled());
    const seed = buildDealEditSeedSettings([d], () => ({
      ...atrBot,
      scaleDcaType: "percentage",
    })) as Record<string, unknown>;
    expect(seed["scaleDcaType"]).toBeUndefined();
    expect(seed["indicators"]).toBeUndefined();
  });

  it("takes Risk:Reward from the bot when the deal stores none", () => {
    const d = deal("BTC", scaled({ useRiskReward: null }));
    const seed = buildDealEditSeedSettings([d], () => ({
      useRiskReward: true,
      riskUseTpRatio: true,
    })) as Record<string, unknown>;
    expect(seed["useRiskReward"]).toBe(true);
    expect(seed["riskUseTpRatio"]).toBe(true);
    const own = buildDealEditSeedSettings(
      [deal("BTC", scaled({ useRiskReward: false }))],
      () => ({ useRiskReward: true })
    ) as Record<string, unknown>;
    expect(own["useRiskReward"]).toBe(false);
  });
});
