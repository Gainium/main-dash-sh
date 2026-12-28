/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/fixedTakeProfitNearMarket.vitest.test.tsx
 *
 * Take Profit section with a fixed price closer to the market than the minimum
 * take profit. The effect that turns the price into a percentage and the one
 * that raises a low percentage to the minimum used to rewrite each other until
 * React threw "Maximum update depth exceeded". The form store here is stateful,
 * so every write re-renders the real component.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import React, { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const store = vi.hoisted(() => {
  const s = {
    price: 100,
    slice: {} as Record<string, unknown>,
    form: {} as Record<string, unknown>,
    botVars: { list: [], paths: [] } as {
      list: string[];
      paths: Array<{ path: string; variable: string }>;
    },
    tpWrites: [] as unknown[],
    subs: new Set<() => void>(),
  };
  return {
    s,
    subscribe: (cb: () => void) => {
      s.subs.add(cb);
      return () => s.subs.delete(cb);
    },
    update: (field: string, value: unknown) => {
      if (Object.is(s.slice[field], value)) return;
      if (field === "tpPerc") s.tpWrites.push(value);
      s.slice = { ...s.slice, [field]: value };
      s.form = { ...s.form, dca: s.slice, combo: s.slice };
      s.subs.forEach((cb) => cb());
    },
  };
});

vi.mock("@/contexts/bots/form/BotFormProvider", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/contexts/bots/form/BotFormProvider")
  >()),
  useBotFormMode: () => "create",
  useBotFormErrors: () => ({}),
  useBotFormBotVars: () => store.s.botVars,
  useOptionalBotFormBinding: () => ({
    mode: "create",
    botVars: store.s.botVars,
    setBotVars: () => undefined,
  }),
  useBotFormActions: () => ({
    updateFormData: store.update,
    setBotVars: () => undefined,
    setFormData: () => undefined,
  }),
  useTrackedBotFormData: () =>
    useSyncExternalStore(store.subscribe, () => store.s.form),
  useBotFormSelector: (key: string, fallback?: unknown) =>
    useSyncExternalStore(store.subscribe, () => store.s.slice[key]) ?? fallback,
  useBotFormTopLevelSelector: (key: string) =>
    useSyncExternalStore(store.subscribe, () => store.s.form[key]),
}));
vi.mock("@/hooks/bots/dca/useDcaTradingContext", async (importOriginal) => {
  // One stable object per price: an unstable identity could fake a loop.
  const cache = new Map<number, unknown>();
  const context = () => {
    const { price } = store.s;
    if (!cache.has(price)) {
      cache.set(price, {
        latestPrice: price,
        usdPrice: 1,
        baseAsset: "BTC",
        quoteAsset: "USDT",
        quoteMinAmount: 5,
        selectedPairs: ["BTCUSDT"],
        ranges: {},
        shouldUseLimitPrice: false,
      });
    }
    return cache.get(price);
  };
  return {
    ...(await importOriginal<object>()),
    useDcaTradingContext: context,
    useBotFormDcaTradingContext: context,
  };
});
vi.mock("@/hooks/bots/useBillableIndicatorCount", () => ({
  useBillableIndicatorCount: () => 0,
}));
vi.mock("@/features/bots/shared/components/OrderExecutionSettings", () => ({
  ExitExecutionRow: () => null,
  TRAILING_IN_EXECUTION_BLOCK: true,
}));
vi.mock(
  "@/features/bots/widgets/BotForm/providers/BotFormQueryProvider",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useBotFormQuery: () => ({ currentExchange: undefined }),
  }),
);
vi.mock("@/context/TradingTerminalUtilsContext", () => ({
  useTradingTerminalUtils: () => ({
    coordinates: null,
    setCoordinates: () => undefined,
  }),
}));
vi.mock("@/hooks/useWebhookEligibility", () => ({
  useWebhookEligibility: () => ({ canInteract: false }),
}));

import { DCA_FORM_DEFAULTS } from "@/contexts/bots/form/formDefaults";
import { TakeProfitSettings } from "@/features/bots/shared/sections/TakeProfitSettings";
import { hotValidateDcaFormData } from "@/utils/bots/dca/validation";

