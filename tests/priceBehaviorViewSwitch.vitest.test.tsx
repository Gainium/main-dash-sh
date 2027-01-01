/**
 * Switching the "Price behaviour" views (Sample / Random / Edge) with a chart
 * tooltip open must not crash: each view's tooltip reads fields only its own
 * points carry, so one view must never be handed another view's hovered point.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PriceBehaviorCard } from '@/components/widgets/bots/backtest/analysis/PriceBehaviorCard';
import { ExchangeIntervals, type PreparedDeal } from '@/types';

const HOUR = 3_600_000;
const T0 = 1_790_000_000_000;

const candles = vi.hoisted(() => ({
  current: { bars: new Map<string, unknown[]>(), loading: false },
}));
vi.mock(
  '@/components/widgets/bots/backtest/analysis/useAnalysisCandles',
  () => ({ useAnalysisCandles: () => candles.current })
);

const deals = [20, 90, 200, 310, 400].map((i) => ({
  symbol: { pair: 'BTCUSDT', exchange: 'binance' },
  status: 'closed',
  profit: { perc: 1 },
  startTime: T0 + i * HOUR,
  time: { start: T0 + i * HOUR, end: T0 + (i + 3) * HOUR },
  start: T0 + i * HOUR,
  end: T0 + (i + 3) * HOUR,
  openTime: T0 + i * HOUR,
  created: T0 + i * HOUR,
})) as unknown as PreparedDeal[];

class Boundary extends Component<
  { onError: (e: Error) => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    this.props.onError(e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));

async function openView(name: string) {
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
  await settle();
}

async function hoverChart(container: HTMLElement) {
  const chart = container.querySelector('.recharts-wrapper');
  expect(chart).not.toBeNull();
  fireEvent.mouseMove(chart as Element, { clientX: 300, clientY: 150 });
  await settle();
}

/** The tooltip's own title, e.g. "+10 bars · 10h". */
const TOOLTIP_TITLE = /\+\d+ bars? · /;

describe('Price behaviour view switch with the tooltip open', () => {
  beforeEach(() => {
    candles.current.bars = new Map([
      [
        'BTCUSDT',
        Array.from({ length: 600 }, (_, i) => ({
          time: T0 + i * HOUR,
          open: 100,
          high: 101,
          low: 99,
          close: 100 + Math.sin(i / 7) * 5 + i * 0.01,
          volume: 1,
        })),
      ],
    ]);
    // jsdom has no layout, and recharts draws nothing without a size.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private cb: (entries: unknown[]) => void) {}
        observe(target: Element) {
          this.cb([{ target, contentRect: { width: 600, height: 300 } }]);
        }
        unobserve() {}
        disconnect() {}
      }
    );
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        const chart = /recharts-(wrapper|responsive)/.test(
          this.getAttribute('class') ?? ''
        );
        return new DOMRect(0, 0, chart ? 600 : 40, chart ? 300 : 20);
      }
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // the last text is a row only the target view's tooltip has
  it.each([
    ['Sample', 'Random', 'Your mean'],
    ['Sample', 'Edge', 'Chance zone'],
    ['Random', 'Sample', 'P10 / P90'],
    ['Random', 'Edge', 'Chance zone'],
    ['Edge', 'Sample', 'P10 / P90'],
    ['Edge', 'Random', 'Your mean'],
  ])('%s -> %s does not crash', async (from, to, ownRow) => {
    const errors: string[] = [];
    const { container } = render(
      <MemoryRouter>
        <Boundary onError={(e) => errors.push(e.message)}>
          <PriceBehaviorCard
            deals={deals}
            interval={ExchangeIntervals.oneH}
            from={T0}
            to={T0 + 500 * HOUR}
            short={false}
          />
        </Boundary>
      </MemoryRouter>
    );
    await settle();
    if (from !== 'Sample') await openView(from);
    await hoverChart(container);
    expect(container.textContent).toMatch(TOOLTIP_TITLE);

    await openView(to);
    expect(errors).toEqual([]);

    // the new view's own tooltip still works
    await hoverChart(container);
    expect(errors).toEqual([]);
    expect(
      container.querySelector('.recharts-tooltip-wrapper')?.textContent
    ).toContain(ownRow);
  });
});
