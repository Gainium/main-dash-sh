/**
 * Signal Bot data hooks (main-app spec 347).
 *
 * List/get/log are read through `useGraphQL` (react-query cache).
 *
 * Create/change go through their own mutations; start/stop/delete and deals
 * reuse the hedge DCA operations with the container id (see
 * `useBotStatusToggle(BotTypesEnum.hedgeDca)`, `useBotDelete`,
 * `useHedgeDcaDeals`).
 */
import { useMutation, useQuery } from '@tanstack/react-query';

import { IS_CLOUD } from '@/config/mode';
import { GraphQLClient, getGraphQLConfig, type ReturnResult } from '@/lib/api';
import { signalQueries } from '@/lib/api/GraphQLQueries-signal-queries';
import { invalidateListCaches } from '@/lib/queryCacheUtils';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import type {
  ChangeSignalBotInput,
  SignalBot,
  SignalBotInput,
  SignalLogEntry,
  SignalLogFilter,
} from '@/types/signalBot';
import { useGraphQL } from './useGraphQL';

export const SIGNAL_QUERY_KEYS = [
  'signalBotList',
  'getSignalBot',
  'signalBotLog',
];

export const invalidateSignalBotCaches = () =>
  invalidateListCaches(SIGNAL_QUERY_KEYS);

const SIGNAL_COMMAND_TIMEOUT_MS = 60_000;

const graphqlEndpoint = () =>
  import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';

/**
 * Whether the current user may use Signal Bots: always on self-hosted; on
 * cloud only with the beta role (`signalBotsAccess`). Cached for the session;
 * a failed or missing query reads as "not allowed".
 */
export function useSignalBotsAccess(): {
  allowed: boolean;
  isLoading: boolean;
} {
  const tokens = useAuthStore((s) => s.tokens);
  const userId = useAuthStore((s) => s.user?.id);
  const { data } = useQuery<boolean>({
    queryKey: ['signalBotsAccess', userId ?? 'anonymous'],
    enabled: IS_CLOUD && !!tokens?.accessToken,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: false,
    queryFn: async () => {
      const isLiveTrading = useUIStore.getState().isLiveTrading;
      const config = getGraphQLConfig(tokens, isLiveTrading);
      const client = new GraphQLClient(
        graphqlEndpoint(),
        config.token,
        config.paperContext
      );
      const { query, variables } = signalQueries.signalBotsAccess();
      try {
        const result = await client.request<{
          signalBotsAccess?: boolean | null;
        }>(query, variables);
        return result.signalBotsAccess === true;
      } catch {
        return false;
      }
    },
  });
  if (!IS_CLOUD) return { allowed: true, isLoading: false };
  return { allowed: data === true, isLoading: !!tokens?.accessToken && data === undefined };
}

/** `!IS_CLOUD || signalBotsAccess` — gates the wizard entry, nav and routes. */
export function useCanUseSignalBots(): boolean {
  return useSignalBotsAccess().allowed;
}

export function useSignalBots(options?: { archived?: boolean }) {
  const input = options?.archived ? { status: ['archive'] } : {};
  const result = useGraphQL<SignalBot[]>(
    'signalBotList',
    signalQueries.signalBotList(input),
    {
      fallbackQuery: signalQueries.signalBotList(input, false),
      staleTime: 15_000,
      refetchInterval: 30_000,
    }
  );
  const bots =
    result.data?.status === 'OK' && Array.isArray(result.data.data)
      ? result.data.data
      : [];
  const error =
    result.data?.status === 'NOTOK' ? result.data.reason : result.error?.message;
  return {
    bots,
    isLoading: result.isLoading,
    error: error ?? null,
    refetch: result.refetch,
  };
}

export function useSignalBot(id: string | undefined) {
  const input = { id: id ?? '' };
  const result = useGraphQL<SignalBot>(
    'getSignalBot',
    signalQueries.getSignalBot(input),
    {
      enabled: !!id,
      fallbackQuery: signalQueries.getSignalBot(input, false),
      staleTime: 10_000,
      refetchInterval: 20_000,
    }
  );
  const bot = result.data?.status === 'OK' ? result.data.data : null;
  const error =
    result.data?.status === 'NOTOK' ? result.data.reason : result.error?.message;
  return {
    bot: bot ?? null,
    isLoading: result.isLoading,
    error: error ?? null,
    refetch: result.refetch,
  };
}

