import { useMutation } from '@tanstack/react-query';
import { botQueries } from '../lib/api/GraphQLQueries-bot-queries';
import { GraphQLClient } from '../lib/api';
import { logger } from '../lib/loggerInstance';
import {
  BotTypesEnum,
  CloseDCATypeEnum,
  DCADealStatusEnum,
  type AddFundsSettings,
  type DCADealsSettings,
} from '@/types';
import {
  dealQueries,
  type DealSettingsInput,
} from '@/lib/api/GraphQLQueries-deal-queries';
import { toast } from '@/lib/toast';
import type { AdjustFundsDialogMode } from '@/features/bots/shared/runtime';
import { watchFundsRequest } from '@/features/bots/shared/runtime/dialogs/fundsRefusalWatch';
import { useAuthStore } from '@/stores/authStore';
import { useUIStore } from '@/stores/uiStore';
import { useDealStore } from '@/stores/live';
import { recordDealTombstone } from '@/stores/live/staleWriteGuard';
import { requestDealResync } from '@/stores/live/dealResync';
import { adoptDeals } from '@/lib/singlePosition/singlePositionApi';
import {
  removeDealFromListCaches,
  invalidateListCaches,
  DEAL_LIST_QUERY_KEYS,
} from '@/lib/queryCacheUtils';
import type { OrderExecution } from '@/types/orderExecution';

interface CloseDealInput {
  dealId: string;
  botId: string;
  type: CloseDCATypeEnum; // 'leave', 'cancel', 'closeByLimit', 'closeByMarket'
  /** Spec 249 — how to close, from the close dialog's execution block. */
  execution?: OrderExecution;
  /** Spec 249 — a limit close at this price. */
  limitPrice?: number;
}

interface DealResponse {
  status: 'OK' | 'NOTOK';
  reason?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
}

interface EditDealResponse {
  status: 'OK' | 'NOTOK';
  reason?: string;
  data?: string;
}

interface AdjustFundsInput {
  dealId: string;
  botId: string;
  settings: AddFundsSettings;
  mode: AdjustFundsDialogMode;
}

interface ExecuteNextDcaInput {
  dealId: string;
  botId: string;
  /**
   * The level the confirmation dialog quoted. Passed through so the engine can
   * refuse if the deal filled that level on its own in the meantime — a stale
   * confirmation must never execute a level other than the one it priced.
   */
  expectedLevel?: number;
  /** Execute this skipped level (deal.missedLevels) instead of the next one. */
  missedLevel?: number;
}

interface MoveDealToTerminalInput {
  dealId: string;
  botId: string;
  combo: boolean;
}

interface MoveDealToBotInput {
  /** The terminal deal being moved. */
  dealId: string;
  /** The existing DCA bot to adopt the deal into. */
  targetBotId: string;
  /** The terminal bot currently hosting the deal (cleaned up after the move). */
  sourceBotId: string;
  /**
   * Single position per pair: the target bot's open deal on this pair. When
   * set, the deal is ADOPTED into it (`adoptDeals`, the position keeps its id)
   * instead of becoming a new deal through `mergeDeals`.
   */
  targetDealId?: string;
}

/**
 * Optimistically reflect a close/cancel in the deal store so the deal leaves
 * the active list immediately, rather than waiting for a `bot deal update`
 * websocket event that may be delayed or dropped (there is no polling
 * fallback for deals). Mirrors the legacy dashboard, which updates local
 * state on close.
 *
 * `closeByLimit` is intentionally left untouched: the deal stays open with a
 * pending close order until it fills, so it's correctly still active.
 * A later websocket update / refetch reconciles the precise final status.
 */
function optimisticallyMarkDealClosed(
  botId: string,
  dealId: string,
  type: CloseDCATypeEnum
) {
  const newStatus =
    type === CloseDCATypeEnum.cancel
      ? DCADealStatusEnum.canceled
      : type === CloseDCATypeEnum.leave ||
          type === CloseDCATypeEnum.closeByMarket
        ? DCADealStatusEnum.closed
        : null;
  // `closeByLimit` yields a null status (deal stays open until the limit
  // order fills) — bailing here means no tombstone / cache eviction for it.
  if (!newStatus || !botId || !dealId) {
    return;
  }
  markDealEnded(botId, dealId, newStatus);
}

