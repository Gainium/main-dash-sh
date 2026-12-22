import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { toast } from '@/lib/toast';
import { logger } from '@/lib/loggerInstance';
import { isReadOnly } from '@/lib/demoMode';
import { IS_CLOUD } from '@/config/mode';
import {
  isPanicCloseAvailable,
  openPanicClose,
} from '@/lib/extensions/panicClose';
import { stageDuplicateToOtherMode } from '@/hooks/useBotConfigPreload';
import { usePaperContext } from '@/hooks/usePaperContext';
import { useBaseFundingAccess } from '@/hooks/useBaseFundingAccess';
import { useUIStore } from '@/stores/uiStore';
import { useStarredBotsStore } from '@/stores/starredBotsStore';
import {
  transitionLabel,
  useBotTransition,
} from '@/stores/live/botStatusTransitions';
import {
  chooseStatusDialog,
  isHedgeKind,
  type BotActionContext,
  type BotActionId,
  type BotFormActionContext,
  type BotRef,
} from '@/features/bots/actions/botActions';
import {
  buildBotBacktestRoute,
  buildBotCloneRoute,
  buildBotEditRoute,
  buildBotListRoute,
  buildBotViewRoute,
  signalBotEditRoute,
  signalBotViewRoute,
} from '@/utils/bots/navigation';
import { getTargetStatus } from '@/utils/botStatusUtils';
import {
  BotTypesEnum,
  CloseDCATypeEnum,
  CloseGRIDTypeEnum,
  type ActionsEnum,
  type BotStatus,
  type BuyTypeEnum,
  type StrategyEnum,
} from '@/types';
import {
  useBotArchive,
  useBotDelete,
  useBotRestart,
  useBotStatusToggle,
} from './useBotMutations';

/**
 * The single runner for bot actions.
 *
 * WHICH actions a bot offers (and when they are disabled) is decided by the
 * registry in `features/bots/actions/botActions.ts`; this hook EXECUTES them:
 * navigation, the lifecycle mutations, the confirmation modals' state and the
 * toasts. Every surface — cards, rows, the drawer, the bot form footer and
 * the hedge edit page — runs actions through here, so a status change, a
 * clone or an archive behaves the same wherever it was clicked.
 *
 *   const actions = useBotActions(toBotRef(bot, 'grid'));
 *   <BotActionsMenuItems actions={actions} surface="card" />
 *   <BotActionsModals {...actions.modalProps} />
 *
 * Surface-only actions (the form's import/export, reset, share-access and
 * funds dialogs) are supplied through `handlers`; a handler also overrides a
 * runner action (the drawer's caller-supplied edit/clone).
 */
export interface UseBotActionsOptions {
  /** Share-link visitor / someone else's bot: locks mutating actions. */
  viewOnly?: boolean;
  /**
   * Show the post-delete success modal. Surfaces that close themselves
   * after a delete can pass `false`.
   * @default true
   */
  showSuccessModal?: boolean;
  /** Set by the bot form surfaces; enables the form-only actions. */
  form?: BotFormActionContext;
  /** Share id carried into the backtest route (share-link visitors). */
  shareId?: string;
  handlers?: Partial<Record<BotActionId, () => void>>;
  /**
   * Called once the bot is deleted: after the success modal is dismissed, or
   * right away without it. A surface that shows the bot (the detail drawer)
   * closes itself here instead of staying open on a bot that is gone.
   */
  onDeleted?: () => void;
}

/** A start/stop request, with the options the stop/start dialogs collect. */
export interface BotStatusChangePayload {
  nextStatus: BotStatus;
  closeType?: CloseDCATypeEnum;
  closeGridType?: CloseGRIDTypeEnum;
  cancelPartiallyFilled?: boolean;
  buyType?: BuyTypeEnum;
  buyCount?: string;
  buyAmount?: number;
  /** Hedge start: the action each leg starts with (hedge start dialog). */
  hedgeConfig?: { [x in StrategyEnum]: ActionsEnum };
  /**
   * No confirmation toast when the server reports the new status. Failures
   * and timeouts still toast.
   */
  silent?: boolean;
}

export interface BotActionsModalProps {
  botName: string;
  status: BotStatus;
  botType: BotTypesEnum;

  statusModalOpen: boolean;
  onStatusModalOpenChange: (open: boolean) => void;
  onConfirmStatusChange: (
    closeType?: string,
    cancelPartiallyFilled?: boolean
  ) => void;
  hasActiveDeals: boolean;
  statusPending: boolean;
  gridFutures?: boolean;
  gridHasOpenPosition?: boolean;
  gridIsShort?: boolean;

