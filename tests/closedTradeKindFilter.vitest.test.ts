/**
 * Runner note: Vitest, run from the parent:
 * `npx vitest run core/tests/closedTradeKindFilter.vitest.test.ts`
 *
 * The closed-trades Type column filters on the server (main-app spec 200
 * §1.7) only on a backend that applies the `kind` filter; elsewhere it stays
 * "not applied" and is never sent.
 */
import { describe, expect, it } from 'vitest';
import { toFilterSpec } from '@/components/ui/data-table/serverSide';
import {
  CLOSED_DEAL_SERVER_FIELDS,
  CLOSED_TRADE_SERVER_FIELDS,
} from '@/lib/botList/dealListServerFields';
import {
  resolveServerFilters,
  type ServerFilterSpec,
} from '@/lib/botList/serverFilters';

const specsOf = (fields: typeof CLOSED_DEAL_SERVER_FIELDS) => {
  const out: Record<string, ServerFilterSpec> = {};
  for (const [id, f] of Object.entries(fields)) {
    const spec = toFilterSpec(f.filter);
    if (spec) out[id] = spec;
  }
  return out;
};

const typeFilter = [
  { id: 'type', value: [{ operator: 'isAnyOf', value: ['DCA', 'Signal'] }] },
];

describe('closed trades Type filter', () => {
  it('is sent as the kind item on a backend that applies it', () => {
    const r = resolveServerFilters(
      typeFilter,
      specsOf(CLOSED_TRADE_SERVER_FIELDS),
      'new'
    );
    expect(r.items).toEqual([
      { field: 'kind', operator: 'isAnyOf', value: 'DCA,Signal' },
    ]);
    expect(r.unapplied).toEqual([]);
  });

  it('stays not applied, and is never sent, elsewhere', () => {
    const r = resolveServerFilters(
      typeFilter,
      specsOf(CLOSED_DEAL_SERVER_FIELDS),
      'new'
    );
    expect(r.items).toEqual([]);
    expect(r.unapplied).toEqual(['type']);
  });

  it('offers every kind, not only those on the page', () => {
    expect(CLOSED_TRADE_SERVER_FIELDS['type']?.filterOptions).toEqual([
      'DCA',
      'Combo',
      'Grid',
      'Signal',
      'Terminal',
    ]);
  });
});
