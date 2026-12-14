import { describe, test, expect } from "vitest";
import {
  hlWalletHash,
  agentRenewal,
  findRenewTarget,
  hyperliquidSiblings,
  hyperliquidAgentExpired,
  isHyperliquidAgentRejection,
  agentSiblings,
  agentExpired,
  isAsterAgentRejection,
} from "@/utils/hyperliquidRenewal";
import { botUrlFor } from "@/components/notifications/botUrl";
import { ExchangeEnum, type ExchangeInUser } from "@/types/exchange.types";

// Hyperliquid API-wallet renewal: which connections need it, which ones a
// renewal must update together, and where its notices lead.

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;
const W = "0xAbC0000000000000000000000000000000000001";

const conn = (
  uuid: string,
  provider: ExchangeEnum,
  key: string,
  hlAgent?: ExchangeInUser["hlAgent"],
): ExchangeInUser => ({
  uuid,
  provider,
  key,
  name: uuid,
  secret: "",
  hlAgent: hlAgent ?? null,
});

describe("agentRenewal", () => {
  test("no expiry known → nothing to show", () => {
    expect(agentRenewal(null, NOW)).toEqual({ status: "ok" });
    expect(agentRenewal({ state: "missing", expiresAt: null }, NOW)).toEqual({
      status: "ok",
    });
  });
  test("more than 14 days left → ok; within 14 → expiring with days left", () => {
    expect(
      agentRenewal({ state: "active", expiresAt: NOW + 30 * DAY }, NOW),
    ).toEqual({ status: "ok" });
    expect(
      agentRenewal({ state: "active", expiresAt: NOW + 2.2 * DAY }, NOW),
    ).toEqual({ status: "expiring", expiresAt: NOW + 2.2 * DAY, daysLeft: 3 });
  });
  test("past expiry → expired, even before the sync relabels it", () => {
    expect(agentRenewal({ state: "active", expiresAt: NOW - 1 }, NOW)).toEqual({
      status: "expired",
      expiresAt: NOW - 1,
    });
  });
});

describe("hyperliquidSiblings", () => {
  const all = [
    conn("spot", ExchangeEnum.hyperliquid, W),
    conn("perp", ExchangeEnum.hyperliquidLinear, W.toLowerCase()),
    conn("master", ExchangeEnum.hyperliquid, W, { state: "master" }),
    conn("other-wallet", ExchangeEnum.hyperliquid, "0xdef"),
    conn("paper", ExchangeEnum.paperHyperliquid, W),
    conn("binance", ExchangeEnum.binance, W),
  ];
  test("same wallet (any case), live Hyperliquid, not master, not the target", () => {
    expect(hyperliquidSiblings(W, all, "spot").map((e) => e.uuid)).toEqual([
      "perp",
    ]);
  });
  test("add flow (no target): every existing live leg of the wallet", () => {
    expect(hyperliquidSiblings(W, all).map((e) => e.uuid)).toEqual([
      "spot",
      "perp",
    ]);
  });
  test("no wallet → nothing", () => {
    expect(hyperliquidSiblings("", all)).toEqual([]);
  });
});

describe("hyperliquidSiblings — sub-accounts of one master", () => {
  // A master approves the agents of all its sub-accounts, under one name, so
  // a renewal on any of them replaces the agent every other one holds.
  const SUB_A = "0x00000000000000000000000000000000000000a1";
  const SUB_B = "0x00000000000000000000000000000000000000b2";
  const OWNER = "owner-hash";
  const all = [
    conn("a-spot", ExchangeEnum.hyperliquid, SUB_A, { ownerHash: OWNER }),
    conn("a-perp", ExchangeEnum.hyperliquidLinear, SUB_A, { ownerHash: OWNER }),
    conn("b-perp", ExchangeEnum.hyperliquidLinear, SUB_B, { ownerHash: OWNER }),
    conn("elsewhere", ExchangeEnum.hyperliquid, "0xdef", {
      ownerHash: "other",
    }),
    conn("unread", ExchangeEnum.hyperliquid, "0xfed"),
  ];
  test("every connection under the same owner, across sub-accounts", () => {
    expect(
      hyperliquidSiblings(SUB_A, all, "a-spot", OWNER).map((e) => e.uuid),
    ).toEqual(["a-perp", "b-perp"]);
  });
  test("owner not read yet → falls back to the same wallet only", () => {
    expect(
      hyperliquidSiblings(SUB_A, all, "a-spot", null).map((e) => e.uuid),
    ).toEqual(["a-perp"]);
  });
});

