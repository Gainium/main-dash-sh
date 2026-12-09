import {
  useBotFormBotVars,
  useBotFormContext,
  useBotFormEditing,
  useBotFormSelector,
  useBotFormStoreApi,
  type BotFormMode,
  type BotFormUpdateValue,
  type Fields,
} from '@/contexts/bots/form/BotFormProvider';
import {
  listedPairKeys,
  useBotFormQuery,
} from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import {
  prepareBacktestInput,
  useRunBacktest,
  type SSBinput,
} from '@/hooks/useBacktestMutations';
import { GraphQLHttpError } from '@/lib/api/GraphQLClient';
import {
  runBotFormAfterSave,
  validateBotFormExtensions,
} from '@/lib/extensions/botFormExtensions';
import { logger } from '@/lib/loggerInstance';
import { track as analyticsTrack } from '@/lib/analytics';
import { toast } from '@/lib/toast';
import {
  mapFormDataToPayload,
  type CreateDCABotPayload,
  type CreateGridBotPayload,
  type MapFormDataToPayloadOptions,
  type MapFormDataToPayloadResult,
  type MapGridFormDataToPayloadResult,
  type UpdateDCABotPayload,
} from '@/mappers/bots/dca/map-form-data-to-payload';
import {
  pairListChanged,
  stripUndeclaredUpdateFields,
} from '@/mappers/bots/dca/update-payload-denylist';
import { formatGridInitialPrice } from '@/mappers/bots/grid/map-grid-bot-settings-to-form-data';
import {
  BotTypesEnum,
  BuyTypeEnum,
  CloseConditionEnum,
  ExchangeIntervals,
  TerminalDealTypeEnum,
  type BotVars,
  type ExchangeInUser,
} from '@/types';
import type { BotFormData, BotFormErrors } from '@/types/bots/form';
import { mapDcaErrorMessageToField } from '@/utils/bots/dca/validation';
import { useCallback } from 'react';
import type { VarBindingPath } from '../global-variables/useBotVarBinding';

/** Spec 406: the list a DCA/Combo form follows, if any. */
const followListId = (formData: BotFormData): string | undefined =>
  formData.pairSource?.listId || undefined;

/**
 * Spec 406: an edit save sends `pairSource` beside the settings: the list to
 * follow, or null to stop following. A bot that never followed sends nothing.
 */
const applyPairSourceToUpdate = (
  upb: UpdateDCABotPayload,
  formData: BotFormData,
  bot: Bot
) => {
  const listId = followListId(formData);
  const stored = (bot as { pairSource?: { listId?: string } | null })
    .pairSource?.listId;
  if (listId) {
    (upb as Record<string, unknown>)['pairSource'] = { listId };
  } else if (stored) {
    (upb as Record<string, unknown>)['pairSource'] = null;
  }
};

interface Bot {
  _id: string;
  settings?: unknown;
}

interface UpdateMutation {
  mutateAsync: (params: {
    id: string;
    settings: UpdateDCABotPayload;
    vars?: BotVars | null;
  }) => Promise<unknown>;
  isPending?: boolean;
}

interface CreateMutation {
  mutateAsync: (
    config: CreateDCABotPayload | CreateGridBotPayload
  ) => Promise<unknown>;
  isPending?: boolean;
}

interface ValidationResult {
  errors: BotFormErrors;
}

type FormValidator = (formData: BotFormData) => ValidationResult;

interface UseFormHandlersOptions {
  mode?: BotFormMode;
  createMutation?: CreateMutation;
  onCreateSuccess?: (result: unknown) => void;
  validate?: FormValidator;
  payloadMapper?: (
    formData: BotFormData,
    options: MapFormDataToPayloadOptions,
    vars?: BotVars | undefined | null,
    exchange?: ExchangeInUser | undefined | null
  ) => MapFormDataToPayloadResult | MapGridFormDataToPayloadResult;
  /** A save the server refused; receives the reason. */
  onSaveError?: (message: string) => void;
  /** An edit save the server accepted. */
  onUpdateSuccess?: () => void;
}

/** Top-level input an edit save can carry beside the settings. */
export interface SaveExtraInput {
  /** Single position per pair: the user confirmed adopting the open deals. */
  adoptOpenDeals?: boolean;
}

/**
 * What the backtest settings dialog collected, handed through to the server
 * mutation. Everything is optional and falls back to the constants below, so
 * a no-argument `handleBacktest()` behaves exactly as it always has.
 */