  deleteModalOpen: boolean;
  onDeleteModalOpenChange: (open: boolean) => void;
  onConfirmDelete: () => void | Promise<void>;
  deletePending: boolean;
  deleteTitle: string;
  deleteDescription: string;
  deleteActiveDeals: number;
  deleteTotalValue: number;
  deleteCurrency: string;
  deleteLastActivity: string;

  successModalOpen: boolean;
  onSuccessModalOpenChange: (open: boolean) => void;
  successType: 'clone' | 'delete';
  successNewItemId?: string;

  /**
   * Hedge start dialog (a hedge bot with a spot leg): the per-leg start
   * action. Absent for other bots, and for futures hedges (plain start).
   */
  hedgeStart?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    combo: boolean;
    /** The hedge wrapper (`{ bots: [long, short] }`). */
    hedge: unknown;
    onConfirm: (hedgeConfig: { [x in StrategyEnum]: ActionsEnum }) => void;
  };

  /** Reverse (futures DCA / combo). Absent for other bots. */
  reverse?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    botId: string;
    botType: 'dca' | 'combo';
    quoteAsset?: string;
    baseAsset?: string;
  };
}

export interface BotActionsController {
  /** The bot the actions target (paper flag resolved to the current mode). */
  bot: BotRef;
  /** Gating context the registry resolves items against. */
  ctx: BotActionContext;
  /** Run an action by id. Stable across renders. */
  run: (id: BotActionId) => void;
  /** Start/stop without a dialog (the caller already collected options). */
  changeStatus: (payload: BotStatusChangePayload) => void;
  /** A status request is in flight, or the server has not confirmed it yet. */
  statusPending: boolean;
  /** "Starting…" / "Stopping…" while the server has not confirmed. */
  statusPendingLabel?: string;
  modalProps: BotActionsModalProps;
}

/** Base asset of a DCA / combo bot payload (raw or list-transformed). */
const baseAssetOf = (raw: unknown): string | undefined => {
  const symbol = (raw as { symbol?: unknown } | undefined)?.symbol;
  if (Array.isArray(symbol)) {
    return (symbol[0] as { value?: { baseAsset?: string } } | undefined)?.value
      ?.baseAsset;
  }
  return (symbol as { baseAsset?: string } | undefined)?.baseAsset;
};

const HEDGE_DELETE_TITLE = 'Delete hedge bot';
const HEDGE_DELETE_DESCRIPTION =
  'Are you sure you want to delete this hedge bot? Both legs will be removed. This action cannot be undone.';
const SIGNAL_DELETE_TITLE = 'Delete Signal Bot';
const DELETE_TITLE = 'Delete Bot';
const DELETE_DESCRIPTION =
  'Are you sure you want to delete this bot? This action cannot be undone.';

/**
 * Delete confirmation copy. A Signal Bot is a hedge container underneath, but
 * its user never sees the hedge or its two legs: plain copy, Signal Bot title.
 */
export const botDeleteCopy = (
  bot: Pick<BotRef, 'kind' | 'signal'>
): { title: string; description: string } => {
  if (bot.signal) {
    return { title: SIGNAL_DELETE_TITLE, description: DELETE_DESCRIPTION };
  }
  return isHedgeKind(bot.kind)
    ? { title: HEDGE_DELETE_TITLE, description: HEDGE_DELETE_DESCRIPTION }
    : { title: DELETE_TITLE, description: DELETE_DESCRIPTION };
};

