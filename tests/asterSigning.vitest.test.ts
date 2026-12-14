import { describe, test, expect, vi } from "vitest";
import { Wallet } from "ethers";
import {
  asterAgentParams,
  asterBuilderMaxFeeRate,
  approveAsterBuilders,
  checkAsterApprovals,
  ensureAsterBuilders,
  signAsterAgentMessage,
  asterNonce,
  asterQueryString,
  buildAsterTypedData,
  classifyAsterError,
  completeAsterSetup,
  signAndSubmitAster,
  type AsterWalletProvider,
} from "@/utils/aster";
import { builderFeeVenueOf, offersUnlimitedTrading } from "@/constants/unlimitedTrading";
import { ExchangeEnum } from "@/types/exchange.types";

// Fixed keys: the vectors below were produced by the P0 probe's own signer
// (the one whose approvals Aster testnet accepted) for these same inputs.
const USER_PK = `0x${"11".repeat(32)}`;
const AGENT = "0x1563915e194D8CfBA1943570603F7606A3115508";
const BUILDER = "0x5CbDd86a2FA8Dc4bDdd8a8f69dBa48572EeC07FB";
const USER = "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A";
// (Wallet.createRandom cannot run under jsdom: its random bytes come from
// another realm. The flow takes the agent as an option for that reason.)
const AGENT_WALLET = {
  address: AGENT,
  privateKey: `0x${"22".repeat(32)}`,
};

const agentParams = {
  agentName: "Gainium",
  agentAddress: AGENT,
  expired: 1800000000000,
  canSpotTrade: false,
  canPerpTrade: true,
  canWithdraw: false,
  asterChain: "Testnet",
  user: USER,
  nonce: 1765700000000000,
};
const builderParams = {
  builder: BUILDER,
  maxFeeRate: "0.00045",
  builderName: "Gainium",
  asterChain: "Testnet",
  user: USER,
  nonce: 1765700000000001,
};

const VECTORS = {
  56: {
    agent:
      "0xedc9581a3cf3765d62bfb2a1cacead5c8b50cec184cbe0b1bbda17ba7bce121007ff23e53acff3d88d8c21f37e8af14b40d838c848812e5fa88456eb22676a201b",
    builder:
      "0xbd0cb06c9a1b62bd50c6a917f7fca99d3c1640b0b64faa0e83a819835278e94912a26a06a4bb0edfc42596a1a2b8e27e21b5bfea80d4955056df87f0bb326b991c",
  },
  714: {
    agent:
      "0xe3dfb6a33ada9711905910522d941ad125c367ad0bbbfcf7a428f23637eac6936521813a549e1780971f24a9a260f051f1682aec93c5663235fbb9d7640ebd941b",
    builder:
      "0xdb0eb06b0b48a43171b3859ff9e0d1842b60bba4e7246a098a9403ab88c1e51c5b3380919df0656ef341e85a68e8a9bf5a832d109134a01a5ac40ff625c8fa3b1c",
  },
} as const;

/** Sign typed data the way a wallet's eth_signTypedData_v4 does. */
const signWithEthers = async (
  typed: ReturnType<typeof buildAsterTypedData>,
) => {
  const types = { ...typed.types } as Record<string, unknown>;
  delete types["EIP712Domain"];
  return new Wallet(USER_PK).signTypedData(
    typed.domain,
    types as never,
    typed.message,
  );
};

/** A fake injected wallet on `chainId`, signing with USER_PK. */
const fakeWallet = (chainId: number, calls: string[] = []) =>
  ({
    request: async ({ method, params }) => {
      calls.push(method);
      if (method === "eth_chainId") return `0x${chainId.toString(16)}`;
      if (method === "eth_signTypedData_v4") {
        const [, json] = params as [string, string];
        return signWithEthers(JSON.parse(json));
      }
      throw new Error(`unexpected ${method}`);
    },
  }) satisfies AsterWalletProvider;

