/**
 * Runner: Vitest (jsdom). From the cloud parent:
 * `NODE_ENV=development npx vitest run core/tests/botStoreRestore.vitest.test.ts`.
 *
 * Spec: specs/216.bot-record-stays-old-after-reconnect.md (parent repo).
 *
 * The saved (IndexedDB) bot cache can be read after the first list response
 * has landed. Each test holds the real `persist` read open, writes the list,
 * then releases an older snapshot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

import logger from '@/lib/loggerInstance';
import {
  useComboBotsStore,
  useDcaBotsStore,
  useGridBotsStore,
  useHedgeComboBotsStore,
  useHedgeDcaBotsStore,
} from '@/stores/live';
import { clearAllTombstones, recordBotTombstone } from '@/stores/live/staleWriteGuard';
import type { BotListScope } from '@/stores/live/botListMerge';

type FakeBot = { _id: string; status: string; updated: string; paperContext: boolean };
type Snapshot = StorageValue<unknown> | null;
/** The slice of the five stores these tests drive. */
type AnyBotStore = {
  getState: () => {
    bots: Record<string, FakeBot>;
    _hasHydrated: boolean;
    updateBots: (bots: FakeBot[], scope?: BotListScope) => void;
  };
  setState: (s: object) => void;
  persist: {
    setOptions: (o: { storage: PersistStorage<unknown> }) => void;
    rehydrate: () => Promise<void> | void;
  };
};

const bot = (id: string, status: string, hour: number, paperContext = true): FakeBot => ({
  _id: id,
  status,
  paperContext,
  updated: new Date(Date.UTC(2026, 8, 1, hour)).toISOString(),
});

const scope = (complete: boolean): BotListScope => ({
  paperContext: true,
  statuses: ['open', 'range', 'closed'],
  complete,
});

const saved = (...bots: FakeBot[]): Snapshot => ({
  state: { bots: Object.fromEntries(bots.map((b) => [b._id, b])) },
  version: 2,
});

const STORES = [
  ['grid', useGridBotsStore],
  ['DCA', useDcaBotsStore],
  ['combo', useComboBotsStore],
  ['hedge DCA', useHedgeDcaBotsStore],
  ['hedge combo', useHedgeComboBotsStore],
] as unknown as Array<[string, AnyBotStore]>;

beforeEach(() => clearAllTombstones());
afterEach(() => vi.restoreAllMocks());

describe.each(STORES)('%s store — saved copy read after the list landed', (_name, store) => {
  const restore = async (snapshot: Snapshot, duringRead: () => void) => {
    let release!: (v: Snapshot) => void;
    const pending = new Promise<Snapshot>((r) => {
      release = r;
    });
    store.persist.setOptions({
      storage: { getItem: () => pending, setItem: () => undefined, removeItem: () => undefined },
    });
    const done = store.persist.rehydrate();
    duringRead();
    release(snapshot);
    await done;
  };
  const bots = () => store.getState().bots;

  beforeEach(() => store.setState({ bots: {}, _hasHydrated: false }));

  it('§4.4: the fetched bot is kept over an older saved copy', async () => {
    await restore(saved(bot('a', 'open', 1)), () =>
      store.getState().updateBots([bot('a', 'range', 2)], scope(true))
    );
    expect(bots().a.status).toBe('range');
  });

  it('§4.4: a strictly newer saved copy wins', async () => {
    await restore(saved(bot('a', 'closed', 3)), () =>
      store.getState().updateBots([bot('a', 'range', 2)], scope(true))
    );
    expect(bots().a.status).toBe('closed');
  });

  it('§4.5: saved-only bots outside the list are restored', async () => {
    await restore(saved(bot('live', 'open', 1, false), bot('archived', 'archive', 1)), () =>
      store.getState().updateBots([bot('a', 'range', 2)], scope(true))
    );
    expect(Object.keys(bots()).sort()).toEqual(['a', 'archived', 'live']);
  });

  it('§4.5: a partial list drops no saved bot', async () => {
    await restore(saved(bot('b', 'open', 1)), () =>
      store.getState().updateBots([bot('a', 'range', 2)], scope(false))
    );
    expect(Object.keys(bots()).sort()).toEqual(['a', 'b']);
  });

  it('§4.5: a saved bot missing from a complete list is not revived, for that restore only', async () => {
    const list = () => store.getState().updateBots([bot('a', 'range', 2)], scope(true));
    await restore(saved(bot('gone', 'open', 1)), list);
    expect(Object.keys(bots())).toEqual(['a']);

    store.setState({ bots: {}, _hasHydrated: false });
    await restore(saved(bot('gone', 'open', 1)), () => undefined);
    expect(Object.keys(bots())).toEqual(['gone']);
  });

  it('§4.5: a just-deleted bot is not revived', async () => {
    recordBotTombstone('gone', Date.UTC(2026, 8, 1, 2));
    await restore(saved(bot('gone', 'open', 1), bot('b', 'open', 1)), () => undefined);
    expect(Object.keys(bots())).toEqual(['b']);
  });

  it('§4.6: an empty saved cache keeps the fetched bots', async () => {
    const error = vi.spyOn(logger, 'error');
    await restore(null, () =>
      store.getState().updateBots([bot('a', 'range', 2)], scope(true))
    );
    expect(bots().a.status).toBe('range');
    expect(store.getState()._hasHydrated).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });
});
