import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  toFilterSpec,
  type ColumnServerFields,
  type DataTableServerSide,
  type ServerColumnTotal,
} from '../components/ui/data-table/serverSide';
import {
  resolveServerFilters,
  singleFilterStatus,
  type ServerFilterSpec,
} from '../lib/botList/serverFilters';
import { useUIStore } from '../stores/uiStore';
import { useAccountTimeZone } from './useAccountTimeZone';
import {
  useDealFilterBackend,
  useDealListTotals,
  type DealListTotals,
} from './useDealListServerSupport';
import {
  isDefaultQuery,
  previewPage,
  servesFromWindow,
  windowCanFilter,
  windowCanSort,
} from '../lib/botList/windowPage';
import { useServerTableQuery } from './useServerTableQuery';
import {
  CLOSED_DEAL_SERVER_FIELDS,
  CLOSED_DEAL_SORT_TOOLTIP,
  DEAL_SEARCH_FIELD,
  DEAL_WINDOW_FIELD_ALIASES,
  OPEN_DEAL_SERVER_FIELDS,
  dealBotNameOptions,
  dealPairOptions,
  withDealFilterOptions,
} from '../lib/botList/dealListServerFields';
import {
  tableQueryToServerBotQuery,
  toBotDataGridInput,
} from '../lib/botList/serverBotQuery';
import { DCADealStatusEnum, type DCADeals, type DataGridFilterInput } from '../types';
import { fetchAllDcaDeals, fetchDcaDealListPage, useDcaDeals } from './useDcaDeals';
import { useLargeAccount } from './useLargeAccount';
import { useDealsWithLivePnl } from './useLiveDealPnl';


/** Session/local flag: this deal list was capped on an earlier visit. */
const PARTIAL_CACHE_PREFIX = 'gainium:deal-table-partial:';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // storage unavailable: the mode is then decided on this load only
  }
}

/** Footer column id per filtered-set total. */
export interface DealTotalsColumns {
  cost?: string;
  realizedProfitUsd?: string;
  unrealizedProfitNet?: string;
}

/** The Deals tab / deals widget column ids. */
export const DEALS_TAB_TOTALS_COLUMNS: DealTotalsColumns = {
  cost: 'cost',
  realizedProfitUsd: 'realizedProfit',
  unrealizedProfitNet: 'unrealizedProfit',
};

/** Server totals → the footer's per-column entries. */
export function mapDealTotals(
  t: DealListTotals,
  cols: DealTotalsColumns
): Record<string, ServerColumnTotal> {
  const out: Record<string, ServerColumnTotal> = {};
  // `cost` is each deal's quote amount added up raw across quote currencies;
  // only the USD figure is a real total. Without it the footer falls back to
  // the page total, which converts per row.
  if (cols.cost && typeof t.costUsd === 'number')
    out[cols.cost] = {
      value: t.costUsd,
      coverage:
        typeof t.costUsdDeals === 'number'
          ? { covered: t.costUsdDeals, count: t.count }
          : null,
    };
  if (cols.realizedProfitUsd && typeof t.realizedProfitUsd === 'number')
    out[cols.realizedProfitUsd] = { value: t.realizedProfitUsd };
  if (cols.unrealizedProfitNet && typeof t.unrealizedProfitNet === 'number')
    out[cols.unrealizedProfitNet] = {
      value: t.unrealizedProfitNet,
      coverage:
        typeof t.unrealizedProfitNetDeals === 'number'
          ? { covered: t.unrealizedProfitNetDeals, count: t.count }
          : null,
    };
  return out;
}

export interface DealTablePaging {
  /** Deals to render (the server page in server mode). */
  deals: DCADeals[];
  /** Pass to OpenOrdersWidget `serverPaging` (undefined in client mode). */
  serverPaging:
    | {
        serverSide: DataTableServerSide;
        fields: Record<string, ColumnServerFields>;
        /** Every deal matching the table's current query (for exports). */
        fetchAllDeals: () => Promise<DCADeals[]>;
        /** The page on screen, and a reader for the other pages of the same
         *  query that keeps working after the table is gone. */
        pageReader: () => {
          pageIndex: number;
          pageSize: number;
          fetchPage: (pageIndex: number) => Promise<DCADeals[]>;
        };
      }
    | undefined;
  /** Server total for the current status/filters. */
  total: number;
  serverPaged: boolean;
  isLoading: boolean;
  error: Error | null;
}

