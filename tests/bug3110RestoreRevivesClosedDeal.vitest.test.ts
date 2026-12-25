/**
 * Runner note: `.vitest.test.ts` — drives the real zustand `persist`
 * middleware of the deal store, which needs jsdom. Run from the cloud parent:
 * `NODE_ENV=development npx vitest run core/tests/bug3110RestoreRevivesClosedDeal.vitest.test.ts`.
 *
 * A complete server deal list that lands BEFORE the saved (IndexedDB) deal
 * cache is restored has nothing to prune yet; the restore must then honour it
 * instead of re-adding a deal the server no longer lists.
 *
 * Spec: specs/202.restored-cache-revives-closed-deal.md
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

import {
  useDealStore,
  type DealType,
  type DealWithType,
} from '@/stores/live/dealStore';
import { clearAllTombstones } from '@/stores/live/staleWriteGuard';
import type { DCADeals } from '@/types';

const BOT = 'bot-zec';
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

const deal = (
  id: string,
  dealType: DealType,
  extra: Partial<DealWithType> = {}
) =>
  ({
    _id: id,
    botId: BOT,
    status: 'open',
    updateTime: NOW - HOUR,
    paperContext: false,
    dealType,
    ...extra,
  }) as unknown as DealWithType;

/** Run `duringRead` while the saved-cache read is pending, then restore. */
async function restoreAfter(
  saved: Record<string, Record<string, DealWithType>>,
  duringRead: () => void
) {
  let release!: (v: StorageValue<unknown>) => void;
  const pending = new Promise<StorageValue<unknown>>((r) => {
    release = r;
  });
  const storage: PersistStorage<unknown> = {
    getItem: () => pending,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  useDealStore.persist.setOptions({ storage: storage as never });
  useDealStore.setState({ deals: {}, _hasHydrated: false });
  const done = useDealStore.persist.rehydrate();
  duringRead();
  release({ state: { deals: saved }, version: 2 });
  await done;
}

const reconcile = (
  dealType: DealType,
  deals: DCADeals[],
  scope: Partial<
    Parameters<ReturnType<typeof useDealStore.getState>['reconcileDeals']>[0]
  > = {},
  bucket = BOT
) =>
  useDealStore.getState().reconcileDeals(
    {
      dealType,
      paperContext: false,
      statuses: ['open', 'start', 'error'],
      complete: true,
      snapshotAt: NOW,
      ...scope,
    },
    { [bucket]: deals }
  );

const ids = (bucket = BOT) =>
  Object.keys(useDealStore.getState().deals[bucket] ?? {}).sort();

beforeEach(() => {
  clearAllTombstones();
});

describe('restoring the saved deal cache after a complete server list', () => {
  it.each(['combo', 'dca', 'terminal'] as const)(
    '§4.1: a saved open %s deal the server no longer lists stays gone',
    async (type) => {
      const bucket = type === 'terminal' ? 'terminal' : BOT;
      await restoreAfter(
        { [bucket]: { stale: deal('stale', type), live: deal('live', type) } },
        () => reconcile(type, [deal('live', type)], {}, bucket)
      );
      expect(ids(bucket)).toEqual(['live']);
    }
  );

  it('§4.1: also when the server lists no deal at all for that bot', async () => {
    await restoreAfter({ [BOT]: { stale: deal('stale', 'combo') } }, () =>
      reconcile('combo', [deal('other', 'combo')], {}, 'bot-other')
    );
    expect(ids()).toEqual([]);
  });

  it('§4.1: every list that landed before the restore counts', async () => {
    await restoreAfter(
      {
        [BOT]: {
          staleCombo: deal('staleCombo', 'combo'),
          staleDca: deal('staleDca', 'dca'),
        },
      },
      () => {
        reconcile('combo', []);
        reconcile('dca', []);
      }
    );
    expect(ids()).toEqual([]);
  });

  it('§4.2: deals outside the list’s scope are restored', async () => {
    await restoreAfter(
      {
        [BOT]: {
          closed: deal('closed', 'combo', { status: 'closed' } as never),
          paper: deal('paper', 'combo', { paperContext: true }),
          dca: deal('dca', 'dca'),
        },
        'bot-2': { b2: deal('b2', 'combo') },
      },
      () => reconcile('combo', [], { botId: BOT })
    );
    expect(ids()).toEqual(['closed', 'dca', 'paper']);
    expect(ids('bot-2')).toEqual(['b2']);
  });

  it('§4.3: a partial or unstamped list drops nothing', async () => {
    await restoreAfter({ [BOT]: { saved: deal('saved', 'combo') } }, () => {
      reconcile('combo', [], { complete: false });
      reconcile('combo', [], { snapshotAt: undefined });
    });
    expect(ids()).toEqual(['saved']);
  });

  it('§4.3: a saved deal newer than the list is restored', async () => {
    await restoreAfter(
      { [BOT]: { fresh: deal('fresh', 'combo', { updateTime: NOW + 1 }) } },
      () => reconcile('combo', [])
    );
    expect(ids()).toEqual(['fresh']);
  });

  it('§4.4: a list seen before one restore does not affect a later one', async () => {
    await restoreAfter({}, () => reconcile('combo', []));
    await restoreAfter({ [BOT]: { saved: deal('saved', 'combo') } }, () => {});
    expect(ids()).toEqual(['saved']);
  });
});
