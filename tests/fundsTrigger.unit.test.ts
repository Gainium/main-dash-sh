import { test, expect } from "@playwright/test";

import { summarizeExecution } from "@/types/orderExecution";
import { fundsTriggerChartLines } from "@/features/bots/shared/runtime/dialogs/chartPricePicker";
import type { FundsTrigger } from "@/types";

/**
 * Add / reduce funds with "Wait for a price": the request waits in the bot
 * until price reaches the trigger, then runs with the chosen order type.
 * The summary under the execution block and the chart lines are the two
 * places the user reads what will happen.
 */

test.describe("summary with a trigger price", () => {
  test("market add says it starts at the trigger and reserves nothing", () => {
    const lines = summarizeExecution(
      "addFunds",
      { mode: "market" },
      "manual",
      undefined,
      95,
    );
    expect(lines[0]).toBe(
      "When price reaches 95, the funds are added immediately at market.",
    );
    expect(lines.at(-1)).toContain("no balance is reserved");
  });

  test("a chasing limit starts at the trigger too", () => {
    const lines = summarizeExecution(
      "addFunds",
      { mode: "chase", repriceSec: 10, maxChasePerc: 1, timeoutSec: 35 },
      "manual",
      undefined,
      95,
    );
    expect(lines[0]).toMatch(/^When price reaches 95, a limit order is placed/);
  });

  test("without a trigger nothing changes", () => {
    expect(
      summarizeExecution("addFunds", { mode: "market" }, "manual"),
    ).toEqual(["When you confirm, the funds are added immediately at market."]);
    expect(
      summarizeExecution("reduceFunds", { mode: "market" }, "manual"),
    ).toEqual([
      "When you confirm, the funds are withdrawn immediately at market.",
    ]);
  });
});

test.describe("trigger lines on the chart", () => {
  const trigger = (kind: "add" | "reduce"): FundsTrigger => ({
    id: kind,
    kind,
    triggerPrice: 95,
    direction: "down",
  });

  test("adding to a long buys, reducing it sells; a short is reversed", () => {
    const long = fundsTriggerChartLines(
      [trigger("add"), trigger("reduce")],
      true,
    );
    expect(long.map((l) => l.side)).toEqual(["buy", "sell"]);
    const short = fundsTriggerChartLines(
      [trigger("add"), trigger("reduce")],
      false,
    );
    expect(short.map((l) => l.side)).toEqual(["sell", "buy"]);
  });

  test("lines are dotted, labelled and not draggable", () => {
    const [line] = fundsTriggerChartLines([trigger("add")], true);
    expect(line).toMatchObject({
      price: 95,
      label: "Add funds trigger",
      lineStyle: "dotted",
      isDraggable: false,
    });
  });

  test("no triggers, no lines", () => {
    expect(fundsTriggerChartLines(undefined, true)).toEqual([]);
    expect(fundsTriggerChartLines(null, true)).toEqual([]);
  });
});