/**
 * A deals table (open or closed) that pages on the server when the account is
 * in large-account mode, or as soon as the first client window comes back
 * partial (`total > loaded`) — then it stays server-paged for the session so
 * the list never silently shows a subset. Pages the first window covers are
 * answered from it, so going server-paged never costs a second request for
 * the page already on screen.
 *
 * In server mode live uPnL is computed only for the rows on the page, with
 * the shared fee-inclusive function (`useLiveDealPnl`); every other row
 * shows the server's stored value.
 */
export function useDealTablePaging(opts: {
  status: 'open' | 'closed';
  terminal: boolean;
  enabled?: boolean;
  /** Only this bot's deals (bot drawer). */
  botId?: string;
  /** Page on the server regardless of mode (the caller already decided). */
  force?: boolean;
  /** The DataTable's tableId (its saved page size/sort seed the first query). */
  tableId?: string;
  /** Column → server field maps for this table (default: the Deals tab's). */
  fields?: {
    open: Record<string, ColumnServerFields>;
    closed: Record<string, ColumnServerFields>;
  };
  /** Which footer column shows which filtered-set total (default: Deals tab ids). */
  totalsColumns?: DealTotalsColumns;
  /**
   * Pairs the Symbol filter offers besides those of the loaded deals — the
   * bots' configured pairs, so deals older than the first window are reachable.
   */
  pairs?: readonly string[];
  /** Bot names the Bot Name filter offers besides those of the loaded deals. */
  botNames?: readonly string[];
}): DealTablePaging {
  const { status, terminal } = opts;
  const enabled = opts.enabled !== false;
  const largeAccount = useLargeAccount();
  const isLiveTrading = useUIStore((st) => st.isLiveTrading);
  const timeZone = useAccountTimeZone();
  // The mode is decided BEFORE the first render: a table that was capped on
  // a previous visit (same list, same context) starts server-paged, so it
  // does not render client-side first and then flip (which made restored
  // filters flash and change meaning).
  const partialKey = `${PARTIAL_CACHE_PREFIX}${terminal ? 't' : 'd'}:${status}:${
    opts.botId ?? ''
  }:${isLiveTrading ? 'live' : 'paper'}`;
  const [latchedPartial, setLatchedPartial] = useState(() =>
    readFlag(partialKey)
  );
  const { query, fetchQuery, onQueryChange } = useServerTableQuery(
    opts.tableId
  );
  const fields =
    status === 'closed'
      ? (opts.fields?.closed ?? CLOSED_DEAL_SERVER_FIELDS)
      : (opts.fields?.open ?? OPEN_DEAL_SERVER_FIELDS);
  const baseFilter = useMemo(
    () => ({
      terminal,
      status:
        status === 'closed' ? DCADealStatusEnum.closed : DCADealStatusEnum.open,
      ...(opts.botId ? { botId: opts.botId } : {}),
    }),
    [terminal, status, opts.botId]
  );

  // The first window (one request, the server's default order). It answers
  // every page it covers, so switching to server paging — large-account mode
  // resolving, or the window coming back capped — costs no second request
  // for the first page(s).
  // (A caller that forces server paging — the bot drawer — skips it: its
  // table is always paged on the server.)
  const windowResult = useDcaDeals(baseFilter, {
    enabled: enabled && !opts.force,
  });

  // Safety net: the first client window came back capped → page on the server.
  // A window that came back WHOLE releases a latch from an earlier visit: the
  // list is no longer capped, so it can never be a silent subset, and server
  // paging would only cost it client-side sorting.
  const windowFetchedWhole =
    !opts.force &&
    windowResult.data?.status === 'OK' &&
    !windowResult.isPartial;
  useEffect(() => {
    if (windowResult.isPartial) {
      setLatchedPartial(true);
      writeFlag(partialKey, true);
    } else if (windowFetchedWhole) {
      setLatchedPartial(false);
      writeFlag(partialKey, false);
    }
  }, [windowResult.isPartial, windowFetchedWhole, partialKey]);

  // A disabled hook is never server-paged, even when forced: its caller shows
  // its own (client-side) rows, which a server config would leave unsorted.
  const serverPaged =
    enabled && (!!opts.force || largeAccount.active || latchedPartial);

  // Filters: resolved against the column capability table. Filters the
  // server cannot apply stay visible and are left out; filters on fields only
  // a newer backend knows wait for the (session-cached) backend probe.
  const backend = useDealFilterBackend(serverPaged);
  const filterOpts = useMemo(
    () => ({ backend, timeZone }),
    [backend, timeZone]
  );
  const sq = useMemo(
    () =>
      tableQueryToServerBotQuery(query, fields, DEAL_SEARCH_FIELD, filterOpts),
    [query, fields, filterOpts]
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
  // Chip status = exactly what the query resolution decided (including a
  // second filter on a field an older backend can hold only once).
  const resolvedNow = useMemo(
    () =>
      resolveServerFilters(query.columnFilters, specs, backend, timeZone),
    [query.columnFilters, specs, backend, timeZone]
  );
  const filterStatus = useCallback(
    (columnId: string, filter: unknown) =>
      resolvedNow.statusOf.get(filter) ??
      singleFilterStatus(specs[columnId], filter, backend, timeZone),
    [resolvedNow, specs, backend, timeZone]
  );
  const windowComplete =
    !opts.force && !windowResult.isLoading && !windowResult.isPartial;
  // While the first window is still loading, a default-order page will be
  // answered by it — wait instead of racing it with a second request.
  const windowPending =
    !opts.force && windowResult.isLoading && isDefaultQuery(sq, null);
  const windowSortable = useMemo(
    () => windowCanSort(windowResult.deals, sq),
    [windowResult.deals, sq]
  );
  const windowFilterable = useMemo(
    () => windowCanFilter(windowResult.deals, sq, DEAL_WINDOW_FIELD_ALIASES),
    [windowResult.deals, sq]
  );
  const fromWindow =
    !serverPaged ||
    windowPending ||
    (!opts.force &&
      servesFromWindow(
        sq,
        windowResult.loadedCount,
        // A sort or filter on a server-only field (not in the list
        // fragment) cannot be answered from the window, however complete.
        windowComplete && windowSortable && windowFilterable,
        null
      ));

  const dataGrid = useMemo<DataGridFilterInput | undefined>(() => {
    if (fromWindow) return undefined;
    const { page: _p, pageSize: _s, ...rest } = toBotDataGridInput(fetchSq);
    return rest;
  }, [fromWindow, fetchSq]);

  const paged = useDcaDeals(
    { ...baseFilter, ...(dataGrid ? { dataGrid } : {}) },
    {
      // A filter waiting on the backend probe holds the filtered fetch (the
      // window's rows stay on screen meanwhile, marked "applying…").
      enabled: enabled && serverPaged && !fromWindow && !fetchSq.filtersPending,
      page: fetchSq.pageIndex,
      pageSize: fetchSq.pageSize,
    }
  );
  const fetchPending = JSON.stringify(sq) !== JSON.stringify(fetchSq);

  // The page from the window: exact when the window can answer the query,
  // otherwise a preview shown while the server's page loads (rows never
  // blank on a sort/search click).
  const windowPage = useMemo(
    () =>
      serverPaged
        ? previewPage(windowResult.deals, sq, {
            searchField: DEAL_SEARCH_FIELD,
            fieldAliases: DEAL_WINDOW_FIELD_ALIASES,
          })
        : null,
    [serverPaged, windowResult.deals, sq]
  );
  const pagedKey = JSON.stringify([dataGrid, fetchSq.pageIndex, fetchSq.pageSize]);
  const shownKey = useRef<string | null>(null);
  const pagedReady =
    !fromWindow &&
    !fetchPending &&
    !paged.isLoading &&
    !(paged.isFetching && shownKey.current !== pagedKey);
  useEffect(() => {
    if (pagedReady) shownKey.current = pagedKey;
  }, [pagedReady, pagedKey]);

  const rawDeals: DCADeals[] = useMemo(
    () =>
      !serverPaged
        ? windowResult.deals
        : pagedReady
          ? paged.deals
          : (windowPage?.rows ?? []),
    [serverPaged, windowResult.deals, pagedReady, paged.deals, windowPage]
  );

  // Open deals only: their count is small even when the window is not, and
  // every row the table can show then gets a live value or a pending mark.
  const deals = useDealsWithLivePnl(rawDeals, {
    enabled: status === 'open',
  });

  const total = !serverPaged
    ? windowResult.total
    : fromWindow
      ? windowComplete
        ? (windowPage?.matched ?? windowResult.total)
        : windowResult.total
      : paged.total || windowResult.total;

  // Totals over the whole FILTERED set (newer backends). Without them the
  // footer labels its sums as covering this page only.
  const serverTotals = useDealListTotals({
    enabled: serverPaged && backend === 'new' && !fetchSq.filtersPending,
    status,
    terminal,
    botId: opts.botId,
    items: fetchSq.filters ?? [],
  });
  // The Symbol filter's choices. In server mode the table holds one page, so
  // options built from its rows would offer that page's pairs only: the
  // loaded window, the page and the caller's pairs are offered instead. Keyed
  // by content so the columns change only when the set does.
  const pairOptionsKey = useMemo(
    () =>
      serverPaged
        ? dealPairOptions([windowResult.deals, rawDeals], opts.pairs).join('\n')
        : '',
    [serverPaged, windowResult.deals, rawDeals, opts.pairs]
  );
  // The Bot Name filter's choices, for the same reason.
  const botNameOptionsKey = useMemo(
    () =>
      serverPaged
        ? dealBotNameOptions([windowResult.deals, rawDeals], opts.botNames).join(
            '\n'
          )
        : '',
    [serverPaged, windowResult.deals, rawDeals, opts.botNames]
  );
  const pagingFields = useMemo(
    () =>
      pairOptionsKey || botNameOptionsKey
        ? withDealFilterOptions(fields, {
            ...(pairOptionsKey ? { pairs: pairOptionsKey.split('\n') } : {}),
            ...(botNameOptionsKey
              ? { botNames: botNameOptionsKey.split('\n') }
              : {}),
          })
        : fields,
    [fields, pairOptionsKey, botNameOptionsKey]
  );

  const totalsColumns = opts.totalsColumns ?? DEALS_TAB_TOTALS_COLUMNS;
  const totals = useMemo(
    () => (serverTotals ? mapDealTotals(serverTotals, totalsColumns) : null),
    [serverTotals, totalsColumns]
  );

  // Exports cover every match of the table's current status, filters, search
  // and sort — not the page on screen, which is all the table holds here.
  // The query is read through a ref so `serverPaging` keeps its identity
  // across query changes (the table's own paging must not re-render for it).
  const sqRef = useRef(sq);
  sqRef.current = sq;
  const fetchAllDeals = useCallback(() => {
    const { page: _p, pageSize: _s, ...grid } = toBotDataGridInput(sqRef.current);
    return fetchAllDcaDeals({ ...baseFilter, dataGrid: grid });
  }, [baseFilter]);

  const pageReader = useCallback(() => {
    const { page, pageSize, ...grid } = toBotDataGridInput(sqRef.current);
    const size = pageSize ?? 10;
    return {
      pageIndex: page ?? 0,
      pageSize: size,
      fetchPage: (pageIndex: number) =>
        fetchDcaDealListPage({ ...baseFilter, dataGrid: grid }, pageIndex, size),
    };
  }, [baseFilter]);

  const serverPaging = useMemo(
    () =>
      serverPaged
        ? {
            serverSide: {
              rowCount: total,
              isFetching:
                (!fromWindow && (fetchPending || paged.isFetching)) ||
                !!fetchSq.filtersPending,
              unsupportedSortReason:
                status === 'closed' ? CLOSED_DEAL_SORT_TOOLTIP : undefined,
              onQueryChange,
              filterStatus,
              totals,
            },
            fields: pagingFields,
            fetchAllDeals,
            pageReader,
          }
        : undefined,
    [
      serverPaged,
      total,
      fromWindow,
      fetchPending,
      paged.isFetching,
      fetchSq.filtersPending,
      status,
      onQueryChange,
      filterStatus,
      totals,
      pagingFields,
      fetchAllDeals,
      pageReader,
    ]
  );

  return {
    deals,
    serverPaging,
    total,
    serverPaged,
    isLoading: fromWindow
      ? windowResult.isLoading
      : paged.isLoading && rawDeals.length === 0,
    error: windowResult.error ?? paged.error,
  };
}
