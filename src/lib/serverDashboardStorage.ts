/**
 * Spec 424 — the user's dashboards are kept on the server, so they follow the
 * user to every browser and device.
 *
 * `createServerDashboardStorage` wraps the store's existing local storage
 * (IndexedDB / localStorage), which stays as the offline copy:
 *
 *  - **Read.** The server's copy wins and is written to the local copy. A
 *    server copy cleared by the inactive-account cleanup starts the user on
 *    the default dashboards. No server copy yet: the local copy is used and
 *    uploaded once (the move from browser-only dashboards), unless it was
 *    last owned by another account signed in on this browser.
 *  - **Write.** Local at once; the server through a throttled writer, naming
 *    the version it was based on. When the server holds a newer version
 *    (another device saved since), this write is dropped and the store
 *    reloads the newer copy.
 *  - **No server.** Signed out, demo, or the server unreachable / too old to
 *    know the query: only the local copy is used, and nothing is sent until a
 *    later read reached the server (a write needs the version it is based on).
 *
 * The store reloads when a different account signs in.
 */
import {
  createJSONStorage,
  type PersistStorage,
  type StorageValue,
} from 'zustand/middleware';
import { GraphQLClient, type ReturnResult } from '@/lib/api';
import GraphQlQuery from '@/lib/api/GraphQLQueries';
import { isDemoMode } from '@/lib/demoMode';
import logger from '@/lib/loggerInstance';
import {
  createPersistWriter,
  type PersistedValue,
} from '@/lib/persistWriteScheduler';
import { useAuthStore } from '@/stores/authStore';

export type ServerDashboardKey =
  'multi-dashboard-store' | 'widget-settings-store';

export interface UserDashboardDoc {
  key: string;
  value: string | null;
  version: number;
  updated: string | null;
  clearedAt: string | null;
}

interface SaveResult {
  saved: boolean;
  dashboard: UserDashboardDoc;
}

const OWNER_KEY = 'gainium:dashboards-owner';
const SERVER_THROTTLE_MS = 2000;

const session = () => {
  const { tokens, user } = useAuthStore.getState();
  const token = tokens?.accessToken;
  if (!token || token === 'demo' || isDemoMode()) return null;
  return { token, userId: user?.id ?? null };
};

const client = (token: string) =>
  new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000',
    token
  );

/** Both stores hydrate together: one request answers both. */
let inflight: { token: string; p: Promise<UserDashboardDoc[]> } | null = null;
const fetchDashboards = (token: string): Promise<UserDashboardDoc[]> => {
  if (inflight?.token === token) return inflight.p;
  const { query, variables } = GraphQlQuery.getUserDashboards();
  const p = client(token)
    .request<{ getUserDashboards: ReturnResult<UserDashboardDoc[]> }>(
      query,
      variables
    )
    .then((r) => {
      const res = r.getUserDashboards;
      if (!res || res.status !== 'OK') {
        throw new Error(res?.reason || 'Could not load dashboards');
      }
      return res.data ?? [];
    })
    .finally(() => {
      // Shared only while in flight; a later read asks again.
      if (inflight?.p === p) inflight = null;
    });
  inflight = { token, p };
  return p;
};

const readOwner = (): string | null => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
/**
 * The owner of this browser's local copies before `userId` signed in, read
 * once per account so the first store's stamp cannot vouch for the second.
 */
const ownerBefore = new Map<string | null, string | null>();
const previousOwner = (userId: string | null) => {
  if (!ownerBefore.has(userId)) ownerBefore.set(userId, readOwner());
  return ownerBefore.get(userId) ?? null;
};
const writeOwner = (userId: string | null) => {
  if (!userId) return;
  try {
    localStorage.setItem(OWNER_KEY, userId);
  } catch {
    // ignore
  }
};

const parse = <S>(value: string): StorageValue<S> | null => {
  try {
    return JSON.parse(value) as StorageValue<S>;
  } catch {
    return null;
  }
};

/** A localStorage copy (no-op where localStorage is unavailable). */
export const localStorageCopy = <S>(): PersistStorage<S> =>
  createJSONStorage<S>(() => localStorage) ?? {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };

type Reloader = () => Promise<void> | void;
const reloaders = new Map<ServerDashboardKey, Reloader>();

/**
 * Register how a store reloads itself (`store.persist.rehydrate`). Called on a
 * save conflict and when a different account signs in.
 */
export const bindServerDashboardReload = (
  key: ServerDashboardKey,
  reload: Reloader
) => {
  reloaders.set(key, reload);
};

const reload = (key: ServerDashboardKey) => {
  const r = reloaders.get(key);
  if (!r) return;
  Promise.resolve(r()).catch((e) =>
    logger.warn(`[serverDashboards] reload of ${key} failed`, e)
  );
};