describe("Aster typed data", () => {
  test("domain, capitalised fields and inferred types", () => {
    const t = buildAsterTypedData("ApproveAgent", agentParams, 56);
    expect(t.domain).toEqual({
      name: "AsterSignTransaction",
      version: "1",
      chainId: 56,
      verifyingContract: "0x0000000000000000000000000000000000000000",
    });
    expect(t.types.ApproveAgent).toEqual([
      { name: "AgentName", type: "string" },
      { name: "AgentAddress", type: "string" },
      { name: "Expired", type: "uint256" },
      { name: "CanSpotTrade", type: "bool" },
      { name: "CanPerpTrade", type: "bool" },
      { name: "CanWithdraw", type: "bool" },
      { name: "AsterChain", type: "string" },
      { name: "User", type: "string" },
      { name: "Nonce", type: "uint256" },
    ]);
    expect(t.message["AgentAddress"]).toBe(AGENT);
  });

  for (const chainId of [56, 714] as const) {
    test(`signatures match the probe's vectors on chain ${chainId}`, async () => {
      expect(
        await signWithEthers(
          buildAsterTypedData("ApproveAgent", agentParams, chainId),
        ),
      ).toBe(VECTORS[chainId].agent);
      expect(
        await signWithEthers(
          buildAsterTypedData("ApproveBuilder", builderParams, chainId),
        ),
      ).toBe(VECTORS[chainId].builder);
    });
  }

  test("query strings match the probe's", () => {
    expect(asterQueryString(agentParams, VECTORS[56].agent, 56)).toBe(
      `agentName=Gainium&agentAddress=${AGENT}&expired=1800000000000&canSpotTrade=false&canPerpTrade=true&canWithdraw=false&asterChain=Testnet&user=${USER}&nonce=1765700000000000&signature=${VECTORS[56].agent}&signatureChainId=56`,
    );
    expect(asterQueryString(builderParams, VECTORS[714].builder, 714)).toBe(
      `builder=${BUILDER}&maxFeeRate=0.00045&builderName=Gainium&asterChain=Testnet&user=${USER}&nonce=1765700000000001&signature=${VECTORS[714].builder}&signatureChainId=714`,
    );
  });

  test("nonces never repeat within a second", () => {
    const t = 1765700000123;
    const a = asterNonce(t);
    const b = asterNonce(t + 10);
    const c = asterNonce(t + 1000);
    expect(b).toBe(a + 1);
    expect(c).toBe(1765700001000000);
  });
});

describe("Aster submission", () => {
  test("signs on the wallet's current chain and posts the probe's payload", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async () =>
      new Response('{"code":200,"msg":"success"}', { status: 200 }),
    );
    await signAndSubmitAster(
      fakeWallet(714, calls),
      USER,
      "ApproveBuilder",
      { builder: BUILDER, maxFeeRate: "0.00045", builderName: "Gainium" },
      { testnet: true, fetchImpl, nonce: 1765700000000001 },
    );
    expect(calls).toEqual(["eth_chainId", "eth_signTypedData_v4"]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      `https://fapi.asterdex-testnet.com/fapi/v3/approveBuilder?builder=${BUILDER}&maxFeeRate=0.00045&builderName=Gainium&asterChain=Testnet&user=${USER}&nonce=1765700000000001&signature=${VECTORS[714].builder}&signatureChainId=714`,
    );
    expect(init.method).toBe("POST");
  });

  test("an Aster refusal is thrown with its reason", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response('{"error":"Signature check failed"}', { status: 400 }),
    );
    await expect(
      signAndSubmitAster(fakeWallet(56), USER, "ApproveAgent", {}, {
        testnet: true,
        fetchImpl,
      }),
    ).rejects.toThrow("Signature check failed");
  });

  test("no builder address: refused before any signature", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async () => new Response("[]"));
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
      testnet: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.kind).toBe("builderUnknown");
    expect(calls).toEqual([]);
  });
});