let container: HTMLDivElement;
let root: Root;
let caught: string[];

class Boundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    caught.push(error.message.slice(0, 60));
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const mount = async (price: number, dca: Record<string, unknown>) => {
  store.s.price = price;
  store.s.slice = {
    ...(DCA_FORM_DEFAULTS as object),
    useTp: true,
    dealCloseCondition: "tp",
    indicators: [],
    indicatorGroups: [],
    multiTp: [],
    useMultiTp: false,
    terminalDealType: "smart",
    strategy: "LONG",
    tpPerc: "1",
    ...dca,
  };
  store.s.form = {
    type: "dca",
    terminal: true,
    dca: store.s.slice,
    combo: store.s.slice,
  };
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Boundary>
            <TakeProfitSettings />
          </Boundary>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
};

const bind = (path: string) => {
  store.s.botVars = { list: ["v1"], paths: [{ path, variable: "v1" }] };
};

// Longer than the section's 400 ms price debounce, several times over.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
  });

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  caught = [];
  store.s.tpWrites = [];
  store.s.botVars = { list: [], paths: [] };
  store.s.subs.clear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("fixed take profit closer to the market than the minimum", () => {
  it.each([
    ["short", "SHORT", 44840.1, "44804.2509", "0.080"],
    ["long", "LONG", 100, "100.05", "0.050"],
  ])(
    "keeps the form up on a restored %s draft (§1.1, §1.3)",
    async (_name, strategy, price, fixedTpPrice, expected) => {
      // The draft is saved mid-loop, so its percentage is either value.
      await mount(price, {
        strategy,
        fixedTpPrice,
        useFixedTPPrices: true,
        tpPerc: "0.1",
      });
      await settle();
      expect(caught).toEqual([]);
      expect(container.textContent).not.toBe("");
      expect(store.s.slice.fixedTpPrice).toBe(fixedTpPrice);
      expect(store.s.slice.tpPerc).toBe(expected);
      expect(store.s.tpWrites).toEqual([expected]);
    },
  );

  it("keeps the form up when the price is typed on an open form (§1.1)", async () => {
    await mount(100, { useFixedTPPrices: true, fixedTpPrice: "101" });
    await act(async () => store.update("fixedTpPrice", "100.05"));
    await settle();
    expect(caught).toEqual([]);
    expect(store.s.slice.fixedTpPrice).toBe("100.05");
    expect(store.s.slice.tpPerc).toBe("0.050");
  });

  it("settles when the price is bound to a variable (§1.1)", async () => {
    bind("fixedTpPrice");
    await mount(100, { useFixedTPPrices: true, fixedTpPrice: "100.05" });
    await settle();
    expect(caught).toEqual([]);
    expect(store.s.tpWrites).toEqual(["0.050"]);
  });

  it("blocks submit with the usual error (§1.2)", async () => {
    await mount(100, { useFixedTPPrices: true, fixedTpPrice: "100.05" });
    const { errors } = hotValidateDcaFormData({
      mode: "create",
      dca: store.s.slice,
      pair: ["BTC-USDT"],
    } as unknown as Parameters<typeof hotValidateDcaFormData>[0]);
    expect(errors["tpPerc"]).toBe("Take profit % must be more than 0.1%");
  });
});

describe("take profit percentage below the minimum", () => {
  it("is still raised when no fixed price drives it (§1.4)", async () => {
    await mount(100, { useFixedTPPrices: false, tpPerc: "0.05" });
    expect(caught).toEqual([]);
    expect(store.s.slice.tpPerc).toBe("0.1");
  });

  it("is still raised when it is bound to a variable (§1.5)", async () => {
    bind("tpPerc");
    await mount(100, {
      useFixedTPPrices: true,
      fixedTpPrice: "100.05",
      tpPerc: "0.05",
    });
    expect(caught).toEqual([]);
    expect(store.s.slice.tpPerc).toBe("0.1");
  });
});