function markDealEnded(
  botId: string,
  dealId: string,
  newStatus: DCADealStatusEnum.closed | DCADealStatusEnum.canceled
) {
  const store = useDealStore.getState();
  const existing = store.getDeal(botId, dealId);
  if (existing) {
    store.updateDeal(botId, { ...existing, status: newStatus }, existing.dealType);
  }
  // Tombstone + evict from the persisted RQ list caches so a stale cached
  // active-deal response can't replay this just-closed deal back into the
  // store on the next mount/reload.
  recordDealTombstone(botId, dealId, newStatus, existing?.updateTime ?? 0);
  removeDealFromListCaches(dealId, DEAL_LIST_QUERY_KEYS);
  invalidateListCaches(DEAL_LIST_QUERY_KEYS);
}

/**
 * A close or cancel the server refused because the deal is no longer open.
 *
 * Reaching one means the list the user clicked in was out of date: it missed
 * the deal's close event, so it kept offering a Close that can never succeed.
 * The close hooks repair the list before rethrowing; callers show `message`
 * as news rather than as a failure (see {@link toastDealCloseError}).
 */
export class DealNotOpenError extends Error {
  /** How the deal ended, or null when the server no longer knows it. */
  readonly endedAs: DCADealStatusEnum.closed | DCADealStatusEnum.canceled | null;

  constructor(
    endedAs: DCADealStatusEnum.closed | DCADealStatusEnum.canceled | null
  ) {
    super(
      endedAs === DCADealStatusEnum.closed
        ? 'This deal had already closed. The list has been refreshed.'
        : endedAs === DCADealStatusEnum.canceled
          ? 'This deal had already been canceled. The list has been refreshed.'
          : 'This deal is no longer open. The list has been refreshed.'
    );
    this.name = 'DealNotOpenError';
    this.endedAs = endedAs;
  }
}

/**
 * The server's answer to closing a deal that is not open (main-app
 * `Bot.dealNotOpen`), or null for any other refusal.
 */
export function dealNotOpenFromReason(
  reason: string | undefined
): DealNotOpenError | null {
  switch (reason) {
    case 'Deal already closed':
      return new DealNotOpenError(DCADealStatusEnum.closed);
    case 'Deal already canceled':
      return new DealNotOpenError(DCADealStatusEnum.canceled);
    // Backends older than the two answers above report every finished deal
    // this way; either way the deal is not open and must leave the list.
    case 'Deal not found':
      return new DealNotOpenError(null);
    default:
      return null;
  }
}

/** Drop a deal the server says is not open, then refetch every deal list. */
function settleDealNotOpen(
  botId: string,
  dealId: string,
  error: DealNotOpenError
) {
  if (error.endedAs) {
    markDealEnded(botId, dealId, error.endedAs);
  } else {
    useDealStore.getState().removeDeal(botId, dealId);
    removeDealFromListCaches(dealId, DEAL_LIST_QUERY_KEYS);
  }
  requestDealResync('close answered: deal not open');
}

export function isDealNotOpenError(error: unknown): error is DealNotOpenError {
  return error instanceof DealNotOpenError;
}

/**
 * Toast for a failed close or cancel. A deal that had already ended is news,
 * not a failure: the list was out of date and has been repaired.
 */
export function toastDealCloseError(error: unknown, fallback: string): void {
  if (error instanceof DealNotOpenError) {
    toast.info(error.message);
  } else {
    toast.error(fallback);
  }
}

// Hook for closing DCA deals
export function useCloseDCADeal() {
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, CloseDealInput>({
    mutationFn: async ({ dealId, type, botId, execution, limitPrice }) => {
      logger.info('[useCloseDCADeal] Closing DCA deal:', { dealId, type });

      const { query, variables } = botQueries.closeDCADeal({
        dealId,
        botId,
        type,
        ...(execution ? { execution } : {}),
        ...(limitPrice ? { limitPrice } : {}),
      });

      const response = await client.request<{
        closeDCADeal: DealResponse;
      }>(query, variables);

      if (response.closeDCADeal.status !== 'OK') {
        throw (
          dealNotOpenFromReason(response.closeDCADeal.reason) ??
          new Error(response.closeDCADeal.reason || 'Failed to close deal')
        );
      }

      return response.closeDCADeal;
    },
    onSuccess: (data, variables) => {
      logger.info('[useCloseDCADeal] DCA deal closed successfully:', {
        dealId: variables.dealId,
        type: variables.type,
        response: data,
      });
      optimisticallyMarkDealClosed(
        variables.botId,
        variables.dealId,
        variables.type
      );
    },
    onError: (error, variables) => {
      if (error instanceof DealNotOpenError) {
        settleDealNotOpen(variables.botId, variables.dealId, error);
      }
      logger.error('[useCloseDCADeal] Failed to close DCA deal:', {
        dealId: variables.dealId,
        type: variables.type,
        error: error.message,
      });
    },
  });
}

