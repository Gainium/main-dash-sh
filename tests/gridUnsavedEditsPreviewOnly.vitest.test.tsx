/**
 * Runner note: Vitest (jsdom), run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/gridUnsavedEditsPreviewOnly.vitest.test.tsx`
 *
 * Spec 195 §1.7 (parent repo `specs/195.grid-edit-preview-anchor-and-live-overlay.md`).
 *
 * While the grid edit form holds unsaved changes to the ladder, the chart draws
 * only their preview. The live orders used to replace every preview line on the
 * same level, so a budget edit left the chart unchanged.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { mergeLiveOrderLines } from '@/components/widgets/bots/liveOrderOverlay';
import {
  BotFormProvider,
  useBotFormState,
} from '@/contexts/bots/form/BotFormProvider';
import { GRID_FORM_DEFAULTS } from '@/contexts/bots/form/formDefaults';
import { BotFormRegistryContext } from '@/features/bots/widgets/BotForm/context';
import { BotTypesEnum, type ChartOrderLine } from '@/types';
import type { BotFormData } from '@/types/bots/form';
import { exampleOrdersStore } from '@/utils/bots/dca/example-orders';
import {
  isGridLadderEdited,
  type BotSettings,
} from '@/utils/bots/dca/example-orders-core';

const saved = {
  ...GRID_FORM_DEFAULTS,
  lowPrice: '7.348',
  topPrice: '8.548',
  levels: '30',
  budget: '4648.06',
} as unknown as BotSettings;

const line = (price: number, side: string, qty: number): ChartOrderLine => ({
  price,
  side,
  qty,
  label: side === 'buy' ? 'Buy' : 'Sell',
  noLabel: false,
});

describe('chart lines (spec 195 §1.7)', () => {
  const preview = [line(7.548, 'buy', 40.02), line(7.628, 'sell', 40)];
  const live = [line(7.548, 'buy', 20.01), line(7.628, 'sell', 20)];

  it('§1.7 unsaved ladder edits draw the preview and no live order', () => {
    expect(mergeLiveOrderLines(preview, live, true)).toEqual(preview);
  });

  it('§1.7 with nothing unsaved the live orders stay on top (§1.3)', () => {
    expect(mergeLiveOrderLines(preview, live, false)).toEqual(live);
  });

  it('§1.7d an invalid edit with no preview does not bring the live orders back', () => {
    expect(mergeLiveOrderLines([], live, true)).toEqual([]);
  });
});

describe('isGridLadderEdited (spec 195 §1.7a)', () => {
  it('is false without a loaded bot and for equal settings', () => {
    expect(isGridLadderEdited(undefined, saved)).toBe(false);
    expect(isGridLadderEdited(saved, { ...saved })).toBe(false);
  });

  it('compares values, not their types', () => {
    const typed = {
      ...saved,
      budget: 4648.06,
      levels: 30,
      useStartPrice: undefined,
    } as unknown as BotSettings;
    expect(isGridLadderEdited({ ...saved, useStartPrice: false }, typed)).toBe(
      false
    );
  });

  for (const [field, value] of [
    ['budget', '9296'],
    ['lowPrice', '7.148'],
    ['topPrice', 8.348],
    ['levels', '20'],
    ['gridType', 'arithmetic'],
    ['budget', ''],
  ] as const) {
    it(`sees ${field} = ${JSON.stringify(value)}`, () => {
      expect(
        isGridLadderEdited(saved, { ...saved, [field]: value } as BotSettings)
      ).toBe(true);
    });
  }
});

describe('the edit form tells the chart (spec 195 §1.7)', () => {
  let root: Root | null = null;
  let form: ReturnType<typeof useBotFormState>;
  const Probe = () => {
    form = useBotFormState();
    return null;
  };

  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });

  const mount = async () => {
    const r = createRoot(document.createElement('div'));
    root = r;
    const grid = saved as unknown as BotFormData['grid'];
    await act(async () => {
      r.render(
        <MemoryRouter>
          <QueryClientProvider client={new QueryClient()}>
            <BotFormRegistryContext.Provider
              value={{
                botExperience: { id: BotTypesEnum.grid } as never,
                widgetId: 'test',
              }}
            >
              <BotFormProvider
                mode="edit"
                botType={BotTypesEnum.grid}
                initialFormData={
                  {
                    type: BotTypesEnum.grid,
                    name: 'bot',
                    grid,
                    originalBot: {
                      type: BotTypesEnum.grid,
                      settings: { ...grid },
                    },
                  } as Partial<BotFormData>
                }
              >
                <Probe />
              </BotFormProvider>
            </BotFormRegistryContext.Provider>
          </QueryClientProvider>
        </MemoryRouter>
      );
    });
    await settle();
  };

  const edit = async (field: string, value: unknown) => {
    act(() => form.updateFormData(field as never, value as never));
    await settle();
  };

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    exampleOrdersStore.reset();
  });

  it('§1.7a-c a budget edit counts, a name edit does not, undoing it clears', async () => {
    await mount();
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(false);
    await edit('name', 'renamed');
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(false);
    await edit('budget', '9296');
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(true);
    await edit('budget', '4648.06');
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(false);
  });

  it('§1.7e leaving the form clears it', async () => {
    await mount();
    await edit('budget', '9296');
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(true);
    act(() => root?.unmount());
    root = null;
    expect(exampleOrdersStore.isGridLadderEdited()).toBe(false);
  });
});
