/**
 * Self-serve feature betas (main-app spec 395): the user's beta program, and
 * join / leave. Cloud only — self-hosted has no betas, so every feature reads
 * as released there.
 */
import { useMutation, useQuery } from '@tanstack/react-query';

import { IS_CLOUD } from '@/config/mode';
import { GraphQLClient, getGraphQLConfig } from '@/lib/api';
import { betaQueries } from '@/lib/api/GraphQLQueries-beta-queries';
import { queryClient } from '@/lib/queryClient';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';

export type BetaFeatureState = {
  key: string;
  label: string;
  status: 'beta' | 'released' | string;
  selfServe: boolean;
  access: boolean;
  liveAllowed: boolean;
  via: 'released' | 'alpha' | 'tag' | null;
};

export type BetaProgram = { alpha: boolean; features: BetaFeatureState[] };

export const BETA_PROGRAM_KEY = 'betaProgram';

const endpoint = () =>
  import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';

const client = (tokens: ReturnType<typeof useAuthStore.getState>['tokens']) => {
  const config = getGraphQLConfig(tokens, useUIStore.getState().isLiveTrading);
  return new GraphQLClient(endpoint(), config.token, config.paperContext);
};

export function useBetaProgram(): {
  program: BetaProgram | null;
  isLoading: boolean;
} {
  const tokens = useAuthStore((s) => s.tokens);
  const userId = useAuthStore((s) => s.user?.id);
  const { data, isLoading } = useQuery<BetaProgram | null>({
    queryKey: [BETA_PROGRAM_KEY, userId ?? 'anonymous'],
    enabled: IS_CLOUD && !!tokens?.accessToken,
    // Access gate: never served from the persisted cache, and as fresh as
    // the server's 60 s role cache, so a grant or a leave shows promptly.
    staleTime: 60_000,
    meta: { persist: false },
    retry: false,
    queryFn: async () => {
      try {
        const r = await client(tokens).request<{
          betaProgram?: BetaProgram | null;
        }>(betaQueries.betaProgram().query, {});
        return r.betaProgram ?? null;
      } catch {
        return null;
      }
    },
  });
  return {
    program: data ?? null,
    isLoading: IS_CLOUD && !!tokens?.accessToken && isLoading,
  };
}

const RELEASED = (key: string): BetaFeatureState => ({
  key,
  label: key,
  status: 'released',
  selfServe: false,
  access: true,
  liveAllowed: true,
  via: 'released',
});

/** One feature's state; null on cloud while loading or when unknown. */
export function useBetaFeature(key: string): {
  feature: BetaFeatureState | null;
  isLoading: boolean;
} {
  const { program, isLoading } = useBetaProgram();
  if (!IS_CLOUD) return { feature: RELEASED(key), isLoading: false };
  return {
    feature: program?.features.find((f) => f.key === key) ?? null,
    isLoading,
  };
}

/** The "Beta" nav chip while the feature is in beta. */
export const betaBadge = (feature: BetaFeatureState | null) =>
  feature?.status === 'beta'
    ? { text: 'Beta', variant: 'beta' as const }
    : undefined;

type ProgramReply = { status: string; reason: string | null; data: BetaProgram | null };

const useBetaMutation = (
  kind: 'joinBeta' | 'leaveBeta',
  extraKeys: string[]
) => {
  const tokens = useAuthStore((s) => s.tokens);
  return useMutation({
    mutationFn: async (key: string) => {
      const { query, variables } = betaQueries[kind](key);
      const r = await client(tokens).request<Record<string, ProgramReply | undefined>>(
        query,
        variables
      );
      const reply = r[kind] as ProgramReply | undefined;
      if (!reply || reply.status !== 'OK') {
        throw new Error(reply?.reason || 'Could not update your beta programs');
      }
      return reply.data;
    },
    onSuccess: () => {
      for (const k of [BETA_PROGRAM_KEY, ...extraKeys]) {
        void queryClient.invalidateQueries({ queryKey: [k] });
      }
    },
  });
};

/** `extraKeys`: feature access queries to refresh (e.g. `signalBotsAccess`). */
export const useJoinBeta = (extraKeys: string[] = []) =>
  useBetaMutation('joinBeta', extraKeys);
export const useLeaveBeta = (extraKeys: string[] = []) =>
  useBetaMutation('leaveBeta', extraKeys);
