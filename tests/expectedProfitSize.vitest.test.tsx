/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/expectedProfitSize.vitest.test.tsx
 *
 * Take profit, "Expected average profit": the dollar amount follows the size of
 * the base order (bot form) or of the open deal (deal editor), never one coin.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const state = vi.hoisted(() => ({
  mode: 'deal-edit' as string,
  formData: {} as Record<string, unknown>,
  slice: {} as Record<string, unknown>,
  updates: [] as Array<[string, unknown]>,
}));

vi.mock('@/contexts/bots/form/BotFormProvider', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@/contexts/bots/form/BotFormProvider')
    >();
  return {
    ...actual,
    useBotFormMode: () => state.mode,
    useBotFormErrors: () => ({}),
    useBotFormBotVars: () => ({ list: [], paths: [] }),
    useBotFormActions: () => ({
      updateFormData: (field: string, value: unknown) => {
        state.updates.push([field, value]);
      },
      setBotVars: () => undefined,
      setFormData: () => undefined,
    }),
    useTrackedBotFormData: () => state.formData,
    useBotFormSelector: (key: string, fallback?: unknown) =>
      state.slice[key] ?? fallback,
    useBotFormTopLevelSelector: (key: string) => state.formData[key],
  };
});
vi.mock('@/hooks/bots/useBillableIndicatorCount', () => ({
  useBillableIndicatorCount: () => 0,
}));
vi.mock('@/features/bots/shared/components/OrderExecutionSettings', () => ({
  ExitExecutionRow: ({ stage }: { stage: string }) => (
    <div data-testid={`exit-execution-${stage}`} />
  ),
  TRAILING_IN_EXECUTION_BLOCK: true,
}));
vi.mock(
  '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('@/features/bots/widgets/BotForm/providers/BotFormQueryProvider')
    >()),
    useBotFormQuery: () => ({ currentExchange: undefined }),
  })
);
vi.mock('@/context/TradingTerminalUtilsContext', () => ({
  useTradingTerminalUtils: () => ({
    coordinates: null,
    setCoordinates: () => undefined,
  }),
}));
vi.mock('@/hooks/useWebhookEligibility', () => ({
  useWebhookEligibility: () => ({ canInteract: false }),
}));

vi.mock('@/helper/price', async (importOriginal) => {
  const prices = [
    { symbol: 'ETHUSDT', exchange: 'binance', price: 1600 },
    { symbol: 'ETHBTC', exchange: 'binance', price: 0.02 },
    { symbol: 'BTCUSDT', exchange: 'binance', price: 80000 },
  ];
  return {
    ...(await importOriginal<typeof import('@/helper/price')>()),
    default: (cb: (d: { data: typeof prices }) => void) => {
      cb({ data: prices });
      return () => undefined;
    },
    getLocalPrices: () => prices,
  };
});

import { TakeProfitSettings } from '@/features/bots/shared/sections/TakeProfitSettings';
import { baseOrderUsd, dealPositionCost } from '@/utils/bots/dca/expected-profit';
import { CloseConditionEnum } from '@/types/bots/dealConditions';

let container: HTMLDivElement;
let root: Root;

const PAIRS: Record<string, [string, string]> = {
  ETHUSDT: ['ETH', 'USDT'],
  ETHBTC: ['ETH', 'BTC'],
  BTCUSDT: ['BTC', 'USDT'],
};

