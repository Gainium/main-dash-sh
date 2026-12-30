/**
 * Runner: Vitest (jsdom). From the cloud parent:
 * `NODE_ENV=development npx vitest run core/tests/botListResync.vitest.test.tsx`.
 *
 * Spec: specs/216.bot-record-stays-old-after-reconnect.md (parent repo).
 *
 * A bot list fetches a snapshot on mount and is then patched only by socket
 * events. A change sent while the socket was down is never delivered, so the
 * reconnect (or the return of a long-hidden tab) must refetch the list.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import {
  useComboBotsStore,
  useDcaBotsStore,
  useGridBotsStore,
  useHedgeComboBotsStore,
  useHedgeDcaBotsStore,
} from '@/stores/live';
import { useComboBots } from '@/hooks/useComboBots';
import { useDcaBots } from '@/hooks/useDcaBots';
import { useGridBots } from '@/hooks/useGridBots';
import { useHedgeComboBots } from '@/hooks/useHedgeComboBots';
import { useHedgeDcaBots } from '@/hooks/useHedgeDcaBots';
import {
  HIDDEN_RESYNC_AFTER_MS,
  requestDealResync,
  startDealResyncTriggers,
  stopDealResyncTriggers,
} from '@/stores/live/dealResync';
import { botWebSocketManager } from '@/services/websocket/BotWebSocketManager';

const BOT_ID = '6a0000000000000000000001';

let serverBot = { status: 'open', updated: '2026-09-01T00:00:00.000Z' };
let requests: string[] = [];

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  class FakeGraphQLClient {
    async request(query: string) {
      const op = /{\s*(\w+)/.exec(query)?.[1] ?? '';
      requests.push(op);
      return {
        [op]: {
          status: 'OK',
          reason: null,
          total: 1,
          data: [
            {
              _id: BOT_ID,
              created: '2026-09-01T00:00:00.000Z',
              settings: { name: 'Bot', type: 'regular' },
              bots: [],
              ...serverBot,
            },
          ],
        },
      };
    }
  }
  return { ...actual, GraphQLClient: FakeGraphQLClient };
});

const LISTS = [
  { name: 'grid', op: 'botList', hook: useGridBots, store: useGridBotsStore },
  { name: 'DCA', op: 'dcaBotList', hook: useDcaBots, store: useDcaBotsStore },
  { name: 'combo', op: 'comboBotList', hook: useComboBots, store: useComboBotsStore },
  { name: 'hedge DCA', op: 'hedgeDCABotList', hook: useHedgeDcaBots, store: useHedgeDcaBotsStore },
  { name: 'hedge combo', op: 'hedgeComboBotList', hook: useHedgeComboBots, store: useHedgeComboBotsStore },
];

let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(hook: () => unknown) {
  function Probe() {
    hook();
    return null;
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  const r = createRoot(host);
  root = r;
  act(() => {
    r.render(
      createElement(
        MemoryRouter,
        null,
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(Probe) as ReactNode
        ) as ReactNode
      )
    );
  });
}

async function settle(rounds = 30) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
  document.dispatchEvent(new Event('visibilitychange'));
};

const emitConnect = () =>
  (
    botWebSocketManager as unknown as {
      emitToSubscribers: (e: { type: string; data: object; timestamp: number }) => void;
    }
  ).emitToSubscribers({ type: 'connect', data: {}, timestamp: Date.now() });

function hideFor(ms: number) {
  const base = Date.now();
  let now = base;
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now);
  setHidden(true);
  now = base + ms;
  setHidden(false);
  spy.mockRestore();
}

const count = (op: string) => requests.filter((r) => r === op).length;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  serverBot = { status: 'open', updated: '2026-09-01T00:00:00.000Z' };
  requests = [];
  queryClient.clear();
  useAuthStore.setState({
    tokens: { accessToken: 'test-token' },
    user: { id: 'u1', email: 'user@example.com' },
  } as never);
  useUIStore.setState({ isLiveTrading: true, tradingMode: 'live' } as never);
  for (const { store } of LISTS) {
    store.setState({ bots: {}, _hasHydrated: true } as never);
  }
  vi.spyOn(botWebSocketManager, 'getIsConnected').mockReturnValue(true);
  setHidden(false);
  startDealResyncTriggers();
});

afterEach(() => {
  stopDealResyncTriggers();
  vi.restoreAllMocks();
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe.each(LISTS)('$name bot list — a change missed by the socket', ({ op, hook, store }) => {
  const status = () =>
    (store.getState().bots as Record<string, { status?: string }>)[BOT_ID]?.status;

  const mountThenMiss = async () => {
    mount(() => (hook as () => unknown)());
    await settle();
    expect(status()).toBe('open');
    expect(count(op)).toBe(1);
    // The bot changes on the server; the event for it is lost.
    serverBot = { status: 'range', updated: '2026-09-01T01:00:00.000Z' };
  };

  it('§4.1: a socket reconnect refetches it once', async () => {
    await mountThenMiss();
    act(() => emitConnect());
    await settle();
    expect(status()).toBe('range');
    expect(count(op)).toBe(2);
  });

  it('§4.1: a tab back after the threshold refetches it once', async () => {
    await mountThenMiss();
    act(() => hideFor(HIDDEN_RESYNC_AFTER_MS));
    await settle();
    expect(status()).toBe('range');
    expect(count(op)).toBe(2);
  });
});

describe('what does not refetch bot lists', () => {
  it('§4.2: the first connect and a short blur', async () => {
    vi.spyOn(botWebSocketManager, 'getIsConnected').mockReturnValue(false);
    startDealResyncTriggers();
    mount(() => useGridBots());
    await settle();
    act(() => emitConnect());
    act(() => hideFor(HIDDEN_RESYNC_AFTER_MS - 1));
    await settle();
    expect(count('botList')).toBe(1);
  });

  it('§4.2: a deal-only resync', async () => {
    mount(() => useGridBots());
    await settle();
    act(() => requestDealResync('test'));
    await settle();
    expect(count('botList')).toBe(1);
  });

  it('§4.3: the Signal Bot list, which already polls', () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries');
    act(() => emitConnect());
    const hit = (key: string) =>
      spy.mock.calls.some(([f]) =>
        (f as { predicate?: (q: unknown) => boolean })?.predicate?.({ queryKey: [key] })
      );
    expect(hit('botList')).toBe(true);
    expect(hit('signalBotList')).toBe(false);
  });
});