describe("Aster errors", () => {
  test.each([
    [{ code: 4001, message: "User rejected the request." }, "rejected"],
    [{ code: "ACTION_REJECTED" }, "rejected"],
    ["Signature check failed", "wrongAccount"],
    [`Builder address:${BUILDER} has no ASTER balance `, "builderSide"],
    [`Builder address:${BUILDER} not registered in Aster `, "builderSide"],
    ["-5050 This function can only be used after deposit", "deposit"],
    [
      "Deposit to Aster first: Aster refuses trading and account calls until the main wallet has made a deposit",
      "deposit",
    ],
    [new TypeError("Failed to fetch"), "network"],
    ["something else", "other"],
  ])("%j → %s", (e, kind) => {
    expect(classifyAsterError(e, USER).kind).toBe(kind);
  });

  test("wrong account names the wallet", () => {
    expect(classifyAsterError("Signature check failed", USER).details).toContain(
      "0x19E7…ff2A",
    );
  });
});

describe("Aster in the unlimited-trading registry", () => {
  test("builder-fee venue with a 0.07% spot leg and a 0.045% perps leg", () => {
    for (const id of [ExchangeEnum.aster, ExchangeEnum.asterUsdm, ExchangeEnum.asterAll]) {
      expect(offersUnlimitedTrading(id)).toBe(true);
      expect(builderFeeVenueOf(id)?.name).toBe("Aster");
    }
    for (const id of [ExchangeEnum.paperAster, ExchangeEnum.paperAsterUsdm, ExchangeEnum.paperAsterAll]) {
      expect(offersUnlimitedTrading(id)).toBe(false);
    }
    const v = builderFeeVenueOf(ExchangeEnum.asterAll);
    expect(v?.legs).toEqual({
      [ExchangeEnum.aster]: { market: "spot", feeTenthBp: 70 },
      [ExchangeEnum.asterUsdm]: { market: "perps", feeTenthBp: 45 },
    });
    expect(v?.connectNote).toContain("0.07% for spot and 0.045% for perpetuals");
    expect(builderFeeVenueOf(ExchangeEnum.hyperliquidAll)?.name).toBe(
      "Hyperliquid",
    );
  });
});

