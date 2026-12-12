/**
 * Spec 424 — the dashboards' server-backed persist storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

const auth = vi.hoisted(() => ({
  state: {
    tokens: { accessToken: 'tok' } as { accessToken: string } | null,
    user: { id: 'u1' } as { id: string } | null,
    isAuthenticated: true,
  },
}));
const server = vi.hoisted(() => ({
  docs: [] as {
    key: string;
    value: string | null;
    version: number;
    updated: null;
    clearedAt: string | null;
  }[],
  fail: false,
  saves: [] as { key: string; value: string; baseVersion: number }[],
}));

vi.mock('@/stores/authStore', () => ({
  useAuthStore: {
    getState: () => auth.state,
    subscribe: () => () => {},
  },
}));
vi.mock('@/lib/demoMode', () => ({ isDemoMode: () => false }));
vi.mock('@/lib/loggerInstance', () => ({
  default: { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api', () => ({
  GraphQLClient: class {
    async request(
      query: string,
      variables: { input: { key: string; value: string; baseVersion: number } }
    ) {
      if (server.fail) throw new Error('network');
      if (query.includes('GetUserDashboards')) {
        return {
          getUserDashboards: { status: 'OK', reason: null, data: server.docs },
        };
      }
      const input = variables.input;
      server.saves.push(input);
      const doc = server.docs.find((d) => d.key === input.key);
      const current = doc?.version ?? 0;
      if (current !== input.baseVersion) {
        return {
          saveUserDashboard: {
            status: 'OK',
            reason: null,
            data: { saved: false, dashboard: doc },
          },
        };
      }
      const next = {
        key: input.key,
        value: input.value,
        version: current + 1,
        updated: null,
        clearedAt: null,
      };
      server.docs = [...server.docs.filter((d) => d.key !== input.key), next];
      return {
        saveUserDashboard: {
          status: 'OK',
          reason: null,
          data: { saved: true, dashboard: next },
        },
      };
    }
  },
}));

import {
  bindServerDashboardReload,
  createServerDashboardStorage,
} from '@/lib/serverDashboardStorage';

type S = { dashboards: string[] };
const KEY = 'multi-dashboard-store';

const memoryLocal = (initial: StorageValue<S> | null) => {
  let v = initial;
  const store: PersistStorage<S> & { peek: () => StorageValue<S> | null } = {
    getItem: () => v,
    setItem: (_n, value) => {
      v = value;
    },
    removeItem: () => {
      v = null;
    },
    peek: () => v,
  };
  return store;
};

const val = (dashboards: string[]): StorageValue<S> => ({
  state: { dashboards },
  version: 0,
});

describe('server dashboard storage (spec 424)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    server.docs = [];
    server.fail = false;
    server.saves = [];
    auth.state.tokens = { accessToken: 'tok' };
    auth.state.user = { id: 'u1' };
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the server copy wins and is written to the local copy', async () => {
    server.docs = [
      {
        key: KEY,
        value: JSON.stringify(val(['server'])),
        version: 3,
        updated: null,
        clearedAt: null,
      },
    ];
    const local = memoryLocal(val(['local']));
    const st = createServerDashboardStorage(KEY, local, { dashboards: [] });
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual(['server']);
    expect(local.peek()?.state.dashboards).toEqual(['server']);
    // an unchanged write is not sent; a change is, based on version 3
    await st.setItem(KEY, val(['changed']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(1);
    expect(server.saves[0].baseVersion).toBe(3);
  });

  it("a browser that never synced keeps its own dashboards next to the server's", async () => {
    auth.state.user = { id: 'u9' };
    server.docs = [
      {
        key: KEY,
        value: JSON.stringify(val(['from-device-a'])),
        version: 1,
        updated: null,
        clearedAt: null,
      },
    ];
    const local = memoryLocal(val(['from-device-b']));
    const st = createServerDashboardStorage(
      KEY,
      local,
      { dashboards: [] },
      (srv, loc) => ({
        dashboards: [
          ...srv.dashboards,
          ...loc.dashboards.filter((d) => !srv.dashboards.includes(d)),
        ],
      })
    );
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual(['from-device-a', 'from-device-b']);
    expect(local.peek()?.state.dashboards).toEqual([
      'from-device-a',
      'from-device-b',
    ]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(1);
    expect(server.saves[0].baseVersion).toBe(1);
    // a later reload in this page (e.g. after a conflict) does not merge the
    // local copy again: the server copy is taken as it is
    server.docs = [
      {
        key: KEY,
        value: JSON.stringify(val(['from-device-a'])),
        version: 5,
        updated: null,
        clearedAt: null,
      },
    ];
    expect((await st.getItem(KEY))?.state.dashboards).toEqual([
      'from-device-a',
    ]);
    server.docs = [
      {
        key: KEY,
        value: JSON.stringify(val(['from-device-a', 'from-device-b'])),
        version: 6,
        updated: null,
        clearedAt: null,
      },
    ];
    // once synced, the next load takes the server copy as is
    const again = createServerDashboardStorage(
      KEY,
      memoryLocal(val(['stale'])),
      { dashboards: [] },
      (srv) => srv
    );
    expect((await again.getItem(KEY))?.state.dashboards).toEqual([
      'from-device-a',
      'from-device-b',
    ]);
  });

  it('with nothing on the server, uploads this browser copy once (base 0)', async () => {
    const local = memoryLocal(val(['local']));
    const st = createServerDashboardStorage(KEY, local, { dashboards: [] });
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual(['local']);
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(1);
    expect(server.saves[0].baseVersion).toBe(0);
    expect(JSON.parse(server.saves[0].value).state.dashboards).toEqual([
      'local',
    ]);
    // the next change is based on the version that upload created
    await st.setItem(KEY, val(['next']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves[1].baseVersion).toBe(1);
  });

  it("never uploads another account's local copy", async () => {
    localStorage.setItem('gainium:dashboards-owner', 'someone-else');
    auth.state.user = { id: 'u3' };
    const local = memoryLocal(val(['theirs']));
    const st = createServerDashboardStorage(KEY, local, { dashboards: [] });
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual([]);
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(0);
    expect(localStorage.getItem('gainium:dashboards-owner')).toBe('u3');
  });

  it("the second store is not vouched for by the first store's owner stamp", async () => {
    localStorage.setItem('gainium:dashboards-owner', 'someone-else');
    auth.state.user = { id: 'u7' };
    const a = createServerDashboardStorage(KEY, memoryLocal(val(['a'])), {
      dashboards: [],
    });
    const b = createServerDashboardStorage(
      'widget-settings-store',
      memoryLocal(val(['b'])),
      { dashboards: [] }
    );
    expect((await a.getItem(KEY))?.state.dashboards).toEqual([]);
    expect(
      (await b.getItem('widget-settings-store'))?.state.dashboards
    ).toEqual([]);
  });

  it('a copy cleared by the inactive-account cleanup starts from the defaults', async () => {
    server.docs = [
      { key: KEY, value: null, version: 4, updated: null, clearedAt: 'x' },
    ];
    const local = memoryLocal(val(['old']));
    const st = createServerDashboardStorage(KEY, local, { dashboards: [] });
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual([]);
    expect(local.peek()).toBeNull();
    await st.setItem(KEY, val(['fresh']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves[0].baseVersion).toBe(4);
  });

  it('a save refused as stale reloads the store', async () => {
    server.docs = [
      {
        key: KEY,
        value: JSON.stringify(val(['a'])),
        version: 1,
        updated: null,
        clearedAt: null,
      },
    ];
    const reload = vi.fn();
    bindServerDashboardReload(KEY, reload);
    const st = createServerDashboardStorage(KEY, memoryLocal(null), {
      dashboards: [],
    });
    await st.getItem(KEY);
    // another device saved meanwhile
    server.docs[0] = { ...server.docs[0], version: 2 };
    await st.setItem(KEY, val(['mine']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(1);
    expect(server.docs[0].version).toBe(2);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('server unreachable: the local copy is used and nothing is sent', async () => {
    server.fail = true;
    const st = createServerDashboardStorage(KEY, memoryLocal(val(['local'])), {
      dashboards: [],
    });
    const got = await st.getItem(KEY);
    expect(got?.state.dashboards).toEqual(['local']);
    server.fail = false;
    await st.setItem(KEY, val(['offline edit']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(0);
  });

  it('signed out: local only', async () => {
    auth.state.tokens = null;
    const st = createServerDashboardStorage(KEY, memoryLocal(val(['local'])), {
      dashboards: [],
    });
    expect((await st.getItem(KEY))?.state.dashboards).toEqual(['local']);
    await st.setItem(KEY, val(['x']));
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.saves).toHaveLength(0);
  });
});
