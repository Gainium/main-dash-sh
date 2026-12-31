import { useMemo } from 'react';

import type { BotWindowStatsData } from '@/components/widgets/bots/stats/botWindowStatsViewModel';

import { botQueries } from '../lib/api/GraphQLQueries-bot-queries';
import type { BotTypesEnum } from '../types';
import { useGraphQL } from './useGraphQL';

export interface UseBotWindowStatsOptions {
  botId: string | null | undefined;
  type: BotTypesEnum;
  shareId?: string | null | undefined;
  /** Epoch ms, both ends included: also fold this period into `range`. */
  from?: number | undefined;
  to?: number | undefined;
  enabled?: boolean;
}

/**
 * Lifetime / since-last-change stats for the drawer's Statistics tab, folded
 * by main-app from the bot's deals. `data` is undefined while loading and when
 * the backend predates `getBotWindowStats` — the tab then shows the engine's
 * stored stats alone, as before. A server that has the query but not periods
 * gets the document without `range`, so `range` stays undefined there and is
 * null or a window anywhere else.
 */
export function useBotWindowStats({
  botId,
  type,
  shareId,
  from,
  to,
  enabled = true,
}: UseBotWindowStatsOptions): {
  data: BotWindowStatsData | undefined;
  /** The request ended without data. */
  failed: boolean;
} {
  const active = enabled && !!botId;
  const built = useMemo(() => {
    if (!active) return { query: 'query noop { __typename }', variables: {} };
    const input = {
      id: botId as string,
      type,
      ...(shareId ? { shareId } : {}),
      ...(typeof from === 'number' ? { from } : {}),
      ...(typeof to === 'number' ? { to } : {}),
    };
    return botQueries.getBotWindowStats(input);
  }, [active, botId, type, shareId, from, to]);
  // Only the periodless request may fall back: a server that rejects `from`
  // must not answer a period with its lifetime figures.
  const fallbackQuery = useMemo(
    () =>
      active && from === undefined && to === undefined
        ? botQueries.getBotWindowStats(
            {
              id: botId as string,
              type,
              ...(shareId ? { shareId } : {}),
            },
            false
          )
        : undefined,
    [active, botId, type, shareId, from, to]
  );

  const result = useGraphQL<BotWindowStatsData>('getBotWindowStats', built, {
    enabled: active,
    shareId: shareId ?? null,
    // An old backend answers with a schema error; asking again won't help.
    retry: false,
    ...(fallbackQuery ? { fallbackQuery } : {}),
  });

  return useMemo(
    () => ({
      data:
        active && result.data?.status === 'OK'
          ? (result.data.data as BotWindowStatsData)
          : undefined,
      failed:
        active &&
        !result.isLoading &&
        (result.isError || (!!result.data && result.data.status !== 'OK')),
    }),
    [active, result.data, result.isLoading, result.isError]
  );
}