describe("gone agents", () => {
  test("a confirmed-gone agent needs renewal and counts as expired", () => {
    expect(agentRenewal({ state: "gone", expiresAt: null }, NOW)).toEqual({
      status: "gone",
    });
    expect(
      hyperliquidAgentExpired(
        { provider: ExchangeEnum.hyperliquid, hlAgent: { state: "gone" } },
        NOW,
      ),
    ).toBe(true);
  });
  test("an unconfirmed missing agent still shows nothing", () => {
    expect(agentRenewal({ state: "missing", expiresAt: null }, NOW)).toEqual({
      status: "ok",
    });
  });
  test("?renew=hyperliquid picks a gone connection first", () => {
    const all = [
      conn("later", ExchangeEnum.hyperliquid, W, {
        state: "active",
        expiresAt: NOW + 5 * DAY,
      }),
      conn("dead", ExchangeEnum.hyperliquidLinear, W, { state: "gone" }),
    ];
    expect(findRenewTarget("hyperliquid", all, NOW)?.uuid).toBe("dead");
  });
});

describe("hlWalletHash", () => {
  test("matches the backend's walletHash (sha-256 of the lower-cased address, 32 hex)", async () => {
    // Value computed by main-app's walletHash for this address.
    expect(
      await hlWalletHash("0x1234567890ABCDEF1234567890ABCDEF12345678"),
    ).toBe("cca8973519e4de5d7e52c00731e4be30");
  });
});

describe("findRenewTarget", () => {
  const all = [
    conn("fine", ExchangeEnum.hyperliquid, W, {
      state: "active",
      expiresAt: NOW + 90 * DAY,
    }),
    conn("soon", ExchangeEnum.hyperliquidLinear, W, {
      state: "active",
      expiresAt: NOW + 3 * DAY,
    }),
    conn("dead", ExchangeEnum.hyperliquid, "0x2", {
      state: "expired",
      expiresAt: NOW - DAY,
    }),
    conn("binance", ExchangeEnum.binance, "k"),
  ];
  test("exact uuid", () => {
    expect(findRenewTarget("soon", all, NOW)?.uuid).toBe("soon");
  });
  test('"hyperliquid" picks expired first, then the soonest expiry', () => {
    expect(findRenewTarget("hyperliquid", all, NOW)?.uuid).toBe("dead");
    expect(
      findRenewTarget(
        "hyperliquid",
        all.filter((e) => e.uuid !== "dead"),
        NOW,
      )?.uuid,
    ).toBe("soon");
  });
  test("unknown uuid or a non-Hyperliquid connection → null", () => {
    expect(findRenewTarget("nope", all, NOW)).toBeNull();
    expect(findRenewTarget("binance", all, NOW)).toBeNull();
    expect(findRenewTarget(null, all, NOW)).toBeNull();
  });
});

describe("notifications lead to the renewal", () => {
  test("the expiry notice and the venue refusal both open the renewal", () => {
    expect(
      botUrlFor({
        botId: "system",
        message:
          "Your Hyperliquid API wallet expires in 3 days (30 Nov 2026). Renew it…",
      }),
    ).toBe("/exchanges?renew=hyperliquid");
    expect(
      botUrlFor({
        botId: "65f0c0ffee",
        botType: "dca",
        message:
          "User or API Wallet 0x2c7536e3605d9c16a7a3d7b1898e529396a65c23 does not exist.",
      }),
    ).toBe("/exchanges?renew=hyperliquid");
  });
  test("other bot and system rows keep their routes", () => {
    expect(
      botUrlFor({ botId: "65f0", botType: "grid", message: "Order filled" }),
    ).toBe("/grid/view/65f0");
    expect(botUrlFor({ botId: "system", message: "Replace your key" })).toBe(
      null,
    );
  });
  test("rejection matcher is specific", () => {
    expect(
      isHyperliquidAgentRejection("User or API Wallet 0xab does not exist"),
    ).toBe(true);
    expect(isHyperliquidAgentRejection("Insufficient margin")).toBe(false);
  });
});

