/**
 * Spec 204 §1.5–§1.7: an executed order shows what it executed. The backend
 * stores the average fill price in `price`.
 */
import { describe, expect, it } from "vitest";

import type { OrderData } from "@/types";
import { orderDataToViewOrder } from "@/utils/orders/viewOrder";

const order = (over: Partial<OrderData>): OrderData =>
  ({
    clientOrderId: "D-TP-1",
    dealId: "d1",
    symbol: "BTCUSDT",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    side: "BUY",
    status: "FILLED",
    typeOrder: "dealTP",
    type: "MARKET",
    origQty: "0.007857",
    executedQty: "0.007836",
    price: "46324.18",
    origPrice: "46200",
    updateTime: 1797775212000,
    transactTime: 1797775212000,
    time: 1797775212000,
    ...over,
  }) as unknown as OrderData;

describe("order values (spec 204)", () => {
  it("§1.5 §1.6 a stop loss filled for less than requested", () => {
    const v = orderDataToViewOrder(order({ sl: true }));
    expect(v.total).toBeCloseTo(362.996, 3);
    expect(v.executedPrice).toBe(46324.18);
    expect(v.orderType).toBe("SL order");
    // The requested size stays on the row.
    expect(v.amount).toBe(0.007857);
  });

  it("a take profit filled in full keeps its value", () => {
    const v = orderDataToViewOrder(
      order({
        sl: false,
        type: "LIMIT",
        origQty: "0.5",
        executedQty: "0.5",
        price: "100",
      }),
    );
    expect(v.total).toBe(50);
    expect(v.executedPrice).toBe(100);
    expect(v.orderType).toBe("TP order");
  });

  it.each(["PARTIALLY_FILLED", "CANCELED"])(
    "§1.5 §1.6 a partly filled limit order (%s)",
    (status) => {
      const v = orderDataToViewOrder(
        order({
          status,
          type: "LIMIT",
          origQty: "2",
          executedQty: "0.5",
          price: "100",
        }),
      );
      expect(v.total).toBe(50);
      expect(v.executedPrice).toBe(100);
    },
  );

  it.each(["NEW", "CANCELED"])(
    "§1.7 nothing executed (%s): requested size × price",
    (status) => {
      const v = orderDataToViewOrder(
        order({
          status,
          type: "LIMIT",
          origQty: "2",
          executedQty: "0",
          price: "100",
        }),
      );
      expect(v.total).toBe(200);
      expect(v.executedPrice).toBe(100);
    },
  );
});
