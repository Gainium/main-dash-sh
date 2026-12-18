/**
 * An events feed (bot / deal Events, Signal Bot log) is a server-paged
 * DataTable: search, filters and pages are the table's own. This turns the
 * table's query into what the feed's server asks for, and says which filters
 * the server can apply.
 *
 * Filters live on three columns:
 * - `time`  — a date filter (on, before, after, on or after, on or before,
 *             between), as a received-from / to range in the account zone;
 * - `event` — the feed's type or outcome choices (multi-select by label);
 * - `pair`  — the bot's pairs (multi-select by label).
 */
import type { ServerTableQuery } from '@/components/ui/data-table/serverSide';
import { dateFilterBounds } from '@/components/ui/data-table/filter-logic';
import { singleFilters } from '@/lib/botList/serverFilters';

export interface EventFeedOption {
  value: string;
  label: string;
}

export interface EventFeedQuery {
  page: number;
  pageSize: number;
  search: string;
  /** Selected type / outcome values; empty = all. */
  types: string[];
  /** Selected exchange symbols; empty = all. */
  symbols: string[];
  /** Epoch ms bounds, inclusive. */
  from?: number;
  to?: number;
}

export interface EventFeedQueryOptions {
  typeOptions: readonly EventFeedOption[];
  pairOptions: readonly EventFeedOption[];
  timeZone?: string | null;
  /** The server takes several pairs at once (else only one). */
  multiPair?: boolean;
}

type FilterLike = { operator?: string; value?: unknown };

const asFilter = (single: unknown): FilterLike =>
  single && typeof single === 'object' && 'operator' in (single as object)
    ? (single as FilterLike)
    : { operator: Array.isArray(single) ? 'isAnyOf' : 'equals', value: single };

const labelsOf = (value: unknown): string[] =>
  (Array.isArray(value)
    ? value
    : value === undefined || value === ''
      ? []
      : [value]
  ).map(String);

/** The option values one choice filter keeps, or null when it can't apply. */
const choiceValues = (
  single: unknown,
  options: readonly EventFeedOption[]
): string[] | null => {
  const f = asFilter(single);
  const byLabel = new Map(options.map((o) => [o.label, o.value]));
  const picked = labelsOf(f.value)
    .map((l) => byLabel.get(l) ?? options.find((o) => o.value === l)?.value)
    .filter((v): v is string => !!v);
  switch (f.operator) {
    case 'isAnyOf':
    case 'equals':
    case 'is':
      return picked;
    case 'isNoneOf':
      return options.map((o) => o.value).filter((v) => !picked.includes(v));
    default:
      return null;
  }
};

/** The from / to range one date filter means, or null when it can't apply. */
const timeRange = (
  single: unknown,
  timeZone?: string | null
): { from?: number; to?: number } | null => {
  const f = asFilter(single);
  const bounds = (v: unknown) =>
    v === undefined || v === null || v === ''
      ? null
      : dateFilterBounds(v, timeZone);
  if (f.operator === 'between') {
    if (!Array.isArray(f.value)) return null;
    const a = bounds(f.value[0]);
    const b = bounds(f.value[1]);
    if (!a && !b) return null;
    return { ...(a ? { from: a.start } : {}), ...(b ? { to: b.end } : {}) };
  }
  const b = bounds(f.value);
  if (!b) return null;
  switch (f.operator) {
    case 'equals':
    case 'is':
      return { from: b.start, to: b.end };
    case 'after':
      return { from: b.end + 1 };
    case 'before':
      return { to: b.start - 1 };
    case 'onOrAfter':
      return { from: b.start };
    case 'onOrBefore':
      return { to: b.end };
    default:
      return null;
  }
};

/** Whether the server applies one filter of the feed's table. */
export function eventFeedFilterStatus(
  columnId: string,
  filter: unknown,
  opts: EventFeedQueryOptions
): 'applied' | 'unavailable' {
  switch (columnId) {
    case 'time':
      return timeRange(filter, opts.timeZone) ? 'applied' : 'unavailable';
    case 'event':
      return choiceValues(filter, opts.typeOptions) ? 'applied' : 'unavailable';
    case 'pair': {
      const symbols = choiceValues(filter, opts.pairOptions);
      if (!symbols) return 'unavailable';
      return symbols.length > 1 && !opts.multiPair ? 'unavailable' : 'applied';
    }
    default:
      return 'unavailable';
  }
}

const intersect = (a: string[] | null, b: string[]) =>
  a === null ? b : a.filter((v) => b.includes(v));

/** The feed's server query from the table's query. */
export function eventFeedQueryFromTable(
  q: ServerTableQuery,
  opts: EventFeedQueryOptions
): EventFeedQuery {
  let types: string[] | null = null;
  let symbols: string[] | null = null;
  let from: number | undefined;
  let to: number | undefined;
  for (const { id, value } of q.columnFilters) {
    for (const single of singleFilters(value)) {
      if (eventFeedFilterStatus(id, single, opts) !== 'applied') continue;
      if (id === 'event') {
        types = intersect(types, choiceValues(single, opts.typeOptions) ?? []);
      } else if (id === 'pair') {
        symbols = intersect(
          symbols,
          choiceValues(single, opts.pairOptions) ?? []
        );
      } else if (id === 'time') {
        const r = timeRange(single, opts.timeZone);
        if (r?.from !== undefined)
          from = from === undefined ? r.from : Math.max(from, r.from);
        if (r?.to !== undefined)
          to = to === undefined ? r.to : Math.min(to, r.to);
      }
    }
  }
  return {
    page: q.pageIndex,
    pageSize: q.pageSize,
    search: q.globalFilter.trim(),
    types: types ?? [],
    symbols: symbols ?? [],
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  };
}

/** Is anything narrowing the feed? */
export const isEventFeedFiltered = (q: EventFeedQuery): boolean =>
  !!q.search ||
  q.types.length > 0 ||
  q.symbols.length > 0 ||
  q.from !== undefined ||
  q.to !== undefined;

/**
 * The from / to range a table's date filters on one column add up to (epoch
 * ms, inclusive), for a source that is fetched by range.
 */
export function dateRangeOfColumn(
  columnFilters: ReadonlyArray<{ id: string; value: unknown }>,
  columnId: string,
  timeZone?: string | null
): { from?: number; to?: number } {
  let from: number | undefined;
  let to: number | undefined;
  for (const { id, value } of columnFilters) {
    if (id !== columnId) continue;
    for (const single of singleFilters(value)) {
      const r = timeRange(single, timeZone);
      if (r?.from !== undefined)
        from = from === undefined ? r.from : Math.max(from, r.from);
      if (r?.to !== undefined)
        to = to === undefined ? r.to : Math.min(to, r.to);
    }
  }
  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  };
}