interface UseAdjustFundsOptions {
  /**
   * Suppress this mutation's own per-deal toasts. Bulk callers await every
   * deal and report a single aggregated result, so without this one bulk
   * action would fire one toast per selected deal.
   */
  silent?: boolean;
}

// Hook for adjusting funds in DCA deals
export function useAdjustFunds(options?: UseAdjustFundsOptions) {
  const silent = options?.silent ?? false;
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, AdjustFundsInput>({
    // The single-deal call sites fire this mutation without awaiting it, so
    // surface failures through the global error net rather than at the call
    // site. Silent (bulk) callers report their own aggregate instead.
    ...(silent ? {} : { meta: { errorToast: true } }),
    mutationFn: async (input) => {
      logger.info('[useAdjustFunds] Adjust DCA Deals funds:', input);

      const { mode, settings, ...rest } = input;

      const { query, variables } =
        mode === 'add'
          ? dealQueries.addDealFunds({ ...rest, ...settings })
          : dealQueries.reduceDealFunds({ ...rest, ...settings });

      const response = await client.request<{
        addDealFunds?: DealResponse;
        reduceDealFunds?: DealResponse;
      }>(query, variables);

      if (mode === 'add') {
        if (response.addDealFunds?.status !== 'OK') {
          throw new Error(
            response.addDealFunds?.reason || 'Failed to add funds'
          );
        } else {
          return response.addDealFunds;
        }
      }
      if (mode === 'reduce') {
        if (response.reduceDealFunds?.status !== 'OK') {
          throw new Error(
            response.reduceDealFunds?.reason || 'Failed to reduce funds'
          );
        } else {
          return response.reduceDealFunds;
        }
      }

      return { status: 'NOTOK', reason: 'Invalid operation' };
    },
    // Before the request: a refusal the engine makes at once can be pushed
    // over the socket before this request's own response arrives.
    onMutate: (variables) => {
      watchFundsRequest(variables.botId, variables.mode);
    },
    onSuccess: (response, variables) => {
      logger.info('[useAdjustFunds] Adjust-funds request accepted:', {
        dealId: variables.dealId,
        mode: variables.mode,
        response,
      });
      if (silent) {
        return;
      }
      // The OK response only means the request was QUEUED — the order is
      // placed on the exchange later and may still be rejected there (that
      // rejection arrives asynchronously as a `bot sends message`, which
      // LiveMessageToaster shows as this request's outcome). So echo the backend's "scheduled"
      // message instead of implying the funds already moved.
      const scheduledMsg =
        typeof response?.data === 'string' && response.data.trim()
          ? response.data
          : variables.mode === 'add'
            ? 'Add funds scheduled'
            : 'Reduce funds scheduled';
      toast.info(scheduledMsg);
    },
    onError: (error, variables) => {
      logger.error('[useCloseDCADeal] Failed to adjust funds in DCA deal:', {
        dealId: variables.dealId,
        mode: variables.mode,
        error: error.message,
      });
    },
  });
}

/**
 * Fill a DCA deal's next DCA order now, at market, rather than waiting for
 * price (or its indicator signal) to reach it. The deal books it as that level
 * and carries on with the next one at its original price.
 * https://community.gainium.io/t/execute-next-dca-manually/5072
 *
 * Like adjust-funds this is a QUEUED request: an OK response means the engine
 * accepted it, not that the order filled. The fill (or the exchange's refusal)
 * arrives later over the websocket.
 */
