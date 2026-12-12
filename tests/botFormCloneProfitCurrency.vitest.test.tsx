/**
 * Spec 191 — a cloned bot keeps its saved Profit Currency.
 *
 * Renders the REAL `BotFormQueryProvider` over a minimal live form store (the
 * same harness shape as bug842EmptyPairBotEditor) and checks what the
 * exchange-sync effect writes to `profitCurrency` on the create page.
 *
 * Run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/botFormCloneProfitCurrency.vitest.test.tsx
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, createElement, useCallback, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { TradingPair } from '@/hooks/useTradingPairs';

const SPOT_UUID = 'acc-spot';
const SPOT2_UUID = 'acc-spot-2';
const COINM_UUID = 'acc-coinm';

const pair = (p: string, exchange: string, base: string, quote: string) =>
  ({
    pair: p,
    exchange,
    baseAsset: { name: base },
    quoteAsset: { name: quote },
  }) as unknown as TradingPair;

const tradingPairsResult = {
  pairsByExchange: {
    coinbase: [pair('SOL-USD', 'coinbase', 'SOL', 'USD')],
    binance: [pair('SOLUSDT', 'binance', 'SOL', 'USDT')],
    bitgetCoinm: [pair('SOLUSD', 'bitgetCoinm', 'SOL', 'USD')],
  },
  isLoading: false,
  error: null,
  refresh: () => Promise.resolve(),
};
const emptyExchangesResult = {
  data: { data: { exchanges: [] } },
  loading: false,
  refresh: () => Promise.resolve(),
};
vi.mock('@/contexts/ExchangeDataContext', () => ({
  useTradingPairsFromContext: () => tradingPairsResult,
  useExchangesFromContext: () => emptyExchangesResult,
}));

const userFeeResult = {
  fetchUserFee: () => Promise.resolve(null),
  userFee: null,
};
vi.mock('@/hooks/useUserFee', () => ({ useUserFee: () => userFeeResult }));

const botFormDataQueryResult = {
  dcaBots: [],
  gridBots: [],
  comboBots: [],
  hedgeDcaBots: [],
  hedgeComboBots: [],
  bots: [],
  botsLoading: false,
  bot: null,
  botSettings: null,
  botSettingsLoading: false,
  exchanges: [
    { uuid: SPOT_UUID, provider: 'coinbase', name: 'Coinbase' },
    { uuid: SPOT2_UUID, provider: 'binance', name: 'Binance' },
    { uuid: COINM_UUID, provider: 'bitgetCoinm', name: 'Bitget COIN-M' },
  ],
  exchangesLoading: false,
  refetchExchanges: () => Promise.resolve(),
};
vi.mock('@/hooks/bots/forms/useBotFormDataQuery', () => ({
  useBotFormDataQuery: () => botFormDataQueryResult,
}));

// A minimal but REAL form store: writes re-render, so the provider's effects
// see their own writes exactly as they do in the app.
type Store = Record<string, unknown>;
let store: Store = {};
let writes: Array<[string, unknown]> = [];
const subscribers = new Set<() => void>();
const setField = (field: string, value: unknown) => {
  store = { ...store, [field]: value };
  writes.push([field, value]);
  if (writes.length > 200) throw new Error('harness runaway');
  subscribers.forEach((fn) => fn());
};

vi.mock('@/contexts/bots/form/BotFormProvider', () => {
  const useSubscribe = (field: string) => {
    const [, force] = useState(0);
    const ref = useRef(0);
    const cb = useCallback(() => {
      ref.current += 1;
      force(ref.current);
    }, []);
    subscribers.add(cb);
    return store[field];
  };
  return {
    useBotFormSelector: (field: string) => useSubscribe(field),
    useBotFormTopLevelSelector: (field: string) => useSubscribe(field),
    useBotFormActions: () => ({ updateFormData: setField }),
    useOptionalBotFormState: () => null,
    useBotFormState: () => ({ botVars: null, setAlerts: () => {} }),
    useBotFormEditing: () => ({ disableEditing: () => {} }),
    useBotFormBotVars: () => null,
    useBotFormContext: () => ({ setAlerts: () => {} }),
    useBotFormStoreApi: () => ({
      getState: () => ({ formData: store, errors: {} }),
    }),
  };
});
vi.mock('@/lib/toast', () => ({
  toast: { success: () => {}, error: () => {}, warning: () => {} },
}));
vi.mock('@/lib/analytics', () => ({ track: () => {} }));

import { BotFormQueryProvider } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import { BotTypesEnum } from '@/types';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const render = () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  act(() => {
    r.render(createElement(BotFormQueryProvider, { mode: 'create' }, null));
  });
};

/** The form as the create page seeds it (defaults carry profitCurrency quote). */
const seed = (over: Store) => {
  store = {
    type: BotTypesEnum.grid,
    pair: ['SOL-USD'],
    pairMetadata: null,
    futures: false,
    coinm: false,
    profitCurrency: 'quote',
    orderFixedIn: 'quote',
    ...over,
  };
};

beforeEach(() => {
  writes = [];
  subscribers.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('spec 191 — clone keeps the saved Profit Currency', () => {
  it('§1 grid clone on a spot exchange keeps profitCurrency base', () => {
    seed({
      exchangeUUID: SPOT_UUID,
      profitCurrency: 'base',
      orderFixedIn: 'base',
    });
    render();
    expect(store['profitCurrency']).toBe('base');
    expect(store['orderFixedIn']).toBe('base');
  });

  it('§1 DCA clone on a spot exchange keeps profitCurrency base', () => {
    seed({
      type: BotTypesEnum.dca,
      exchangeUUID: SPOT_UUID,
      profitCurrency: 'base',
    });
    render();
    expect(store['profitCurrency']).toBe('base');
  });

  it('§2.1 a fresh create on spot still defaults to quote', () => {
    seed({ exchangeUUID: SPOT_UUID });
    render();
    expect(store['profitCurrency']).toBe('quote');
  });

  it('§2.1 a fresh create on coin-m still defaults to base', () => {
    seed({ exchangeUUID: COINM_UUID, pair: ['SOLUSD'] });
    render();
    expect(store['profitCurrency']).toBe('base');
    expect(store['coinm']).toBe(true);
    expect(store['futures']).toBe(true);
  });

  it('§2.2 switching the exchange after a clone re-derives it', () => {
    seed({ exchangeUUID: SPOT_UUID, profitCurrency: 'base' });
    render();
    expect(store['profitCurrency']).toBe('base');
    act(() => setField('exchangeUUID', SPOT2_UUID));
    expect(store['profitCurrency']).toBe('quote');
    act(() => setField('exchangeUUID', COINM_UUID));
    expect(store['profitCurrency']).toBe('base');
    act(() => setField('exchangeUUID', SPOT_UUID));
    expect(store['profitCurrency']).toBe('quote');
  });

  it('§2.1 provider arriving late on a fresh coin-m create still writes base', () => {
    seed({ exchangeUUID: undefined, pair: ['SOLUSD'] });
    render();
    expect(store['profitCurrency']).toBe('quote');
    act(() => setField('exchangeUUID', COINM_UUID));
    expect(store['profitCurrency']).toBe('base');
  });
});
