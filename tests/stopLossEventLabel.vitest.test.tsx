/**
 * Spec 204 §1.1–§1.4: a stop-loss close and a take profit share an order id
 * prefix; the order's `sl` flag names them.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BotEvent } from "@/hooks/useBotEvents";
import {
  botEventToActivity,
  closingOrderSlById,
  parseOrderDescription,
} from "@/lib/activityEvents";
import type { OrderData } from "@/types";
import { BotTypesEnum } from "@/types";

const state = vi.hoisted(() => ({
  events: [] as unknown[],
  orders: [] as unknown[],
  dealOrdersArgs: [] as unknown[][],
}));

vi.mock("@/hooks/useBotEvents", () => ({
  useBotEvents: () => ({
    events: state.events,
    total: state.events.length,
    hasValidResponse: true,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: async () => undefined,
  }),
}));
vi.mock("@/hooks/useDealOrders", () => ({
  useDealOrders: (...args: unknown[]) => {
    state.dealOrdersArgs.push(args);
    return { orders: args[0] && args[1] ? state.orders : [] };
  },
}));

// The table inside draws nothing without a real layout; what the feed is given
// is what this suite holds.
vi.mock("@/components/widgets/bots/drawer/EventFeed", () => ({
  EventDetailsPre: () => null,
  EventFeed: ({
    rows,
  }: {
    rows: { id: string; order?: { role?: string } }[];
  }) =>
    createElement(
      "ul",
      null,
      rows.map((r) => createElement("li", { key: r.id }, r.order?.role)),
    ),
}));

const ID = "D-TP-close1";
const created = (tail = "") =>
  `Order created, orderId: ${ID}, symbol: BTCUSDT, side: BUY, quantity: 0.007857, price: 46200, type: MARKET${tail}`;

const event = (description: string, _id = description): BotEvent => ({
  _id,
  botId: "b1",
  botType: "dca" as BotEvent["botType"],
  userId: "u1",
  event: "Order",
  description,
  created: "2026-12-20T14:00:00.000Z",
});

const order = (over: Partial<OrderData>): OrderData =>
  ({ clientOrderId: ID, typeOrder: "dealTP", ...over }) as OrderData;

describe("the flag in the event text (§1.2)", () => {
  it.each([
    [created(", sl: true"), "Stop loss"],
    [created(", reduce: true, position side: LONG, sl: true"), "Stop loss"],
    [`Order filled: ${ID} (sl: true)`, "Stop loss"],
    [created(", sl: false"), "Take profit"],
    [`Order filled: ${ID} (sl: false)`, "Take profit"],
    ["Order filled: noprefix123 (sl: true)", "Stop loss"],
  ])("%s → %s", (text, role) => {
    expect(parseOrderDescription(text)?.role).toBe(role);
  });

  it("leaves the other facts as they were", () => {
    expect(
      parseOrderDescription(
        created(", reduce: true, position side: LONG, sl: true"),
      ),
    ).toMatchObject({
      orderId: ID,
      side: "BUY",
      qty: 0.007857,
      price: 46200,
      orderType: "MARKET",
      reduceOnly: true,
    });
    expect(
      parseOrderDescription(`Order filled: ${ID} (sl: true)`)?.orderId,
    ).toBe(ID);
  });
});

describe("events without the flag", () => {
  it("§1.4 are neutral when nothing says", () => {
    for (const text of [
      created(),
      `Order filled: ${ID}`,
      "Order filled: D-MTP-1",
    ]) {
      expect(botEventToActivity(event(text)).order?.role).toBe("Closing order");
    }
  });

  it("§1.3 take the flag from the loaded order", () => {
    const role = (o: Partial<OrderData>) =>
      botEventToActivity(
        event(`Order filled: ${ID}`),
        closingOrderSlById([order(o)]),
      ).order?.role;
    expect(role({ sl: true })).toBe("Stop loss");
    expect(role({ sl: false })).toBe("Take profit");
    // The order does not say, is another order, or only reduces the deal.
    expect(role({})).toBe("Closing order");
    expect(role({ sl: true, clientOrderId: "other" })).toBe("Closing order");
    expect(role({ sl: true, reduceFundsId: "r1" })).toBe("Closing order");
  });

  it("§1.2 the text wins over the loaded order", () => {
    expect(
      botEventToActivity(
        event(`Order filled: ${ID} (sl: false)`),
        closingOrderSlById([order({ sl: true })]),
      ).order?.role,
    ).toBe("Take profit");
  });

  it("keeps the entries as they are", () => {
    const lookup = closingOrderSlById([
      order({ clientOrderId: "D-BO-1", typeOrder: "dealStart", sl: false }),
    ]);
    expect(
      botEventToActivity(event("Order filled: D-BO-1"), lookup).order?.role,
    ).toBe("Base order");
  });
});

describe("the event list (§1.3)", { timeout: 180_000 }, () => {
  beforeEach(() => {
    state.events = [event(`Order filled: ${ID}`, "e1"), event(created(), "e2")];
    state.orders = [order({ sl: true })];
    state.dealOrdersArgs = [];
  });

  afterEach(cleanup);

  const show = async (props: object) => {
    const { DrawerBotEvents } =
      await import("@/components/widgets/bots/drawer/DrawerBotEvents");
    render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(DrawerBotEvents, {
            widgetId: "w",
            botId: "b1",
            botType: BotTypesEnum.dca,
            ...props,
          }),
        ),
      ),
    );
  };

  it("a deal names old events from its orders", async () => {
    await show({ deal: { id: "d1" } });
    expect((await screen.findAllByText(/Stop loss/)).length).toBe(2);
    expect(screen.queryByText(/Take profit/)).toBeNull();
    expect(state.dealOrdersArgs.at(-1)).toEqual(["b1", "d1", BotTypesEnum.dca]);
  });

  it("a bot-wide list loads no orders and stays neutral", async () => {
    await show({ bot: { id: "b1", type: BotTypesEnum.dca, settings: {} } });
    expect((await screen.findAllByText(/Closing order/)).length).toBe(2);
    expect(state.dealOrdersArgs.at(-1)?.[1]).toBe("");
  });
});
