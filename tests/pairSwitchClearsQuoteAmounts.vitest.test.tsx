/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/pairSwitchClearsQuoteAmounts.vitest.test.tsx
 *
 * specs/205 §3–§5 — a single-pair form that switches to a pair with another
 * quote offers that pair whatever amount is typed, and empties the amount.
 * Mounts the REAL BotFormProvider, CoinFilter, pair dialog and minimum bump.
 */
import React, { useEffect } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const UUID = 'acc-1';
const live = vi.hoisted(() => ({
  prices: [] as { exchange: string; symbol: string; price: number }[],
  brackets: [] as { symbol: string; leverage: number }[],
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/widgets/shared/CoinPair', () => ({ default: () => null }));
vi.mock('@/components/widgets/shared/CoinIcon', () => ({ default: () => null }));
vi.mock('@/hooks/useLatestPrices', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLatestPrices: () => live.prices,
  usePricesLive: () => true,
}));
vi.mock('@/hooks/useGraphQL', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGraphQL: () => ({
    data: { status: 'OK', data: live.brackets },
    error: null,
    isLoading: false,
    isFetching: false,
  }),
}));
vi.mock('@/contexts/ExchangeDataContext', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTradingPairsFromContext: () => ({
    pairsByExchange: {},
    isLoading: false,
    error: null,
    refresh: async () => {},
  }),
}));

import { CoinFilter } from '@/components/widgets/shared/CoinSelect';
import {
  BotFormProvider,
  useBotFormActions,
  useBotFormGetFormData,
} from '@/contexts/bots/form/BotFormProvider';
import { DCA_FORM_DEFAULTS } from '@/contexts/bots/form/formDefaults';
import { BotFormRegistryContext } from '@/features/bots/widgets/BotForm/context';
import { BotFormQueryContext } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import { useExchangeMinimumBump } from '@/hooks/bots/forms/useExchangeMinimumBump';
import { useBalanceStore } from '@/stores/live/balanceStore';
import { useTablePreferencesStore } from '@/stores/tablePreferencesStore';
import { useUIStore } from '@/stores/uiStore';
import { BotTypesEnum } from '@/types';
import type { BotFormData } from '@/types/bots/form';

const pair = (base: string, quote: string, minQuote: number, exchange: string) => ({
  pair: `${base}${quote}`,
  exchange,
  baseAsset: { name: base, minAmount: 0, step: 0.0001, maxAmount: 1e9 },
  quoteAsset: { name: quote, minAmount: minQuote, precision: 8 },
});
const pairsOn = (exchange: string) => [
  pair('BTC', 'USDT', 1, exchange),
  pair('ETH', 'USDT', 5, exchange),
  pair('XAUT', 'USDT', 50, exchange),
  pair('BGB', 'BTC', 0.0001, exchange),
  pair('ETH', 'BTC', 0.0001, exchange),
];

const queryFor = (exchange: string) => {
  const pairs = pairsOn(exchange);
  return {
    mode: 'create',
    currentExchange: { uuid: UUID, provider: exchange },
    pairItems: pairs.map((p) => ({
      symbol: `${p.baseAsset.name}-${p.quoteAsset.name}`,
      name: `${p.baseAsset.name}/${p.quoteAsset.name}`,
      color: '',
      baseAsset: p.baseAsset.name,
      quoteAsset: p.quoteAsset.name,
    })),
    pairMetadata: {
      bySelectionSymbol: Object.fromEntries(
        pairs.map((p) => [`${p.baseAsset.name}-${p.quoteAsset.name}`, p])
      ),
      byPair: Object.fromEntries(pairs.map((p) => [p.pair, p])),
    },
  };
};

let getForm: () => BotFormData = () => {
  throw new Error('not mounted');
};
type FilterProps = Partial<React.ComponentProps<typeof CoinFilter>>;

const Harness: React.FC<{ filter: FilterProps }> = ({ filter }) => {
  const read = useBotFormGetFormData();
  const { updateFormData } = useBotFormActions();
  useEffect(() => {
    getForm = read;
  });
  // Seeded through the form's own writer so nothing re-defaults it.
  const [ready, setReady] = React.useState(false);
  useEffect(() => {
    updateFormData('exchangeUUID', UUID as never);
    setReady(true);
  }, [updateFormData]);
  useExchangeMinimumBump();
  return ready ? (
    <CoinFilter
      mode="pairs"
      selectedCoins={['BTC-USDT']}
      onCoinToggle={vi.fn()}
      onRemoveCoin={vi.fn()}
      shouldShowAddButton={false}
      showAllOption={false}
      {...filter}
    />
  ) : null;
};

const settle = (ms = 80) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

const mount = async (
  slice: Record<string, unknown>,
  {
    type = BotTypesEnum.dca,
    exchange = 'bitget',
    filter = {},
  }: { type?: BotTypesEnum; exchange?: string; filter?: FilterProps } = {}
) => {
  const initial = {
    type,
    exchangeUUID: UUID,
    pair: ['BTCUSDT'],
    ...(type === BotTypesEnum.grid
      ? { grid: slice }
      : { dca: { ...DCA_FORM_DEFAULTS, ...slice } }),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <BotFormRegistryContext.Provider
        value={{ botExperience: { id: type } as never, widgetId: 'test' }}
      >
        <BotFormQueryContext.Provider value={queryFor(exchange) as never}>
          <BotFormProvider
            mode="create"
            botType={type}
            initialFormData={initial as never}
          >
            <Harness filter={filter} />
          </BotFormProvider>
        </BotFormQueryContext.Provider>
      </BotFormRegistryContext.Provider>
    </MemoryRouter>
    </QueryClientProvider>
  );
  await settle();
  fireEvent.click(screen.getByLabelText(/Change pair/));
  await settle();
};

