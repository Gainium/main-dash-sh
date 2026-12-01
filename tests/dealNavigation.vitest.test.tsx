/**
 * Run from the parent:
 * `NODE_ENV=development npx vitest run core/tests/dealNavigation.vitest.test.tsx`.
 *
 * Stepping between deals in the deal details view (useDealNavigation).
 */
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDealNavList,
  dealPosition,
  hasMorePages,
  loadAdjacentPage,
  pageOfPosition,
  type DealNavList,
} from '../src/features/deals/detail/dealNavigation';
import { useDealNavigation } from '../src/features/deals/detail/useDealNavigation';
import {
  useKeyboardShortcutManager,
  useKeyboardShortcutManagerStore,
} from '../src/hooks/useKeyboardShortcutManager';
import { useDealStore } from '../src/stores/live/dealStore';

type D = { id: string; botId: string; active: boolean };
const d = (id: string): D => ({ id, botId: 'b', active: true });
const ids = (l: DealNavList<D>) => l.deals.map((x) => x.id).join('');
const hold = (...held: string[]) =>
  useDealStore.setState({
    deals: { b: Object.fromEntries(held.map((id) => [id, { _id: id }])) },
  } as never);

const journal = vi.fn();
const onGoTo = vi.fn();
const onListChange = vi.fn();
const mount = (
  list: DealNavList<D> | null,
  currentId = 'b',
  blocked = false
) =>
  renderHook(
    (p: { currentId: string; blocked: boolean }) => {
      useKeyboardShortcutManager();
      return useDealNavigation<D>({ list, onListChange, onGoTo, ...p });
    },
    { initialProps: { currentId, blocked } }
  );
const key = (k: string, target: Element = document.body) =>
  act(() => void fireEvent.keyDown(target, { key: k }));

beforeEach(() => {
  vi.clearAllMocks();
  hold();
  useKeyboardShortcutManagerStore.setState({ shortcuts: new Map() });
  useKeyboardShortcutManagerStore.getState().registerShortcut({
    id: 'journal',
    key: 'j',
    modifiers: {},
    callback: journal,
    priority: 100,
    enabled: true,
  });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('list', () => {
  it('is frozen: re-sorting the source rows does not move it', () => {
    const rows = [d('a'), d('b'), d('c')];
    const list = createDealNavList({ deals: rows });
    rows.reverse();
    expect(ids(list)).toBe('abc');
  });

  const paged = (pages: Record<number, string>, pageIndex: number, open: string) =>
    createDealNavList<D>({
      deals: [...open].map(d),
      total: 6,
      paging: {
        pageIndex,
        pageSize: 2,
        fetchPage: async (p) => [...(pages[p] ?? '')].map(d),
      },
    });

  it('counts positions across server pages', () => {
    const list = paged({}, 1, 'cd');
    expect(dealPosition(list, 'd')).toBe(4);
    expect(pageOfPosition(4, 2)).toBe(1);
    expect(hasMorePages(list, 1) && hasMorePages(list, -1)).toBe(true);
  });

  it('does not miss the row a closed deal shifted onto the edge page', async () => {
    // Opened on [a b]; b closed, so the server now has [a c] [d e] [f].
    const list = await loadAdjacentPage(
      paged({ 0: 'ac', 1: 'de', 2: 'f' }, 0, 'ab'),
      1
    );
    expect(ids(list)).toBe('abcde');
  });

  it('prepends the previous page and keeps positions', async () => {
    const list = await loadAdjacentPage(paged({ 0: 'ab' }, 1, 'cd'), -1);
    expect(ids(list)).toBe('abcd');
    expect(dealPosition(list, 'c')).toBe(3);
    expect(hasMorePages(list, -1)).toBe(false);
  });
});

describe('stepping', () => {
  const list = () => createDealNavList({ deals: [d('a'), d('b'), d('c')] });

  it('J goes to the next deal and K to the previous, not to the Journal', () => {
    mount(list());
    key('j');
    expect(onGoTo).toHaveBeenLastCalledWith(d('c'));
    key('k');
    expect(onGoTo).toHaveBeenLastCalledWith(d('a'));
    expect(journal).not.toHaveBeenCalled();
  });

  it('a form open: nothing moves, and J still does not leave the page', () => {
    const { result } = mount(list(), 'b', true);
    key('j');
    act(() => result.current?.next());
    act(() => result.current?.goTo(d('c')));
    expect(onGoTo).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
  });

  it('keys are ignored while typing and while a dialog is above', () => {
    mount(list());
    const input = document.body.appendChild(document.createElement('input'));
    key('j', input);
    for (const _ of [0, 1]) {
      document.body
        .appendChild(document.createElement('div'))
        .setAttribute('role', 'dialog');
    }
    key('j');
    expect(onGoTo).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
  });

  it('J is the Journal again once the details are closed', () => {
    const { rerender } = mount(list());
    rerender({ currentId: '', blocked: false });
    key('j');
    expect(journal).toHaveBeenCalledTimes(1);
  });

  it('stops at the ends', () => {
    const { result } = mount(list(), 'c');
    expect(result.current?.hasNext).toBe(false);
    key('j');
    expect(onGoTo).not.toHaveBeenCalled();
  });

  it('passes over a deal that closed since the list was frozen', () => {
    hold('a', 'b', 'c');
    const { result } = mount(list(), 'a');
    hold('a', 'c');
    act(() => result.current?.next());
    expect(onGoTo).toHaveBeenLastCalledWith(d('c'));
  });

  it('passes over a deal the store now holds as closed', () => {
    const { result } = mount(list(), 'a');
    useDealStore.setState({
      deals: { b: { b: { _id: 'b', status: 'closed' } } },
    } as never);
    act(() => result.current?.next());
    expect(onGoTo).toHaveBeenLastCalledWith(d('c'));
  });

  it('a deal the store never held is not taken for closed', () => {
    const { result } = mount(list(), 'a');
    act(() => result.current?.next());
    expect(onGoTo).toHaveBeenLastCalledWith(d('b'));
  });

  it('no navigation for a single deal or one opened without a list', () => {
    expect(mount(null).result.current).toBeNull();
    expect(
      mount(createDealNavList({ deals: [d('b')] })).result.current
    ).toBeNull();
  });

  it('a single deal: J does not leave the page either', () => {
    mount(null);
    key('j');
    expect(journal).not.toHaveBeenCalled();
  });

  it('a form opened while a page loads keeps its deal', async () => {
    let release: (rows: D[]) => void = () => {};
    const gate = new Promise<D[]>((r) => (release = r));
    const l = createDealNavList<D>({
      deals: [d('a')],
      total: 2,
      paging: { pageIndex: 0, pageSize: 1, fetchPage: () => gate },
    });
    const { result, rerender } = mount(l, 'a');
    act(() => result.current?.next());
    rerender({ currentId: 'a', blocked: true });
    await act(async () => release([d('b')]));
    expect(onGoTo).not.toHaveBeenCalled();
  });
});