export function useExecuteNextDca() {
  const { tokens } = useAuthStore();

  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, ExecuteNextDcaInput>({
    meta: { errorToast: true },
    mutationFn: async (input) => {
      logger.info('[useExecuteNextDca] Executing next DCA level:', input);

      const { query, variables } = dealQueries.executeNextDca(input);

      const response = await client.request<{
        executeNextDca: DealResponse;
      }>(query, variables);

      if (response.executeNextDca?.status !== 'OK') {
        throw new Error(
          response.executeNextDca?.reason || 'Failed to execute the next DCA'
        );
      }

      return response.executeNextDca;
    },
    onSuccess: (response, variables) => {
      logger.info('[useExecuteNextDca] Request accepted:', {
        dealId: variables.dealId,
        expectedLevel: variables.expectedLevel,
        response,
      });
      // Echo the backend's "scheduled" wording rather than implying the level
      // already filled — same reasoning as useAdjustFunds.
      const scheduledMsg =
        typeof response?.data === 'string' && response.data.trim()
          ? response.data
          : 'Execute next DCA scheduled';
      toast.info(scheduledMsg);
    },
    onError: (error, variables) => {
      logger.error('[useExecuteNextDca] Failed to execute next DCA level:', {
        dealId: variables.dealId,
        error: error.message,
      });
    },
  });
}

export type RestartDealInput = {
  dealId: string;
  botId: string;
  combo?: boolean;
};

/**
 * Restart one deal: cancel and re-place its DCA orders and take profit,
 * like the bot's Restart but without touching the bot's other deals.
 * https://community.gainium.io/t/restart-option-for-individual-deals/5302
 *
 * QUEUED like execute-next-DCA: OK means the engine accepted it; the new
 * orders (or the exchange's refusal) arrive over the websocket.
 */
export function useRestartDeal(options?: { silent?: boolean }) {
  // Silent: bulk callers await every deal and report one aggregate instead of
  // a toast per deal.
  const silent = options?.silent ?? false;
  const { tokens } = useAuthStore();

  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, RestartDealInput>({
    ...(silent ? {} : { meta: { errorToast: true } }),
    mutationFn: async (input) => {
      logger.info('[useRestartDeal] Restarting deal:', input);

      const { query, variables } = dealQueries.restartDeal(input);

      const response = await client.request<{
        restartDeal: DealResponse;
      }>(query, variables);

      if (response.restartDeal?.status !== 'OK') {
        throw new Error(
          response.restartDeal?.reason || 'Failed to restart the deal'
        );
      }

      return response.restartDeal;
    },
    onSuccess: (response) => {
      if (silent) {
        return;
      }
      toast.info(
        typeof response?.data === 'string' && response.data.trim()
          ? response.data
          : 'Deal restart scheduled'
      );
    },
    onError: (error, variables) => {
      logger.error('[useRestartDeal] Failed to restart deal:', {
        dealId: variables.dealId,
        error: error.message,
      });
    },
  });
}

// Hook for closing Combo deals
export function useCloseComboDeal() {
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );
  return useMutation<DealResponse, Error, CloseDealInput>({
    mutationFn: async ({ dealId, type, botId, execution, limitPrice }) => {
      logger.info('[useCloseComboDeal] Closing Combo deal:', { dealId, type });

      const { query, variables } = botQueries.closeComboDeal({
        dealId,
        botId,
        type,
        ...(execution ? { execution } : {}),
        ...(limitPrice ? { limitPrice } : {}),
      });

      const response = await client.request<{
        closeComboDeal: DealResponse;
      }>(query, variables);

      if (response.closeComboDeal.status !== 'OK') {
        throw (
          dealNotOpenFromReason(response.closeComboDeal.reason) ??
          new Error(
            response.closeComboDeal.reason || 'Failed to close combo deal'
          )
        );
      }

      return response.closeComboDeal;
    },
    onSuccess: (data, variables) => {
      logger.info('[useCloseComboDeal] Combo deal closed successfully:', {
        dealId: variables.dealId,
        type: variables.type,
        response: data,
      });
      optimisticallyMarkDealClosed(
        variables.botId,
        variables.dealId,
        variables.type
      );
    },
    onError: (error, variables) => {
      if (error instanceof DealNotOpenError) {
        settleDealNotOpen(variables.botId, variables.dealId, error);
      }
      logger.error('[useCloseComboDeal] Failed to close combo deal:', {
        dealId: variables.dealId,
        type: variables.type,
        error: error.message,
      });
    },
  });
}

