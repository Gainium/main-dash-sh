// @vitest-environment jsdom
/**
 * Runner note: Vitest. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/botStatsTabPeriod.vitest.test.tsx`.
 *
 * Spec 219: one period drives the whole Stats tab, against a server with
 * period statistics and against one without.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { BotStatsTab } from '@/components/widgets/bots/stats/BotStatsTab';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { BotTypesEnum } from '@/types';

vi.mock('@/components/widgets/shared/CoinPair', () => ({
  default: ({ baseAsset }: { baseAsset?: string }) =>
    createElement('span', null, baseAsset),
}));

// Only the full-screen frame; it imports every widget of the dashboard.
vi.mock('@/components/widgets/bots/drawer/DrawerSection', () => ({
  DrawerSection: ({ children }: { children: ReactNode }) => children,
}));

// The table and its menus are slow to mount on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const NOW = Date.UTC(2026, 11, 16, 12);
const RESET = Date.UTC(2026, 9, 2);

const fold = (realizedProfitUsd: number, closedDeals: number) => ({
  from: null,
  closedDeals,
  wins: closedDeals,
  losses: 0,
  winRate: closedDeals ? 1 : 0,
  realizedProfitUsd,
  grossProfitUsd: realizedProfitUsd,
  grossLossUsd: 0,
  profitFactor: closedDeals ? -1 : 0,
  peakCapitalUsd: 1000,
  returnOnPeakCapital: realizedProfitUsd / 1000,
  maxDrawdownUsd: 0,
  maxDrawdownPerc: 0,
  avgDealDuration: 0,
  maxDealDuration: 0,
  maxDealProfitUsd: 0,
  maxDealLossUsd: 0,
  avgDealProfitUsd: 0,
  avgDealLossUsd: 0,
  maxConsecutiveWins: 0,
  maxConsecutiveLosses: 0,
  avgWinningDealDuration: 0,
  maxWinningDealDuration: 0,
  avgLosingDealDuration: 0,
  maxLosingDealDuration: 0,
  firstCloseTime: null,
});

type Input = { from?: number; to?: number };
let periods = true;
let rangeFails = false;
let pairsFail = false;
let resetAt: number | null = null;
let ranged = fold(70, 7);
let requests: Array<{ query: string; variables: Record<string, unknown> }> = [];

const lastOf = (name: string) =>
  requests.filter((r) => r.query.includes(name)).at(-1);

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  class FakeGraphQLClient {
    async request(query: string, variables: Record<string, unknown> = {}) {
      requests.push({ query, variables });
      const input = (variables.input ?? {}) as Input;
      if (query.includes('getBotWindowStats')) {
        const asksRange = /\brange\s*\{/.test(query);
        if (asksRange && !periods) {
          throw new Error(
            'Cannot query field "range" on type "botWindowStatsData".'
          );
        }
        if (input.from !== undefined && rangeFails) throw new Error('down');
        return {
          getBotWindowStats: {
            status: 'OK',
            data: {
              resetStatsAfter: resetAt,
              lifetime: fold(500, 50),
              sinceChange: resetAt ? fold(200, 20) : null,
              ...(asksRange
                ? { range: input.from === undefined ? null : ranged }
                : {}),
            },
          },
        };
      }
      if (query.includes('getBotPairStats')) {
        if (pairsFail) throw new Error('down');
        return { getBotPairStats: { status: 'OK', data: [] } };
      }
      return {};
    }
  }
  return { ...actual, GraphQLClient: FakeGraphQLClient };
});

const ua = (usd = 0) => ({ usd, asset: usd });
const stats = {
  numerical: {
    deals: { profit: 50, loss: 0 },
    general: { netProfit: ua(500), netProfitPerc: 0.5, startBalance: ua(1000) },
    profit: {
      grossProfit: ua(500),
      maxDealProfit: ua(),
      avgDealProfit: ua(),
      maxRunUp: ua(),
    },
    loss: {
      grossLoss: ua(),
      maxDealLoss: ua(),
      avgDealLoss: ua(),
      maxDrawdown: ua(),
      maxEquityDrawdown: ua(),
    },
    ratios: { buyAndHold: {} },
    usage: {},
  },
  duration: { general: {}, profit: {}, loss: {} },
  chart: [],
};
const symbolStats = ['BTC-USDC', 'STOREDPAIR-USDC'].map((symbol) => ({
  symbol,
  numerical: {
    deals: { profit: 2, loss: 0 },
    general: { netProfit: ua(3), netProfitPerc: 0.01 },
  },
  duration: { maxDealDuration: 0, avgDealDuration: 0 },
}));

let root: Root | null = null;

const settle = async () => {
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

const mountTab = async () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const r = createRoot(el);
  root = r;
  const bot = {
    createdAt: Date.UTC(2026, 10, 10),
    settings: { useMulti: true, profitCurrency: 'quote' },
    dealsInBot: { active: 3 },
    stats,
    symbolStats,
  } as unknown as Parameters<typeof BotStatsTab>[0]['bot'];
  act(() => {
    r.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(BotStatsTab, {
            botId: 'bot1',
            botType: BotTypesEnum.dca,
            bot,
          })
        )
      )
    );
  });
  await settle();
};

const text = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent === label
  );
const click = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`no button "${label}"`);
  act(() => b.click());
  await settle();
};
const choose = async (label: string) => {
  await click('Statistics period');
  await click(label);
};

beforeAll(() => {
  (globalThis as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  periods = true;
  rangeFails = false;
  pairsFail = false;
  resetAt = null;
  ranged = fold(70, 7);
  requests = [];
  queryClient.clear();
  useAuthStore.setState({
    tokens: { accessToken: 'test-token' },
    user: { id: 'u1', email: 'owner@example.com', timezone: 'Europe/Madrid' },
  } as never);
  useUIStore.setState({ isLiveTrading: true, tradingMode: 'live' } as never);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Stats tab period', () => {
  it('§1 offers the periods, Since only after a settings reset', async () => {
    await mountTab();
    expect(button('Statistics period')?.textContent).toBe('Lifetime');
    await click('Statistics period');
    for (const l of ['Today', 'This week', 'This year', 'Custom range']) {
      expect(button(l)).toBeDefined();
    }
    expect(text()).not.toContain('Since');
  });

  it('§4 sends one period to the figures, the costs and the pairs', async () => {
    await mountTab();
    await choose('This month');
    expect(button('Statistics period')?.textContent).toMatch(/2026/);
    // December 2026 in Madrid (UTC+1).
    const month = {
      from: Date.UTC(2026, 10, 30, 23),
      to: Date.UTC(2026, 11, 31, 23) - 1,
    };
    expect(lastOf('getBotWindowStats')?.variables.input).toMatchObject(month);
    expect(lastOf('getBotPairStats')?.variables.input).toMatchObject(month);
    expect(lastOf('tradingCosts')?.variables).toMatchObject(month);
    expect(text()).toContain('$70');
    expect(text()).not.toContain('$500');
    expect(text()).not.toContain('All time');
  });

  it('§2 §6 steps back to the first period of the bot, without open deals', async () => {
    await mountTab();
    await choose('This month');
    expect(button('Next month')?.disabled).toBe(true);
    expect(text()).toContain('Open now');
    await click('Previous month');
    expect(text()).not.toContain('Open P&L');
    expect(text()).not.toContain('Open now');
    expect(text()).not.toContain('Open deals');
    // Created in November.
    expect(button('Previous month')?.disabled).toBe(true);
    expect(button('Next month')?.disabled).toBe(false);
  });

  it('§7 shows zeros and says so for a period without closed deals', async () => {
    ranged = fold(0, 0);
    await mountTab();
    await choose('Today');
    expect(text()).toContain('No deals closed in this period');
    expect(text()).toContain('Win Rate');
  });

  it('a failed period keeps the control and shows no other figures', async () => {
    rangeFails = true;
    await mountTab();
    await choose('This week');
    expect(text()).toContain('Statistics could not be loaded.');
    expect(text()).not.toContain('Win Rate');
    expect(button('Statistics period')).toBeDefined();
  });

  it('never fills a period with the stored lifetime pairs', async () => {
    pairsFail = true;
    await mountTab();
    expect(text()).toContain('STOREDPAIR');
    await choose('This month');
    expect(text()).not.toContain('STOREDPAIR');
  });

  it('§4 the since view covers the costs and pairs too', async () => {
    resetAt = RESET;
    await mountTab();
    await click('Statistics period');
    const since = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Since')
    );
    act(() => since?.click());
    await settle();
    expect(lastOf('tradingCosts')?.variables).toMatchObject({ from: RESET });
    expect(lastOf('getBotPairStats')?.variables.input).toMatchObject({
      from: RESET,
    });
  });

  it('§8 an older server keeps the toggle and the table range', async () => {
    periods = false;
    resetAt = RESET;
    await mountTab();
    expect(button('Statistics period')).toBeUndefined();
    expect(button('Lifetime')).toBeDefined();
    expect(text()).toContain('All time');
    expect(
      requests.some((r) => /tradingCosts\(/.test(r.query))
    ).toBe(false);
  });
});
