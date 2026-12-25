/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/capitalRequiredCoinAmount.vitest.test.tsx
 *
 * specs/205 §1–§2 — the "Capital required" chip keeps the decimals of the
 * currency it shows. Mounts the REAL footer; only its data hooks are faked.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const live = vi.hoisted(() => ({
  trading: { quoteAsset: 'BTC', baseAsset: 'BGB' } as Record<string, unknown>,
  capital: null as Record<string, unknown> | null,
  funding: { preview: null as Record<string, unknown> | null },
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/widgets/shared/CoinIcon', () => ({ default: () => null }));
vi.mock('@/hooks/bots/dca/useDcaTradingContext', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDcaTradingContext: () => live.trading,
}));
vi.mock('@/hooks/bots/dca/useBotDealCapital', () => ({
  useBotDealCapital: () => live.capital,
}));
vi.mock('@/hooks/bots/dca/useVerifyTerminalBalance', () => ({
  useVerifyTerminalBalance: () => true,
}));
vi.mock('@/hooks/useBaseFunding', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useFundingPreview: () => live.funding,
}));

import { BotFormProvider } from '@/contexts/bots/form/BotFormProvider';
import { DCA_FORM_DEFAULTS } from '@/contexts/bots/form/formDefaults';
import { BotFormFooter } from '@/features/bots/widgets/BotForm/components/BotFormFooter';
import { BotFormRegistryContext } from '@/features/bots/widgets/BotForm/context';
import { BotTypesEnum } from '@/types';
import { formatCapitalAmount } from '@/utils/formatters';

const dealCapital = (over: Record<string, unknown>) => ({
  useBase: false,
  currency: 'BTC',
  maxDeals: 1,
  total: 0.002,
  baseOrders: 0.002,
  dcaOrders: 0,
  dcaSteps: [],
  availableBalance: 0.17664795,
  pctRequired: 1.1,
  overspend: false,
  ...over,
});

const chip = async (type = BotTypesEnum.dca, budget = '') => {
  const formData = {
    type,
    pair: ['BGBBTC'],
    ...(type === BotTypesEnum.grid
      ? { grid: { budget } }
      : { dca: { ...DCA_FORM_DEFAULTS, baseOrderSize: '0.002' } }),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <BotFormRegistryContext.Provider
          value={{ botExperience: { id: type } as never, widgetId: 'test' }}
        >
          <BotFormProvider
            mode="create"
            botType={type}
            initialFormData={formData as never}
          >
            <BotFormFooter
              {...({
                botType: type,
                mode: 'create',
                submitLabel: 'Create Bot',
                onSubmit: vi.fn(),
              } as unknown as React.ComponentProps<typeof BotFormFooter>)}
            />
          </BotFormProvider>
        </BotFormRegistryContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 80));
  });
  return screen.getAllByLabelText(/^Capital required/)[0] as HTMLElement;
};

beforeEach(() => {
  const g = globalThis as Record<string, unknown>;
  g['ResizeObserver'] ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as never;
  live.trading = { quoteAsset: 'BTC', baseAsset: 'BGB' };
  live.capital = null;
  live.funding = { preview: null };
});
afterEach(cleanup);

describe('spec 205 §1: the capital figure on the form footer', () => {
  it('0.002 BTC reads 0.002 BTC on the chip', async () => {
    live.capital = dealCapital({});
    const el = await chip();
    expect(el.getAttribute('aria-label')).toBe('Capital required: 0.002 BTC');
    expect(el.textContent).toContain('0.002');
  });

  it('the popup rows, DCA steps and available balance keep them too', async () => {
    live.capital = dealCapital({
      total: 0.005,
      dcaOrders: 0.003,
      dcaSteps: [{ index: 1, amount: 0.003, deviation: '1%' }],
    });
    const el = await chip();
    await act(async () => {
      el.click();
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
    });
    const text = document.body.textContent ?? '';
    for (const amount of ['0.002 BTC', '0.003 BTC', '0.005 BTC', '0.17664795 BTC'])
      expect(text).toContain(amount);
  });

  it('a grid budget in BTC keeps them', async () => {
    const el = await chip(BotTypesEnum.grid, '0.002');
    expect(el.getAttribute('aria-label')).toBe('Capital required: 0.002 BTC');
  });

  it('the funding preview keeps them', async () => {
    live.capital = dealCapital({});
    live.funding = {
      preview: {
        kind: 'buy',
        baseAsset: 'BGB',
        quoteAsset: 'BTC',
        freeQuote: 0.1,
        reservedQuote: 0,
        quoteNeeded: 0.002,
        buyQty: 80,
        buyQuote: 0.002,
      },
    };
    const el = await chip();
    expect(el.getAttribute('aria-label')).toBe('Capital required: 0.002 BTC');
  });

  it('USDT still shows 2 decimals', async () => {
    live.capital = dealCapital({ currency: 'USDT', total: 10.126 });
    const el = await chip();
    expect(el.getAttribute('aria-label')).toBe('Capital required: 10.13 USDT');
  });
});

describe('spec 205 §1–§2: decimals by currency', () => {
  it.each([
    [1234.567, 'USDT', false, '1,234.57'],
    [10.126, 'USDC', false, '10.13'],
    [10.126, 'EUR', false, '10.13'],
    [0.002, 'BTC', false, '0.002'],
    [1.23456, 'ETH', false, '1.2346'],
    [1234.567, 'BNB', false, '1,234.57'],
    [0.12345678, 'BGB', true, '0.12345678'],
  ])('%s %s (base: %s) reads %s', (n, currency, isBase, text) => {
    expect(formatCapitalAmount(n, currency, isBase)).toBe(text);
  });

  it('§2 a non-zero amount never reads 0; zero does', () => {
    expect(formatCapitalAmount(0.002, 'USDT', false)).toBe('0.002');
    expect(formatCapitalAmount(1.2e-9, 'BTC', false)).toBe('0.0000000012');
    expect(formatCapitalAmount(0, 'BTC', false)).toBe('0');
  });
});