// Hook for closing Multi-Pair DCA deals
export function useCloseMultiPairDeal() {
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );
  return useMutation<DealResponse, Error, CloseDealInput>({
    mutationFn: async ({ dealId, type }) => {
      logger.info('[useCloseMultiPairDeal] Closing Multi-Pair deal:', {
        dealId,
        type,
      });

      const { query, variables } = botQueries.closeMultiPairDCADeal({
        dealId,
        type,
      });

      const response = await client.request<{
        closeMultiPairDCADeal: DealResponse;
      }>(query, variables);

      if (response.closeMultiPairDCADeal.status !== 'OK') {
        throw new Error(
          response.closeMultiPairDCADeal.reason ||
            'Failed to close multi-pair deal'
        );
      }

      return response.closeMultiPairDCADeal;
    },
    onSuccess: (data, variables) => {
      logger.info(
        '[useCloseMultiPairDeal] Multi-Pair deal closed successfully:',
        {
          dealId: variables.dealId,
          type: variables.type,
          response: data,
        }
      );
      optimisticallyMarkDealClosed(
        variables.botId,
        variables.dealId,
        variables.type
      );
    },
    onError: (error, variables) => {
      logger.error('[useCloseMultiPairDeal] Failed to close multi-pair deal:', {
        dealId: variables.dealId,
        type: variables.type,
        error: error.message,
      });
    },
  });
}

interface RestoreDealInput {
  dealId: string;
  botId: string;
}

/**
 * Restore a canceled DCA or terminal deal: the backend re-adopts the deal's
 * existing (still on-exchange) position as a fresh bare terminal deal — no DCA,
 * take-profit or stop-loss. The original canceled deal stays canceled; a new
 * active terminal deal appears, so we just invalidate the list caches to pull
 * it in (nothing to optimistically remove).
 */
export function useRestoreDeal() {
  const { tokens } = useAuthStore();

  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, RestoreDealInput>({
    mutationFn: async ({ dealId, botId }) => {
      logger.info('[useRestoreDeal] Restoring deal:', { dealId, botId });

      const { query, variables } = dealQueries.restoreDeal({ dealId, botId });

      const response = await client.request<{
        restoreDeal: DealResponse;
      }>(query, variables);

      if (response.restoreDeal.status !== 'OK') {
        throw new Error(
          response.restoreDeal.reason || 'Failed to restore deal'
        );
      }

      return response.restoreDeal;
    },
    onSuccess: (data, variables) => {
      logger.info('[useRestoreDeal] Deal restored', {
        dealId: variables.dealId,
        botId: variables.botId,
        response: data,
      });
      invalidateListCaches(DEAL_LIST_QUERY_KEYS);
    },
    onError: (error, variables) => {
      logger.error('[useRestoreDeal] Failed to restore deal', {
        dealId: variables.dealId,
        botId: variables.botId,
        error: error.message,
      });
    },
  });
}

export function useMoveDealToTerminal() {
  const { tokens } = useAuthStore();

  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, MoveDealToTerminalInput>({
    mutationFn: async ({ dealId, botId, combo }) => {
      logger.info('[useMoveDealToTerminal] Moving deal to terminal:', {
        dealId,
        botId,
        combo,
      });

      const { query, variables } = dealQueries.moveDealToTerminal({
        dealId,
        botId,
        combo,
      });

      const response = await client.request<{
        moveDealToTerminal: DealResponse;
      }>(query, variables);

      if (response.moveDealToTerminal.status !== 'OK') {
        throw new Error(
          response.moveDealToTerminal.reason ||
            'Failed to move deal to terminal'
        );
      }

      return response.moveDealToTerminal;
    },
    onSuccess: (data, variables) => {
      logger.info('[useMoveDealToTerminal] Deal moved to terminal', {
        dealId: variables.dealId,
        botId: variables.botId,
        response: data,
      });
      // The deal is no longer one of this bot's deals (it now lives under
      // terminal), so drop it from the bot's list immediately. Capture its
      // updateTime first so the tombstone can arbitrate a stale cached replay.
      const existing = useDealStore
        .getState()
        .getDeal(variables.botId, variables.dealId);
      useDealStore.getState().removeDeal(variables.botId, variables.dealId);
      // Unlike a close, moving to terminal does NOT change the deal's status,
      // so a stale active-list replay would still carry the pre-move status.
      // Record the tombstone with a sentinel status that no real deal status
      // can equal — otherwise consultDealTombstone's status-equality accept
      // branch would treat the stale replay as a harmless echo and resurrect
      // the moved deal. A genuinely newer server update still clears the
      // tombstone via the updateTime branch.
      recordDealTombstone(
        variables.botId,
        variables.dealId,
        'moved-to-terminal',
        existing?.updateTime ?? 0
      );
      removeDealFromListCaches(variables.dealId, DEAL_LIST_QUERY_KEYS);
      invalidateListCaches(DEAL_LIST_QUERY_KEYS);
    },
    onError: (error, variables) => {
      logger.error('[useMoveDealToTerminal] Failed to move deal to terminal', {
        dealId: variables.dealId,
        botId: variables.botId,
        error: error.message,
      });
    },
  });
}