/** The dialog's card for a pair, found by its favourite button. */
const rowOf = (base: string, quote: string): HTMLElement =>
  screen.getByLabelText(`Favorite ${base}/${quote}`).parentElement as HTMLElement;
const blocked = (row: HTMLElement) => Boolean(row.closest('[aria-disabled="true"]'));
const pick = async (base: string, quote: string) => {
  fireEvent.click(rowOf(base, quote));
  await settle(200);
};

const TEN_USDT = {
  orderSizeType: 'quote',
  baseOrderSize: '10',
  orderSize: '20',
  useDca: false,
};

beforeAll(() => {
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
});
beforeEach(() => {
  localStorage.clear();
  live.prices = [];
  live.brackets = [];
  useTablePreferencesStore.getState().resetAllPreferences();
  useUIStore.setState({ isLiveTrading: true });
  useBalanceStore.setState({
    balances: [
      { exchangeUUID: UUID, asset: 'USDT', free: 15, locked: 0 },
      { exchangeUUID: UUID, asset: 'BTC', free: 0.17, locked: 0 },
    ] as never,
  });
});
afterEach(cleanup);

describe('spec 205: switching a single-pair form to another quote', () => {
  it('§3 10 USDT typed: BGB/BTC can be picked and the amount is emptied', async () => {
    await mount(TEN_USDT);
    expect(blocked(rowOf('BGB', 'BTC'))).toBe(false);
    await pick('BGB', 'BTC');
    expect(getForm().pair).toEqual(['BGBBTC']);
    expect(getForm().dca.baseOrderSize).toBe('');
  });

  it('§4 the minimum bump does not refill the emptied amount', async () => {
    await mount({ ...TEN_USDT, useDca: true });
    await pick('BGB', 'BTC');
    await settle(400);
    expect(getForm().dca.baseOrderSize).toBe('');
    expect(getForm().dca.orderSize).toBe('');
  });

  it('§4 a hidden DCA size stays when DCA is off', async () => {
    await mount(TEN_USDT);
    await pick('BGB', 'BTC');
    expect(getForm().dca.baseOrderSize).toBe('');
    expect(getForm().dca.orderSize).toBe('20');
  });

  it('§5 same quote: the amount and both checks stay', async () => {
    await mount(TEN_USDT);
    expect(blocked(rowOf('XAUT', 'USDT'))).toBe(true); // minimum 50 USDT
    await pick('ETH', 'USDT');
    expect(getForm().pair).toEqual(['ETHUSDT']);
    expect(getForm().dca.baseOrderSize).toBe('10');
  });

  it('§5 same quote: more than the free balance is still blocked', async () => {
    await mount({ ...TEN_USDT, baseOrderSize: '16' });
    expect(blocked(rowOf('ETH', 'USDT'))).toBe(true);
    expect(blocked(rowOf('BGB', 'BTC'))).toBe(false);
  });

  it('§5 the leverage check still applies to another quote', async () => {
    live.brackets = [
      { symbol: 'BGBBTC', leverage: 5 },
      { symbol: 'ETHBTC', leverage: 50 },
    ];
    await mount(
      { ...TEN_USDT, futures: true, leverage: 20 },
      { exchange: 'bitgetUsdm' }
    );
    expect(blocked(rowOf('BGB', 'BTC'))).toBe(true);
    expect(blocked(rowOf('ETH', 'BTC'))).toBe(false);
  });

  it('§5 a multi-pair form keeps its checks for every quote', async () => {
    await mount(TEN_USDT, { filter: { shouldShowAddButton: true } });
    expect(blocked(rowOf('BGB', 'BTC'))).toBe(true);
  });

  it('§5 a picker with its own pairs (indicator source) leaves the amount', async () => {
    const onReplaceCoin = vi.fn();
    const own = queryFor('bitget');
    await mount(
      { ...TEN_USDT, baseOrderSize: '0.01' },
      { filter: { pairItems: own.pairItems as never, onReplaceCoin } }
    );
    await pick('BGB', 'BTC');
    expect(onReplaceCoin).toHaveBeenCalledWith('BTC-USDT', 'BGB-BTC');
    expect(getForm().dca.baseOrderSize).toBe('0.01');
  });

  it('§3 a grid budget is emptied too', async () => {
    await mount({ budget: '100' }, { type: BotTypesEnum.grid });
    await pick('BGB', 'BTC');
    expect(getForm().grid.budget).toBe('');
  });

  it('§5 a grid budget stays on the same quote', async () => {
    await mount({ budget: '100' }, { type: BotTypesEnum.grid });
    await pick('ETH', 'USDT');
    expect(getForm().grid.budget).toBe('100');
  });
});
