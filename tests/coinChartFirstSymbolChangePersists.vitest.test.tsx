/**
 * Runner note: renders `CoinChart` in jsdom. Run from the parent:
 * `npx vitest run core/tests/coinChartFirstSymbolChangePersists.vitest.test.tsx`
 *
 * A dashboard Coin Chart switched to another pair came back on the old pair
 * after a reload. CoinChart threw away the first symbol (and every interval)
 * change it received, as a supposed load-time echo. But the chart subscribes
 * to symbol changes only once it is ready, and by then a saved layout has
 * already been restored and echoes of our own symbol are filtered upstream.
 * So the first callback was always the user's pick, and it was never saved.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { Symbols } from "@/types";
import CoinChart from "@/components/widgets/dashboard/CoinChart";
import { useWidgetSettingsStore } from "@/stores/widgetSettingsStore";

type ChartProps = {
  setOnChangeSymbol?: (s: Symbols) => void;
  onIntervalChange?: (i: string) => void;
};
let chartProps: ChartProps = {};

vi.mock(
  "@/components/widgets/shared/TradingViewChart/TradingViewChart",
  () => ({
    default: (props: ChartProps) => {
      chartProps = props;
      return null;
    },
  }),
);
vi.mock("@/components/widgets/WidgetWrapper", () => ({
  default: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/contexts/ExchangeDataContext", () => ({
  useTradingPairsFromContext: () => ({
    pairsByExchange: {},
    isLoading: false,
    error: null,
  }),
}));
vi.mock("@/hooks/usePriceStream", () => ({
  usePriceStream: () => ({ prices: {} }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  useWidgetSettingsStore.setState({ settings: {} });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(CoinChart, { widgetId: "coin-chart-2" }));
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const settings = () =>
  useWidgetSettingsStore.getState().settings["coin-chart-2"];

describe("dashboard Coin Chart persists the pair and timeframe", () => {
  it("saves the first symbol the user picks", () => {
    act(() => {
      chartProps.setOnChangeSymbol?.({
        pair: "ETHUSDT",
        exchange: "binance",
      } as Symbols);
    });
    expect(settings()?.["symbol"]).toBe("ETHUSDT@BINANCE");
  });

  it("saves an interval change made before any symbol change", () => {
    act(() => {
      chartProps.onIntervalChange?.("240");
    });
    expect(settings()?.["interval"]).toBe("240");
  });

  it("does not write when the chart echoes the symbol it already shows", () => {
    act(() => {
      chartProps.setOnChangeSymbol?.({
        pair: "BTCUSDT",
        exchange: "binance",
      } as Symbols);
    });
    expect(settings()?.["symbol"]).toBeUndefined();
  });
});
