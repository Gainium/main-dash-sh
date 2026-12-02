/**
 * Signal Bot data hooks (main-app spec 347).
 *
 * List/get/log are read through `useGraphQL` (react-query cache). Each read
 * that selects the signal-specific fields (`kind`, `signalSettings`) offers a
 * fallback without them, so a backend that has the operations but not yet
 * those fields still renders the page.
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
  pageSize: number
) {
  const input = { botId: botId ?? '', page, pageSize };
  const result = useGraphQL<SignalLogEntry[]>(
    'signalBotLog',
    signalQueries.signalBotLog(input),
    {
      enabled: !!botId,
      staleTime: 5_000,
      refetchInterval: 15_000,
    }
  );
  const ok = result.data?.status === 'OK';
  return {
    entries: ok && Array.isArray(result.data?.data) ? result.data.data : [],
    total: ok ? (result.data?.total ?? 0) : 0,
    isLoading: result.isLoading,
    error:
      (result.data?.status === 'NOTOK'
        ? result.data.reason
        : result.error?.message) ?? null,
  };
}

type SaveResult = { botId?: string | null } | null;

async function runSignalMutation(
  field: 'createSignalBot' | 'changeSignalBot',
  gql: { query: string; variables: unknown }
): Promise<SaveResult> {
  const { tokens } = useAuthStore.getState();
  if (!tokens?.accessToken) throw new Error('Authentication required');
  const isLiveTrading = useUIStore.getState().isLiveTrading;
  const config = getGraphQLConfig(tokens, isLiveTrading);
  const client = new GraphQLClient(
    graphqlEndpoint(),
    config.token,
    config.paperContext
  );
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
