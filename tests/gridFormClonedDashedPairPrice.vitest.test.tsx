/**
 * Runner note: renders a React hook in jsdom, so it is a Vitest file. Run from
 * the parent with `NODE_ENV=development` (a production React build has no
 * `React.act`):
 * `NODE_ENV=development npx vitest run core/tests/gridFormClonedDashedPairPrice.vitest.test.tsx`
 *
 * Spec: `main-dash-redesign/specs/190.grid-form-cloned-dashed-pair-chart-price.md`.
 *
 * `pairMetadata` is keyed by `normalizePairKey` (`SOLUSD`). A grid form seeded
 * from a stored bot (clone, edit) keeps the venue's dashed symbol (`SOL-USD`),
 * and `useGridForm` looked it up upper-cased only, so the pair resolved to
 * nothing and the chart had no live price (§1, §3).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useGridForm } from '@/hooks/bots/grid/useGridForm';
import { exampleOrdersStore } from '@/utils/bots/dca/example-orders';

const PRICE = 58.06;
let storedPair = 'SOL-USD';

vi.mock('@/contexts/bots/form/BotFormProvider', () => ({
  useTrackedBotFormState: () => ({
    mode: 'create',
    formData: {
      pair: [storedPair],
      pairMetadata: {
        SOLUSD: {
          pair: 'SOL-USD',
          exchange: 'coinbase',
          baseAsset: { name: 'SOL' },
          quoteAsset: { name: 'USD' },
        },
      },
    },
  }),
}));
vi.mock('@/contexts/bots/grid/GridPageProvider', () => ({
  useOptionalGridPageContext: () => undefined,
}));
vi.mock('@/helper/price', () => ({
  default: (cb: (d: { data: unknown[] }) => void) => {
    cb({ data: [{ symbol: 'SOL-USD', exchange: 'coinbase', price: PRICE }] });
    return () => {};
  },
  getLocalPrices: () => [],
}));

let latest: number | undefined;
const Probe = () => {
  const { latestPrice } = useGridForm();
  React.useEffect(() => {
    latest = latestPrice;
  }, [latestPrice]);
  return null;
};

let root: Root | null = null;
const mount = async () => {
  const r = createRoot(document.createElement('div'));
  root = r;
  await act(async () => {
    r.render(<Probe />);
  });
  await act(async () => {
    await new Promise((res) => setTimeout(res, 0));
  });
};

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  latest = undefined;
  exampleOrdersStore.reset();
});

describe('§1 a grid form seeded with the dashed stored pair gets the live price', () => {
  it('resolves SOL-USD against pairMetadata keyed SOLUSD', async () => {
    storedPair = 'SOL-USD';
    await mount();
    expect(latest).toBe(PRICE);
    expect(exampleOrdersStore.getInputLatestPrice()).toBe(PRICE);
  });
});

describe('§1.1 the new-bot key keeps working', () => {
  it('resolves SOLUSD as before', async () => {
    storedPair = 'SOLUSD';
    await mount();
    expect(latest).toBe(PRICE);
  });
});
