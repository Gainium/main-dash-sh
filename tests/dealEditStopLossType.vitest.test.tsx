/**
 * Runner note: `.vitest.test.tsx`, run from the parent:
 *   NODE_ENV=development npx vitest run core/tests/dealEditStopLossType.vitest.test.tsx
 *
 * Deal edit, Stop Loss section. A deal on an indicator / ATR / webhook stop
 * may switch to a percentage stop (and back), but to no other type, and the
 * switch only sets the type: deals hold no indicators, so none are seeded.
 * Indicator and ATR stops keep Move SL and the SL execution row.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const state = vi.hoisted(() => ({
  mode: 'deal-edit' as string,
  formData: {} as Record<string, unknown>,
  slice: {} as Record<string, unknown>,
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
    useBotFormBotVars: () => ({ paths: [] }),
    useBotFormActions: () => ({ setFormData: () => undefined }),
    useTrackedBotFormData: () => state.formData,
    useBotFormSelector: (key: string, fallback?: unknown) =>
      state.slice[key] ?? fallback,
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

import { TradingTerminalUtilsProvider } from '@/context/TradingTerminalUtilsContext';
import { StopLossSettings } from '@/features/bots/shared/sections/StopLossSettings';
import { CloseConditionEnum } from '@/types/bots/dealConditions';

let container: HTMLDivElement;
let root: Root;
let updates: Array<[string, unknown]>;

const mount = (
  slice: Record<string, unknown>,
  opts: { mode?: string; type?: string } = {}
) => {
  state.mode = opts.mode ?? 'deal-edit';
  state.slice = { useSl: true, ...slice };
  state.formData = {
    type: opts.type ?? 'dca',
    // The drawer seeds `originalBot` together with the deal's settings.
    originalBot: { type: opts.type ?? 'dca', settings: state.slice },
    dca: state.slice,
    combo: state.slice,
  };
  act(() => {
    root.render(
      <MemoryRouter>
        <TradingTerminalUtilsProvider>
          <StopLossSettings
            currentExchange={undefined as never}
            updateFormData={(field, value) => {
              updates.push([field as string, value]);
            }}
          />
        </TradingTerminalUtilsProvider>
      </MemoryRouter>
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
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  updates = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('deal edit: stop loss type', () => {
  it('an indicator stop offers only its own type and Percentage, with Move SL and execution', () => {
    mount({ dealCloseConditionSL: CloseConditionEnum.techInd, slPerc: '0' });
    expect(tabs()).toEqual(['Indicators', 'Percentage']);
    expect(container.textContent).not.toContain('locked');
    expect(container.textContent).toContain('Move SL');
    expect(
      container.querySelector('[data-testid="exit-execution-sl"]')
    ).not.toBeNull();
  });

  it('switching to Percentage sets only the type, with a usable SL %', () => {
    mount({ dealCloseConditionSL: CloseConditionEnum.dynamicAr, slPerc: '0' });
    expect(tabs()).toEqual(['Dynamic ATR/ADR', 'Percentage']);
    press('Percentage');
    expect(updates).toEqual([
      ['slPerc', '-10'],
      ['dealCloseConditionSL', CloseConditionEnum.tp],
    ]);
    expect(updates.some(([f]) => f === 'indicators')).toBe(false);
    expect(updates.some(([f]) => f === 'indicatorGroups')).toBe(false);
  });

  it("keeps the deal's own negative SL % when switching to Percentage", () => {
    mount({ dealCloseConditionSL: CloseConditionEnum.techInd, slPerc: '-4' });
    press('Percentage');
    expect(updates).toEqual([['dealCloseConditionSL', CloseConditionEnum.tp]]);
  });

  it('a webhook stop gets Move SL and the execution row', () => {
    // Move SL sits under "More Settings", which opens when Move SL is on.
    mount({
      dealCloseConditionSL: CloseConditionEnum.webhook,
      slPerc: '-5',
      moveSL: true,
    });
    expect(tabs()).toEqual(['Webhook', 'Percentage']);
    expect(container.textContent).toContain('Move SL');
    expect(
      container.querySelector('[data-testid="exit-execution-sl"]')
    ).not.toBeNull();
  });

  it('mass edit offers the same switch when the deals share a type', () => {
    mount(
      {
        dealCloseConditionSL: CloseConditionEnum.techInd,
        slPerc: '-3',
        moveSL: true,
      },
      { mode: 'deal-mass-edit' }
    );
    expect(tabs()).toEqual(['Indicators', 'Percentage']);
    expect(container.textContent).toContain('Move SL');
  });

  it('combo deals keep the locked notice and no selector', () => {
    mount(
      { dealCloseConditionSL: CloseConditionEnum.techInd, slPerc: '-3' },
      { type: 'combo' }
    );
    expect(tabs()).toEqual([]);
    expect(container.textContent).toContain(
      'Stop loss type locked on open deals'
    );
  });
});
