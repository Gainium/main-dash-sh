import { describe, test, expect } from "vitest";
import {
  builderFeeLow,
  builderFeePercent,
  findBuilderFeeTarget,
  isHyperliquidBuilderFeeRejection,
} from "@/utils/hyperliquidBuilderFee";
import { botUrlFor } from "@/components/notifications/botUrl";
import { ExchangeEnum, type ExchangeInUser } from "@/types/exchange.types";

// Hyperliquid builder-fee re-approval: which connections need it and where
// its notices and the venue's refusal lead.

const W = "0xAbC0000000000000000000000000000000000001";

const conn = (over: Partial<ExchangeInUser>): ExchangeInUser =>
  ({
    uuid: "u1",
    name: "HL",
    provider: ExchangeEnum.hyperliquidLinear,
    key: W,
    secret: "",
    affiliate: true,
    ...over,
  }) as ExchangeInUser;

describe("builder fee — which connections need re-approval", () => {
  test("low only on a live free-plan Hyperliquid leg", () => {
    expect(builderFeeLow(conn({ builderFee: { state: "low" } }))).toBe(true);
    expect(builderFeeLow(conn({ builderFee: { state: "ok" } }))).toBe(false);
    expect(builderFeeLow(conn({ builderFee: { state: "unknown" } }))).toBe(
      false,
    );
    expect(
      builderFeeLow(conn({ affiliate: false, builderFee: { state: "low" } })),
    ).toBe(false);
    expect(builderFeeLow(conn({}))).toBe(false);
  });

  test("?builderFee= resolves an exact uuid, or the first low connection", () => {
    const ok = conn({ uuid: "a", builderFee: { state: "ok" } });
    const low = conn({ uuid: "b", builderFee: { state: "low" } });
    expect(findBuilderFeeTarget("a", [ok, low])?.uuid).toBe("a");
    expect(findBuilderFeeTarget("hyperliquid", [ok, low])?.uuid).toBe("b");
    expect(findBuilderFeeTarget("hyperliquid", [ok])).toBe(null);
    expect(findBuilderFeeTarget("zzz", [ok, low])).toBe(null);
    expect(findBuilderFeeTarget(null, [ok, low])).toBe(null);
  });

  test("fees read as percent", () => {
    expect(builderFeePercent(70)).toBe("0.07%");
    expect(builderFeePercent(45)).toBe("0.045%");
    expect(builderFeePercent(0)).toBe("0%");
  });
});

describe("builder fee — notices and refusals open the approval", () => {
  test("the venue refusal on a bot message", () => {
    expect(
      isHyperliquidBuilderFeeRejection("Builder fee has not been approved."),
    ).toBe(true);
    expect(
      botUrlFor({
        botId: "b1",
        botType: "dca",
        message: "Reason Builder fee has not been approved. Method x",
      }),
    ).toBe("/exchanges?builderFee=hyperliquid");
  });

  test("the system notice", () => {
    expect(
      botUrlFor({
        botId: "system",
        message:
          "Your Hyperliquid wallet no longer approves Gainium's builder fee (0.045% perps / 0.07% spot), so Hyperliquid refuses your bots' orders on HL.",
      }),
    ).toBe("/exchanges?builderFee=hyperliquid");
  });

  test("an API-wallet notice still goes to the renewal", () => {
    expect(
      botUrlFor({
        botId: "system",
        message: "Your Hyperliquid API wallet expires in 3 days (1 Jan 2027).",
      }),
    ).toBe("/exchanges?renew=hyperliquid");
  });
});

describe("builder fee — Aster", () => {
  const aster = (over: Partial<ExchangeInUser>) =>
    conn({ provider: ExchangeEnum.asterUsdm, ...over });

  test("low on a live free-plan Aster leg; resolved by the `aster` keyword", () => {
    const hlLow = conn({ uuid: "h", builderFee: { state: "low" } });
    const asLow = aster({ uuid: "a", builderFee: { state: "low" } });
    expect(builderFeeLow(asLow)).toBe(true);
    expect(
      builderFeeLow(
        aster({ provider: ExchangeEnum.paperAsterUsdm, builderFee: { state: "low" } }),
      ),
    ).toBe(false);
    expect(findBuilderFeeTarget("aster", [hlLow, asLow])?.uuid).toBe("a");
    expect(findBuilderFeeTarget("hyperliquid", [asLow, hlLow])?.uuid).toBe("h");
  });

  test("its notice and refusal open the Aster approval", () => {
    expect(
      botUrlFor({
        botId: "system",
        message:
          "Your Aster wallet no longer approves Gainium's builder fee (0.045% perps), so Aster refuses your bots' orders.",
      }),
    ).toBe("/exchanges?builderFee=aster");
    expect(
      botUrlFor({
        botId: "b1",
        botType: "dca",
        message:
          "Aster builder fee has not been approved for Gainium on this account (approval missing, revoked, or below the fee). Approve it again from your Aster connection in Gainium",
      }),
    ).toBe("/exchanges?builderFee=aster");
  });
});