export interface BacktestOverrides {
  timeframe?: ExchangeIntervals;
  /** `YYYY-MM-DDTHH:mm` (dialog) or ISO — empty string means "Auto". */
  startDate?: string;
  endDate?: string;
  slippagePercent?: number;
  userFee?: string | number;
}

export interface UseFormHandlersReturn {
  updateFormData: (field: Fields, value: BotFormUpdateValue) => void;
  handleSave: (
    e?: React.FormEvent,
    gridRebalance?: GridRebalanceChoice,
    extra?: SaveExtraInput
  ) => Promise<void>;
  handleBacktest: (overrides?: BacktestOverrides) => Promise<void>;
  backtestPending: boolean;
  /**
   * The bot settings exactly as Save would send them (create shape: pair,
   * exchange, every setting), validated like Save — the form's own checks,
   * the mapper and the host extensions' validators — with the same errors on
   * the form. Null when the form cannot be saved as it is.
   */
  buildSettingsPayload: () => Record<string, unknown> | null;
}

/** How a grid edit covers the balance change its new settings need. */
export type GridRebalanceChoice = {
  buyType: BuyTypeEnum;
  buyAmount?: number;
};

/**
 * Save / backtest handlers for the bot form. They read the form state from the
 * store at CALL time, so the component that owns them (the form shell) does
 * not subscribe to — and re-render on — every keystroke.
 */