describe("Aster success needs code 200 and msg success", () => {
  test.each([
    ['{"code":200,"msg":"success"}', 200, true],
    ["", 200, false],
    ["{}", 200, false],
    ['{"code":200,"msg":"pending"}', 200, false],
    ['{"msg":"success"}', 200, false],
    ["ok", 200, false],
    ['{"code":200,"msg":"success"}', 201, false],
  ])("%s (HTTP %i) → accepted %s", async (body, status, ok) => {
    const fetchImpl = vi.fn(async () => new Response(body, { status }));
    const p = signAndSubmitAster(fakeWallet(56), USER, "ApproveAgent", {}, {
      testnet: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    if (ok) await expect(p).resolves.toBeUndefined();
    else await expect(p).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Spot: one agent for both legs, the spot builder bundled into approveAgent,
// and success read back from Aster (approveAgent is not atomic).
// ---------------------------------------------------------------------------

const AGENT_PK = AGENT_WALLET.privateKey;

describe("Aster agent: spot and perps, spot builder bundled", () => {
  // Vectors from the P0 probe's own signer (signMain) for these inputs.
  const bundled = {
    ...asterAgentParams(AGENT, 1800000000000, {
      builder: BUILDER,
      maxFeeRate: "0.0001",
    }),
    asterChain: "Testnet",
    user: USER,
    nonce: 1765700000000000,
  };

  test("fields, in the order Aster checks them", () => {
    const t = buildAsterTypedData("ApproveAgent", bundled, 56);
    expect(t.types.ApproveAgent).toEqual([
      { name: "AgentName", type: "string" },
      { name: "AgentAddress", type: "string" },
      { name: "Expired", type: "uint256" },
      { name: "CanSpotTrade", type: "bool" },
      { name: "CanPerpTrade", type: "bool" },
      { name: "CanWithdraw", type: "bool" },
      { name: "SpotBuilder", type: "string" },
      { name: "MaxSpotFeeRate", type: "string" },
      { name: "SpotBuilderName", type: "string" },
      { name: "AsterChain", type: "string" },
      { name: "User", type: "string" },
      { name: "Nonce", type: "uint256" },
    ]);
    expect(t.message).toMatchObject({
      CanSpotTrade: true,
      CanPerpTrade: true,
      CanWithdraw: false,
    });
  });

  test.each([
    [56, "0x282af3d1c5bad066b5e1d2f31ab6fddf8a8e4644a6f11eae45ae1da27c00819627dc26aa6eb8eae025ea4688b6a3b2ae7c98f4d0a411cb15e7ca02793f694eb61b"],
    [714, "0xb96f7336b629610635ec7c4bf3bcecb402cc31ce9a89329ecf0219203e1ffe04014e8a804d8fe854773c7edd68508398cb0949dae2e58591ee3c886eb30e43a31c"],
  ])("signature matches the probe's vector on chain %i", async (chainId, sig) => {
    expect(
      await signWithEthers(buildAsterTypedData("ApproveAgent", bundled, chainId)),
    ).toBe(sig);
  });

  test("separate spot ApproveBuilder matches the probe's vector", async () => {
    const p = {
      builder: BUILDER,
      maxFeeRate: "0.0007",
      builderName: "Gainium",
      asterChain: "Mainnet",
      user: USER,
      nonce: 1765700000000003,
    };
    expect(await signWithEthers(buildAsterTypedData("ApproveBuilder", p, 56))).toBe(
      "0x7c55f864eb123dbfe782e153e8522c4960c399c2791c413d8da1cdcd64b6cf4a34871ff725dc7ae70168d8fa0e881ac835c7633694aab9d8a6c1f8a5a0e5a29f1c",
    );
  });

  test("without a builder the agent carries no spot builder fields", () => {
    expect(Object.keys(asterAgentParams(AGENT, 1))).toEqual([
      "agentName",
      "agentAddress",
      "expired",
      "canSpotTrade",
      "canPerpTrade",
      "canWithdraw",
    ]);
  });

  test("agent-signed reads use the probe's Message signature (714 testnet, 1666 mainnet)", async () => {
    const q = `user=${USER}&signer=${AGENT}&nonce=1765700000000002`;
    expect(await signAsterAgentMessage(AGENT_PK, q, true)).toBe(
      "0xcd72109eca76bf719965b6ed0f249ce9852f18a01e9db3be09e25e40b439cb795196a48bfc850e4f6729e25a8aa822d6d3c2fc39bd496dee9fa214651733fd871b",
    );
    expect(await signAsterAgentMessage(AGENT_PK, q, false)).toBe(
      "0xc544528b54ad632c023bafba0517081820b9920fde18a6553a22ee32f3f56de158b65e3a128e60c56b63f569088bc8aed4c9f4e3d67bf97a95274af48dcec30f1c",
    );
  });
});

describe("Aster builder fee per env", () => {
  test("perps 0.045% everywhere; spot 0.07% on mainnet, testnet's 0.01% cap on testnet", () => {
    expect(asterBuilderMaxFeeRate("perps", false)).toBe("0.00045");
    expect(asterBuilderMaxFeeRate("perps", true)).toBe("0.00045");
    expect(asterBuilderMaxFeeRate("spot", false)).toBe("0.0007");
    expect(asterBuilderMaxFeeRate("spot", true)).toBe("0.0001");
  });
});

describe("Aster read-back decision", () => {
  const BOTH = ["perps", "spot"] as const;
  test("perps-only: a missing spot builder is not required", () => {
    expect(
      checkAsterApprovals({ agent: "ok", perpsBuilder: 0.00045, spotBuilder: null }, ["perps"], false),
    ).toEqual({ next: "done" });
  });
  const ok = { agent: "ok" as const, perpsBuilder: 0.00045, spotBuilder: 0.0001 };
  test("agent and both builders → done (testnet)", () => {
    expect(checkAsterApprovals(ok, BOTH, true)).toEqual({ next: "done" });
  });
  test("agent ok, spot builder missing → one separate spot prompt", () => {
    expect(checkAsterApprovals({ ...ok, spotBuilder: null }, BOTH, true)).toEqual({
      next: "approveBuilders",
      markets: ["spot"],
    });
  });
  test("a spot cap below the env's fee counts as missing (mainnet 0.07%)", () => {
    expect(checkAsterApprovals(ok, BOTH, false)).toEqual({
      next: "approveBuilders",
      markets: ["spot"],
    });
  });
  test("agent missing → error, whatever the builders", () => {
    expect(checkAsterApprovals({ ...ok, agent: "missing" }, BOTH, true)).toEqual({
      next: "fail",
      reason: "agentMissing",
    });
  });
  test("agent without spot permission → error", () => {
    expect(checkAsterApprovals({ ...ok, agent: "limited" }, [], true)).toMatchObject({
      next: "fail",
    });
  });
  test("paid: the agent alone is enough", () => {
    expect(
      checkAsterApprovals({ agent: "ok", perpsBuilder: null, spotBuilder: null }, [], true),
    ).toEqual({ next: "done" });
  });
});

/**
 * A fake Aster testnet: records what was posted, keeps the agent and both
 * builder approvals, answers the agent-signed reads from them.
 */
const fakeAster = (o: {
  /** approveAgent's answer when the spot builder is bundled. */
  bundledSpot?: "accepted" | "refusedAgentKept" | "refusedNoAgent";
  separateSpot?: "accepted" | "acceptedNotRecorded" | "refused";
  agentAnswerWithoutBuilder?: "ok" | "refused";
  /** The agent row Aster lists: missing a permission. */
  agentLimited?: boolean;
  /** Agent-list reads that answer "No agent found" before it shows up. */
  agentListedAfterReads?: number;
} = {}) => {
  let agentReads = 0;
  const state = {
    agent: null as null | { address: string; spot: boolean; perp: boolean },
    perps: null as number | null,
    spot: null as number | null,
  };
  const posted: string[] = [];
  const reads: string[] = [];
  const json = (b: unknown, status = 200) =>
    new Response(typeof b === "string" ? b : JSON.stringify(b), { status });
  const fetchImpl = vi.fn(async (u: string, init?: RequestInit) => {
    if (u.endsWith("/broker-codes")) {
      return json([{ exchange: "asterUsdm", code: BUILDER }]);
    }
    const url = new URL(u);
    const q = url.searchParams;
    const where = `${url.host.startsWith("sapi") ? "sapi" : "fapi"}:${url.pathname.split("/").pop()}`;
    if (init?.method === "POST") {
      posted.push(where);
      if (where === "fapi:approveBuilder") {
        state.perps = Number(q.get("maxFeeRate"));
        return json({ code: 200, msg: "success" });
      }
      if (where === "sapi:approveBuilder") {
        if (o.separateSpot === "refused") {
          return json({ code: -1000, msg: "Exceed max builder fee rate: 0.0001" }, 400);
        }
        if (o.separateSpot !== "acceptedNotRecorded") {
          state.spot = Number(q.get("maxFeeRate"));
        }
        return json("");
      }
      if (where === "fapi:approveAgent") {
        const agent = {
          address: `${q.get("agentAddress")}`,
          spot: q.get("canSpotTrade") === "true" && !o.agentLimited,
          perp: q.get("canPerpTrade") === "true",
        };
        if (q.get("spotBuilder")) {
          const mode = o.bundledSpot ?? "accepted";
          if (mode !== "refusedNoAgent") state.agent = agent;
          if (mode === "accepted") {
            state.spot = Number(q.get("maxSpotFeeRate"));
            return json({ code: 200, msg: "success" });
          }
          return json({ error: "Exceed max builder fee rate: 0.0001" }, 400);
        }
        if (o.agentAnswerWithoutBuilder === "refused") {
          return json({ error: "Signature check failed" }, 400);
        }
        state.agent = agent;
        return json({ code: 200, msg: "success" });
      }
    }
    reads.push(where);
    expect(q.get("signer")).toBe(AGENT);
    expect(q.get("signature")).toMatch(/^0x[0-9a-f]{130}$/);
    if (where === "fapi:agent") agentReads += 1;
    if (
      !state.agent ||
      state.agent.address !== q.get("signer") ||
      (where === "fapi:agent" && agentReads <= (o.agentListedAfterReads ?? 0))
    ) {
      return json({ code: -1000, msg: "No agent found" }, 400);
    }
    if (where === "fapi:agent") {
      return json([
        {
          agentAddress: state.agent.address,
          agentName: "Gainium",
          canSpotTrade: state.agent.spot,
          canPerpTrade: state.agent.perp,
          canWithdraw: false,
        },
      ]);
    }
    const rate = where === "fapi:builder" ? state.perps : state.spot;
    return json(
      rate === null
        ? []
        : [{ userAddress: USER, builderAddress: BUILDER, maxFeeRate: rate, builderName: "Gainium" }],
    );
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, posted, reads, state };
};

describe("Aster connect: spot + perps", () => {
  test("free: two prompts — perps builder, then the agent with the spot builder bundled — read back", async () => {
    const calls: string[] = [];
    const f = fakeAster();
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(true);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(2);
    expect(f.posted).toEqual(["fapi:approveBuilder", "fapi:approveAgent"]);
    expect(f.reads.sort()).toEqual(["fapi:agent", "fapi:builder", "sapi:builder"]);
    const agentUrl = (f.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as string)
      .find((u) => u.includes("/approveAgent?"));
    expect(agentUrl).toContain(
      `canSpotTrade=true&canPerpTrade=true&canWithdraw=false&spotBuilder=${BUILDER}&maxSpotFeeRate=0.0001&spotBuilderName=Gainium`,
    );
    expect(f.state).toMatchObject({ perps: 0.00045, spot: 0.0001 });
  });

  test("mainnet bundles the spot builder at 0.07%", async () => {
    const f = fakeAster();
    await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: false,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    const agentUrl = (f.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as string)
      .find((u) => u.includes("/approveAgent?"));
    expect(agentUrl).toMatch(/^https:\/\/fapi\.asterdex\.com\//);
    expect(agentUrl).toContain("maxSpotFeeRate=0.0007");
  });

  test("bundled spot builder refused but the agent was created → one separate spot prompt, then success", async () => {
    const calls: string[] = [];
    const f = fakeAster({ bundledSpot: "refusedAgentKept" });
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(true);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(3);
    expect(f.posted).toEqual([
      "fapi:approveBuilder",
      "fapi:approveAgent",
      "sapi:approveBuilder",
    ]);
    expect(f.state.spot).toBe(0.0001);
  });

  test("spot builder still missing after its own prompt → names spot, keeps the approved agent key", async () => {
    const f = fakeAster({ bundledSpot: "refusedAgentKept", separateSpot: "acceptedNotRecorded" });
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.kind).toBe("builderMissing");
      expect(res.details).toMatch(/for spot\b/);
      expect(res.agentPrivateKey).toBe(AGENT_PK);
    }
  });

  test("separate spot prompt refused → failure that keeps the agent key", async () => {
    const f = fakeAster({ bundledSpot: "refusedAgentKept", separateSpot: "refused" });
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.agentPrivateKey).toBe(AGENT_PK);
  });

  test("agent missing after approveAgent → Aster's reason, no key, no extra prompt", async () => {
    const calls: string[] = [];
    const f = fakeAster({ bundledSpot: "refusedNoAgent" });
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.kind).toBe("builderSide");
      expect(res.agentPrivateKey).toBeUndefined();
    }
    expect(f.posted).toEqual(["fapi:approveBuilder", "fapi:approveAgent"]);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(2);
  });

  test("paid: one prompt, the agent with spot and perps permission, no builder lookup", async () => {
    const calls: string[] = [];
    const f = fakeAster();
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, false, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(true);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(1);
    expect(f.posted).toEqual(["fapi:approveAgent"]);
    expect(f.reads).toEqual(["fapi:agent"]);
    expect(f.state.agent).toMatchObject({ spot: true, perp: true });
  });

  test("paid: an agent Aster refused and does not list → error", async () => {
    const f = fakeAster({ agentAnswerWithoutBuilder: "refused" });
    const res = await completeAsterSetup(fakeWallet(56), USER, false, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.kind).toBe("wrongAccount");
  });

  test("perps builder refused: no agent is approved", async () => {
    const posted: string[] = [];
    const fetchImpl = vi.fn(async (u: string) => {
      if (u.endsWith("/broker-codes")) {
        return new Response(JSON.stringify([{ exchange: "asterUsdm", code: BUILDER }]));
      }
      posted.push(u.split("?")[0].split("/").pop() ?? "");
      return new Response('{"code":-1000,"msg":"Builder has no ASTER balance"}', { status: 400 });
    });
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      agent: AGENT_WALLET,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.success).toBe(false);
    expect(posted).toEqual(["approveBuilder"]);
  });

  test("a cancelled perps builder signature never reaches the agent prompt", async () => {
    let signs = 0;
    const wallet: AsterWalletProvider = {
      request: async ({ method }) => {
        if (method === "eth_chainId") return "0x38";
        signs += 1;
        throw Object.assign(new Error("User rejected the request."), { code: 4001 });
      },
    };
    const f = fakeAster();
    const res = await completeAsterSetup(wallet, USER, true, {
      testnet: true,
      agent: AGENT_WALLET,
      fetchImpl: f.fetchImpl,
    });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.kind).toBe("rejected");
    expect(signs).toBe(1);
    expect(f.posted).toEqual([]);
  });

  test.each([["0xhl"], [""], ["0x5CbDd86a2FA8Dc4bDdd8a8f69dBa48572EeC07F"], ["not an address"]])(
    "builder address %j is refused before any signature",
    async (code) => {
      const calls: string[] = [];
      const fetchImpl = vi.fn(async () =>
        new Response(JSON.stringify([{ exchange: "asterUsdm", code }])),
      );
      const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
        testnet: true,
        agent: AGENT_WALLET,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(res.success).toBe(false);
      if (!res.success) expect(res.kind).toBe("builderUnknown");
      expect(calls).toEqual([]);
    },
  );
});

describe("Aster builders on a kept key and the re-approve dialog", () => {
  test("retry with an approved agent: only the missing spot builder is prompted", async () => {
    const calls: string[] = [];
    const f = fakeAster();
    f.state.agent = { address: AGENT, spot: true, perp: true };
    f.state.perps = 0.00045;
    const res = await ensureAsterBuilders(fakeWallet(56, calls), USER, AGENT_WALLET, {
      testnet: true,
      fetchImpl: f.fetchImpl,
    });
    expect(res.success).toBe(true);
    expect(f.posted).toEqual(["sapi:approveBuilder"]);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(1);
  });

  test("re-approve covers both markets: perps on fapi, spot on sapi", async () => {
    const f = fakeAster();
    const res = await approveAsterBuilders(fakeWallet(56), USER, {
      testnet: true,
      fetchImpl: f.fetchImpl,
    });
    expect(res.success).toBe(true);
    expect(f.posted).toEqual(["fapi:approveBuilder", "sapi:approveBuilder"]);
    expect(f.state).toMatchObject({ perps: 0.00045, spot: 0.0001 });
  });
});

describe("Aster review fixes", () => {
  const agentUrlOf = (f: ReturnType<typeof fakeAster>) =>
    (f.fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls
      .map((c) => c[0] as string)
      .find((u) => u.includes("/approveAgent?")) ?? "";

  test("free perps-only: no spot builder bundled or required; the agent still trades both", async () => {
    const calls: string[] = [];
    // Even a venue that would refuse every spot approval lets it connect.
    const f = fakeAster({ bundledSpot: "refusedNoAgent", separateSpot: "refused" });
    const res = await completeAsterSetup(fakeWallet(56, calls), USER, true, {
      testnet: false,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
      spotLeg: false,
    });
    expect(res.success).toBe(true);
    expect(agentUrlOf(f)).not.toContain("spotBuilder");
    expect(agentUrlOf(f)).toContain("canSpotTrade=true&canPerpTrade=true");
    expect(f.posted).toEqual(["fapi:approveBuilder", "fapi:approveAgent"]);
    expect(calls.filter((c) => c === "eth_signTypedData_v4")).toHaveLength(2);
  });

  test("adding the spot leg later: the kept key approves only the spot builder", async () => {
    const f = fakeAster();
    f.state.agent = { address: AGENT, spot: true, perp: true };
    f.state.perps = 0.00045;
    expect(
      (await ensureAsterBuilders(fakeWallet(56), USER, AGENT_WALLET, {
        testnet: true,
        fetchImpl: f.fetchImpl,
        markets: ["perps"],
      })).success,
    ).toBe(true);
    expect(f.posted).toEqual([]);
    expect(
      (await ensureAsterBuilders(fakeWallet(56), USER, AGENT_WALLET, {
        testnet: true,
        fetchImpl: f.fetchImpl,
        markets: ["perps", "spot"],
      })).success,
    ).toBe(true);
    expect(f.posted).toEqual(["sapi:approveBuilder"]);
  });

  test("agent listed without a permission: failure carries the key and never says nothing changed", async () => {
    const f = fakeAster({ agentLimited: true });
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.kind).toBe("agentLimited");
      expect(res.agentPrivateKey).toBe(AGENT_PK);
      expect(res.details).not.toMatch(/nothing was changed/i);
    }
  });

  test("accepted but not listed at first: one delayed re-read finds it", async () => {
    const f = fakeAster({ agentListedAfterReads: 1 });
    const res = await completeAsterSetup(fakeWallet(56), USER, false, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
      recheckDelayMs: 0,
    });
    expect(res.success).toBe(true);
    expect(f.reads.filter((r) => r === "fapi:agent")).toHaveLength(2);
  });

  test("accepted but still not listed after the re-read → agentMissing, no key, no 'nothing changed'", async () => {
    const f = fakeAster({ agentListedAfterReads: 5 });
    const res = await completeAsterSetup(fakeWallet(56), USER, false, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      agent: AGENT_WALLET,
      recheckDelayMs: 0,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.kind).toBe("agentMissing");
      expect(res.agentPrivateKey).toBeUndefined();
      expect(res.details).not.toMatch(/nothing was changed/i);
    }
    expect(f.reads.filter((r) => r === "fapi:agent")).toHaveLength(2);
  });

  test("re-approve on a perps-only wallet asks for perps alone", async () => {
    const f = fakeAster();
    const res = await approveAsterBuilders(fakeWallet(56), USER, {
      testnet: true,
      fetchImpl: f.fetchImpl,
      markets: ["perps"],
    });
    expect(res.success).toBe(true);
    expect(f.posted).toEqual(["fapi:approveBuilder"]);
  });
});