// spec 171 §1: the card's connection status must not read "OK" for a
// connection whose API wallet Hyperliquid no longer accepts.
describe("hyperliquidAgentExpired", () => {
  const H = ExchangeEnum.hyperliquidLinear;
  test("expired agent on a live connection → expired", () => {
    expect(
      hyperliquidAgentExpired(
        conn("a", H, W, { state: "expired", expiresAt: NOW - DAY }),
        NOW,
      ),
    ).toBe(true);
    // the stored reading may predate the expiry; the clock decides
    expect(
      hyperliquidAgentExpired(
        conn("a", H, W, { state: "active", expiresAt: NOW - 1 }),
        NOW,
      ),
    ).toBe(true);
  });
  test("expiring, active, unknown or no reading → not expired", () => {
    expect(
      hyperliquidAgentExpired(
        conn("a", H, W, { state: "active", expiresAt: NOW + 3 * DAY }),
        NOW,
      ),
    ).toBe(false);
    expect(
      hyperliquidAgentExpired(
        conn("a", H, W, { state: "missing", expiresAt: null }),
        NOW,
      ),
    ).toBe(false);
    expect(hyperliquidAgentExpired(conn("a", H, W), NOW)).toBe(false);
    expect(hyperliquidAgentExpired(undefined, NOW)).toBe(false);
  });
  test("paper and other exchanges are never expired", () => {
    expect(
      hyperliquidAgentExpired(
        conn("p", ExchangeEnum.paperHyperliquid, W, {
          state: "expired",
          expiresAt: NOW - DAY,
        }),
        NOW,
      ),
    ).toBe(false);
    expect(
      hyperliquidAgentExpired(
        conn("b", ExchangeEnum.binance, "k", {
          state: "expired",
          expiresAt: NOW - DAY,
        }),
        NOW,
      ),
    ).toBe(false);
  });
});

// Aster (spec 431) shares the flow; its reading is stored as `agent`.
describe("Aster API wallet", () => {
  const aster = (
    uuid: string,
    key: string,
    agent?: ExchangeInUser["agent"],
  ): ExchangeInUser => ({
    uuid,
    provider: ExchangeEnum.asterUsdm,
    key,
    name: uuid,
    secret: "",
    agent: agent ?? null,
  });
  const all = [
    conn("hl", ExchangeEnum.hyperliquid, W, {
      state: "expired",
      expiresAt: NOW - DAY,
    }),
    aster("a1", W, { state: "active", expiresAt: NOW + 5 * DAY }),
    aster("a2", W.toLowerCase(), { state: "active", expiresAt: NOW + 5 * DAY }),
    aster("a3", "0x2", { state: "expired", expiresAt: NOW - DAY }),
    { ...aster("paper", W), provider: ExchangeEnum.paperAsterUsdm },
  ];

  test('"aster" resolves among Aster connections only', () => {
    expect(findRenewTarget("aster", all, NOW)?.uuid).toBe("a3");
    expect(findRenewTarget("hyperliquid", all, NOW)?.uuid).toBe("hl");
    expect(findRenewTarget("a1", all, NOW)?.uuid).toBe("a1");
    expect(findRenewTarget("paper", all, NOW)).toBeNull();
  });

  test("siblings: same wallet, same venue", () => {
    expect(agentSiblings("aster", W, all, "a1").map((e) => e.uuid)).toEqual([
      "a2",
    ]);
    expect(hyperliquidSiblings(W, all).map((e) => e.uuid)).toEqual(["hl"]);
  });

  test("expiry reads `agent`, not `hlAgent`", () => {
    expect(agentExpired(all[3], NOW)).toBe(true);
    expect(agentExpired(all[1], NOW)).toBe(false);
    expect(
      agentExpired(
        { provider: ExchangeEnum.asterUsdm, hlAgent: { state: "expired", expiresAt: NOW - DAY } },
        NOW,
      ),
    ).toBe(false);
    expect(agentExpired(all[0], NOW)).toBe(true);
  });

  test("its notices and refusals open the Aster renewal", () => {
    expect(
      botUrlFor({
        botId: "system",
        message:
          "Your Aster API wallet expires in 3 days (30 Nov 2026). Renew it from Exchanges → Renew wallet…",
      }),
    ).toBe("/exchanges?renew=aster");
    expect(
      botUrlFor({
        botId: "system",
        message:
          "Aster no longer recognises your API wallet, so it is refusing your bots' orders.",
      }),
    ).toBe("/exchanges?renew=aster");
    expect(
      botUrlFor({
        botId: "b1",
        botType: "dca",
        message:
          "Invalid API-key: the Aster API wallet is not approved for this account, was removed, or has expired. Approve it again from your Aster connection in Gainium (No agent found)",
      }),
    ).toBe("/exchanges?renew=aster");
    expect(isAsterAgentRejection("Insufficient margin")).toBe(false);
  });
});
