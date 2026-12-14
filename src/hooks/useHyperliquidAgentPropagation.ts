import { useCallback } from 'react';
import { useExchangeMutations } from '@/hooks/useExchangeMutations';
import { useExchangesStore } from '@/stores/exchangesStore';
import { agentSiblings, type AgentVenueId } from '@/utils/hyperliquidRenewal';
import { logger } from '@/lib/loggerInstance';

export type PropagationResult = {
  updated: string[];
  failed: { uuid: string; name: string; error: string }[];
};

/**
 * Give a freshly approved agent key to connections approved by the same
 * account. The approval just deregistered the agent they held, so without
 * this their bots fail every order. Each leg keeps its OWN wallet: a
 * sub-account connection stays on the sub-account (it trades as the vault),
 * only the agent key moves. Sequential on purpose: each save verifies against
 * the venue, and the user is waiting on the first one already.
 */
export function useHyperliquidAgentPropagation() {
  const { updateExchange } = useExchangeMutations();

  const updateLegs = useCallback(
    async (uuids: string[], secret: string): Promise<PropagationResult> => {
      const result: PropagationResult = { updated: [], failed: [] };
      for (const uuid of uuids) {
        const leg = useExchangesStore.getState().exchanges[uuid];
        const name = leg?.name ?? uuid;
        try {
          // The leg's own wallet, as an address. Anything else (a sealed
          // value that leaked into the store) must not be sent as the key.
          if (!/^0x[0-9a-fA-F]{40}$/.test(`${leg?.key ?? ''}`.trim())) {
            throw new Error('Wallet address of this connection is unknown');
          }
          await updateExchange.mutateAsync({
            uuid,
            key: `${leg?.key}`.trim(),
            secret,
          });
          result.updated.push(uuid);
        } catch (e) {
          logger.error('Agent propagation failed', { uuid, e });
          result.failed.push({
            uuid,
            name,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
      return result;
    },
    [updateExchange]
  );

  /**
   * Connections sharing `wallet`'s agent — same wallet, or same approving
   * account (`ownerHash`) — other than `excludeUuid`, from the current store.
   */
  const siblingsOf = useCallback(
    (
      wallet: string,
      excludeUuid?: string | null,
      ownerHash?: string | null,
      venue: AgentVenueId = 'hyperliquid'
    ) =>
      agentSiblings(
        venue,
        wallet,
        Object.values(useExchangesStore.getState().exchanges),
        excludeUuid,
        ownerHash
      ),
    []
  );

  return { updateLegs, siblingsOf };
}