export function useSignalBotLog(
  botId: string | undefined,
  page: number,
  pageSize: number,
  filter: SignalLogFilter = {}
) {
  const input = { botId: botId ?? '', page, pageSize, ...filter };
  const result = useGraphQL<{
    result?: SignalLogEntry[] | null;
    total?: number | null;
  }>('signalBotLog', signalQueries.signalBotLog(input), {
    enabled: !!botId,
    // A backend without the review fields / filters still serves the log.
    fallbackQuery: signalQueries.signalBotLog(input, false),
    staleTime: 5_000,
    refetchInterval: 15_000,
  });
  const ok = result.data?.status === 'OK';
  const logPage = ok ? result.data?.data : null;
  return {
    entries: Array.isArray(logPage?.result) ? logPage.result : [],
    total: logPage?.total ?? 0,
    isLoading: result.isLoading,
    refetch: result.refetch,
    error:
      (result.data?.status === 'NOTOK'
        ? result.data.reason
        : result.error?.message) ?? null,
  };
}

const signalGraphQLClient = () => {
  const { tokens } = useAuthStore.getState();
  if (!tokens?.accessToken) throw new Error('Authentication required');
  const isLiveTrading = useUIStore.getState().isLiveTrading;
  const config = getGraphQLConfig(tokens, isLiveTrading);
  return new GraphQLClient(graphqlEndpoint(), config.token, config.paperContext);
};

/**
 * Resets the bot's unread-problem count when the user opens its signal log.
 * Best effort: a failure only leaves the badge up.
 */
export function useMarkSignalLogSeen() {
  return useMutation({
    mutationFn: async (botId: string) => {
      const { query, variables } = signalQueries.markSignalLogSeen({ botId });
      await signalGraphQLClient().request(query, variables);
      return botId;
    },
    onSuccess: () =>
      invalidateListCaches(['signalBotList', 'getSignalBot']),
  });
}

export interface TestSignalResult {
  ok: boolean;
  reason: string | null;
  plan: string[];
}

/**
 * Posts a test payload to the same `/trade_signal` URL the alert panel shows.
 * The server plans it against the bot's current state and trades nothing.
 */
export async function postTestSignal(
  webhookUrl: string,
  payload: Record<string, unknown>
): Promise<TestSignalResult> {
  let response: Response;
  try {
    response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof Error ? e.message : 'Could not reach the webhook',
      plan: [],
    };
  }
  let body: {
    status?: string;
    reason?: string | null;
    data?: { plan?: unknown } | null;
  } | null = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const plan = Array.isArray(body?.data?.plan)
    ? (body.data.plan as unknown[]).map(String)
    : [];
  return {
    ok: response.ok && body?.status !== 'NOTOK',
    reason: body?.reason ?? (response.ok ? null : `HTTP ${response.status}`),
    plan,
  };
}

/** create/change return the saved Signal Bot container. */
type SaveResult = { _id?: string | null; uuid?: string | null } | null;

async function runSignalMutation(
  field: 'createSignalBot' | 'changeSignalBot',
  gql: { query: string; variables: unknown }
): Promise<SaveResult> {
  const client = signalGraphQLClient();
  const result = await client.request<Record<string, ReturnResult<SaveResult>>>(
    gql.query,
    gql.variables as Record<string, unknown>,
    { timeoutMs: SIGNAL_COMMAND_TIMEOUT_MS }
  );
  const response = result[field];
  if (!response || response.status !== 'OK') {
    throw new Error(response?.reason || 'Could not save the Signal Bot');
  }
  return response.data ?? null;
}

export function useCreateSignalBot() {
  return useMutation({
    mutationFn: (input: SignalBotInput) =>
      runSignalMutation('createSignalBot', signalQueries.createSignalBot(input)),
    onSuccess: () => invalidateSignalBotCaches(),
  });
}

export function useChangeSignalBot() {
  return useMutation({
    mutationFn: (input: ChangeSignalBotInput) =>
      runSignalMutation('changeSignalBot', signalQueries.changeSignalBot(input)),
    onSuccess: () => invalidateSignalBotCaches(),
  });
}
