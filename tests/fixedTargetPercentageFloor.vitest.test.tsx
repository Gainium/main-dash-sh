/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/fixedTargetPercentageFloor.vitest.test.tsx
 *
 * Take Profit section whose saved target carries a price from another market.
 * The effect that turns the price into a percentage and the one that normalizes
 * the targets used to rewrite each other until React threw "Maximum update
 * depth exceeded". The form store here is stateful, so every write re-renders
 * the real component.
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
    targetWrites: [] as unknown[],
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
      if (field === "multiTp") s.targetWrites.push(value);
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
  const usePriceContext = () => {
    const price = useSyncExternalStore(store.subscribe, () => store.s.price);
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
    useDcaTradingContext: usePriceContext,
    useBotFormDcaTradingContext: usePriceContext,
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

import {
  DCA_FORM_DEFAULTS,
  SHARED_FORM_DEFAULTS,
} from "@/contexts/bots/form/formDefaults";
import { TakeProfitSettings } from "@/features/bots/shared/sections/TakeProfitSettings";
import { validateDcaFormData } from "@/utils/bots/dca/validation";

// React needs a while to give up on an endless loop; let it name the error.
vi.setConfig({ testTimeout: 60_000 });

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
  store.s.targetWrites = [];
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

const target = (fixed: string, percent = "1", amount = "100") => ({
  uuid: "tp-target-1",
  target: percent,
  amount,
  fixed,
});

const written = () =>
  (store.s.slice["multiTp"] as Array<{ target: string; fixed: string }>)[0];

const switchPrice = (price: number) =>
  act(async () => {
    store.s.price = price;
    store.update("pair", [`COIN${price}`]);
  });

describe("a target price more than 100% on the losing side", () => {
  it.each([
    ["SOL to ALGO", 59.44, "56.45", 0.10983],
    ["BNB to UNI", 440, "435.32", 4.611],
    ["ETH to BNB", 1460, "1444.27", 454.02],
  ])(
    "keeps a short form up when the coin changes from %s (§1.1)",
    async (_name, from, fixed, to) => {
      await mount(from, { strategy: "SHORT", multiTp: [target(fixed)] });
      await settle();
      expect(caught).toEqual([]);
      await switchPrice(to);
      await settle();
      expect(caught).toEqual([]);
      expect(container.textContent).not.toBe("");
      expect(written()).toMatchObject({ target: "-100", fixed });
    },
  );

  it.each([
    ["one target off", false],
    ["several targets on", true],
  ])("keeps a restored draft up with %s (§1.2)", async (_name, useMultiTp) => {
    await mount(0.10983, {
      strategy: "SHORT",
      useMultiTp,
      multiTp: [target("56.45")],
    });
    await settle();
    expect(caught).toEqual([]);
    expect(written()).toMatchObject({ target: "-100", fixed: "56.45" });
  });

  it("blocks submit while the target is on the losing side (§1.3)", async () => {
    await mount(0.10983, {
      strategy: "SHORT",
      useMultiTp: true,
      multiTp: [target("56.45")],
    });
    await settle();
    expect(written().target).toBe("-100");
    const { errors } = validateDcaFormData({
      ...SHARED_FORM_DEFAULTS,
      type: "dca",
      dca: store.s.slice,
      pair: ["ALGO-USDT"],
    } as unknown as Parameters<typeof validateDcaFormData>[0]);
    expect(errors["multiTp"]).toMatch(/must be positive/);
  });
});

describe("a target price that rounds to a zero distance", () => {
  it.each([
    ["short", "SHORT", "44840.2"],
    ["long", "LONG", "44840.0"],
  ])("keeps the %s form up (§1.4)", async (_name, strategy, fixed) => {
    await mount(44840.1, { strategy, multiTp: [target(fixed)] });
    await settle();
    expect(caught).toEqual([]);
    expect(written()).toMatchObject({ target: "0", fixed });
  });
});

describe("other target prices", () => {
  it.each([
    ["short in profit", "SHORT", "90", "10"],
    ["short just inside the floor", "SHORT", "199.9", "-99.900"],
    ["long far in profit", "LONG", "5000", "4900"],
    ["long in loss", "LONG", "1", "-99"],
  ])("still get their real distance: %s (§1.5)", async (_n, strategy, fixed, percent) => {
    await mount(100, { strategy, multiTp: [target(fixed)] });
    await settle();
    expect(caught).toEqual([]);
    expect(written()).toMatchObject({ target: percent, fixed });
  });
});
