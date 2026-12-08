// @vitest-environment jsdom
/**
 * The Add funds dialog's balance refresh must ask the exchange, not just
 * re-read Gainium's stored copy: a deposit reaches the stored copy only on the
 * next periodic sync, so a plain re-read kept showing the old balance.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let storedFree = "0.66";

vi.mock("@/lib/api", () => ({
  GraphQLClient: class {
    async request(query: string) {
      if (query.includes("updateBalance(")) {
        calls.push("updateBalance");
        storedFree = "93.57";
        return { updateBalance: { status: "OK" } };
      }
      calls.push("getBalances");
      return {
        getBalances: {
          status: "OK",
          data: [{ asset: "USDC", free: storedFree }],
        },
      };
    }
  },
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (sel: (s: unknown) => unknown) =>
    sel({ tokens: { accessToken: "t" } }),
}));
vi.mock("@/stores/uiStore", () => ({
  useUIStore: (sel: (s: unknown) => unknown) => sel({ isLiveTrading: true }),
}));

import { useDealFreeBalance } from "../src/features/bots/shared/runtime/dialogs/useDealFreeBalance";

afterEach(() => {
  cleanup();
  calls.length = 0;
  storedFree = "0.66";
});

describe("useDealFreeBalance", () => {
  it("opens on the stored copy without asking the venue", async () => {
    const { result } = renderHook(() => useDealFreeBalance("uuid-1", true));
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(calls).toEqual(["getBalances"]);
    expect(result.current.free["USDC"]).toBe(0.66);
  });

  it("refresh asks the venue, then re-reads", async () => {
    const { result } = renderHook(() => useDealFreeBalance("uuid-1", true));
    await waitFor(() => expect(result.current.known).toBe(true));
    await act(() => result.current.refresh());
    expect(calls).toEqual(["getBalances", "updateBalance", "getBalances"]);
    expect(result.current.free["USDC"]).toBe(93.57);
  });
});
