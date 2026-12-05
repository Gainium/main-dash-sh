import { describe, expect, it } from "vitest";

import { IndicatorEnum, PCCompareEnum } from "@/types";
import { INDICATOR_CATALOG } from "@/types/indicators/indicatorCatalog";
import { mergeIndicatorParams } from "@/utils/indicators/indicatorConfigUtils";

// spec 181 — a param change must be able to unset a key (§1, §3, §4).
const field = INDICATOR_CATALOG[IndicatorEnum.pc].fields.find(
  (f) => f.key === "pcCompare",
);
if (!field?.derive) throw new Error("pcCompare derive field missing");
const derive = field.derive;

// What InlineIndicatorConfig emits for a derive select, merged the way the handlers merge.
const pick = (stored: Record<string, unknown>, value: PCCompareEnum) => {
  const params = { ...stored, ...derive.set(value, stored as never) };
  return mergeIndicatorParams(stored, params as never) as Record<string, unknown>;
};

describe("spec 181 — mergeIndicatorParams", () => {
  const base = { uuid: "u1", type: IndicatorEnum.pc, pcValue: "5", indicatorInterval: "1h" };

  it("§1 gt → lt → gt ends at Greater than (pcCompare unset)", () => {
    const lt = pick(base, PCCompareEnum.lt);
    expect(lt.pcCompare).toBe(PCCompareEnum.lt);
    const gt = pick(lt, PCCompareEnum.gt);
    expect("pcCompare" in gt).toBe(false);
    expect(derive.get(gt as never)).toBe(PCCompareEnum.gt);
    expect(gt).toEqual(base);
  });

  it("§1 bw → gt drops both pcCompare and pcValue2", () => {
    const bw = pick(base, PCCompareEnum.bw);
    expect(bw.pcCompare).toBe(PCCompareEnum.bw);
    expect(bw.pcValue2).toBe("10");
    const gt = pick(bw, PCCompareEnum.gt);
    expect("pcCompare" in gt).toBe(false);
    expect("pcValue2" in gt).toBe(false);
  });

  it("§4 null / empty in the change still do not overwrite or unset", () => {
    const merged = mergeIndicatorParams(
      { ...base, pcCompare: PCCompareEnum.lt },
      { pcValue: "", pcCompare: null as never, indicatorInterval: " 4h " } as never,
    ) as Record<string, unknown>;
    expect(merged.pcValue).toBe("5");
    expect(merged.pcCompare).toBe(PCCompareEnum.lt);
    expect(merged.indicatorInterval).toBe("4h");
    expect(merged.uuid).toBe("u1");
  });
});
