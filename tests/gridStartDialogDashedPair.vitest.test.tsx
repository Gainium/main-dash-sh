// Renders the real Grid Start confirmation for a grid bot whose exchange uses a
// dashed native symbol (Coinbase `SOL-USD`). On /grid/new the form stores the
// separator-free key (`SOLUSD`); the edit page keeps the native symbol.
// Run from the parent: NODE_ENV=development npx vitest run core/tests/gridStartDialogDashedPair.vitest.test.tsx
import React from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

type Feed = { symbol: string; price: number; exchange: string }[];
const state: {
  formData: Record<string, unknown>;
  feed: Feed;
  balances: unknown[];
  bot: unknown;
  query: { currentExchange: { provider: string }; bot: unknown };
  exchangesStore: { exchanges: object };
  balanceStore: { balances: unknown[] };
  form: { formData: Record<string, unknown>; errors: object };
} = {
  balanceStore: { balances: [] },
  form: { formData: {}, errors: {} },
  formData: {},
  feed: [],
  balances: [],
  bot: null,
  query: { currentExchange: { provider: 'coinbase' }, bot: null },
  exchangesStore: { exchanges: {} },
};

vi.mock('@/contexts/bots/form/BotFormProvider', () => ({
  useTrackedBotFormState: () => state.form,
}));
vi.mock('@/features/bots/widgets/BotForm/providers/BotFormQueryProvider', () => ({
  useBotFormQuery: () => state.query,
}));
vi.mock('@/helper/price', () => ({
  default: (cb: (p: { data: Feed }) => void) => {
    cb({ data: state.feed });
    return () => {};
  },
}));
vi.mock('@/stores/live', () => ({
  useBalanceStore: (sel: (s: { balances: unknown[] }) => unknown) =>
    sel(state.balanceStore),
}));
vi.mock('@/stores/exchangesStore', () => ({
  useExchangesStore: (sel: (s: { exchanges: object }) => unknown) =>
    sel(state.exchangesStore),
}));
vi.mock('@/hooks/bots/dca/usePooledMarginUsd', () => ({
  usePooledMarginUsd: () => ({ pooledUsd: null }),
  poolCoversQuote: () => false,
}));

import GridStartBotDialog from '@/features/bots/shared/runtime/dialogs/GridStartBotDialog';
import { BuyTypeEnum } from '@/types';

const meta = {
  pair: 'SOL-USD',
  exchange: 'coinbase',
  baseAsset: { name: 'SOL', minAmount: 0.00000001, maxAmount: 1e9, step: 0.00000001 },
  quoteAsset: { name: 'USD', minAmount: 1 },
  priceAssetPrecision: 2,
  crossAvailable: false,
  maxOrders: 500,
};
const grid = {
  pair: 'SOL-USD',
  lowPrice: 53.98,
  topPrice: 65.98,
  levels: 10,
  budget: 1350,
  gridType: 'arithmetic',
  sellDisplacement: 0,
  useStartPrice: false,
  startPrice: '',
  profitCurrency: 'base',
  orderFixedIn: 'base',
  futures: false,
  coinm: false,
  updatedBudget: true,
  useOrderInAdvance: false,
  ordersInAdvance: 6,
  strategy: 'LONG',
  futuresStrategy: 'NEUTRAL',
};
const coinbaseFeed: Feed = [
  { symbol: 'SOL-USD', price: 58.06, exchange: 'coinbase' },
  { symbol: 'SOL-USDC', price: 58.05, exchange: 'coinbase' },
  { symbol: 'SOLUSDT', price: 58.1, exchange: 'binance' },
];

const setup = (pair: string, feed: Feed) => {
  state.formData = {
    pair,
    exchangeUUID: 'acc-1',
    pairMetadata: { SOLUSD: meta },
    grid,
    userFee: { makerCommission: 0.006 },
  };
  state.feed = feed;
  state.balances = [
    { asset: 'SOL', free: 100, locked: 0, exchangeUUID: 'acc-1' },
    { asset: 'USD', free: 1000, locked: 0, exchangeUUID: 'acc-1' },
  ];
  state.balanceStore = { balances: state.balances };
  state.form = { formData: state.formData, errors: {} };
  state.bot = null;
  const onConfirm = vi.fn();
  render(
    <GridStartBotDialog
      open
      onOpenChange={() => {}}
      onConfirm={onConfirm}
      botCreated
    />
  );
  return onConfirm;
};

const sellDiffText = () =>
  screen.queryByText(/Sell difference/i)?.textContent ?? null;

afterEach(cleanup);

describe('Grid Start dialog with a dashed native symbol (spec 189)', () => {
  test('§1 /grid/new (stored SOLUSD): the sell difference is valued at the live price', () => {
    const onConfirm = setup('SOLUSD', coinbaseFeed);
    const text = sellDiffText();
    expect(text).not.toBeNull();
    expect(text).not.toMatch(/\(0 USD\)/);
    const [, sol, usd] = /([\d.]+) SOL \(([\d.]+) USD\)/.exec(text ?? '') ?? [];
    expect(+usd).toBeCloseTo(+sol * 58.06, 0);
    fireEvent.click(screen.getByText(/Sell difference/i));
    fireEvent.click(screen.getByText('Start bot'));
    expect(onConfirm).toHaveBeenCalledWith(BuyTypeEnum.sellDiff, '', +sol);
    // At 58.06 inside 53.98–65.98, both sides carry orders.
    expect(sol && +sol).toBeLessThan(100 - 10);
  });

  test('§1.1 edit page (stored SOL-USD) still prices the difference', () => {
    setup('SOL-USD', coinbaseFeed);
    expect(sellDiffText()).not.toMatch(/\(0 USD\)/);
    expect(sellDiffText()).not.toBeNull();
  });

  test('§1.2 no live price: no price-derived choice and no buyAmount', () => {
    const onConfirm = setup('SOLUSD', [
      { symbol: 'SOLUSDT', price: 58.1, exchange: 'binance' },
    ]);
    expect(sellDiffText()).toBeNull();
    expect(screen.queryByText(/Buy difference/i)).toBeNull();
    fireEvent.click(screen.getByText('Start bot'));
    expect(onConfirm).toHaveBeenCalled();
    expect(onConfirm.mock.calls[0][2]).toBeUndefined();
  });
});
