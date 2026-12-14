/**
 * Runner note: `.vitest.test.ts`. Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/asterPickerAccess.vitest.test.ts`.
 *
 * Aster picks in the add-exchange picker: shown only with access to the `aster`
 * beta, on the cloud; the connection being edited keeps its own pick.
 */
import { describe, expect, it } from 'vitest';

import {
  ASTER_PROVIDER_IDS,
  asterOffered,
  isAsterProvider,
  withoutAsterUnlessAllowed,
} from '../src/components/exchanges/asterAccess';
import { exchangeProviders } from '../src/components/exchanges/exchangeConfig';
import type { BetaProgram } from '../src/hooks/useBetaProgram';
import { ExchangeEnum } from '../src/types/exchange.types';

const program = (
  over: Partial<BetaProgram['features'][number]> | null,
): BetaProgram => ({
  features: over
    ? [
        {
          key: 'aster',
          label: 'Aster',
          status: 'beta',
          startDate: null,
          selfServe: false,
          paperOnly: false,
          description: '',
          docsUrl: null,
          tryUrl: null,
          tryLabel: null,
          access: false,
          liveAllowed: false,
          via: null,
          ...over,
        },
      ]
    : [],
});

const ids = (list: { id: ExchangeEnum }[]) => list.map((c) => c.id);

describe('Aster picks behind the private beta', () => {
  it('covers every Aster pick in the provider list', () => {
    const inConfig = exchangeProviders
      .filter((c) => c.name === 'aster')
      .map((c) => c.id);
    expect([...inConfig].sort()).toEqual([...ASTER_PROVIDER_IDS].sort());
    expect(isAsterProvider(ExchangeEnum.asterAll)).toBe(true);
    expect(isAsterProvider(ExchangeEnum.paperAsterAll)).toBe(true);
    expect(isAsterProvider(ExchangeEnum.hyperliquid)).toBe(false);
  });

  it('access: only a tester or a released beta, and only on the cloud', () => {
    // Not in it (the server does not list a private beta to outsiders).
    expect(asterOffered(true, program(null))).toBe(false);
    expect(asterOffered(true, null)).toBe(false);
    expect(asterOffered(true, program({ access: true, via: 'tag' }))).toBe(
      true,
    );
    expect(
      asterOffered(
        true,
        program({ status: 'released', access: true, via: 'released' }),
      ),
    ).toBe(true);
    // Self-hosted does not offer Aster yet.
    expect(asterOffered(false, program({ access: true, via: 'tag' }))).toBe(
      false,
    );
  });

  it('hides every Aster pick, live and paper, without access', () => {
    const shown = ids(withoutAsterUnlessAllowed(exchangeProviders, false));
    for (const id of ASTER_PROVIDER_IDS) expect(shown).not.toContain(id);
    expect(shown).toContain(ExchangeEnum.bybitAll);
    expect(shown.length).toBe(
      exchangeProviders.length - ASTER_PROVIDER_IDS.length,
    );
  });

  it('shows them all with access', () => {
    const shown = ids(withoutAsterUnlessAllowed(exchangeProviders, true));
    for (const id of ASTER_PROVIDER_IDS) expect(shown).toContain(id);
  });

  it('keeps the pick of the Aster connection being edited', () => {
    const shown = ids(
      withoutAsterUnlessAllowed(
        exchangeProviders,
        false,
        ExchangeEnum.asterUsdm,
      ),
    );
    expect(shown).toContain(ExchangeEnum.asterUsdm);
    expect(shown).not.toContain(ExchangeEnum.aster);
    expect(shown).not.toContain(ExchangeEnum.asterAll);
  });
});
