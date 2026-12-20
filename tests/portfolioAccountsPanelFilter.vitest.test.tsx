/**
 * Runner note: run from the parent —
 * `NODE_ENV=development npx vitest run core/tests/portfolioAccountsPanelFilter.vitest.test.tsx`.
 *
 * My Accounts (Portfolio page) doubles as the page-wide account filter: every
 * Portfolio widget follows its selection. The only cue that a filter was on
 * used to be a slightly different row background, so the page could look
 * like "everything" while showing one account. Spec 052 §2.7: while a
 * selection is active the header says so and offers Show all, selected rows
 * carry a check, and the rest are muted; the default list is unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/contexts/ExchangeDataContext', () => ({
  useTransformedExchangesFromContext: () => ({
    isLoading: false,
    exchanges: [
      { id: 'ALL', key: 'ALL', name: 'All Exchanges', provider: 'all', icon: 'A', type: 'aggregate', balance: 600, status: true, rotationRequired: false },
      { id: 'f1', key: 'f1', name: 'Futures one', provider: 'binanceUsdm', icon: 'B', type: 'exchange', balance: 100, status: true, rotationRequired: false },
      { id: 's1', key: 's1', name: 'Spot one', provider: 'binance', icon: 'B', type: 'exchange', balance: 500, status: true, rotationRequired: false },
      { id: 'u1', key: 'u1', name: 'Wallet (SPOT)', provider: 'bitget', icon: 'G', type: 'exchange', balance: 50, status: true, rotationRequired: false },
      { id: 'u2', key: 'u2', name: 'Wallet (Linear)', provider: 'bitgetUsdm', icon: 'G', type: 'exchange', balance: 50, status: true, rotationRequired: true, linkedTo: 'u1' },
      { id: 'd1', key: 'd1', name: 'Dust one', provider: 'binance', icon: 'B', type: 'exchange', balance: 1, status: true, rotationRequired: false },
      { id: 'd2', key: 'd2', name: 'Dust two', provider: 'binance', icon: 'B', type: 'exchange', balance: 2, status: true, rotationRequired: false },
      { id: 'b1', key: 'b1', name: 'Big one', provider: 'binance', icon: 'B', type: 'exchange', balance: 900, status: true, rotationRequired: false },
      { id: 'b2', key: 'b2', name: 'Big two', provider: 'binance', icon: 'B', type: 'exchange', balance: 800, status: true, rotationRequired: false },
      { id: 'b3', key: 'b3', name: 'Big three', provider: 'binance', icon: 'B', type: 'exchange', balance: 700, status: true, rotationRequired: false },
    ],
  }),
}));

vi.mock('../src/lib/demoMode', () => ({ isReadOnly: () => false }));

// One open futures position on f1, 40 down: its box and the aggregate show
// an Equity line; the spot box doesn't.
vi.mock('../src/components/portfolio/futures/useFuturesSummary', () => ({
  useFuturesSummary: () => ({
    summary: {
      rows: [
        { id: 'f1', name: 'Futures one', provider: 'binanceUsdm', wallet: 100, upnl: -40, equity: 60, positions: 1, notInBalance: -40 },
      ],
      total: { wallet: 100, upnl: -40, equity: 60, notInBalance: -40 },
      openPositions: 1,
    },
  }),
}));

import { AccountsPanel } from '../src/components/portfolio/AccountsPanel';
import { PortfolioProvider } from '../src/contexts/PortfolioContext';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const noop = () => undefined;
const props = {
  settingsDialog: { isOpen: false, exchangeId: null },
  setSettingsDialog: noop,
  addExchangeDialog: false,
  setAddExchangeDialog: noop,
  newExchange: { exchange: '', apiKey: '', apiSecret: '' },
  setNewExchange: noop,
  exchangeSettings: {},
  setExchangeSettings: noop,
  onEditExchange: noop,
  handleDeleteExchange: noop,
  updateExchangeBalance: async () => undefined,
  updateAllBalances: async () => undefined,
  isUpdatingBalance: false,
} as unknown as React.ComponentProps<typeof AccountsPanel>;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(PortfolioProvider, null, createElement(AccountsPanel, props)));
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const row = (name: string) =>
  [...container.querySelectorAll('[data-testid="account-row"]')].find((r) =>
    r.textContent?.includes(name)
  ) as HTMLElement | undefined;

const filterLine = () => container.querySelector('[data-testid="accounts-filter-status"]');

describe('My Accounts filter visibility (spec 052 §2.7)', () => {
  it('§2.7.3 default "All Exchanges": no filter line, no checks, nothing muted', () => {
    expect(filterLine()).toBeNull();
    expect(container.querySelectorAll('[data-selected-check]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-muted="true"]')).toHaveLength(0);
  });

  it('§2.7.1/§2.7.2 selecting an account: header says so, the row is checked, the others are muted', () => {
    act(() => row('Futures one')?.click());
    expect(filterLine()?.textContent).toContain('Filtered: 1 account');
    expect(row('Futures one')?.querySelector('[data-selected-check]')).not.toBeNull();
    expect(row('Futures one')?.getAttribute('data-muted')).toBe('false');
    expect(row('Spot one')?.getAttribute('data-muted')).toBe('true');
    expect(row('All Exchanges')?.getAttribute('data-muted')).toBe('true');

    act(() => row('Spot one')?.click());
    expect(filterLine()?.textContent).toContain('Filtered: 2 accounts');
  });

  it('§2.7.1 Show all resets to "All Exchanges"', () => {
    act(() => row('Futures one')?.click());
    const showAll = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show all')
    );
    act(() => showAll?.click());
    expect(filterLine()).toBeNull();
    expect(container.querySelectorAll('[data-selected-check]')).toHaveLength(0);
  });
});

describe('My Accounts equity line', () => {
  const equity = (name: string) =>
    row(name)?.querySelector('[data-testid="account-equity"]')?.textContent;

  it('shows balance + unrealized PnL on boxes with open futures positions only', () => {
    expect(equity('Futures one')).toMatch(/Equity\s.*60/);
    expect(equity('All Exchanges')).toMatch(/Equity\s.*560/);
    expect(equity('Spot one')).toBeUndefined();
  });
});

describe('My Accounts unified account', () => {
  const toggle = () =>
    container.querySelector('[data-testid="account-group-toggle"]') as HTMLButtonElement;
  const legs = () => container.querySelectorAll('[data-testid="account-leg-row"]');

  it('is collapsed by default and opens without changing the filter', () => {
    expect(legs()).toHaveLength(0);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    act(() => toggle().click());
    expect([...legs()].map((l) => l.textContent)).toEqual(['SPOT', 'Linear']);
    expect(filterLine()).toBeNull();
    act(() => toggle().click());
    expect(legs()).toHaveLength(0);
  });

  it("shows a leg's key warning on the collapsed box", () => {
    expect(row('Wallet')?.querySelector('[aria-label^="Replace key"]')).not.toBeNull();
  });

  it('counts as one account in the filter line', () => {
    act(() => row('Wallet')?.click());
    expect(filterLine()?.textContent).toContain('Filtered: 1 account');
  });
});

describe('My Accounts stacked list', () => {
  const hiddenWhenStacked = (name: string) =>
    !!row(name)?.closest('.max-lg\\:hidden');
  const showMore = () =>
    container.querySelector('[data-testid="accounts-show-more"]') as HTMLButtonElement;

  it('keeps the largest balances and accounts with a warning, hides the rest', () => {
    expect(['Big one', 'Big two', 'Big three', 'Spot one', 'Futures one', 'Wallet'].some(hiddenWhenStacked)).toBe(false);
    expect(['Dust one', 'Dust two'].every(hiddenWhenStacked)).toBe(true);
    expect(showMore().textContent).toBe('Show 2 more');
    act(() => showMore().click());
    expect(hiddenWhenStacked('Dust one')).toBe(false);
  });

  it('never hides an account that is part of the filter', () => {
    act(() => row('Dust one')?.click());
    expect(hiddenWhenStacked('Dust one')).toBe(false);
  });
});