export const useFormHandlers = (
  setFormData: React.Dispatch<React.SetStateAction<BotFormData>>,
  setIsDirty: React.Dispatch<React.SetStateAction<boolean>>,
  setErrors: React.Dispatch<React.SetStateAction<BotFormErrors>>,
  bot: Bot | null,
  updateMutation: UpdateMutation,
  options: UseFormHandlersOptions = {},
  terminal: boolean
): UseFormHandlersReturn => {
  const mode: BotFormMode = options.mode ?? 'edit';
  const botVars = useBotFormBotVars();
  const { setAlerts } = useBotFormContext();
  const store = useBotFormStoreApi();
  const { currentExchange, hasStoredPair } = useBotFormQuery();
  // After a successful edit-mode save, flip the form back to view mode.
  // Without this the user sees the success toast but the toolbar stays
  // in edit mode with the (now-disabled, since `isDirty=false`) Save
  // Settings button stuck — there's no signal that the save landed.
  const { disableEditing } = useBotFormEditing();

  const normalizeBotVarsForPayload = useCallback(
    (vars: BotVars | null | undefined): BotVars => {
      if (!vars || !Array.isArray(vars.paths) || vars.paths.length === 0) {
        return {
          list: [],
          paths: [],
        };
      }

      const pathMap = new Map<
        string,
        { path: VarBindingPath; variable: string }
      >();
      for (const entry of vars.paths) {
        if (!entry?.path || !entry?.variable) {
          continue;
        }
        if (!pathMap.has(entry.path)) {
          pathMap.set(entry.path, {
            path: entry.path,
            variable: entry.variable,
          });
        }
      }

      const dedupedPaths = Array.from(pathMap.values());
      const dedupedList = Array.from(
        new Set(dedupedPaths.map((entry) => entry.variable))
      );

      return {
        list: dedupedList,
        paths: dedupedPaths,
      };
    },
    []
  );

  // Mutation to run server-backtest
  const backtestMutation = useRunBacktest();

  const updateFormData = useCallback(
    (field: Fields, value: BotFormUpdateValue) => {
      setFormData((prev) => ({ ...prev, [field]: value }));
      if (mode === 'edit') {
        setIsDirty(true);
      }
      if (store.getState().errors[field]) {
        setErrors((prev) => ({ ...prev, [field]: '' }));
      }
    },
    [store, setFormData, setIsDirty, setErrors, mode]
  );

  const useMulti = useBotFormSelector('useMulti');

  const serializeSaveError = useCallback((error: unknown) => {
    if (error instanceof GraphQLHttpError) {
      return {
        name: error.name,
        message: error.message,
        stack: error.stack,
        details: error.details,
      };
    }

    if (error instanceof Error) {
      return {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    }

    return { value: error };
  }, []);

  const handleSave = async (
    e?: React.FormEvent,
    gridRebalance?: GridRebalanceChoice,
    extra?: SaveExtraInput
  ) => {
    e?.preventDefault();
    // The form as it is at the moment of the click.
    const formData = store.getState().formData;

    logger.info('[BotForm] Save requested', {
      mode,
      botId: bot?._id,
    });

    if (mode === 'edit' && !bot) {
      toast.error('No bot to save');
      logger.warn('[BotForm] Aborted save due to missing bot reference');
      return;
    }

    try {
      if (options.validate) {
        const validation = options.validate(formData) as unknown as {
          errors: Record<string, string>;
          alerts?: import('@/types/bots/form').BotFormAlerts;
        };
        const validationErrors = validation?.errors ?? {};

        // Set alerts (may be undefined)
        setAlerts(validation.alerts ?? {});

        if (Object.keys(validationErrors).length > 0) {
          setErrors(validationErrors);
          const firstErrorMessage = Object.values(validationErrors)[0];
          toast.error(
            firstErrorMessage || 'Please resolve the highlighted fields.'
          );
          logger.warn('[BotForm] Client-side validation failed', {
            errors: validationErrors,
          });
          return;
        }

        setErrors({});
      }

      // Host extensions whose drafts ride this save (botFormExtensions).
      const extensionRun = {
        mode,
        botType: String(formData.type),
        botId: bot?._id,
      };
      const extensionError = validateBotFormExtensions(store, extensionRun);
      if (extensionError) {
        toast.error(extensionError);
        logger.warn('[BotForm] Extension validation failed');
        return;
      }

      const mapper = options.payloadMapper ?? mapFormDataToPayload;
      const payloadResult = mapper(
        formData,
        { mode },
        botVars,
        currentExchange
      );

      if (!payloadResult.success || payloadResult.errors?.length) {
        const errorMessages = payloadResult.errors?.length
          ? payloadResult.errors
          : ['Unknown validation error'];

        const mappedErrors: Record<string, string> = {};
        const mappedAlerts: import('@/types/bots/form').BotFormAlerts = {};
        for (const message of errorMessages) {
          mapDcaErrorMessageToField(mappedErrors, message, mappedAlerts);
        }

        const firstErrorMessage =
          Object.values(mappedErrors)[0] ?? errorMessages[0];

        setErrors(mappedErrors);
        setAlerts(mappedAlerts);
        toast.error(`Validation failed: ${firstErrorMessage}`);
        logger.warn('[BotForm] Mapper validation failed', {
          errors: errorMessages,
        });
        return;
      }

      if (payloadResult.warnings?.length) {
        const [primaryWarning, ...additionalWarnings] = payloadResult.warnings;
        if (primaryWarning) {
          toast.warning(primaryWarning);
        }
        if (additionalWarnings.length > 0) {
          logger.warn('[BotForm] Additional mapper warnings', {
            warnings: additionalWarnings,
          });
        }
      }

      const normalizedBotVars = normalizeBotVarsForPayload(botVars);

      if (mode === 'create') {
        if (!options.createMutation) {
          toast.error('Create bot mutation is not available');
          logger.error('[BotForm] Missing createMutation in create mode');
          return;
        }

        const createPayload = payloadResult.createPayload;

        if (!createPayload) {
          toast.error('Failed to prepare bot configuration for creation');
          logger.error('[BotForm] Mapper did not produce a create payload');
          return;
        }

        logger.info('[BotForm] Create payload summary', {
          pairCount: Array.isArray(createPayload.pair)
            ? createPayload.pair.length
            : 0,
          baseAssetCount: Array.isArray(createPayload.baseAsset)
            ? createPayload.baseAsset.length
            : 0,
          quoteAssetCount: Array.isArray(createPayload.quoteAsset)
            ? createPayload.quoteAsset.length
            : 0,
          type:
            'type' in createPayload
              ? (createPayload as { type?: unknown }).type
              : undefined,
          terminalDealType:
            'terminalDealType' in createPayload
              ? (createPayload as { terminalDealType?: unknown })
                  .terminalDealType
              : undefined,
        });

        const createdBot = await options.createMutation.mutateAsync({
          ...createPayload,
          vars: normalizedBotVars,
          // Spec 406: the server fills the pairs from the followed list.
          ...(followListId(formData) && formData.type !== BotTypesEnum.grid
            ? { pairSource: { listId: followListId(formData) } }
            : {}),
        } as CreateDCABotPayload);

        // Track bot creation event
        const isComboBot = formData.type === BotTypesEnum.combo;
        const botStrategy = isComboBot
          ? formData.combo.strategy
          : formData.dca.strategy;
        const useMulti = isComboBot
          ? formData.combo.useMulti
          : formData.dca.useMulti;

        analyticsTrack('bot_created', {
          bot_id: (createdBot as { _id?: string })?._id,
          bot_type: terminal ? 'terminal' : formData.type,
          exchange: currentExchange?.provider ?? null,
          has_recording: false, // Recording is always false for new bots
          is_multi_pair: Boolean(useMulti),
          is_paper: Boolean(
            currentExchange?.provider &&
            String(currentExchange.provider).startsWith('paper')
          ),
          pair: Array.isArray(formData.pair)
            ? formData.pair[0] || ''
            : formData.pair || '',
          strategy: botStrategy,
        });

        const createdBotId = (createdBot as { _id?: string })?._id;
        if (createdBotId) {
          const failures = await runBotFormAfterSave(store, {
            ...extensionRun,
            botId: createdBotId,
          });
          for (const failure of failures) {
            toast.error(`Bot created, but ${failure}`);
          }
        }

        // A webhook-managed terminal deal is useless until the user copies
        // its payloads, and the uuid they need only exists from now on.
        const terminalUsesWebhook =
          terminal &&
          ((formData.dca.useTp &&
            formData.dca.dealCloseCondition === CloseConditionEnum.webhook) ||
            (formData.dca.useSl &&
              formData.dca.dealCloseConditionSL === CloseConditionEnum.webhook));
        const createdMessage = terminal
          ? formData.dca.terminalDealType === TerminalDealTypeEnum.import
            ? 'Deal succesfully imported'
            : 'Deal created, waiting to place orders'
          : 'Bot created successfully!';
        if (terminalUsesWebhook) {
          toast.success(
            `${createdMessage}. To get its webhook UUID and payloads, edit the deal: Open orders → Edit → Webhooks.`,
            { duration: 10000 }
          );
        } else {
          toast.success(createdMessage);
        }
        options.onCreateSuccess?.(createdBot);
        setErrors({});
        setIsDirty(false);
        logger.info('[BotForm] Bot created successfully', {
          botId: (createdBot as { _id?: string })?._id,
        });
        return;
      }

      const updatePayloadBase = payloadResult.updatePayload ?? {};
      /** What actually went on the wire, for the success log below. */
      let sentSettings: Record<string, unknown> = updatePayloadBase;

      if (!bot) {
        throw new Error('Missing bot reference for update');
      }

      // Drop the fields the target change-input does not declare. Apollo
      // rejects an undeclared input field outright (BAD_USER_INPUT) and fails
      // the whole mutation, so this has to happen before every save. The lists
      // are shared with HedgeBotEditLayout and held to main-app's real schema
      // by tests/botSavePayloadSchema.unit.test.ts — add a form field the
      // schema has never heard of and that test tells you, instead of every
      // save of that bot type breaking in production.
      //
      // `hasStoredPair` is the one case that overrides the "single-pair bots
      // don't send `pair`" rule: a bot the engine emptied has no stored pair
      // to protect, `changeDCABot`/`changeComboBot` accept exactly one back
      // for it, and stripping the user's choice here would silently revert the
      // only edit that can make the bot tradeable again.
      if (formData.type === BotTypesEnum.dca) {
        const upb = stripUndeclaredUpdateFields(
          updatePayloadBase as Record<string, unknown>,
          { botType: 'dca', stripPair: !useMulti && hasStoredPair }
        ) as UpdateDCABotPayload;
        // Top-level beside the settings, only when the user confirmed it.
        if (extra?.adoptOpenDeals) {
          (upb as Record<string, unknown>)['adoptOpenDeals'] = true;
        }
        applyPairSourceToUpdate(upb, formData, bot);
        sentSettings = upb as Record<string, unknown>;
        await updateMutation.mutateAsync({
          id: bot._id,
          settings: upb,
          vars: normalizedBotVars,
        });
      }
      if (formData.type === BotTypesEnum.combo) {
        const upb = stripUndeclaredUpdateFields(
          updatePayloadBase as Record<string, unknown>,
          // A multi-pair combo bot sends its pair list only when the user
          // changed it. The form's list is client-filtered (pairs the venue no
          // longer lists are dropped on load), so an untouched save must not
          // send it — `pairListChanged` compares against the stored list
          // narrowed the same way. Single-pair bots keep the DCA rule above.
          {
            botType: 'combo',
            stripPair:
              hasStoredPair &&
              !(
                useMulti &&
                pairListChanged(
                  formData.pair,
                  (bot.settings as { pair?: string | string[] } | undefined)
                    ?.pair,
                  listedPairKeys(formData.pairMetadata)
                )
              ),
          }
        ) as UpdateDCABotPayload;
        applyPairSourceToUpdate(upb, formData, bot);
        sentSettings = upb as Record<string, unknown>;
        await updateMutation.mutateAsync({
          id: bot._id,
          settings: upb,
          vars: normalizedBotVars,
        });
      }
      if (formData.type === BotTypesEnum.grid) {
        const upb = stripUndeclaredUpdateFields(
          updatePayloadBase as Record<string, unknown>,
          // `changeBot` ignores `pair` rather than rejecting it, so unlike the
          // DCA and combo branches grid leaves it in place.
          { botType: 'grid', stripPair: false }
        ) as UpdateDCABotPayload;
        // "Initial purchase price" lives on formData, outside the grid slice
        // the payload is built from, so it has to be added here. Only when the
        // user moved it: the form shows it rounded to 6 dp, and sending that
        // back unchanged would overwrite a more precise stored price.
        const editedInitialPrice = formatGridInitialPrice(
          formData.initialPrice
        );
        if (
          editedInitialPrice !== undefined &&
          editedInitialPrice !== formatGridInitialPrice(
            (bot as { initialPrice?: number }).initialPrice
          )
        ) {
          (upb as Record<string, unknown>)['initialPrice'] =
            Number(editedInitialPrice);
        }
        // The user's answer to the rebalance dialog (start dialog in update
        // mode): how changeBot covers the balance the new settings need.
        if (gridRebalance) {
          Object.assign(upb as Record<string, unknown>, gridRebalance);
        }
        sentSettings = upb as Record<string, unknown>;
        await updateMutation.mutateAsync({
          id: bot._id,
          settings: upb,
          vars: normalizedBotVars,
        });
      }

      const failures = await runBotFormAfterSave(store, {
        ...extensionRun,
        botId: bot._id,
      });
      if (failures.length > 0) {
        // The bot itself is saved; keep the form open and dirty so the
        // extension's part can be corrected and saved again.
        for (const failure of failures) {
          toast.error(`Bot updated, but ${failure}`);
        }
        return;
      }

      setErrors({});
      setIsDirty(false);
      disableEditing();
      options.onUpdateSuccess?.();
      toast.success('Bot updated successfully!');
      logger.info('[BotForm] Bot updated successfully', {
        botId: bot._id,
        fields: Object.keys(sentSettings),
      });
    } catch (error: unknown) {
      const err = error as Error;
      const message = err?.message || 'Failed to update bot';
      logger.error('[BotForm] Save failed', serializeSaveError(error));
      toast.error(`Save failed: ${message}`);
      options.onSaveError?.(message);
    }
  };

  const handleBacktest = useCallback(async (overrides?: BacktestOverrides) => {
    const formData = store.getState().formData;
    try {
      if (options.validate) {
        const validation = options.validate(formData) as unknown as {
          errors: Record<string, string>;
          alerts?: import('@/types/bots/form').BotFormAlerts;
        };
        const validationErrors = validation?.errors ?? {};

        // Set alerts for backtest validation
        setAlerts(validation.alerts ?? {});

        if (Object.keys(validationErrors).length > 0) {
          setErrors(validationErrors);
          const firstErrorMessage = Object.values(validationErrors)[0];
          toast.error(
            firstErrorMessage ||
              'Please resolve the highlighted fields before backtesting.'
          );
          return;
        }

        setErrors({});
      }

      const mapper = options.payloadMapper ?? mapFormDataToPayload;
      const payloadResult = mapper(
        formData,
        { mode },
        botVars,
        currentExchange
      );

      if (!payloadResult.success || payloadResult.errors?.length) {
        const errorMessages = payloadResult.errors?.length
          ? payloadResult.errors
          : ['Unknown validation error'];

        const mappedErrors: Record<string, string> = {};
        const mappedAlerts: import('@/types/bots/form').BotFormAlerts = {};
        for (const message of errorMessages) {
          mapDcaErrorMessageToField(mappedErrors, message, mappedAlerts);
        }

        const firstErrorMessage =
          Object.values(mappedErrors)[0] ?? errorMessages[0];
        setErrors(mappedErrors);
        setAlerts(mappedAlerts);
        toast.error(`Validation failed: ${firstErrorMessage}`);
        return;
      }

      const rawPayload =
        payloadResult.createPayload ?? payloadResult.updatePayload;
      if (!rawPayload) {
        toast.error('Failed to prepare backtest payload');
        return;
      }

      // What the settings dialog collected wins; the constants below are only
      // the fallback for a no-argument call. `??` (not `||`) so an explicit
      // empty date — the dialog's "Auto" period — survives as "unset" rather
      // than silently reverting to the hardcoded 365-day window.
      const timeframe =
        overrides?.timeframe ?? /**Default to 60m */ ExchangeIntervals.oneH;
      const startDate =
        overrides?.startDate ??
        new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
      const endDate = overrides?.endDate ?? new Date().toISOString();
      const config = {
        startDate,
        endDate,
        timeframe,
        includeCommissions: true,
        slippagePercent: overrides?.slippagePercent ?? /** fallback to 0 */ 0,
      };

      if (mode === 'create' && !bot) {
        toast.error(
          'Please save the bot before requesting a server-side backtest.'
        );
        return;
      }

      // `startDate`/`endDate` are date STRINGS, so unary `+` on them is NaN,
      // not a timestamp — and the `? :` guard never helps because a non-empty
      // string is truthy. Parse them, exactly as the local (in-browser) path
      // does in BotForm/index.tsx, and leave the field unset when the value
      // isn't a real date: that is how "Auto" asks the backend to derive the
      // window itself.
      const firstDataTime = new Date(config.startDate).getTime();
      const lastDataTime = new Date(config.endDate).getTime();

      const input: SSBinput = prepareBacktestInput(
        formData,
        currentExchange,
        {
          userFee: `${overrides?.userFee ?? formData.userFee?.makerCommission ?? 0}`,
          slippage: `${config.slippagePercent}`,
          firstDataTime: Number.isFinite(firstDataTime)
            ? firstDataTime
            : undefined,
          lastDataTime: Number.isFinite(lastDataTime) ? lastDataTime : undefined,
        },
        config.timeframe
      );

      await backtestMutation.mutateAsync(input);
      toast.success(
        'Backtest requested; results will be available when processing completes.'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      toast.error(`Backtest failed: ${message}`);
    }
  }, [
    store,
    mode,
    botVars,
    currentExchange,
    backtestMutation,
    bot,
    setErrors,
    options,
    setAlerts,
  ]);

  const buildSettingsPayload = useCallback((): Record<
    string,
    unknown
  > | null => {
    const formData = store.getState().formData;
    if (options.validate) {
      const validation = options.validate(formData) as unknown as {
        errors: Record<string, string>;
        alerts?: import('@/types/bots/form').BotFormAlerts;
      };
      const validationErrors = validation?.errors ?? {};
      setAlerts(validation.alerts ?? {});
      if (Object.keys(validationErrors).length > 0) {
        setErrors(validationErrors);
        toast.error(
          Object.values(validationErrors)[0] ||
            'Please resolve the highlighted fields.'
        );
        return null;
      }
      setErrors({});
    }
    const extensionError = validateBotFormExtensions(store, {
      mode,
      botType: String(formData.type),
      botId: bot?._id,
    });
    if (extensionError) {
      toast.error(extensionError);
      return null;
    }
    // Always the create shape: the complete settings, whatever the mode.
    const mapper = options.payloadMapper ?? mapFormDataToPayload;
    const payloadResult = mapper(
      formData,
      { mode: 'create' },
      botVars,
      currentExchange
    );
    if (!payloadResult.success || payloadResult.errors?.length) {
      const errorMessages = payloadResult.errors?.length
        ? payloadResult.errors
        : ['Unknown validation error'];
      const mappedErrors: Record<string, string> = {};
      const mappedAlerts: import('@/types/bots/form').BotFormAlerts = {};
      for (const message of errorMessages) {
        mapDcaErrorMessageToField(mappedErrors, message, mappedAlerts);
      }
      setErrors(mappedErrors);
      setAlerts(mappedAlerts);
      toast.error(
        `Validation failed: ${Object.values(mappedErrors)[0] ?? errorMessages[0]}`
      );
      return null;
    }
    const payload =
      payloadResult.createPayload ?? payloadResult.updatePayload ?? null;
    return payload ? ({ ...payload } as Record<string, unknown>) : null;
  }, [store, options, setAlerts, setErrors, mode, bot, botVars, currentExchange]);

  const backtestPending = backtestMutation?.isPending ?? false;

  return {
    updateFormData,
    handleSave,
    handleBacktest,
    backtestPending,
    buildSettingsPayload,
  };
};
