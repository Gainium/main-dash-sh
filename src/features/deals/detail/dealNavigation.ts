// Stepping between deals in the deal details view. The list is FROZEN when the
// details open: live P&L keeps re-sorting the table behind it, and a "next"
// that follows a moving order would skip or repeat a deal right before the
// user acts on it.

export interface DealNavItem {
  id: string;
  botId?: string | undefined;
  active?: boolean | undefined;
}

/** A server-paged list: how to get the pages around the one that was open. */
export interface DealNavPaging<T> {
  pageIndex: number;
  pageSize: number;
  fetchPage: (pageIndex: number) => Promise<T[]>;
}

/** The list a deal was opened from, in the order it was shown. */
export interface DealNavList<T extends DealNavItem> {
  deals: T[];
  /** Deals matching the list's filters, when the list holds only part. */
  total: number;
  /** Position of `deals[0]` in the whole list (server pages). */
  startIndex: number;
  tableId?: string;
  /** Which Open/Closed list it was, so Back returns to the same one. */
  tab?: 'active' | 'closed';
  paging?: DealNavPaging<T> & { firstPage: number; lastPage: number };
}

export function createDealNavList<T extends DealNavItem>(input: {
  deals: T[];
  total?: number;
  tableId?: string;
  tab?: 'active' | 'closed';
  paging?: DealNavPaging<T>;
}): DealNavList<T> {
  const { deals, tableId, tab, paging } = input;
  return {
    deals: [...deals],
    total: paging ? Math.max(input.total ?? 0, deals.length) : deals.length,
    startIndex: paging ? paging.pageIndex * paging.pageSize : 0,
    ...(tableId ? { tableId } : {}),
    ...(tab ? { tab } : {}),
    ...(paging
      ? {
          paging: {
            ...paging,
            firstPage: paging.pageIndex,
            lastPage: paging.pageIndex,
          },
        }
      : {}),
  };
}

/** The nearest deal in a direction, passing over the ones `isGone` reports. */
export function adjacentDeal<T extends DealNavItem>(
  list: DealNavList<T>,
  currentId: string,
  step: 1 | -1,
  isGone: (deal: T) => boolean = () => false
): T | null {
  const at = list.deals.findIndex((d) => d.id === currentId);
  if (at < 0) return null;
  for (let i = at + step; i >= 0 && i < list.deals.length; i += step) {
    const deal = list.deals[i];
    if (deal && !isGone(deal)) return deal;
  }
  return null;
}

/** Whether the server holds another page in that direction. */
export function hasMorePages<T extends DealNavItem>(
  list: DealNavList<T>,
  step: 1 | -1
): boolean {
  if (!list.paging) return false;
  return step < 0
    ? list.paging.firstPage > 0
    : (list.paging.lastPage + 1) * list.paging.pageSize < list.total;
}

/**
 * The list extended by the next (or previous) server page. The edge page is
 * read again with it: a deal that closed meanwhile shifts the rows after it up
 * one, so the new page alone would miss the row that moved onto the edge page.
 */
export async function loadAdjacentPage<T extends DealNavItem>(
  list: DealNavList<T>,
  step: 1 | -1
): Promise<DealNavList<T>> {
  const { paging } = list;
  if (!paging || !hasMorePages(list, step)) return list;
  const edge = step > 0 ? paging.lastPage : paging.firstPage;
  const page = edge + step;
  const known = new Set(list.deals.map((d) => d.id));
  const unseen = (rows: T[]) =>
    rows.filter((d) => !known.has(d.id) && !!known.add(d.id));
  if (step > 0) {
    const [edgeRows, rows] = await Promise.all([
      paging.fetchPage(edge),
      paging.fetchPage(page),
    ]);
    return {
      ...list,
      deals: [...list.deals, ...unseen(edgeRows), ...unseen(rows)],
      paging: { ...paging, lastPage: page },
    };
  }
  const added = unseen(await paging.fetchPage(page));
  return {
    ...list,
    deals: [...added, ...list.deals],
    startIndex: Math.max(0, list.startIndex - added.length),
    paging: { ...paging, firstPage: page },
  };
}

/** 1-based position of a deal in the whole list; 0 when it is not in it. */
export function dealPosition<T extends DealNavItem>(
  list: DealNavList<T>,
  id: string
): number {
  const at = list.deals.findIndex((d) => d.id === id);
  return at < 0 ? 0 : list.startIndex + at + 1;
}

/** The table page that shows the deal at a 1-based position. */
export function pageOfPosition(position: number, pageSize: number): number {
  return position > 0 && pageSize > 0
    ? Math.floor((position - 1) / pageSize)
    : 0;
}
