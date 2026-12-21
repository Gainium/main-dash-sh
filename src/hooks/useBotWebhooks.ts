import { botQueries } from '@/lib/api/GraphQLQueries-bot-queries';
import { toast } from '@/lib/toast';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import {
  GraphQLClient,
  getGraphQLConfig,
  type ReturnResult,
} from '../lib/api';
import { logger } from '../lib/loggerInstance';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import type { BotWebhookOption } from '../types/webhook';
import { useGraphQL } from './useGraphQL';

/**
 * Outgoing webhook options for a bot. These are persisted via a dedicated
 * mutation (`updateBotWebhookOptions`), independent of the main bot save —
 * mirrors main-dash's webhookDialog. The query key is namespaced per bot so
 * each form instance loads/refreshes its own options.
 */
export function useBotWebhookOptions(botId: string | undefined) {
  return useGraphQL<BotWebhookOption[]>(
    `getBotWebhookOptions_${botId ?? ''}`,
    botQueries.getBotWebhookOptions({ botId: botId ?? '' }),
    { enabled: !!botId }
  );
}

/**
 * Persist the full set of outgoing webhook options for a bot. The backend
 * replaces the stored list with `options`, so callers pass the complete
 * array (after add/edit/delete), exactly like the legacy dialog.
 */
export function useUpdateBotWebhookOptions(botId: string | undefined) {
  const queryClient = useQueryClient();
  const { tokens } = useAuthStore();
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  return useMutation({
    mutationFn: async (options: BotWebhookOption[]) => {
      if (!tokens?.accessToken) {
        throw new Error('Authentication required');
      }
      if (!botId) {
        throw new Error('Save the bot first to configure outgoing webhooks');
      }

      const endpoint =
        import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
      const paperContext = !isLiveTrading;
      const client = new GraphQLClient(
        endpoint,
        tokens.accessToken,
        paperContext
      );

      const { query, variables } = botQueries.updateBotWebhookOptions({
        options,
        botId,
      });

      const result = await client.request<{
        updateBotWebhookOptions: ReturnResult<BotWebhookOption[]>;
      }>(query, variables);

      if (result.updateBotWebhookOptions.status !== 'OK') {
        throw new Error(
          result.updateBotWebhookOptions.reason ||
            'Failed to update webhook options'
        );
      }

      return result.updateBotWebhookOptions.data ?? [];
    },
    onSuccess: (data) => {
      // Seed the query cache with the server-returned list so the UI reflects
      // the persisted state without a refetch round-trip.
      queryClient.setQueriesData<ReturnResult<BotWebhookOption[]>>(
        { queryKey: [`getBotWebhookOptions_${botId ?? ''}`] },
        (old) =>
          old
            ? { ...old, status: 'OK', reason: null, data }
            : { status: 'OK', reason: null, data }
      );
    },
    onError: (err) => {
      logger.error('[BotWebhooks] Failed to update webhook options:', err);
      toast.error(
        err instanceof Error
          ? err.message
          : 'Failed to update webhook options'
      );
    },
  });
}

/** A bot type the webhook address API accepts (grid has no webhook). */
export type BotWebhookType = 'dca' | 'combo' | 'hedgeCombo' | 'hedgeDca';

export interface BotWebhookAccess {
  uuid: string;
  secretRequired: boolean;
  secret: string | null;
}

export interface UseBotWebhookResult {
  /** Filled once the owner asked for it; null before. */
  data: BotWebhookAccess | null;
  revealed: boolean;
  reveal: () => Promise<void>;
  replaceAddress: () => Promise<void>;
  /** Turns the secret on (one-way) or replaces it. */
  requireSecret: () => Promise<void>;
  pending: 'reveal' | 'address' | 'secret' | null;
  error: string | null;
  /** False when there is no saved bot to ask about. */
  available: boolean;
}

const botWebhookRequest = async <T>(
  field: 'botWebhook' | 'regenerateBotWebhook' | 'setBotWebhookSecret',
  input: { botId: string; botType: BotWebhookType }
): Promise<T> => {
  const { tokens } = useAuthStore.getState();
  if (!tokens?.accessToken) throw new Error('Authentication required');
  const config = getGraphQLConfig(tokens, useUIStore.getState().isLiveTrading);
  const endpoint =
    import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
  const client = new GraphQLClient(
    endpoint,
    config.token,
    config.paperContext
  );
  const { query, variables } = botQueries[field](input);
  const result = await client.request<Record<string, ReturnResult<T>>>(
    query,
    variables
  );
  const response = result[field];
  if (!response || response.status !== 'OK' || response.data == null) {
    throw new Error(response?.reason || 'Could not load the webhook address');
  }
  return response.data;
};

/**
 * A bot's webhook address and secret, asked for on demand (main-app spec
 * 580). Bot reads return an empty `uuid`; the address is fetched only when
 * the owner clicks "Show webhook address", and every ask is recorded in the
 * bot's events. The result lives in this component's state only: it is not
 * put in the react-query cache, which is persisted to storage.
 */
export function useBotWebhook(
  botId: string | undefined | null,
  botType: BotWebhookType
): UseBotWebhookResult {
  const [data, setData] = React.useState<BotWebhookAccess | null>(null);
  const [pending, setPending] =
    React.useState<UseBotWebhookResult['pending']>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Another bot (drawer navigation) never shows the previous one's address.
  React.useEffect(() => {
    setData(null);
    setError(null);
  }, [botId, botType]);

  const run = React.useCallback(
    async (
      kind: NonNullable<UseBotWebhookResult['pending']>,
      task: (id: string) => Promise<void>
    ) => {
      if (!botId) return;
      setPending(kind);
      setError(null);
      try {
        await task(botId);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Request failed');
      } finally {
        setPending(null);
      }
    },
    [botId]
  );

  const reveal = React.useCallback(
    () =>
      run('reveal', async (id) => {
        const res = await botWebhookRequest<{
          uuid?: string | null;
          secretRequired?: boolean | null;
          secret?: string | null;
        }>('botWebhook', { botId: id, botType });
        if (!res.uuid) throw new Error('This bot has no webhook address');
        setData({
          uuid: res.uuid,
          secretRequired: !!res.secretRequired,
          secret: res.secret || null,
        });
      }),
    [run, botType]
  );

  const replaceAddress = React.useCallback(
    () =>
      run('address', async (id) => {
        const uuid = await botWebhookRequest<string>('regenerateBotWebhook', {
          botId: id,
          botType,
        });
        setData((prev) =>
          prev ? { ...prev, uuid } : { uuid, secretRequired: false, secret: null }
        );
        toast.success('New webhook address created. Update your alerts.');
      }),
    [run, botType]
  );

  const requireSecret = React.useCallback(
    () =>
      run('secret', async (id) => {
        const secret = await botWebhookRequest<string>('setBotWebhookSecret', {
          botId: id,
          botType,
        });
        setData((prev) =>
          prev ? { ...prev, secretRequired: true, secret } : prev
        );
        toast.success('New webhook secret created. Update your alerts.');
      }),
    [run, botType]
  );

  return {
    data,
    revealed: !!data,
    reveal,
    replaceAddress,
    requireSecret,
    pending,
    error,
    available: !!botId,
  };
}