export interface SplitDealInput {
  botId: string;
  dealId: string;
  pieces: { share: number; avgPrice: number }[];
  copyExits: boolean;
}

/**
 * Split an open terminal deal into several terminal deals (main-app spec 447).
 * The deal itself ends (cancelled, its coins kept) and the new deals take its
 * place, so it is dropped from the lists the same way a move to terminal is.
 */
export function useSplitDeal() {
  const { tokens } = useAuthStore();
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);
  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, SplitDealInput>({
    mutationFn: async (input) => {
      const { query, variables } = dealQueries.splitDCADeal(input);
      const response = await client.request<{ splitDCADeal: DealResponse }>(
        query,
        variables
      );
      if (response.splitDCADeal.status !== 'OK') {
        throw new Error(response.splitDCADeal.reason || 'Failed to split deal');
      }
      return response.splitDCADeal;
    },
    onSuccess: (_data, variables) => {
      const existing = useDealStore
        .getState()
        .getDeal(variables.botId, variables.dealId);
      useDealStore.getState().removeDeal(variables.botId, variables.dealId);
      recordDealTombstone(
        variables.botId,
        variables.dealId,
        'split',
        existing?.updateTime ?? 0
      );
      removeDealFromListCaches(variables.dealId, DEAL_LIST_QUERY_KEYS);
      invalidateListCaches(DEAL_LIST_QUERY_KEYS);
    },
    onError: (error, variables) => {
      logger.error('[useSplitDeal] Failed to split deal', {
        dealId: variables.dealId,
        botId: variables.botId,
        error: error.message,
      });
    },
  });
}

/**
 * Best-effort cleanup of the now-empty terminal bot a deal was moved out of.
 *
 * The backend schedules the merge on the target bot's worker and only cancels
 * the source (terminal) deal a moment later, so `deleteBot` may briefly report
 * "Cannot delete bot with active deal" — retry a few times, then give up. An
 * empty terminal bot has no open deals and is invisible in the terminal view,
 * so a leftover is harmless (deleting it only ever soft-deletes the already
 * cancelled original deal; the freshly adopted deal lives under the target
 * bot's id and is never touched).
 */