/** The "Expected average profit" figures as shown. */
const line = (
  slice: Record<string, unknown>,
  opts: { mode?: string; pair?: string[]; dealCost?: number } = {}
) => {
  const pair = opts.pair ?? ['ETHUSDT'];
  state.mode = opts.mode ?? 'create';
  state.slice = {
    useTp: true,
    dealCloseCondition: CloseConditionEnum.tp,
    tpPerc: '0.15',
    indicators: [],
    indicatorGroups: [],
    multiTp: [],
    ...slice,
  };
  state.formData = {
    type: 'dca',
    pair,
    pairMetadata: Object.fromEntries(
      pair.map((p) => [
        p,
        {
          pair: p,
          exchange: 'binance',
          baseAsset: { name: PAIRS[p]?.[0] },
          quoteAsset: { name: PAIRS[p]?.[1], minAmount: 5 },
        },
      ])
    ),
    originalBot: { type: 'dca', settings: state.slice },
    dca: state.slice,
    combo: state.slice,
  };
  act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TakeProfitSettings dealCost={opts.dealCost} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  });
  return container.textContent?.match(
    /Expected average profit\??\s*([\d.]+%(?:\s*≈ \$[\d.]+)?)/
  )?.[1];
};

beforeEach(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('bot form: the base order size', () => {
  it.each([
    ['quote', { orderSizeType: 'quote', baseOrderSize: '1000' }, '≈ $20.00'],
    ['usd', { orderSizeType: 'usd', baseOrderSize: '1000' }, '≈ $20.00'],
    ['base', { orderSizeType: 'base', baseOrderSize: '0.5' }, '≈ $16.00'],
  ])('%s size', (_name, slice, usd) => {
    expect(line({ tpPerc: '2', ...slice })).toBe(`2.00%${usd}`);
  });

  it('converts a quote that is not a dollar', () => {
    expect(
      line(
        { tpPerc: '2', orderSizeType: 'quote', baseOrderSize: '0.01' },
        { pair: ['ETHBTC'] }
      )
    ).toBe('2.00%≈ $16.00');
  });

  it.each([
    ['a share of the balance', { orderSizeType: 'percFree' }, ['ETHUSDT']],
    ['coins over several pairs', { orderSizeType: 'base' }, ['ETHUSDT', 'BTCUSDT']],
    ['risk/reward sizing', { orderSizeType: 'quote', useRiskReward: true }, ['ETHUSDT']],
    ['no pair yet', { orderSizeType: 'quote' }, []],
  ])('shows the percent alone for %s', (_name, slice, pair) => {
    expect(line({ tpPerc: '2', baseOrderSize: '10', ...slice }, { pair })).toBe(
      '2.00%'
    );
  });
});

describe('deal editor: what the deal holds', () => {
  it('uses the deal cost, not the bot order size', () => {
    expect(
      line(
        { orderSizeType: 'quote', baseOrderSize: '10' },
        { mode: 'deal-edit', dealCost: 8000 }
      )
    ).toBe('0.15%≈ $12.00');
  });

  it('shows the percent alone for several deals at once', () => {
    expect(
      line(
        { orderSizeType: 'quote', baseOrderSize: '10' },
        { mode: 'deal-mass-edit' }
      )
    ).toBe('0.15%');
  });

  it('counts only the targets still ahead', () => {
    expect(
      line(
        {
          useMultiTp: true,
          multiTp: [
            { uuid: 'a', target: '1', amount: '50' },
            { uuid: 'b', target: '3', amount: '50' },
          ],
          tpSlTargetFilled: ['a'],
        },
        { mode: 'deal-edit', dealCost: 4000 }
      )
    ).toBe('3.00%≈ $120.00');
  });
});

describe('sizes', () => {
  it('values a long and a short deal at its average price', () => {
    expect(
      dealPositionCost({
        avgPrice: 1600,
        initialBalances: { base: 0 },
        currentBalances: { base: 5 },
      })
    ).toBe(8000);
    expect(
      dealPositionCost({
        avgPrice: 1600,
        initialBalances: { base: 5 },
        currentBalances: { base: 2 },
      })
    ).toBe(4800);
    expect(dealPositionCost({ avgPrice: 1600 })).toBeUndefined();
  });

  it('reads a COIN-M quote size as contracts', () => {
    const input = { orderSizeType: 'quote', baseOrderSize: '3', usdRate: 1 };
    expect(baseOrderUsd({ ...input, coinm: true, contractSize: 10 })).toBe(30);
    expect(baseOrderUsd({ ...input, coinm: true })).toBeUndefined();
  });
});
