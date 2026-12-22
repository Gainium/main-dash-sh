/**
 * Runner note: `.vitest.test.tsx` (renders the form). Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/exchangeFormBuilderFeeNote.vitest.test.tsx`.
 *
 * The note under "Integration type" on Hyperliquid / Aster: a Regular
 * connection says no builder fee is added, a Free one keeps the fee note.
 * Editing follows the saved connection, not the toggle (spec 199 §4).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import ExchangeDialog from '../src/components/exchanges/ExchangeDialog';
import ExchangeForm from '../src/components/exchanges/ExchangeForm';
import type { ExchangeFormData } from '../src/components/exchanges/types';
import { useExchangesStore } from '../src/stores/exchangesStore';
import { ExchangeEnum, type ExchangeInUser } from '../src/types/exchange.types';

const plan = vi.hoisted(() => ({ isPaid: true }));
vi.mock('@/lib/entitlements', async (original) => ({
  ...(await original<object>()),
  useEntitlements: () => ({ isPaid: plan.isPaid }),
}));

const REGULAR =
  "Regular connection: Gainium adds no builder fee to your trades. Your bots use your plan's credits. The exchange's own trading fees still apply.";
const FREE = {
  Hyperliquid:
    'You can use Hyperliquid for unlimited trading. We will add builder fees to your trades: 0.07% for spot and 0.045% for perpetuals (fee will be added only when fee asset is USDC). No credits will be used to run your bots.',
  Aster:
    'You can use Aster for unlimited trading. We will add builder fees to your trades: 0.07% for spot and 0.045% for perpetuals. No credits will be used to run your bots.',
};

const venues = [
  ['Hyperliquid', ExchangeEnum.hyperliquidLinear],
  ['Aster', ExchangeEnum.asterUsdm],
] as const;

const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );

/** The note's text without the help link that follows it. */
const note = () => {
  const p = screen
    .getByText('Integration type')
    .parentElement?.parentElement?.querySelector(':scope > p');
  return {
    text: p?.firstChild?.textContent ?? '',
    hasHelpLink: !!p?.querySelector('button, a'),
  };
};

const noop = () => undefined;

/** Add mode, opened with the venue already picked. */
const addForm = (provider: ExchangeEnum) =>
  wrap(
    <ExchangeForm
      mode="add"
      initialTradingMode="live"
      initialData={
        { provider, isPaperTrading: false } satisfies Partial<ExchangeFormData>
      }
      onSubmit={async () => undefined}
      onCancel={noop}
    />
  );

/** Radix tabs select on mousedown. */
const pick = (mode: RegExp) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name: mode }), { button: 0 });

const editDialog = (provider: ExchangeEnum, saved: object) => {
  const exchange = {
    uuid: 'ex-1',
    name: 'My account',
    provider,
    key: '0x1111111111111111111111111111111111111111',
    status: true,
    ...saved,
  } as unknown as ExchangeInUser;
  return wrap(
    <ExchangeDialog
      open
      mode="edit"
      exchangeData={exchange}
      initialTradingMode="live"
      onClose={noop}
      onSuccess={noop}
    />
  );
};

beforeEach(() => {
  plan.isPaid = true;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
});

afterEach(() => {
  cleanup();
  useExchangesStore.setState({ exchanges: {} });
  vi.unstubAllGlobals();
});

describe.each(venues)('%s connect note', (name, provider) => {
  it('add, Regular: no builder fee, plan credits (§4.1, §4.5)', () => {
    addForm(provider);
    expect(note()).toEqual({ text: REGULAR, hasHelpLink: true });
  });

  it('add, Free: the fee note, unchanged; follows the toggle (§4.2, §4.5)', () => {
    addForm(provider);
    pick(/^Free/);
    expect(note()).toEqual({ text: FREE[name], hasHelpLink: true });
    pick(/^Regular/);
    expect(note().text).toBe(REGULAR);
  });

  it('add, free-plan user: starts on the fee note (§4.2, §4.6)', () => {
    plan.isPaid = false;
    addForm(provider);
    expect(note().text).toBe(FREE[name]);
  });

  it('edit, paid user, Free-mode connection: still the fee note (§4.3)', () => {
    editDialog(provider, { affiliate: true });
    expect(note()).toEqual({ text: FREE[name], hasHelpLink: true });
  });

  it.each([false, null])(
    'edit, Regular connection (affiliate %s): no builder fee (§4.3)',
    (affiliate) => {
      editDialog(provider, { affiliate });
      expect(note()).toEqual({ text: REGULAR, hasHelpLink: true });
      // the toggle does not change what the saved connection pays
      pick(/^Free/);
      expect(note().text).toBe(REGULAR);
    }
  );

  it('edit, flag not loaded: does not claim "no fee" (§4.4)', () => {
    editDialog(provider, {});
    expect(note().text).toBe(FREE[name]);
  });

  it('edit: the store entry wins over a prop without the flag (§4.3)', () => {
    useExchangesStore.setState({
      exchanges: {
        'ex-1': {
          uuid: 'ex-1',
          name: 'My account',
          provider,
          affiliate: false,
        } as unknown as ExchangeInUser,
      },
    });
    editDialog(provider, {});
    expect(note().text).toBe(REGULAR);
  });
});
