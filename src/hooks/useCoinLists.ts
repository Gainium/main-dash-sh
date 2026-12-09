/**
 * Spec 404 — coin lists: the user's lists, the built-in lists, the
 * blacklist as a set, and the CRUD mutations.
 *
 * Lists belong to the user, not to a trading context, so live and paper
 * share them (the query key carries no context).
 */
import { coinKey } from '@/lib/coinKey';
import { GraphQLClient, type ReturnResult } from '@/lib/api';
import GraphQlQuery from '@/lib/api/GraphQLQueries';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import type {
  BuiltInCoinList,
  CoinList,
  CreateCoinListInput,
  UpdateCoinListInput,
} from '@/types/coinLists';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

export const COIN_LISTS_KEY = 'coinLists';
const BUILT_IN_KEY = 'builtInCoinLists';

const useClient = () => {
  const accessToken = useAuthStore((s) => s.tokens?.accessToken);
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);
  const getClient = useCallback(() => {
    if (!accessToken) {
      throw new Error('Authentication required');
    }
    const endpoint =
      import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
    return new GraphQLClient(endpoint, accessToken, !isLiveTrading);
  }, [accessToken, isLiveTrading]);
  return { getClient, enabled: !!accessToken };
};

const unwrap = <T>(r: ReturnResult<T>, what: string): T => {
  if (r.status !== 'OK') {
    throw new Error(r.reason || `Failed to ${what}`);
  }
  return r.data as T;
};

export function useCoinLists() {
  const { getClient, enabled } = useClient();
  const q = useQuery({
    queryKey: [COIN_LISTS_KEY],
    enabled,
    // Small and edited from any device: always revalidate on mount.
    staleTime: 0,
    queryFn: async (): Promise<CoinList[]> => {
      const { query, variables } = GraphQlQuery.getCoinLists();
      const r = await getClient().request<{
        getCoinLists: ReturnResult<CoinList[]>;
      }>(query, variables);
      return unwrap(r.getCoinLists, 'load coin lists') ?? [];
    },
  });
  return {
    lists: q.data ?? [],
    isLoading: q.isLoading,
    error: q.error,
  };
}

export function useBuiltInCoinLists() {
  const { getClient, enabled } = useClient();
  const q = useQuery({
    queryKey: [BUILT_IN_KEY],
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<BuiltInCoinList[]> => {
      const { query, variables } = GraphQlQuery.getBuiltInCoinLists();
      const r = await getClient().request<{
        getBuiltInCoinLists: ReturnResult<BuiltInCoinList[]>;
      }>(query, variables);
      return unwrap(r.getBuiltInCoinLists, 'load built-in lists') ?? [];
    },
  });
  return { builtIn: q.data ?? [], isLoading: q.isLoading };
}

export { coinKey };

/** The user's blacklisted coins, as `coinKey`s. */
export function useBlacklistedCoins(): Set<string> {
  const { lists } = useCoinLists();
  return useMemo(() => {
    const bl = lists.find((l) => l.role === 'blacklist');
    return new Set((bl?.coins ?? []).map((c) => coinKey(c.asset)));
  }, [lists]);
}

export function useCoinListMutations() {
  const { getClient } = useClient();
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: [COIN_LISTS_KEY] });

  const createList = useMutation({
    mutationFn: async (input: CreateCoinListInput) => {
      const { query, variables } = GraphQlQuery.createCoinList(input);
      const r = await getClient().request<{
        createCoinList: ReturnResult<CoinList>;
      }>(query, variables);
      return unwrap(r.createCoinList, 'create the list');
    },
    onSuccess: (l) => {
      invalidate();
      toast.success(`List "${l.name}" created`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateList = useMutation({
    mutationFn: async (input: UpdateCoinListInput) => {
      const { query, variables } = GraphQlQuery.updateCoinList(input);
      const r = await getClient().request<{
        updateCoinList: ReturnResult<CoinList>;
      }>(query, variables);
      return unwrap(r.updateCoinList, 'save the list');
    },
    onSuccess: (l) => {
      invalidate();
      // A list bots follow keeps the edit pending until "Save changes".
      if (l.pending) {
        toast.info(`"${l.name}": change pending, save changes to update its bots`);
      } else {
        toast.success(`List "${l.name}" saved`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteList = useMutation({
    mutationFn: async (id: string) => {
      const { query, variables } = GraphQlQuery.deleteCoinList(id);
      const r = await getClient().request<{
        deleteCoinList: ReturnResult<null>;
      }>(query, variables);
      unwrap(r.deleteCoinList, 'delete the list');
      return id;
    },
    onSuccess: () => {
      invalidate();
      toast.success('List deleted');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const commitLists = useMutation({
    mutationFn: async (ids: string[]) => {
      const { query, variables } = GraphQlQuery.commitCoinLists(ids);
      const r = await getClient().request<{
        commitCoinLists: ReturnResult<string[]>;
      }>(query, variables);
      return unwrap(r.commitCoinLists, 'save the changes') ?? [];
    },
    onSuccess: (ids) => {
      invalidate();
      toast.success(
        `Saved ${ids.length} list${ids.length === 1 ? '' : 's'}; their bots update shortly`
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const discardLists = useMutation({
    mutationFn: async (ids: string[]) => {
      const { query, variables } = GraphQlQuery.discardCoinListChanges(ids);
      const r = await getClient().request<{
        discardCoinListChanges: ReturnResult<boolean>;
      }>(query, variables);
      unwrap(r.discardCoinListChanges, 'discard the changes');
      return ids;
    },
    onSuccess: () => {
      invalidate();
      toast.success('Changes discarded');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return { createList, updateList, deleteList, commitLists, discardLists };
}

/** Split typed or pasted coins: commas, spaces, semicolons, new lines. */
export const parseCoins = (raw: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const a = part.trim().toUpperCase();
    if (a && a.length <= 30 && !seen.has(a)) {
      seen.add(a);
      out.push(a);
    }
  }
  return out;
};
