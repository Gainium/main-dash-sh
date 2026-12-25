/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/emptiedAmountPrompt.vitest.test.tsx
 *
 * specs/205 §4 — an amount emptied by a quote switch stays empty, asks for a
 * new one, and blocks the order until it is typed.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCallback, useState } from 'react';

type FormState = Record<string, unknown>;
const store: { current: FormState } = { current: {} };

// The real form provider hands out stable identities; fresh ones per render
// would turn the hook's sync effects into a render loop. `vi.hoisted` keeps
// them reachable from the hoisted `vi.mock` factories.
const stable = vi.hoisted(() => ({
  formContext: { setErrors: () => {}, mode: 'create' },
  isFieldLocked: () => false,
  query: { exchanges: [] },
  varBinding: { isBound: false, unbindVariable: () => {} },
  graphQL: {
    data: undefined,
    error: null,
    isLoading: false,
    isFetching: false,
  },
  balanceRefresh: {
    canTriggerBalanceRefresh: false,
    handleRefreshBalances: () => {},
  },
  pooled: { pooledUsd: null },
  trading: {
    baseAsset: 'BGB',
    quoteAsset: 'BTC',
    aggregatedBalances: {
      base: { free: 0, locked: 0 },
      quote: { free: 1000, locked: 0 },
    },
    latestPrice: 0.000025,
    selectedPairs: [],
    usdPrice: 1,
    quoteMinAmount: 0.0001,
    provider: 'bitget',
    fee: 0,
  },
}));

vi.mock('@/features/bots', () => ({
  useBotFormContext: () => stable.formContext,
  useBotFormFieldLock: () => stable.isFieldLocked,
  useBotFormSelector: (field: string) => store.current[field],
}));
vi.mock(
  '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider',
  () => ({ useBotFormQuery: () => stable.query }),
);
vi.mock('@/contexts/bots/form/HedgeBotFormProvider', () => ({
  useHedgeBotFormOptional: () => undefined,
}));
vi.mock('@/hooks/bots/dca/useDcaTradingContext', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDcaTradingContext: () => stable.trading,
}));
vi.mock('@/hooks/bots/global-variables/useBotVarBinding', () => ({
  default: () => stable.varBinding,
}));
vi.mock('@/hooks/useGraphQL', () => ({
  useGraphQL: () => stable.graphQL,
}));
vi.mock('@/stores/uiStore', () => ({
  useUIStore: (selector: (s: { isLiveTrading: boolean }) => unknown) =>
    selector({ isLiveTrading: false }),
}));
vi.mock(
  '@/features/bots/bot-types/dca/form/hooks/useBalanceRefreshControl',
  () => ({
    useBalanceRefreshControl: () => stable.balanceRefresh,
  }),
);
vi.mock('@/hooks/bots/dca/usePooledMarginUsd', () => ({
  usePooledMarginUsd: () => stable.pooled,
  poolCoversQuote: () => false,
}));

import { useStrategySettingsTab } from '@/features/bots/bot-types/dca/form/hooks/useStrategySettignsTab';
import type { StrategySettingsProps } from '@/features/bots/bot-types/dca/form/sections';
import { hotValidateDcaFormData } from '@/utils/bots/dca/validation';
import { quoteAmountResets } from '@/utils/pairPicker';

const renderTerminal = (initial: FormState) =>
  renderHook(() => {
    const [formData, setFormData] = useState<FormState>(initial);
    store.current = formData;
    const updateFormData = useCallback(
      (key: string, value: unknown) =>
        setFormData((prev) =>
          Object.is(prev[key], value) ? prev : { ...prev, [key]: value },
        ),
      [],
    );
    const tab = useStrategySettingsTab({
      formData,
      updateFormData,
    } as unknown as StrategySettingsProps);
    return { tab, formData, setFormData };
  });

const emptied = {
  strategy: 'LONG',
  orderSizeType: 'quote',
  baseOrderSize: '',
  futures: false,
};

describe('spec 205 §4: an emptied order amount', () => {
  it('asks for a new total in the new quote', () => {
    const { result } = renderTerminal(emptied);
    expect(result.current.tab.baseOrderWarning).toMatchObject({
      message: 'Enter a new total in BTC',
      isError: true,
    });
    expect(result.current.tab.isBaseOrderEmpty).toBe(true);
  });

  it('switching the amount currency does not write 0 into it', () => {
    const { result } = renderTerminal(emptied);
    act(() => result.current.tab.handleAmountFocus());
    expect(result.current.formData.baseOrderSize).toBe('');
    act(() => result.current.tab.handleTotalFocus());
    expect(result.current.formData.baseOrderSize).toBe('');
  });

  it('a typed total clears the prompt', () => {
    const { result } = renderTerminal(emptied);
    act(() => result.current.tab.handleTotalChange(0.002));
    expect(result.current.formData.baseOrderSize).toBe('0.002');
    expect(result.current.tab.isBaseOrderEmpty).toBe(false);
    expect(result.current.tab.baseOrderWarning.message ?? '').not.toContain(
      'Enter a new'
    );
  });

  it('the order cannot be placed while it is empty', () => {
    const { errors } = hotValidateDcaFormData({
      dca: { ...emptied, pair: ['BGBBTC'] },
      pair: ['BGBBTC'],
      mode: 'create',
    } as never) as unknown as { errors: Record<string, unknown> };
    expect(JSON.stringify(errors)).toContain('Base order size must be set');
  });
});

describe('spec 205 §3: which amounts are emptied', () => {
  const fields = (slice: object, isGrid = false) =>
    quoteAmountResets(slice as never, isGrid).map(([field]) => field);

  it('the base order, and the DCA sizes only when DCA is on', () => {
    expect(fields({ orderSizeType: 'quote', useDca: false })).toEqual([
      'baseOrderSize',
    ]);
    expect(fields({ orderSizeType: 'quote', useDca: true })).toEqual([
      'baseOrderSize',
      'orderSize',
    ]);
  });

  it('custom DCA rows lose their size and keep the rest', () => {
    const resets = quoteAmountResets(
      {
        orderSizeType: 'quote',
        useDca: true,
        dcaCustom: [{ step: '1', size: '10', uuid: 'a' }],
      } as never,
      false
    );
    expect(resets.find(([field]) => field === 'dcaCustom')?.[1]).toEqual([
      { step: '1', size: '', uuid: 'a' },
    ]);
  });

  it.each(['base', 'usd', 'percFree', 'percTotal'])(
    'an amount in %s is not written in the quote, so it stays',
    (orderSizeType) => {
      expect(fields({ orderSizeType, useDca: true })).toEqual([]);
    }
  );
});