async function cleanupOrphanTerminalBot(
  client: GraphQLClient,
  botId: string
): Promise<void> {
  const { query, variables } = botQueries.deleteBot({
    id: botId,
    type: BotTypesEnum.dca,
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    try {
      const result = await client.request<{ deleteBot: DealResponse }>(
        query,
        variables
      );
      if (result.deleteBot.status === 'OK') {
        logger.info('[useMoveDealToBot] Orphan terminal bot deleted', { botId });
        return;
      }
      logger.info(
        '[useMoveDealToBot] Orphan terminal bot not yet deletable, will retry',
        { botId, reason: result.deleteBot.reason }
      );
    } catch (error) {
      logger.warn('[useMoveDealToBot] deleteBot attempt failed', {
        botId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  logger.warn(
    '[useMoveDealToBot] Gave up deleting orphan terminal bot (harmless; it is empty and hidden)',
    { botId }
  );
}

/**
 * Move a terminal deal into an existing DCA bot — the inverse of
 * {@link useMoveDealToTerminal}.
 *
 * There is no dedicated backend mutation for this. We reuse `mergeDeals`, which
 * adopts the deal's live position into the target bot (recomputed from the
 * deal's filled orders, with TP/SL/DCA reset to the target bot's policy) and
 * cancels the original terminal deal — exactly the safe "land the position in
 * the bot, bare" behaviour. The now-empty terminal bot is then best-effort
 * deleted.
 *
 * Mirrors `useMoveDealToTerminal`'s optimistic store cleanup so the moved deal
 * isn't resurrected by a stale cached websocket replay (its status doesn't
 * change in a way the tombstone's updateTime branch would catch, so we use a
 * sentinel status).
 */
export function useMoveDealToBot() {
  const { tokens } = useAuthStore();

  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<DealResponse, Error, MoveDealToBotInput>({
    mutationFn: async ({ dealId, targetBotId, sourceBotId, targetDealId }) => {
      logger.info('[useMoveDealToBot] Moving terminal deal to bot:', {
        dealId,
        targetBotId,
        sourceBotId,
        targetDealId,
      });

      if (targetDealId) {
        // Single-position bot with an open deal on this pair: fold the
        // terminal deal into that position (spec 139 §5.2.1).
        const adopted = await adoptDeals(client, {
          botId: targetBotId,
          targetDealId,
          dealIds: [dealId],
        });
        void cleanupOrphanTerminalBot(client, sourceBotId);
        return adopted as DealResponse;
      }

      const { query, variables } = dealQueries.mergeDeals({
        botId: targetBotId,
        dealIds: [dealId],
      });

      const response = await client.request<{
        mergeDeals: DealResponse;
      }>(query, variables);

      if (response.mergeDeals.status !== 'OK') {
        throw new Error(
          response.mergeDeals.reason || 'Failed to move deal to bot'
        );
      }

      // Fire-and-forget: reap the empty terminal bot once the merge settles.
      // Never blocks (or fails) the move itself.
      void cleanupOrphanTerminalBot(client, sourceBotId);

      return response.mergeDeals;
    },
    onSuccess: (data, variables) => {
      logger.info('[useMoveDealToBot] Deal moved to bot', {
        dealId: variables.dealId,
        targetBotId: variables.targetBotId,
        response: data,
      });
      // The deal no longer lives under the terminal bot — drop it from the
      // terminal scope immediately. Capture updateTime first so the tombstone
      // can arbitrate a stale cached replay.
      const existing = useDealStore
        .getState()
        .getDeal(variables.sourceBotId, variables.dealId);
      useDealStore.getState().removeDeal(variables.sourceBotId, variables.dealId);
      recordDealTombstone(
        variables.sourceBotId,
        variables.dealId,
        'moved-to-bot',
        existing?.updateTime ?? 0
      );
      removeDealFromListCaches(variables.dealId, DEAL_LIST_QUERY_KEYS);
      invalidateListCaches(DEAL_LIST_QUERY_KEYS);
    },
    onError: (error, variables) => {
      logger.error('[useMoveDealToBot] Failed to move deal to bot', {
        dealId: variables.dealId,
        targetBotId: variables.targetBotId,
        error: error.message,
      });
    },
  });
}

export type ChangeDealInput = {
  botId: string;
  dealId: string;
  // Wire-shaped, not form-shaped: `ordersCount`/`activeOrdersCount` are `Int`
  // on main-app's deal-settings input sets. See `DealSettingsInput`.
  settings: DealSettingsInput;
};
export type UseEditDealOptions = ChangeDealInput & {
  type: BotTypesEnum;
  terminal?: boolean;
};
export type ResetDealInput = { botId: string; dealId: string };
export type UseResetDealOptions = ResetDealInput & {
  type: BotTypesEnum;
  terminal?: boolean;
  // Same shape the edit mutation carries; kept local to the optimistic store
  // merge (resetDealSettings sends only botId/dealId over the wire).
  originalSettings: DealSettingsInput;
};
type EditOptions = {
  onSuccess?: () => void;
  onError?: (e: Error) => void;
};
// Hook for reseting deals
export function useResetDeal(options?: EditOptions) {
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<EditDealResponse, Error, UseResetDealOptions>({
    mutationFn: async ({ dealId, type, botId }) => {
      logger.info('[useResetDeal] Resetting deal:', { dealId, type });
      const q =
        type === BotTypesEnum.dca
          ? dealQueries.resetDealSettings
          : dealQueries.resetComboDealSettings;
      const { query, variables } = q({
        dealId,
        botId,
      });

      if (type === BotTypesEnum.dca) {
        const response = await client.request<{
          resetDealSettings: EditDealResponse;
        }>(query, variables);

        if (response.resetDealSettings.status !== 'OK') {
          throw new Error(
            response.resetDealSettings.reason || 'Failed to change deal'
          );
        }

        return response.resetDealSettings;
      }

      const response = await client.request<{
        resetComboDealSettings: EditDealResponse;
      }>(query, variables);

      if (response.resetComboDealSettings.status !== 'OK') {
        throw new Error(
          response.resetComboDealSettings.reason || 'Failed to change deal'
        );
      }

      return response.resetComboDealSettings;
    },
    onSuccess: (_, { dealId, botId, originalSettings, type, terminal }) => {
      const get = useDealStore.getState().getDeal(botId, dealId);
      if (get) {
        useDealStore.getState().updateDeal(
          botId,
          {
            ...get,
            // See the matching note in useEditDeal's onSuccess: the deal's
            // `ordersCount`/`activeOrdersCount` really are numbers at runtime,
            // `DCADealsSettings` just inherits the form's string label.
            settings: {
              ...get.settings,
              ...originalSettings,
            } as DCADealsSettings,
          },
          type === BotTypesEnum.combo ? 'combo' : terminal ? 'terminal' : 'dca'
        );
      }
      options?.onSuccess?.();
    },
    onError: (e) => {
      options?.onError?.(e);
    },
  });
}

// Hook for editing deals
export function useEditDeal(options?: EditOptions) {
  const { tokens } = useAuthStore();

  // Get the paper context from the UI store (live/paper trading mode)
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const client = new GraphQLClient(
    import.meta.env['VITE_API_ENDPOINT'],
    tokens?.accessToken,
    !isLiveTrading
  );

  return useMutation<EditDealResponse, Error, UseEditDealOptions>({
    mutationFn: async ({ dealId, type, botId, settings }) => {
      logger.info('[useEditDeal] Editing deal:', { dealId, type });
      const q =
        type === BotTypesEnum.dca
          ? dealQueries.changeDCADealSettings
          : dealQueries.changeComboDealSettings;
      const { query, variables } = q({
        dealId,
        botId,
        settings,
      });

      if (type === BotTypesEnum.dca) {
        const response = await client.request<{
          changeDCADealSettings: EditDealResponse;
        }>(query, variables);

        if (response.changeDCADealSettings.status !== 'OK') {
          throw new Error(
            response.changeDCADealSettings.reason || 'Failed to change deal'
          );
        }

        return response.changeDCADealSettings;
      }

      const response = await client.request<{
        changeComboDealSettings: EditDealResponse;
      }>(query, variables);

      if (response.changeComboDealSettings.status !== 'OK') {
        throw new Error(
          response.changeComboDealSettings.reason || 'Failed to change deal'
        );
      }

      return response.changeComboDealSettings;
    },
    onSuccess: (_, { dealId, botId, settings, type, terminal }) => {
      const get = useDealStore.getState().getDeal(botId, dealId);
      if (get) {
        useDealStore.getState().updateDeal(
          botId,
          {
            ...get,
            // `DCADealsSettings` labels `ordersCount`/`activeOrdersCount` as
            // `string` only because it picks from the form-shaped
            // `DCABotSettings`; a deal read back over GraphQL carries them as
            // numbers (`Int`), which is also what we just sent. The merge is
            // right at runtime — only the label is off — and widening the
            // shared bot-settings type would ripple through the whole bot
            // form, so keep the cast on this optimistic store write.
            settings: { ...get.settings, ...settings } as DCADealsSettings,
          },
          type === BotTypesEnum.combo ? 'combo' : terminal ? 'terminal' : 'dca'
        );
      }
      options?.onSuccess?.();
    },
    onError: (e) => {
      options?.onError?.(e);
    },
  });
}

// Generic deal management hook
export function useDealActions() {
  const closeDCA = useCloseDCADeal();
  const closeCombo = useCloseComboDeal();
  const closeMultiPair = useCloseMultiPairDeal();

  const closeDeal = async (
    dealId: string,
    botId: string,
    type: CloseDCATypeEnum,
    dealType: 'dca' | 'combo' | 'multiPair' = 'dca'
  ) => {
    switch (dealType) {
      case 'dca':
        return closeDCA.mutateAsync({ dealId, botId, type });
      case 'combo':
        return closeCombo.mutateAsync({ dealId, botId, type });
      case 'multiPair':
        return closeMultiPair.mutateAsync({ dealId, botId, type });
      default:
        throw new Error(`Unknown deal type: ${dealType}`);
    }
  };

  return {
    closeDeal,
    closeDCADeal: closeDCA.mutateAsync,
    closeComboDeal: closeCombo.mutateAsync,
    closeMultiPairDeal: closeMultiPair.mutateAsync,
    isLoading:
      closeDCA.isPending || closeCombo.isPending || closeMultiPair.isPending,
    error: closeDCA.error || closeCombo.error || closeMultiPair.error,
  };
}
