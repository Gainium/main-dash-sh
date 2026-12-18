import { keepPreviousData } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import {
  toFilterSpec,
  type ColumnServerFields,
  type DataTableServerSide,
} from '../components/ui/data-table/serverSide';
import { dealQueries } from '../lib/api/GraphQLQueries-deal-queries';
import {
  CLOSED_DEAL_SERVER_FIELDS,
  CLOSED_TRADE_SERVER_FIELDS,
  DEAL_SEARCH_FIELD,
} from '../lib/botList/dealListServerFields';
import {
  tableQueryToServerBotQuery,
  toBotDataGridInput,
} from '../lib/botList/serverBotQuery';
import {
  resolveServerFilters,
  singleFilterStatus,
  singleFilters,
  type ServerFilterSpec,
} from '../lib/botList/serverFilters';
import { DCATypeEnum, type ComboDeals, type DCADeals } from '../types';
import type { GridBot } from '../types/gridBot';
import { useAccountTimeZone } from './useAccountTimeZone';
import {
  useClosedTradeKindFilter,
  useDealFilterBackend,
} from './useDealListServerSupport';
import { useGraphQL } from './useGraphQL';
import { useServerTableQuery } from './useServerTableQuery';

export type ClosedTradeKind = 'dca' | 'terminal' | 'combo' | 'grid' | 'signal';

interface ClosedTradeListData {
  order: { kind: ClosedTradeKind; id: string }[];
  dca: DCADeals[];
  terminal: DCADeals[];
  combo: ComboDeals[];
  grid: GridBot[];
  /** Signal Bot deals (spec 347); absent on a backend without them. */
  signal?: DCADeals[] | null;
}

const CLOSED_TRADES_SORT_TOOLTIP =
  'Closed trades sort by open or close time only — use the search box to find a pair';

const EMPTY: ClosedTradeListData = {
  order: [],
  dca: [],
  terminal: [],
  combo: [],
  grid: [],
  signal: [],
};

export interface ClosedTrades extends ClosedTradeListData {
  /** Pass to OpenOrdersWidget `serverPaging`. */
  serverPaging: {
    serverSide: DataTableServerSide;
    fields: Record<string, ColumnServerFields>;
  };
  total: number;
  isLoading: boolean;
}

/**
 * The Trades page's closed trades — closed DCA, terminal and combo deals and
 * stopped grid bots — one server page at a time (main-app spec 200). Closed
 * lists run to tens of thousands of rows, so this table always pages on the
 * server; `order` is the page's display order across the four kinds.
 */
export function useClosedTrades(opts: {
  enabled: boolean;
  paperContext: boolean;
  /** The DataTable's tableId (its saved page size/sort seed the first query). */
  tableId: string;
}): ClosedTrades {
  const { enabled, paperContext, tableId } = opts;
  const timeZone = useAccountTimeZone();
  const { query, fetchQuery, onQueryChange } = useServerTableQuery(tableId);
  const backend = useDealFilterBackend(enabled);
  // The Type filter reaches the server only where it is applied there.
  const kindSupport = useClosedTradeKindFilter(enabled);
  const fields =
    kindSupport === 'yes' ? CLOSED_TRADE_SERVER_FIELDS : CLOSED_DEAL_SERVER_FIELDS;
  // A Type filter set before the probe answers holds the fetch.
  const kindPending =
    kindSupport === 'unknown' &&
    query.columnFilters.some(
      (cf) => cf.id === 'type' && singleFilters(cf.value).length > 0
    );
  const filterOpts = useMemo(
    () => ({ backend, timeZone }),
    [backend, timeZone]
  );
  const fetchSq = useMemo(
    () =>
      tableQueryToServerBotQuery(
        fetchQuery,
        fields,
        DEAL_SEARCH_FIELD,
        filterOpts
      ),
    [fetchQuery, fields, filterOpts]
  );
  const specs = useMemo(() => {
    const out: Record<string, ServerFilterSpec> = {};
    for (const [id, f] of Object.entries(fields)) {
      const spec = toFilterSpec(f.filter);
      if (spec) out[id] = spec;
    }
    return out;
  }, [fields]);
  const resolvedNow = useMemo(
    () => resolveServerFilters(query.columnFilters, specs, backend, timeZone),
    [query.columnFilters, specs, backend, timeZone]
  );
  const filterStatus = useCallback(
    (columnId: string, filter: unknown) =>
      columnId === 'type' && kindPending
        ? 'pending'
        : (resolvedNow.statusOf.get(filter) ??
          singleFilterStatus(specs[columnId], filter, backend, timeZone)),
    [resolvedNow, specs, backend, timeZone, kindPending]
  );

  const result = useGraphQL<ClosedTradeListData>(
    'closedTradeList',
    dealQueries.closedTradeList({ dataGridInput: toBotDataGridInput(fetchSq) }),
    {
      fallbackQuery: dealQueries.closedTradeList(
        { dataGridInput: toBotDataGridInput(fetchSq) },
        false
      ),
      paperContext,
      // A filter waiting on the backend probe holds the fetch.
      enabled: enabled && !fetchSq.filtersPending && !kindPending,
      // The previous page stays on screen while the next one loads.
      placeholderData: keepPreviousData,
    }
  );
  const ok = result.data?.status === 'OK';
  const raw = ok && result.data?.data ? result.data.data : EMPTY;
  // The deal type is not in the deal selection: mark the Signal Bot deals.
  const data = useMemo(
    () =>
      raw.signal?.length
        ? {
            ...raw,
            signal: raw.signal.map((d) => ({ ...d, type: DCATypeEnum.signal })),
          }
        : raw,
    [raw]
  );
  const total = ok ? Number((result.data as { total?: number }).total ?? 0) : 0;

  const serverSide = useMemo<DataTableServerSide>(
    () => ({
      rowCount: total,
      isFetching:
        result.isFetching ||
        JSON.stringify(query) !== JSON.stringify(fetchQuery) ||
        !!fetchSq.filtersPending ||
        kindPending,
      unsupportedSortReason: CLOSED_TRADES_SORT_TOOLTIP,
      onQueryChange,
      filterStatus,
      totals: null,
    }),
    [
      total,
      result.isFetching,
      query,
      fetchQuery,
      fetchSq.filtersPending,
      kindPending,
      onQueryChange,
      filterStatus,
    ]
  );
  const serverPaging = useMemo(
    () => ({ serverSide, fields }),
    [serverSide, fields]
  );

  return {
    ...data,
    serverPaging,
    total,
    isLoading: enabled && result.isLoading,
  };
}
