import { describe, test, expect, vi } from "vitest";
import { runAgentConnect } from "@/utils/web3AgentConnect";
import { completeHyperliquidSetup } from "@/utils/hyperliquid";

// Connecting through a Web3 agent venue (Hyperliquid, Aster): approving a
// new Gainium agent replaces the one every other connection of the wallet
// holds. Once that approval exists, those connections — and the edited one —
// must end up on the new key whatever fails afterwards.

const W = "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A";
const ok = { success: true as const, secret: "0xNEW" };

const deps = (over: Partial<Parameters<typeof runAgentConnect>[0]> = {}) => {
  const moved: string[][] = [];
  const submitted: string[] = [];
  const o: Parameters<typeof runAgentConnect>[0] = {
    account: W,
    wantBuilder: true,
    approve: vi.fn(async () => ok),
    legsToMove: ["sib1", "edited"],
    moveLegs: vi.fn(async (uuids: string[], secret: string) => {
      moved.push([...uuids, secret]);
      return { failed: [] };
    }),
    submit: vi.fn(async (secret: string) => {
      submitted.push(secret);
    }),
    ...over,
  };
  return { o, moved, submitted };
};

describe("runAgentConnect", () => {
  test("approve → move the wallet's other legs and the edited one → submit", async () => {
    const { o, moved, submitted } = deps();
    const r = await runAgentConnect(o);
    expect(r.success).toBe(true);
    expect(moved).toEqual([["sib1", "edited", "0xNEW"]]);
    expect(submitted).toEqual(["0xNEW"]);
  });

  test("a failed approval moves nothing and submits nothing", async () => {
    const { o, moved, submitted } = deps({
      approve: async () => ({ success: false, details: "rejected" }),
    });
    const r = await runAgentConnect(o);
    expect(r).toMatchObject({ success: false, details: "rejected" });
    expect(r.success === false && r.pending).toBeFalsy();
    expect(moved).toEqual([]);
    expect(submitted).toEqual([]);
  });

  test("a failed save after approval: legs already moved, key kept for a retry", async () => {
    const { o, moved } = deps({
      submit: async () => {
        throw new Error("Deposit to Aster first");
      },
    });
    const r = await runAgentConnect(o);
    expect(moved).toEqual([["sib1", "edited", "0xNEW"]]);
    expect(r).toMatchObject({
      success: false,
      details: "Deposit to Aster first",
      pending: { account: W, secret: "0xNEW", builder: true },
    });
  });

  test("a throwing leg move still reaches the save", async () => {
    const { o, submitted } = deps({
      moveLegs: async () => {
        throw new Error("network");
      },
    });
    const r = await runAgentConnect(o);
    expect(submitted).toEqual(["0xNEW"]);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.failedLegs.map((f) => f.uuid)).toEqual(["sib1", "edited"]);
      expect(r.pending?.secret).toBe("0xNEW");
    }
  });

  test("retry reuses the kept key without signing again", async () => {
    const approve = vi.fn(async () => ok);
    const { o, submitted } = deps({
      approve,
      pending: { account: W.toLowerCase(), secret: "0xKEPT", builder: true },
    });
    const r = await runAgentConnect(o);
    expect(approve).not.toHaveBeenCalled();
    expect(submitted).toEqual(["0xKEPT"]);
    expect(r.success).toBe(true);
  });

  test("a kept key is not reused for another wallet or a missing builder approval", async () => {
    const approve = vi.fn(async () => ok);
    await runAgentConnect(
      deps({
        approve,
        pending: { account: "0x" + "ab".repeat(20), secret: "0xKEPT", builder: true },
      }).o,
    );
    await runAgentConnect(
      deps({
        approve,
        wantBuilder: true,
        pending: { account: W, secret: "0xKEPT", builder: false },
      }).o,
    );
    expect(approve).toHaveBeenCalledTimes(2);
  });

  // Aster: approveAgent is not atomic, so the agent can be approved while a
  // builder fee is not.
  test("agent approved, builder fee missing: legs move, key kept, nothing saved", async () => {
    const { o, moved, submitted } = deps({
      approve: async () => ({
        success: false,
        details: "spot fee missing",
        secret: "0xNEW",
      }),
    });
    const r = await runAgentConnect(o);
    expect(r).toMatchObject({
      success: false,
      details: "spot fee missing",
      pending: { account: W, secret: "0xNEW", builder: false },
    });
    expect(moved).toEqual([["sib1", "edited", "0xNEW"]]);
    expect(submitted).toEqual([]);
  });

  test("retry of that key approves only the builders, then saves it", async () => {
    const approve = vi.fn(async () => ok);
    const approveBuilders = vi.fn(async () => ({ success: true as const }));
    const { o, submitted } = deps({
      approve,
      approveBuilders,
      pending: { account: W, secret: "0xKEPT", builder: false },
    });
    const r = await runAgentConnect(o);
    expect(approve).not.toHaveBeenCalled();
    expect(approveBuilders).toHaveBeenCalledWith("0xKEPT");
    expect(submitted).toEqual(["0xKEPT"]);
    expect(r.success).toBe(true);
  });

  test("an agent that exists but cannot trade: legs move, and a retry approves a new agent", async () => {
    const first = deps({
      approve: async () => ({
        success: false,
        details: "no permission",
        secret: "0xBAD",
        unusable: true,
      }),
    });
    const r = await runAgentConnect(first.o);
    expect(first.moved).toEqual([["sib1", "edited", "0xBAD"]]);
    expect(r.success === false && r.pending).toMatchObject({ usable: false });
    const approve = vi.fn(async () => ok);
    const approveBuilders = vi.fn(async () => ({ success: true as const }));
    const retry = deps({
      approve,
      approveBuilders,
      pending: r.success === false ? r.pending : null,
    });
    const r2 = await runAgentConnect(retry.o);
    expect(approveBuilders).not.toHaveBeenCalled();
    expect(approve).toHaveBeenCalledTimes(1);
    expect(retry.submitted).toEqual(["0xNEW"]);
    expect(r2.success).toBe(true);
  });

  test("a builder retry that fails keeps the key and saves nothing", async () => {
    const { o, submitted } = deps({
      approveBuilders: async () => ({ success: false, details: "refused" }),
      pending: { account: W, secret: "0xKEPT", builder: false },
    });
    const r = await runAgentConnect(o);
    expect(r).toMatchObject({
      success: false,
      details: "refused",
      pending: { secret: "0xKEPT", builder: false },
    });
    expect(submitted).toEqual([]);
  });
});

describe("Hyperliquid setup order", () => {
  test("builder fee first; its refusal never approves an agent", async () => {
    const order: string[] = [];
    const r = await completeHyperliquidSetup({} as never, true, {
      approveAgent: async () => {
        order.push("agent");
        return { success: true, agentAddress: "0xa", agentPrivateKey: "0xk" };
      },
      approveBuilderFee: async () => {
        order.push("builder");
        return { success: false, error: "rejected", details: "rejected" };
      },
    });
    expect(r.success).toBe(false);
    expect(order).toEqual(["builder"]);
  });

  test("free plan: builder, then agent; paid: agent only", async () => {
    const order: string[] = [];
    const steps = {
      approveAgent: async () => {
        order.push("agent");
        return { success: true as const, agentAddress: "0xa", agentPrivateKey: "0xk" };
      },
      approveBuilderFee: async () => {
        order.push("builder");
        return { success: true as const };
      },
    };
    expect((await completeHyperliquidSetup({} as never, true, steps)).success).toBe(true);
    expect((await completeHyperliquidSetup({} as never, false, steps)).success).toBe(true);
    expect(order).toEqual(["builder", "agent", "agent"]);
  });
});
