import { describe, test, expect, vi } from "vitest";
import { Wallet } from "ethers";
import {
  ASTER_BUILDER_MAX_FEE_RATE,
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

  test("free plan: builder then agent, builder address from /broker-codes first", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (u: string) => {
      urls.push(u);
      if (u.endsWith("/broker-codes")) {
        return new Response(
          JSON.stringify([
            { exchange: "hyperliquid", code: "0xhl" },
            { exchange: "asterUsdm", code: BUILDER },
          ]),
        );
      }
      return new Response('{"code":200,"msg":"success"}');
    });
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(true);
    expect(urls[0]).toMatch(/\/broker-codes$/);
    expect(urls[1]).toContain(
      `/fapi/v3/approveBuilder?builder=${BUILDER}&maxFeeRate=${ASTER_BUILDER_MAX_FEE_RATE}&builderName=Gainium`,
    );
    expect(urls[2]).toMatch(/\/fapi\/v3\/approveAgent\?agentName=Gainium&/);
    expect(urls[2]).toMatch(/canSpotTrade=false&canPerpTrade=true&canWithdraw=false/);
    if (res.success) {
      expect(new Wallet(res.agentPrivateKey).address).toBe(res.agentAddress);
      expect(urls[2]).toContain(`agentAddress=${res.agentAddress}`);
    }
  });

  test("paid plan: agent only, no builder lookup", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (u: string) => {
      urls.push(u);
      return new Response('{"code":200,"msg":"success"}');
    });
    const res = await completeAsterSetup(fakeWallet(56), USER, false, {
      testnet: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      agent: AGENT_WALLET,
    });
    expect(res.success).toBe(true);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/fapi/v3/approveAgent?");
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
  test("builder-fee venue with one 0.045% perps leg", () => {
    expect(offersUnlimitedTrading(ExchangeEnum.asterUsdm)).toBe(true);
    expect(offersUnlimitedTrading(ExchangeEnum.paperAsterUsdm)).toBe(false);
    const v = builderFeeVenueOf(ExchangeEnum.asterUsdm);
    expect(v?.name).toBe("Aster");
    expect(v?.legs).toEqual({
      [ExchangeEnum.asterUsdm]: { market: "perps", feeTenthBp: 45 },
    });
    expect(builderFeeVenueOf(ExchangeEnum.hyperliquidAll)?.name).toBe(
      "Hyperliquid",
    );
  });
});

// A new agent approved under Gainium's name replaces the wallet's previous
// one, which every other Aster connection of the wallet holds. Nothing that
// can fail may come after that approval inside the signing flow.
describe("Aster setup order", () => {
  const brokerOk = (posted: string[], builderResponse: Response) =>
    vi.fn(async (u: string) => {
      if (u.endsWith("/broker-codes")) {
        return new Response(
          JSON.stringify([{ exchange: "asterUsdm", code: BUILDER }]),
        );
      }
      posted.push(u.split("?")[0].split("/").pop() ?? "");
      return u.includes("approveBuilder")
        ? builderResponse
        : new Response('{"code":200,"msg":"success"}');
    });

  test("builder approval comes first; its refusal never approves an agent", async () => {
    const posted: string[] = [];
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      agent: AGENT_WALLET,
      fetchImpl: brokerOk(
        posted,
        new Response('{"code":-1000,"msg":"Builder has no ASTER balance"}', {
          status: 400,
        }),
      ) as unknown as typeof fetch,
    });
    expect(res.success).toBe(false);
    expect(posted).toEqual(["approveBuilder"]);
  });

  test("a cancelled builder signature never reaches the agent prompt", async () => {
    let signs = 0;
    const wallet: AsterWalletProvider = {
      request: async ({ method }) => {
        if (method === "eth_chainId") return "0x38";
        signs += 1;
        throw Object.assign(new Error("User rejected the request."), {
          code: 4001,
        });
      },
    };
    const posted: string[] = [];
    const res = await completeAsterSetup(wallet, USER, true, {
      testnet: true,
      agent: AGENT_WALLET,
      fetchImpl: brokerOk(posted, new Response("")) as unknown as typeof fetch,
    });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.kind).toBe("rejected");
    expect(signs).toBe(1);
    expect(posted).toEqual([]);
  });

  test("free plan order: builder, then agent", async () => {
    const posted: string[] = [];
    const res = await completeAsterSetup(fakeWallet(56), USER, true, {
      testnet: true,
      agent: AGENT_WALLET,
      fetchImpl: brokerOk(
        posted,
        new Response('{"code":200,"msg":"success"}'),
      ) as unknown as typeof fetch,
    });
    expect(res.success).toBe(true);
    expect(posted).toEqual(["approveBuilder", "approveAgent"]);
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