// A different account signed in on this tab: load that account's dashboards.
let lastUserId = useAuthStore.getState().user?.id ?? null;
useAuthStore.subscribe((s) => {
  const id = s.isAuthenticated ? (s.user?.id ?? null) : null;
  if (id === lastUserId) return;
  lastUserId = id;
  if (id) reloaders.forEach((_r, key) => reload(key));
});

export function createServerDashboardStorage<S>(
  key: ServerDashboardKey,
  local: PersistStorage<S>,
  /**
   * The persisted slice of a user with no dashboards yet. Returned instead of
   * null when the state in memory must not survive (cleared on the server,
   * or another account's local copy): persist merges a null read into the
   * current state, which would keep the previous account's dashboards.
   */
  empty: S,
  /**
   * Folds a browser copy that was never synced into the server copy, so the
   * first load after the move to server-side dashboards keeps what this
   * browser had alongside what another device uploaded first.
   */
  mergeUnsynced?: (server: S, local: S) => S
): PersistStorage<S> {
  const emptyValue = (): StorageValue<S> => ({ state: empty });

  /** The server version the store's state is based on; null = not known. */
  let baseVersion: number | null = null;
  /** The account `baseVersion` belongs to. */
  let baseUser: string | null = null;
  /** The accounts this store has already read from the server. */
  const synced = new Set<string | null>();

  const writer = createPersistWriter({
    name: `server:${key}`,
    throttleMs: SERVER_THROTTLE_MS,
    write: async (_name, value: PersistedValue) => {
      const s = session();
      if (!s || baseVersion === null || baseUser !== s.userId) return;
      const { query, variables } = GraphQlQuery.saveUserDashboard({
        key,
        value: JSON.stringify(value),
        baseVersion,
      });
      try {
        const r = await client(s.token).request<{
          saveUserDashboard: ReturnResult<SaveResult>;
        }>(query, variables);
        const res = r.saveUserDashboard;
        if (!res || res.status !== 'OK' || !res.data) {
          logger.warn(
            `[serverDashboards] ${key} not saved: ${res?.reason ?? 'no answer'}`
          );
          return;
        }
        baseVersion = res.data.dashboard.version;
        if (!res.data.saved) {
          logger.info(
            `[serverDashboards] ${key} changed on another device; loading it`
          );
          reload(key);
        }
      } catch (e) {
        logger.warn(`[serverDashboards] ${key} save failed`, e);
      }
    },
  });

  return {
    getItem: async (name) => {
      // Read the local copy first: it also opens the local writer's gate.
      let localValue: StorageValue<S> | null = null;
      try {
        localValue = (await local.getItem(name)) as StorageValue<S> | null;
      } catch (e) {
        logger.warn(`[serverDashboards] local read of ${key} failed`, e);
      }

      const s = session();
      if (!s) {
        baseVersion = null;
        writer.markHydrated(null);
        return localValue;
      }

      let docs: UserDashboardDoc[];
      try {
        docs = await fetchDashboards(s.token);
      } catch (e) {
        logger.warn(
          `[serverDashboards] server read failed; using this browser's copy`,
          e
        );
        baseVersion = null;
        writer.markHydrated(null);
        return localValue;
      }

      const doc = docs.find((d) => d.key === key);
      baseUser = s.userId;
      // Who the local copy belonged to, before it becomes this account's.
      const owner = previousOwner(s.userId);
      writeOwner(s.userId);

      if (doc) {
        baseVersion = doc.version;
        const serverValue = doc.value ? parse<S>(doc.value) : null;
        // Baseline = what the server holds, so only a real change is sent.
        writer.markHydrated(serverValue as PersistedValue | null);
        if (!serverValue) {
          // Cleared by the inactive-account cleanup: start from the defaults.
          await Promise.resolve(local.removeItem(name)).catch(() => {});
          return emptyValue();
        }
        const firstRead = !synced.has(s.userId);
        synced.add(s.userId);
        if (firstRead && !owner && localValue && mergeUnsynced) {
          // This browser has never synced: keep its dashboards too.
          const merged: StorageValue<S> = {
            ...serverValue,
            state: mergeUnsynced(serverValue.state, localValue.state),
          };
          await Promise.resolve(local.setItem(name, merged)).catch(() => {});
          void writer.setItem(merged as PersistedValue);
          return merged;
        }
        await Promise.resolve(local.setItem(name, serverValue)).catch(() => {});
        return serverValue;
      }

      // Nothing on the server yet: upload this browser's copy once, if it is
      // this account's (or predates the owner mark).
      synced.add(s.userId);
      baseVersion = 0;
      const mine = !owner || owner === s.userId;
      writer.markHydrated(null);
      if (localValue && mine) {
        void writer.setItem(localValue as PersistedValue);
        return localValue;
      }
      return mine ? localValue : emptyValue();
    },

    setItem: async (name, value) => {
      await local.setItem(name, value);
      void writer.setItem(value as PersistedValue);
    },

    removeItem: async (name) => {
      writer.cancel();
      await local.removeItem(name);
    },
  };
}
