import { describe, expect, it } from "vitest";

import { IndicatorEnum } from "@/types";
import { INDICATOR_CATALOG } from "@/types/indicators/indicatorCatalog";
import { mergeIndicatorParams } from "@/utils/indicators/indicatorConfigUtils";
import { parseSessionTime } from "@/utils/indicators/sessionWindow";

// spec 192 — the Session selector must be able to go back to All day and to Custom.
const field = INDICATOR_CATALOG[IndicatorEnum.session].fields.find(
  (f) => f.key === "sessionPreset",
);
if (!field?.derive) throw new Error("sessionPreset derive field missing");
const derive = field.derive;

// What InlineIndicatorConfig emits for a derive select, merged the way the handlers merge.
const pick = (stored: Record<string, unknown>, value: string) => {
  const params = { ...stored, ...derive.set(value, stored as never) };
  return mergeIndicatorParams(stored, params as never) as Record<string, unknown>;
};

describe("spec 192 — Session preset re-selection", () => {
  const base = {
    uuid: "s1",
    type: IndicatorEnum.session,
    sessionDays: [1, 2, 3, 4, 5],
  };
  const london = pick(base, "london");

  it("london is stored as its hours", () => {
    expect(london.sessionStart).toBe("08:00");
    expect(london.sessionEnd).toBe("17:00");
    expect(london.sessionTimezone).toBe("Europe/London");
    expect(derive.get(london as never)).toBe("london");
  });

  it("§1 preset → All day clears the hours", () => {
    const allDay = pick(london, "allDay");
    expect("sessionStart" in allDay).toBe(false);
    expect("sessionEnd" in allDay).toBe(false);
    expect(derive.get(allDay as never)).toBe("allDay");
    // the engine reads missing hours as the whole day
    expect(parseSessionTime(allDay.sessionStart as never)).toBeNull();
    expect(allDay.sessionDays).toEqual([1, 2, 3, 4, 5]);
  });

  it("§2 preset → Custom keeps the hours, switches to UTC, resolves Custom", () => {
    const custom = pick(london, "custom");
    expect(custom.sessionStart).toBe("08:00");
    expect(custom.sessionEnd).toBe("17:00");
    expect(custom.sessionTimezone).toBe("UTC");
    expect(derive.get(custom as never)).toBe("custom");
  });

  it("§3 preset → Custom → All day ends with no hours", () => {
    const allDay = pick(pick(london, "custom"), "allDay");
    expect("sessionStart" in allDay).toBe(false);
    expect("sessionEnd" in allDay).toBe(false);
    expect(derive.get(allDay as never)).toBe("allDay");
  });

  it("§4 All day → Custom still seeds 09:00–17:00; Custom → Custom is a no-op", () => {
    const custom = pick(base, "custom");
    expect(custom.sessionStart).toBe("09:00");
    expect(custom.sessionEnd).toBe("17:00");
    expect(derive.get(custom as never)).toBe("custom");
    expect(pick(custom, "custom")).toEqual(custom);
  });
});
