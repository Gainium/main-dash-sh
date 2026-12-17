/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/dealEditTakeProfitType.vitest.test.tsx
 *
 * Deal edit, Take Profit section. A deal on an indicator / ATR / webhook take
 * profit may switch to a percentage take profit (and back), but to no other
 * type, and the switch only sets the type (plus a usable TP % when the deal
 * has none): deals hold no indicators, so none are seeded. Opening such a deal
 * and saving untouched must not rewrite any TP field.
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

import { TakeProfitSettings } from '@/features/bots/shared/sections/TakeProfitSettings';
import { CloseConditionEnum } from '@/types/bots/dealConditions';

let container: HTMLDivElement;
let root: Root;

const mount = (
  slice: Record<string, unknown>,
  opts: { mode?: string; type?: string } = {}
) => {
  state.mode = opts.mode ?? 'deal-edit';
  state.slice = {
    useTp: true,
    indicators: [],
    indicatorGroups: [],
    multiTp: [],
    ...slice,
  };
  state.formData = {
    type: opts.type ?? 'dca',
    // The drawer seeds `originalBot` together with the deal's settings.
    originalBot: { type: opts.type ?? 'dca', settings: state.slice },
    dca: state.slice,
    combo: state.slice,
  };
  const client = new QueryClient();
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TakeProfitSettings />
        </MemoryRouter>
      </QueryClientProvider>
    );
  });
};

const tabs = () =>
  Array.from(container.querySelectorAll('[role="tab"]')).map(
    (t) => t.textContent
  );
const press = (label: string) => {
  const tab = Array.from(container.querySelectorAll('[role="tab"]')).find(
    (t) => t.textContent === label
  );
  if (!tab) throw new Error(`no tab ${label}`);
  act(() => {
    tab.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0 })
    );
  });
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
  state.updates = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('deal edit: take profit type', () => {
  it('an indicator TP offers only its own type and Percentage, and rewrites nothing on open', () => {
    mount({
      dealCloseCondition: CloseConditionEnum.techInd,
      tpPerc: '0.1',
      trailingTp: true,
      useMinTP: true,
    });
    expect(tabs()).toEqual(['Indicators', 'Percentage']);
    expect(state.updates).toEqual([]);
  });

  it('switching to Percentage sets only the type, with a usable TP %', () => {
    mount({ dealCloseCondition: CloseConditionEnum.dynamicAr, tpPerc: '0' });
    press('Percentage');
    expect(state.updates).toEqual([
      ['tpPerc', '1'],
      ['dealCloseCondition', CloseConditionEnum.tp],
    ]);
    expect(state.updates.some(([f]) => f === 'indicators')).toBe(false);
    expect(state.updates.some(([f]) => f === 'indicatorGroups')).toBe(false);
  });

  it("keeps the deal's own TP % when switching to Percentage", () => {
    mount({ dealCloseCondition: CloseConditionEnum.webhook, tpPerc: '2.5' });
    expect(tabs()).toEqual(['Webhook', 'Percentage']);
    press('Percentage');
    expect(state.updates).toEqual([
      ['dealCloseCondition', CloseConditionEnum.tp],
    ]);
  });

  it("picking the deal's own type again puts its TP values back", () => {
    mount({
      dealCloseCondition: CloseConditionEnum.techInd,
      tpPerc: undefined,
      useMinTP: true,
      minTp: '0.5',
    });
    // The user switched to Percentage (same seed, so same `originalBot`).
    state.slice = {
      ...state.slice,
      dealCloseCondition: CloseConditionEnum.tp,
      tpPerc: '3',
      useMinTP: false,
    };
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <TakeProfitSettings />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    expect(tabs()).toEqual(['Indicators', 'Percentage']);
    state.updates = [];
    press('Indicators');
    expect(state.updates).toContainEqual(['tpPerc', undefined]);
    expect(state.updates).toContainEqual(['useMinTP', true]);
    expect(state.updates.at(-1)).toEqual([
      'dealCloseCondition',
      CloseConditionEnum.techInd,
    ]);
    expect(state.updates.some(([f]) => f === 'indicators')).toBe(false);
  });

  it('a percentage deal shows no type selector', () => {
    mount({ dealCloseCondition: CloseConditionEnum.tp, tpPerc: '2' });
    expect(tabs()).toEqual([]);
  });

  it('mass edit offers the same switch when the deals share a type', () => {
    mount(
      { dealCloseCondition: CloseConditionEnum.techInd, tpPerc: undefined },
      { mode: 'deal-mass-edit' }
    );
    expect(tabs()).toEqual(['Indicators', 'Percentage']);
  });

  it('mass edit over mixed types shows no selector', () => {
    mount(
      { dealCloseCondition: undefined, tpPerc: undefined },
      { mode: 'deal-mass-edit' }
    );
    expect(tabs()).toEqual([]);
  });

  it('a Risk:Reward TP gives its reason in deal edit', () => {
    mount({
      dealCloseCondition: CloseConditionEnum.tp,
      tpPerc: '2',
      useRiskReward: true,
      riskUseTpRatio: true,
    });
    expect(container.textContent).toContain('Set by Risk/Reward');
  });
});