export function useBotActions(
  inputBot: BotRef,
  options: UseBotActionsOptions = {}
): BotActionsController {
  const {
    viewOnly = false,
    showSuccessModal = true,
    form,
    shareId,
    handlers,
    onDeleted,
  } = options;
  // Read through a ref: a fresh callback each render must not churn the
  // memoized controller.
  const onDeletedRef = useRef(onDeleted);
  onDeletedRef.current = onDeleted;
  // A delete succeeded and its success modal is still up.
  const deletedPendingRef = useRef(false);

  const navigate = useNavigate();
  const { setLiveTrading } = usePaperContext();
  const isPaperTrading = !useUIStore((s) => s.isLiveTrading);
  const toggleStarred = useStarredBotsStore((s) => s.toggleStarred);
  const starred = useStarredBotsStore((s) => s.starredBotIds.has(inputBot.id));

  const botType = inputBot.kind as BotTypesEnum;
  const statusToggleMutation = useBotStatusToggle(botType);
  const restartMutation = useBotRestart();
  const deleteMutation = useBotDelete();
  const archiveMutation = useBotArchive();

  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusModalStatus, setStatusModalStatus] = useState<string | null>(
    null
  );
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [successModalOpen, setSuccessModalOpen] = useState(false);
  const [reverseModalOpen, setReverseModalOpen] = useState(false);
  const [hedgeStartOpen, setHedgeStartOpen] = useState(false);

  // Without base funding access a spot hedge starts as it always did (no
  // hedge start dialog): the ref is resolved as a plain hedge.
  const baseFundingAccess = useBaseFundingAccess();

  // Bots listed on a page always belong to the current trading mode, which
  // is what "Duplicate to live/paper" switches away from.
  const bot = useMemo<BotRef>(() => {
    const moded =
      inputBot.paper === isPaperTrading
        ? inputBot
        : { ...inputBot, paper: isPaperTrading };
    return moded.hedge?.spot && !baseFundingAccess
      ? { ...moded, hedge: { spot: false } }
      : moded;
  }, [inputBot, isPaperTrading, baseFundingAccess]);

  // Pending from the click until the server reports the requested status
  // (not just until the API accepts it): Start/Stop stay disabled meanwhile.
  const transition = useBotTransition(bot.id);
  const requestPending = statusToggleMutation.isPending;
  const statusPending = requestPending || !!transition;
  // The engine's confirmation can beat the API response; the request's own
  // target names the direction until it returns.
  const requestTarget = statusToggleMutation.variables?.status;
  const statusPendingLabel = transition
    ? transitionLabel(transition.target)
    : requestPending && requestTarget
      ? transitionLabel(requestTarget === 'open' ? 'open' : 'closed')
      : undefined;
  const restartPending = restartMutation.isPending;
  const deletePending = deleteMutation.isPending;
  const archivePending = archiveMutation.isPending;

  const readOnly = isReadOnly();
  const ctx = useMemo<BotActionContext>(
    () => ({
      readOnly,
      viewOnly,
      starred,
      pending: {
        start: statusPending,
        stop: statusPending,
        restart: restartPending,
        delete: deletePending,
        archive: archivePending,
        unarchive: archivePending,
      },
      ...(statusPendingLabel ? { statusPendingLabel } : {}),
      ...(form ? { form } : {}),
      reverseAvailable: IS_CLOUD,
      panicCloseAvailable: isPanicCloseAvailable(),
    }),
    [
      readOnly,
      viewOnly,
      starred,
      statusPending,
      statusPendingLabel,
      restartPending,
      deletePending,
      archivePending,
      form,
    ]
  );

  // `useMutation` returns a fresh object every render, but its `mutate` /
  // `mutateAsync` are bound once and stable. The callbacks below read
  // everything through this ref, so `run` / `changeStatus` keep one identity
  // for the component's lifetime — memoised consumers (ResponsiveButtonRow
  // on the drawer and form footers) are not re-rendered by live ticks.
  const latest = useRef({
    bot,
    handlers,
    shareId,
    navigate,
    setLiveTrading,
    toggleStarred,
    statusToggleMutate: statusToggleMutation.mutate,
    restartMutate: restartMutation.mutate,
    archiveMutate: archiveMutation.mutate,
  });
  latest.current = {
    bot,
    handlers,
    shareId,
    navigate,
    setLiveTrading,
    toggleStarred,
    statusToggleMutate: statusToggleMutation.mutate,
    restartMutate: restartMutation.mutate,
    archiveMutate: archiveMutation.mutate,
  };

  const changeStatus = useCallback((payload: BotStatusChangePayload) => {
    const { bot: target, statusToggleMutate } = latest.current;
    const starting = payload.nextStatus === 'open';
    const isGrid = target.kind === 'grid';
    statusToggleMutate(
      {
        id: target.id,
        status: payload.nextStatus,
        // Grid threads the close decision through `closeGridType` (+ the
        // partially-filled flag); DCA/combo/hedge use `closeType`.
        ...(isGrid
          ? {
              closeGridType: payload.closeGridType,
              cancelPartiallyFilled: payload.cancelPartiallyFilled,
            }
          : payload.closeType
            ? { closeType: payload.closeType }
            : {}),
        ...(payload.buyType ? { buyType: payload.buyType } : {}),
        ...(payload.buyCount ? { buyCount: payload.buyCount } : {}),
        ...(payload.buyAmount !== undefined
          ? { buyAmount: payload.buyAmount }
          : {}),
        ...(starting && payload.hedgeConfig
          ? { hedgeConfig: payload.hedgeConfig }
          : {}),
        ...(target.name ? { name: target.name } : {}),
        notify: !payload.silent,
      },
      // Failures are toasted once, by the mutation itself (with the
      // backend's reason); a second toast here doubled every error. Success
      // is toasted when the server reports the new status
      // (botStatusTransitions), not when the API accepts the request.
      {
        onSuccess: () => {
          setStatusModalOpen(false);
          setHedgeStartOpen(false);
        },
      }
    );
  }, []);

  const openStatusModal = useCallback((open: boolean) => {
    if (open) setStatusModalStatus(latest.current.bot.status);
    setStatusModalOpen(open);
  }, []);

  const confirmStatusChange = useCallback(
    (closeType?: string, cancelPartiallyFilled?: boolean) => {
      const target = latest.current.bot;
      const nextStatus = getTargetStatus(target.status);
      changeStatus(
        target.kind === 'grid'
          ? {
              nextStatus,
              closeGridType: closeType as CloseGRIDTypeEnum | undefined,
              cancelPartiallyFilled,
            }
          : {
              nextStatus,
              closeType: closeType as CloseDCATypeEnum | undefined,
            }
      );
    },
    [changeStatus]
  );

  const confirmDelete = useCallback(async () => {
    const target = latest.current.bot;
    try {
      await deleteMutation.mutateAsync({
        id: target.id,
        type: target.kind as BotTypesEnum,
      });
      setDeleteModalOpen(false);
      if (showSuccessModal) {
        deletedPendingRef.current = true;
        setSuccessModalOpen(true);
      } else {
        onDeletedRef.current?.();
      }
    } catch (error) {
      // The mutation already surfaced a toast; keep the modal open so the
      // user can retry or cancel.
      logger.error('[useBotActions] Delete failed', error);
    }
    // `mutateAsync` is stable; the mutation object is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteMutation.mutateAsync, showSuccessModal]);

  const handleSuccessModalOpenChange = useCallback((open: boolean) => {
    setSuccessModalOpen(open);
    if (!open && deletedPendingRef.current) {
      deletedPendingRef.current = false;
      onDeletedRef.current?.();
    }
  }, []);

  const run = useCallback((id: BotActionId) => {
    const {
      bot: target,
      handlers: surfaceHandlers,
      shareId: targetShareId,
      navigate: go,
      setLiveTrading: switchMode,
      toggleStarred: toggleStar,
      restartMutate,
      archiveMutate,
    } = latest.current;
    const handler = surfaceHandlers?.[id];
    if (handler) {
      handler();
      return;
    }
    const type = target.kind as BotTypesEnum;

    switch (id) {
      case 'openNewTab':
        window.open(
          target.signal
            ? signalBotViewRoute(target.id)
            : buildBotViewRoute(type, target.id),
          '_blank'
        );
        return;
      case 'star':
        toggleStar(target.id);
        return;
      case 'start':
      case 'stop':
        // A hedge with a spot leg starts through the hedge start dialog
        // (per-leg action); everything else through the confirmation modal.
        if (
          id === 'start' &&
          chooseStatusDialog(target, 'confirm') === 'hedgeStart'
        ) {
          setHedgeStartOpen(true);
          return;
        }
        setStatusModalStatus(target.status);
        setStatusModalOpen(true);
        return;
      case 'panicClose':
        openPanicClose({
          kind: 'bots',
          bots: [{ botId: target.id, botType: target.kind }],
        });
        return;
      case 'restart':
        restartMutate(
          { id: target.id, type },
          // The mutation toasts a failure itself.
          {
            onSuccess: () =>
              toast.success(`Bot "${target.name}" restarted successfully`),
          }
        );
        return;
      case 'reverse':
        setReverseModalOpen(true);
        return;
      case 'edit':
        go(
          target.signal
            ? signalBotEditRoute(target.id)
            : buildBotEditRoute(type, target.id)
        );
        return;
      // Clone always opens the pre-filled create page, so the pair and
      // exchange stay editable before anything is saved.
      case 'clone':
        go(buildBotCloneRoute(type, target.id));
        return;
      case 'backtest':
        go(buildBotBacktestRoute(type, target.id, targetShareId));
        return;
      case 'shareConfig':
        void navigator.clipboard
          .writeText(JSON.stringify(target.raw ?? {}, null, 2))
          .then(() => toast.success('Configuration copied to clipboard'))
          .catch((error: unknown) => {
            logger.error('[useBotActions] Share config copy failed', error);
            toast.error('Failed to copy configuration');
          });
        return;
      // Stage the source bot's settings, switch to the other trading mode
      // and open that mode's create page for this bot type.
      case 'duplicateToOtherMode': {
        const toLive = target.paper;
        try {
          // The registry offers this for DCA / combo / grid bots only.
          stageDuplicateToOtherMode(
            type as BotTypesEnum.dca | BotTypesEnum.combo | BotTypesEnum.grid,
            (target.raw ?? {}) as { settings?: unknown; exchange?: string },
            toLive
          );
        } catch (error) {
          logger.error('[useBotActions] Failed to stage duplicate', error);
          toast.error('Failed to stage configuration');
          return;
        }
        switchMode(toLive);
        go(`${buildBotListRoute(type)}/new`);
        return;
      }
      // Archiving is reversible (un-archive rehydrates cold-stored history),
      // so there is no confirmation step.
      case 'archive':
      case 'unarchive':
        archiveMutate({ id: target.id, archive: id === 'archive', type });
        return;
      case 'delete':
        setDeleteModalOpen(true);
        return;
      case 'importExport':
      case 'resetDefaults':
      case 'shareAccess':
      case 'addFunds':
      case 'reduceFunds':
        logger.warn(`[useBotActions] "${id}" needs a surface handler`);
        return;
      default: {
        const unhandled: never = id;
        logger.warn('[useBotActions] Unhandled bot action', unhandled);
      }
    }
  }, []);

  const hedge = isHedgeKind(bot.kind);
  const confirmHedgeStart = useCallback(
    (hedgeConfig: { [x in StrategyEnum]: ActionsEnum }) =>
      changeStatus({ nextStatus: 'open', hedgeConfig }),
    [changeStatus]
  );
  const modalProps: BotActionsModalProps = {
    botName: bot.name,
    // The optimistic flip (and often the server's confirmation) lands while
    // the confirmation modal is still closing; keep it on the status it was
    // opened for, so a Start does not briefly read "Stop the bot … Stopping…".
    status: (statusModalStatus ?? bot.status) as BotStatus,
    botType,
    statusModalOpen,
    onStatusModalOpenChange: openStatusModal,
    onConfirmStatusChange: confirmStatusChange,
    hasActiveDeals: bot.activeDeals > 0,
    statusPending: requestPending,
    ...(bot.grid
      ? {
          gridFutures: bot.grid.futures,
          gridHasOpenPosition: bot.grid.hasOpenPosition,
          gridIsShort: bot.grid.isShort,
        }
      : {}),
    deleteModalOpen,
    onDeleteModalOpenChange: setDeleteModalOpen,
    onConfirmDelete: confirmDelete,
    deletePending,
    deleteTitle: botDeleteCopy(bot).title,
    deleteDescription: botDeleteCopy(bot).description,
    deleteActiveDeals: bot.activeDeals,
    deleteTotalValue: bot.totalValue,
    deleteCurrency: bot.currency,
    deleteLastActivity: bot.lastActivity,
    successModalOpen,
    onSuccessModalOpenChange: handleSuccessModalOpenChange,
    successType: 'delete',
    ...(hedge && bot.hedge?.spot
      ? {
          hedgeStart: {
            open: hedgeStartOpen,
            onOpenChange: setHedgeStartOpen,
            combo: bot.kind === 'hedgeCombo',
            hedge: bot.raw,
            onConfirm: confirmHedgeStart,
          },
        }
      : {}),
    ...(bot.reverse && (bot.kind === 'dca' || bot.kind === 'combo')
      ? {
          reverse: {
            open: reverseModalOpen,
            onOpenChange: setReverseModalOpen,
            botId: bot.id,
            botType: bot.kind,
            ...(bot.currency ? { quoteAsset: bot.currency } : {}),
            ...(baseAssetOf(bot.raw) ? { baseAsset: baseAssetOf(bot.raw) } : {}),
          },
        }
      : {}),
  };

  return {
    bot,
    ctx,
    run,
    changeStatus,
    statusPending,
    ...(statusPendingLabel ? { statusPendingLabel } : {}),
    modalProps,
  };
}
