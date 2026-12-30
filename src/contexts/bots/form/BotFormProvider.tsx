/* eslint-disable react-refresh/only-export-components */
import { IndicatorVarResolverSync } from '@/hooks/bots/global-variables/IndicatorVarResolverSync';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import {
  botFormDraftKey,
  clearBotFormDraft,
  DRAFT_SAVE_DEBOUNCE_MS,
  loadBotFormDraft,
  saveBotFormDraft,
  sweepExpiredBotFormDrafts,
} from '@/contexts/bots/form/botFormDraft';
import {
  botFormAlertsEqual,
  botFormErrorsEqual,
  createBotFormStore,
  EMPTY_BOT_FORM_STORE,
  mergeBotFormAlerts,
  type BotFormStore,
  type BotFormStoreState,
} from '@/contexts/bots/form/botFormStore';

import type { PrecisionGuard } from '@/features/bots/shared/utils/order-guard';
import { useBotFormRegistryContext } from '@/features/bots/widgets/BotForm/context';
import { BotVarBindingContext } from '@/contexts/bots/form/BotVarBindingContext';
import { type TradingPair } from '@/hooks/useTradingPairs';
import { GraphQLClient, DEFAULT_READ_TIMEOUT_MS } from '@/lib/api';
import { requestFavoriteIndicators } from '@/utils/indicators/favoritePresets';
import { toast } from '@/lib/toast';
import { useAuthStore } from '@/stores/authStore';
import {
  createIndicatorStore,
  indicatorStore as sharedIndicatorStore,
} from '@/stores/indicatorStore';
import {
  ExampleOrdersStoreContext,
  IndicatorStoreContext,
} from '@/contexts/bots/form/formStoreContexts';
import { useUIStore } from '@/stores/uiStore';
import {
  BotStartTypeEnum,
  BotTypesEnum,
  CloseConditionEnum,
  DCAConditionEnum,
  DCATypeEnum,
  ExchangeEnum,
  IndicatorEnum,
  OrderTypeEnum,
  RRSlTypeEnum,
  ScaleDcaTypeEnum,
  StartConditionEnum,
  type BotVars,
} from '@/types';
import type {
  BotFormAlerts,
  BotFormData,
  BotFormErrors,
  PairPrecisionInfo,
} from '@/types/bots/form';
import {
  createExampleOrdersStore,
  exampleOrdersStore as sharedExampleOrdersStore,
} from '@/utils/bots/dca/example-orders';
import { isGridLadderEdited } from '@/utils/bots/dca/example-orders-core';
import {
  handleSettingsUpdate,
  type HandleSettingsUpdateResult,
} from '@/utils/bots/dca/handle-settings';
import { maxOpenDealsAfterPairChange } from '@/utils/bots/dca/pair-limits';
import { hotValidateDcaFormData } from '@/utils/bots/dca/validation';
import { computeGridBudgetRangeFromForm } from '@/utils/bots/grid/budget-ranges';
import { validateGridFormData } from '@/utils/bots/grid/validation';
import { parseIndicatorFavoriteCodes } from '@/utils/indicators';
import {
  COMBO_FORM_DEFAULTS,
  DCA_FORM_DEFAULTS,
  GRID_FORM_DEFAULTS,
  SHARED_FORM_DEFAULTS,
} from './formDefaults';

export type BotFormMode =
  | 'create'
  | 'edit'
  | 'deal-edit'
  | 'deal-mass-edit'
  | 'settings-readonly';

export type BotFormTabId =
  | 'basic'
  | 'strategy'
  | 'deal-start'
  | 'dca'
  | 'take-profit'
  | 'stop-loss'
  | 'risk-reward'
  | 'bot-controller'
  | 'webhook'
  | 'advanced'
  | 'experimental'
  | 'shared-controls'
  | 'long-leg'
  | 'short-leg'
  | 'automation'
  | 'grid-settings'
  | 'grid-budget'
  | 'grid-range'
  /** Sections registered by a host build (`registerBotFormSection`). */
  | `ext-${string}`;

export type BotFormUpdateValue =
  | string
  | Record<ExchangeEnum, TradingPair>
  | Record<ExchangeEnum, PairPrecisionInfo>
  | BotFormData['userFee']
  | BotFormData['pair']
  | BotFormData['favoriteIndicators']
  | BotFormData['name']
  | BotFormData['pairSource']
  | BotFormData['dca'][keyof BotFormData['dca']]
  | BotFormData['combo'][keyof BotFormData['combo']]
  | BotFormData['grid'][keyof BotFormData['grid']]
  | PrecisionGuard;

export interface BotFormFeatureFlags {
  [feature: string]: boolean | undefined;
}

export type Fields =
  | keyof Omit<BotFormData, 'dca' | 'grid' | 'combo' | 'type'>
  | keyof BotFormData['dca']
  | keyof BotFormData['combo']
  | keyof BotFormData['grid'];

export interface BotFormStateContextValue {
  mode: BotFormMode;
  activeTab: BotFormTabId;
  setActiveTab: Dispatch<SetStateAction<BotFormTabId>>;
  isLoading: boolean;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  errors: BotFormErrors;
  setErrors: Dispatch<SetStateAction<BotFormErrors>>;
  alerts: import('@/types/bots/form').BotFormAlerts;
  setAlerts: Dispatch<
    SetStateAction<import('@/types/bots/form').BotFormAlerts>
  >;
  isDirty: boolean;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  formData: BotFormData;
  setFormData: Dispatch<SetStateAction<BotFormData>>;
  updateFormData: (field: Fields, value: BotFormUpdateValue) => void;
  lockedFields: Set<Fields>;
  isFieldLocked: (field: Fields) => boolean;
  isEditLocked: boolean;
  isReadOnly: boolean;
  enableEditing: () => void;
  disableEditing: () => void;
  toggleEditing: () => void;
  features: BotFormFeatureFlags;
  botVars: BotVars | null;
  setBotVars: Dispatch<SetStateAction<BotVars | null>>;
  resetFormData: () => void;
  // Component error registration
  registerComponentError: (
    field: string,
    alert: import('@/types/bots/form').BotFormAlert | null
  ) => void;
  // Quick setup mode: 'quick' shows preset buttons and hides advanced
  // sections; 'manual' is the full sectioned form. Available only for
  // DCA bots in create mode.
  quickSetupMode: 'quick' | 'manual';
  setQuickSetupMode: Dispatch<SetStateAction<'quick' | 'manual'>>;
  selectedPreset: string | null;
  setSelectedPreset: Dispatch<SetStateAction<string | null>>;
  /** Pair whose chart the form should display, in the same normalized
   *  form as the elements of `formData.pair`. Set by clicking a pair
   *  chip; `null` falls back to the first pair. Shared via context so it
   *  drives the chart from any view that renders the form (full page or
   *  sidebar). */
  activeChartPair: string | null;
  setActiveChartPair: Dispatch<SetStateAction<string | null>>;
  /** True when this provider is one leg of a hedge bot. Lets consumers
   *  (e.g. the form shell) skip standalone-DCA-only chrome like the
   *  Quick/Manual mode toggle. */
  isNestedLeg: boolean;
  /** Epoch ms of the unsaved draft restored on mount, else null. Drives the
   *  "restored your unsaved bot" notice in the form shell. */
  draftRestoredAt: number | null;
  /** Keep the restored values, hide the notice. */
  dismissDraftNotice: () => void;
  /** Throw the draft away and reset the form to defaults. */
  discardDraft: () => void;
  /** Drop the persisted draft only — used after a successful create. */
  clearDraft: () => void;
}

/**
 * What the React context actually carries: the STABLE zustand store reference,
 * the stable callbacks, and the rarely-changing flags. The four hot fields
 * (`formData`, `errors`, `alerts`, `isDirty`) are NOT here — they live in the
 * store and are stitched back into the public `BotFormStateContextValue` shape
 * by the consumer hooks (`useBotFormState` / `useOptionalBotFormState`). This
 * value is referentially stable across keystrokes, which is the whole point of
 * the refactor.
 */
interface BotFormInternalContextValue {
  store: BotFormStore;
  mode: BotFormMode;
  setActiveTab: Dispatch<SetStateAction<BotFormTabId>>;
  isLoading: boolean;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setErrors: Dispatch<SetStateAction<BotFormErrors>>;
  setAlerts: Dispatch<SetStateAction<BotFormAlerts>>;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  setFormData: Dispatch<SetStateAction<BotFormData>>;
  updateFormData: (field: Fields, value: BotFormUpdateValue) => void;
  lockedFields: Set<Fields>;
  isFieldLocked: (field: Fields) => boolean;
  isEditLocked: boolean;
  isReadOnly: boolean;
  enableEditing: () => void;
  disableEditing: () => void;
  toggleEditing: () => void;
  features: BotFormFeatureFlags;
  botVars: BotVars | null;
  setBotVars: Dispatch<SetStateAction<BotVars | null>>;
  resetFormData: () => void;
  registerComponentError: (
    field: string,
    alert: import('@/types/bots/form').BotFormAlert | null
  ) => void;
  quickSetupMode: 'quick' | 'manual';
  setQuickSetupMode: Dispatch<SetStateAction<'quick' | 'manual'>>;
  selectedPreset: string | null;
  setSelectedPreset: Dispatch<SetStateAction<string | null>>;
  activeChartPair: string | null;
  setActiveChartPair: Dispatch<SetStateAction<string | null>>;
  isNestedLeg: boolean;
  /** When set, an unsaved draft was restored on mount (epoch ms it was saved). */
  draftRestoredAt: number | null;
  /** Acknowledge the restore notice without touching the restored values. */
  dismissDraftNotice: () => void;
  /** Throw the draft away and reset the form to defaults. */
  discardDraft: () => void;
  /** Drop the persisted draft only — used after a successful create. */
  clearDraft: () => void;
}

const BotFormStateContext = createContext<
  BotFormInternalContextValue | undefined
>(undefined);

/**
 * The scroll-spy's active section lives in its OWN context so a section change
 * while scrolling re-renders only the nav that highlights it — not every
 * consumer of the main form context (which would re-render the whole form).
 */
const BotFormActiveTabContext = createContext<BotFormTabId>('basic');

interface BotFormProviderProps {
  mode: BotFormMode;
  defaultTab?: BotFormTabId | undefined;
  initialFormData?: Partial<BotFormData> | undefined;
  children: ReactNode;
  botType: BotTypesEnum;
  terminal?: boolean;
  /**
   * True when this provider is one leg of a hedge bot (two leg-scoped
   * BotFormProviders are mounted side-by-side). Nested legs aren't
   * standalone DCA bots, so they skip the Quick/Manual mode toggle and
   * default to Manual.
   */
  isNestedLeg?: boolean;
  /**
   * The seed is a full settings load (backtest "Load in settings"). Opens in
   * Manual for the same reason a `?load=` clone does: Quick mode's automatic
   * risk profile would overwrite the loaded strategy.
   */
  openInManual?: boolean | undefined;
  /**
   * Global-variable bindings of the seed. A clone carries its source bot's
   * `vars` here so the new bot stays bound to the same variables instead of
   * freezing their current values.
   */
  initialBotVars?: BotVars | null | undefined;
  /**
   * When true, this provider creates its OWN instances of the example-orders
   * and indicator side-effect stores and supplies them to descendants via
   * context, instead of sharing the module singletons. Set for hedge legs so
   * two co-mounted leg forms don't clobber each other's order-estimation /
   * indicator pipelines. Regular bots (one form) leave this off and keep the
   * shared globals — byte-identical to the historical behaviour.
   */
  isolateStores?: boolean;
  /**
   * Opt a deal-edit form INTO the example-orders (chart) pipeline.
   *
   * Deal-edit normally skips it: most mounts of this form have no chart next
   * to them, and pushing settings would clobber whatever the host page had
   * plotted. The bot drawer's Edit Deal view DOES have a chart, and the user
   * expects the TP/SL lines to track what they type — so it turns this on. The
   * host must then stop calling `setOrders()` itself, because any
   * `setContext()` recomputes `orders` from the form and would race with it.
   * `transactions` and `avgPrices` are untouched by the recompute and stay the
   * host's to own.
   */
  feedChart?: boolean;
}

const createDefaultFormState = (
  mode: BotFormMode,
  terminal: boolean
): BotFormData =>
  ({
    ...SHARED_FORM_DEFAULTS,
    dca:
      mode === 'create' ||
      mode === 'deal-edit' ||
      mode === 'deal-mass-edit' ||
      mode === 'settings-readonly'
        ? {
            ...DCA_FORM_DEFAULTS,
            type: terminal ? DCATypeEnum.terminal : DCATypeEnum.regular,
            startOrderType: terminal
              ? OrderTypeEnum.market
              : DCA_FORM_DEFAULTS['startOrderType'],
            rrSlType: terminal
              ? RRSlTypeEnum.fixed
              : DCA_FORM_DEFAULTS['rrSlType'],
          }
        : {},
    combo:
      mode === 'create' ||
      mode === 'deal-edit' ||
      mode === 'deal-mass-edit' ||
      mode === 'settings-readonly'
        ? { ...COMBO_FORM_DEFAULTS }
        : {},
    grid: mode === 'create' ? { ...GRID_FORM_DEFAULTS } : {},
    terminal,
  }) as BotFormData;

// Export for use in other components
export { createDefaultFormState };

const defaultStateFn = (props: BotFormProviderProps, reset = false) => {
  const { mode, initialFormData, botType, terminal } = props;
  const defaultState = createDefaultFormState(mode, !!terminal);

  // Bot forms always start from defaults. Explicit seeds (curated
  // presets, "Copy to live", backtest load, clone) come in via
  // `initialFormData` and layer over the defaults.
  const result: BotFormData = {
    ...defaultState,
    ...(reset ? {} : (initialFormData ?? {})),
    type: botType,
  };
  return result;
};

export const BotFormProvider: React.FC<BotFormProviderProps> = (props) => {
  const {
    mode,
    defaultTab,
    children,
    botType,
    terminal,
    isNestedLeg,
    isolateStores,
  } = props;
  const { botExperience } = useBotFormRegistryContext();
  // Latest props for callbacks that rebuild the default state. Reading them
  // through a ref (instead of listing `props` as a dependency — a new object
  // on every parent render) keeps `discardDraft` / `resetFormData`, and with
  // them the context value, stable across parent re-renders.
  const propsRef = useRef(props);
  propsRef.current = props;

  // Instance-scoped side-effect stores. Hedge legs isolate so co-mounted leg
  // forms don't fight over the shared globals; everyone else keeps the module
  // singletons (identical to legacy behaviour). Instances are stable for the
  // life of the provider, so descendants reading them via
  // ExampleOrdersStoreContext / IndicatorStoreContext stay bound to the same
  // store this provider writes to.
  const exampleOrdersStore = useMemo(
    () =>
      isolateStores ? createExampleOrdersStore() : sharedExampleOrdersStore,
    [isolateStores]
  );
  const indicatorStore = useMemo(
    () => (isolateStores ? createIndicatorStore() : sharedIndicatorStore),
    [isolateStores]
  );

  const [activeTab, setActiveTab] = useState<BotFormTabId>(
    defaultTab ?? 'basic'
  );
  useEffect(() => {
    if (defaultTab) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  const [isLoading, setIsLoading] = useState<boolean>(mode === 'edit');
  // Per-keystroke-HOT state (formData / errors / alerts / componentErrors /
  // isDirty) lives in a zustand vanilla store created ONCE per provider. A
  // field edit writes the store instead of React state, so the provider does
  // not re-render and the context value keeps a stable identity. Consumers
  // subscribe to just the slice they read via `useStore(store, selector)`.
  // Draft autosave scope: CREATE only. An edit form always has the saved bot
  // on the server to fall back on; a half-built new bot has nothing, which is
  // exactly the work users have been losing. Hedge legs opt out — they are
  // co-mounted sub-forms, not a standalone bot to restore.
  const draftKey = useMemo(
    () =>
      mode === 'create' && !isNestedLeg
        ? botFormDraftKey(`${botType}${terminal ? ':terminal' : ''}`, 'create')
        : null,
    [mode, isNestedLeg, botType, terminal]
  );

  const storeRef = useRef<BotFormStore | null>(null);
  const restoredDraftAtRef = useRef<number | null>(null);
  const restoredPresetRef = useRef<string | null>(null);
  // Read by the draft autosave, which runs outside render.
  const selectedPresetRef = useRef<string | null>(null);
  if (storeRef.current === null) {
    const base = defaultStateFn(props);
    // Layer a saved draft over the defaults on first mount, before any
    // subscriber exists — so a restore never reads as a burst of edits.
    const draft = draftKey ? loadBotFormDraft(draftKey) : null;
    if (draft) {
      restoredDraftAtRef.current = draft.savedAt;
      restoredPresetRef.current = draft.selectedPreset ?? null;
    }
    storeRef.current = createBotFormStore(
      draft ? { ...base, ...draft.formData, type: base.type } : base
    );
  }
  const store = storeRef.current;
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(
    restoredDraftAtRef.current
  );

  // `isDirty` alone is NOT "the user has unsaved work". Opening the builder
  // auto-populates exchange, pair and a generated bot name through
  // `updateFormData`, which flips isDirty on mount with nobody having touched
  // anything. Persisting on that would save a draft on every visit and greet
  // the user with "restored your unsaved bot" for a bot they never started —
  // noise that reads as the platform inventing settings.
  //
  // So "unsaved work" needs two things:
  //   1. real input — a key press or a pointer press, and
  //   2. form values that actually differ from the hydrated baseline.
  //
  // The baseline is the last snapshot taken BEFORE the first interaction,
  // i.e. the auto-populated defaults once they have settled. Without (2), a
  // stray click plus the hydration writes would be enough to persist a draft
  // of untouched defaults — which is what "Start fresh" was seen doing: it
  // reset the form, hydration re-dirtied it, and a brand-new default draft was
  // written straight back.
  //
  // A restored draft counts as already-interacted: the work is real and was
  // made by a human in an earlier visit. Without this the very first flush
  // would re-baseline onto the restored values and delete the draft, losing
  // the work on the next navigation instead of the first.
  const hasUserInteractedRef = useRef(restoredDraftAtRef.current !== null);
  const baselineRef = useRef<string | null>(null);
  const draftEnabled = mode === 'create' && !isNestedLeg;
  useEffect(() => {
    if (!draftEnabled) return;
    const arm = () => {
      hasUserInteractedRef.current = true;
    };
    // Capture phase so a handler that stops propagation cannot hide the
    // interaction from us.
    window.addEventListener('keydown', arm, { capture: true });
    window.addEventListener('pointerdown', arm, { capture: true });
    return () => {
      window.removeEventListener('keydown', arm, { capture: true });
      window.removeEventListener('pointerdown', arm, { capture: true });
    };
  }, [draftEnabled]);

  // Autosave while there is real unsaved work; drop the draft the moment the
  // form is clean (saved, or reset back to defaults). Throttled and driven off
  // the zustand subscription, so it never touches the render path.
  useEffect(() => {
    if (!draftKey) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      const { formData, isDirty } = store.getState();

      // Pre-interaction: keep re-baselining. Whatever hydration settles on is
      // "untouched", never a draft.
      if (!hasUserInteractedRef.current) {
        baselineRef.current = JSON.stringify(formData);
        clearBotFormDraft(draftKey);
        return;
      }

      if (!isDirty) {
        clearBotFormDraft(draftKey);
        return;
      }

      const serialized = JSON.stringify(formData);
      if (serialized === baselineRef.current) {
        // Interacted, but ended up back at the baseline — nothing to restore.
        clearBotFormDraft(draftKey);
        return;
      }
      saveBotFormDraft(
        draftKey,
        formData,
        Date.now(),
        selectedPresetRef.current
      );
    };
    const unsubscribe = store.subscribe(() => {
      if (timer) return; // leading-throttle: one write per window, not per keystroke
      timer = setTimeout(flush, DRAFT_SAVE_DEBOUNCE_MS);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [draftKey, store]);

  // Last-resort guard for the paths a draft cannot cover: closing the tab, or
  // a hard navigation out of the SPA entirely. Same interaction gate — a
  // "leave site?" prompt on a form nobody touched is worse than no prompt.
  useEffect(() => {
    if (!draftEnabled) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const { formData, isDirty } = store.getState();
      if (!hasUserInteractedRef.current || !isDirty) return;
      // Same "is this actually the user's work?" test the autosave uses.
      if (JSON.stringify(formData) === baselineRef.current) return;
      event.preventDefault();
      // Legacy browsers require returnValue to be set; the string itself is
      // ignored by every current browser, which shows its own wording.
      event.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [draftEnabled, store]);

  // Housekeeping for drafts abandoned past the TTL. Once per mount, cheap.
  useEffect(() => {
    sweepExpiredBotFormDrafts();
  }, []);

  /** Drop the draft AND return the form to a clean default state. */
  const discardDraft = useCallback(() => {
    if (draftKey) {
      clearBotFormDraft(draftKey);
    }
    setDraftRestoredAt(null);
    // Disarm: the form is back to defaults, and the hydration writes that
    // follow are not user work. The next real interaction re-arms.
    hasUserInteractedRef.current = false;
    baselineRef.current = null;
    // Written straight to the store (rather than the `setFormData` callback
    // defined further down) to keep this hook free of declaration ordering.
    store.setState({
      formData: defaultStateFn(propsRef.current, true),
      isDirty: false,
    });
  }, [draftKey, store]);

  const dismissDraftNotice = useCallback(() => setDraftRestoredAt(null), []);

  /** Clears the persisted draft without touching form state (post-create). */
  const clearDraft = useCallback(() => {
    if (draftKey) {
      clearBotFormDraft(draftKey);
    }
    setDraftRestoredAt(null);
  }, [draftKey]);

  // Debounce bookkeeping for the store-subscription side effects (defined at
  // component scope so the public `setErrors`/`setAlerts` write path can cancel
  // a still-pending validation pass — see the cancel calls in those callbacks
  // and the maxWait-aware schedulers in the subscription effect below).
  //  - *TimerRef: the trailing setTimeout handle.
  //  - *PendingSinceRef: timestamp of the first write in the current burst,
  //    used to enforce a maxWait so a sustained write stream (e.g. holding a
  //    number stepper) can't starve the trailing edge forever.
  const exampleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const examplePendingSinceRef = useRef<number | null>(null);
  const validationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const validationPendingSinceRef = useRef<number | null>(null);

  // Cancel any pending debounced validation pass. Used by the external
  // `setErrors`/`setAlerts` write path (e.g. handleSave writes authoritative
  // save-time errors right after a keystroke; the keystroke's still-pending
  // debounced validation must NOT fire ~120ms later and clobber them). The
  // internal validation path writes via `store.setState` directly, so it does
  // NOT route through here and never cancels itself.
  const cancelPendingValidation = useCallback(() => {
    if (validationTimerRef.current) {
      clearTimeout(validationTimerRef.current);
      validationTimerRef.current = null;
    }
    validationPendingSinceRef.current = null;
  }, []);

  const setFormData = useCallback(
    (value: React.SetStateAction<BotFormData>) => {
      store.setState((prev) => {
        const nextValue =
          typeof value === 'function'
            ? (value as (p: BotFormData) => BotFormData)(prev.formData)
            : value;
        // setIndicators ignores the array it already holds, so a keystroke
        // that keeps the same indicators reference no longer re-renders the chart.
        // A combo form keeps its indicators in the combo slice, not dca.
        const nextIndicators =
          botType === BotTypesEnum.combo
            ? nextValue.combo.indicators
            : nextValue.dca.indicators;
        if (nextIndicators) {
          indicatorStore.setIndicators(nextIndicators);
        }
        return { formData: nextValue };
      });
    },
    [store, indicatorStore, botType]
  );
  const setErrors = useCallback<Dispatch<SetStateAction<BotFormErrors>>>(
    (value) => {
      // External write path: kill any in-flight debounced validation so it
      // can't overwrite these errors ~120ms later (STALE-TIMER CLOBBER).
      cancelPendingValidation();
      store.setState((prev) => ({
        errors:
          typeof value === 'function'
            ? (value as (p: BotFormErrors) => BotFormErrors)(prev.errors)
            : value,
      }));
    },
    [store, cancelPendingValidation]
  );
  const setAlerts = useCallback<Dispatch<SetStateAction<BotFormAlerts>>>(
    (value) => {
      // External write path: kill any in-flight debounced validation so it
      // can't overwrite these alerts ~120ms later (STALE-TIMER CLOBBER).
      cancelPendingValidation();
      store.setState((prev) => ({
        alerts:
          typeof value === 'function'
            ? (value as (p: BotFormAlerts) => BotFormAlerts)(prev.alerts)
            : value,
      }));
    },
    [store, cancelPendingValidation]
  );
  const setIsDirty = useCallback<Dispatch<SetStateAction<boolean>>>(
    (value) => {
      store.setState((prev) => ({
        isDirty:
          typeof value === 'function'
            ? (value as (p: boolean) => boolean)(prev.isDirty)
            : value,
      }));
    },
    [store]
  );
  const resetFormData = useCallback(() => {
    setFormData(defaultStateFn(propsRef.current, true));
  }, [setFormData]);
  const [botVars, setBotVars] = useState<BotVars | null>(
    props.initialBotVars ?? null
  );
  // The bot edit page opens directly in an editable state — reaching
  // `/x/edit/:id` (from the sidebar, a bot card, the drawer's Edit action,
  // etc.) always expresses intent to edit. The read-only surface is the
  // drawer (`/x/view/:id`); the footer's EDIT/CANCEL toggle still locks the
  // form on demand. Certain fields stay immutable on existing bots via their
  // own per-field locks, independent of this overall edit lock.
  const [isEditLocked, setIsEditLocked] = useState<boolean>(false);
  // A create page opened via `?load=<id>` is a CLONE: the form is seeded from
  // an existing bot's settings. Those must be shown/edited as-is, so a clone
  // opens in Manual — Quick mode would apply a risk-profile preset on top and
  // clobber the cloned strategy. `?load=` is the universal clone signal across
  // every bot type's new page.
  const [searchParams] = useSearchParams();
  const isCloneSeed =
    Boolean(searchParams.get('load')) || Boolean(props.openInManual);
  const [quickSetupMode, setQuickSetupMode] = useState<'quick' | 'manual'>(
    // Hedge legs mount BotFormWidget with `isNestedLeg` — they're not
    // standalone DCA bots, so they shouldn't get the Quick/Manual mode
    // toggle. Default to Manual for them and let the outer hedge layout
    // drive any preset UI separately.
    //
    // Combo bots share the DCA preset machinery (combo settings extend
    // DCA settings) so they default into Quick as well. Grid bots get
    // their own preset module (range/level math is different) but the
    // chrome and mode-toggle behavior matches.
    mode === 'create' &&
      (botType === BotTypesEnum.dca ||
        botType === BotTypesEnum.combo ||
        botType === BotTypesEnum.grid) &&
      !terminal &&
      !isNestedLeg &&
      !isCloneSeed
      ? 'quick'
      : 'manual'
  );
  // A restored draft brings its preset back, so the picker treats it as the
  // user's existing choice instead of auto-applying its default tier over the
  // restored values.
  const [selectedPreset, setSelectedPreset] = useState<string | null>(
    () => restoredPresetRef.current
  );
  selectedPresetRef.current = selectedPreset;
  const [activeChartPair, setActiveChartPair] = useState<string | null>(null);

  useEffect(() => {
    // Keep in sync with the initial state above: edit mode opens unlocked.
    setIsEditLocked(false);
  }, [mode]);

  const enableEditing = useCallback(() => setIsEditLocked(false), []);
  const disableEditing = useCallback(() => setIsEditLocked(true), []);
  const toggleEditing = useCallback(() => {
    setIsEditLocked((prev) => !prev);
    // Extension drafts are re-seeded from their saved state by their owners.
    store.setState({ extensionState: {} });
    if (store.getState().formData.originalBot) {
      setFormData((prev) => {
        const b = prev.originalBot;
        if (b?.type === BotTypesEnum.dca) {
          prev.dca = b.settings;
        } else if (b?.type === BotTypesEnum.combo) {
          prev.combo = b.settings;
        } else if (b?.type === BotTypesEnum.grid) {
          prev.grid = b.settings;
        }
        return { ...prev };
      });
    }
  }, [store, setFormData]);

  const isReadOnly = useMemo(
    () =>
      mode === 'settings-readonly' || (mode === 'edit' ? isEditLocked : false),
    [mode, isEditLocked]
  );

  const isComboBot = useMemo(() => botType === BotTypesEnum.combo, [botType]);

  // Subscribe ONLY to the risk-reward toggles that drive field locks. They
  // flip on discrete control changes (never on a numeric keystroke), so the
  // provider re-renders for them — but not for the hot typing path.
  const rrLocks = useStore(
    store,
    useShallow((s: BotFormStoreState) => ({
      dcaUseRiskReward: s.formData.dca.useRiskReward,
      dcaRiskUseTpRatio: s.formData.dca.riskUseTpRatio,
      comboUseRiskReward: s.formData.combo.useRiskReward,
      comboRiskUseTpRatio: s.formData.combo.riskUseTpRatio,
    }))
  );

  const lockedFields = useMemo(() => {
    const fields = new Set<Fields>();

    if (mode === 'edit') {
      fields.add('exchangeUUID');
      if (botType === BotTypesEnum.combo || botType === BotTypesEnum.dca) {
        fields.add('useMulti');
      }
    }

    if (isComboBot ? rrLocks.comboUseRiskReward : rrLocks.dcaUseRiskReward) {
      fields.add('useSl');
      fields.add('useDca');
      if (
        isComboBot ? rrLocks.comboRiskUseTpRatio : rrLocks.dcaRiskUseTpRatio
      ) {
        fields.add('useTp');
      }
    }

    return fields;
  }, [
    mode,
    botType,
    rrLocks.dcaUseRiskReward,
    rrLocks.dcaRiskUseTpRatio,
    rrLocks.comboUseRiskReward,
    rrLocks.comboRiskUseTpRatio,
    isComboBot,
  ]);

  const isFieldLocked = useCallback(
    (field: Fields) => {
      if (isReadOnly) {
        return true;
      }
      return lockedFields.has(field);
    },
    [isReadOnly, lockedFields]
  );

  const { tokens } = useAuthStore();
  const isLiveTrading = useUIStore((s) => s.isLiveTrading);

  const derivedFields = useRef<Set<Fields>>(
    new Set([
      'pairMetadata',
      'pairPrecisionMap',
      'userFee',
      'favoriteIndicators',
    ])
  );

  const favoriteIndicatorsVersionRef = useRef(0);
  const favoriteIndicatorsRequestState = useRef<{
    lastToken: string | null;
    inflight: boolean;
  }>({
    lastToken: null,
    inflight: false,
  });

  // The indicator-chart-context derivations (scaleAr/tpAr/slAr/…) and the
  // effect that pushed them into `indicatorStore` used to live here as
  // formData-dependent memos + a React effect. They now run inside the
  // store-subscription effect below (`pushIndicatorContext`), driven off
  // `store.getState()` so a keystroke never re-renders the provider to feed
  // the chart.
  const isDealEdit = useMemo(
    () => mode === 'deal-edit' || mode === 'deal-mass-edit',
    [mode]
  );
  const isSettingsReadonly = useMemo(
    () => mode === 'settings-readonly',
    [mode]
  );
  const isSkipExampleOrders = useMemo(
    () => (isDealEdit && !props.feedChart) || isSettingsReadonly,
    [isDealEdit, isSettingsReadonly, props.feedChart]
  );
  useEffect(() => {
    if (isSkipExampleOrders) return;
    exampleOrdersStore.setContext({ botType });
  }, [botType, isSkipExampleOrders, exampleOrdersStore]);

  // Example-orders settings feed. Was a formData-dependent React effect;
  // now a stable callback invoked (debounced) from the store subscription
  // below. The giant settings object is unchanged — a local `formData` alias
  // over `store.getState()` keeps every field reference identical.
  const pushExampleOrderSettings = useCallback(() => {
    if (isSkipExampleOrders) {
      return;
    }
    const formData = store.getState().formData;
    const gridSettings = {
      topPrice: formData.grid.topPrice,
      lowPrice: formData.grid.lowPrice,
      budget: formData.grid.budget,
      levels: formData.grid.levels,
      useStartPrice: formData.grid.useStartPrice,
      updatedBudget: formData.grid.updatedBudget,
      sellDisplacement: formData.grid.sellDisplacement,
      gridType: formData.grid.gridType,
      futures: formData.grid.futures,
      profitCurrency: formData.grid.profitCurrency,
      orderFixedIn: formData.grid.orderFixedIn,
      coinm: formData.grid.coinm,
      futuresStrategy: formData.grid.futuresStrategy,
      ordersInAdvance: formData.grid.ordersInAdvance,
      useOrderInAdvance: formData.grid.useOrderInAdvance,
      feeOrder: formData.grid.feeOrder,
    };
    const savedBot = formData.originalBot;
    exampleOrdersStore.setContext({
      settings: {
        indicators: isComboBot
          ? formData.combo.indicators
          : formData.dca.indicators,
        dcaCustom: isComboBot
          ? formData.combo.dcaCustom
          : formData.dca.dcaCustom,
        multiTp: isComboBot ? formData.combo.multiTp : formData.dca.multiTp,
        multiSl: isComboBot ? formData.combo.multiSl : formData.dca.multiSl,
        baseOrderSize: isComboBot
          ? formData.combo.baseOrderSize
          : formData.dca.baseOrderSize,
        orderSize: isComboBot
          ? formData.combo.orderSize
          : formData.dca.orderSize,
        tpPerc: isComboBot ? formData.combo.tpPerc : formData.dca.tpPerc,
        slPerc: isComboBot ? formData.combo.slPerc : formData.dca.slPerc,
        step: isComboBot ? formData.combo.step : formData.dca.step,
        stepScale: isComboBot
          ? formData.combo.stepScale
          : formData.dca.stepScale,
        minimumDeviation: isComboBot
          ? formData.combo.minimumDeviation
          : formData.dca.minimumDeviation,
        volumeScale: isComboBot
          ? formData.combo.volumeScale
          : formData.dca.volumeScale,
        activeOrdersCount: isComboBot
          ? formData.combo.activeOrdersCount
          : formData.dca.activeOrdersCount,
        useTp: isComboBot ? formData.combo.useTp : formData.dca.useTp,
        dealCloseCondition: isComboBot
          ? formData.combo.dealCloseCondition
          : formData.dca.dealCloseCondition,
        useSl: isComboBot ? formData.combo.useSl : formData.dca.useSl,
        dealCloseConditionSL: isComboBot
          ? formData.combo.dealCloseConditionSL
          : formData.dca.dealCloseConditionSL,
        orderSizeType: isComboBot
          ? formData.combo.orderSizeType
          : formData.dca.orderSizeType,
        coinm: isComboBot ? formData.combo.coinm : formData.dca.coinm,
        // Single position per pair: entries replace DCA orders, so the
        // preview shows none (the DCA settings are kept, just unused).
        useDca: isComboBot
          ? formData.combo.useDca
          : formData.singlePositionSupported && formData.dca.singlePosition
            ? false
            : formData.dca.useDca,
        dcaCondition: isComboBot
          ? formData.combo.dcaCondition
          : formData.dca.dcaCondition,
        scaleDcaType: isComboBot
          ? formData.combo.scaleDcaType
          : formData.dca.scaleDcaType,
        dcaVolumeBaseOn: isComboBot
          ? formData.combo.dcaVolumeBaseOn
          : formData.dca.dcaVolumeBaseOn,
        dcaVolumeRequiredChange: isComboBot
          ? formData.combo.dcaVolumeRequiredChange
          : formData.dca.dcaVolumeRequiredChange,
        dcaVolumeMaxValue: isComboBot
          ? formData.combo.dcaVolumeMaxValue
          : formData.dca.dcaVolumeMaxValue,
        ordersCount: isComboBot
          ? formData.combo.ordersCount
          : formData.dca.ordersCount,
        futures: isComboBot ? formData.combo.futures : formData.dca.futures,
        strategy: isComboBot ? formData.combo.strategy : formData.dca.strategy,
        useMultiTp: isComboBot
          ? formData.combo.useMultiTp
          : formData.dca.useMultiTp,
        profitCurrency: isComboBot
          ? formData.combo.profitCurrency
          : formData.dca.profitCurrency,
        trailingTp: isComboBot
          ? formData.combo.trailingTp
          : formData.dca.trailingTp,
        fixedTpPrice: isComboBot
          ? formData.combo.fixedTpPrice
          : formData.dca.fixedTpPrice,
        fixedSlPrice: isComboBot
          ? formData.combo.fixedSlPrice
          : formData.dca.fixedSlPrice,
        useFixedTPPrices: isComboBot
          ? formData.combo.useFixedTPPrices
          : formData.dca.useFixedTPPrices,
        useFixedSLPrices: isComboBot
          ? formData.combo.useFixedSLPrices
          : formData.dca.useFixedSLPrices,
        marginType: isComboBot
          ? formData.combo.marginType
          : formData.dca.marginType,
        leverage: isComboBot ? formData.combo.leverage : formData.dca.leverage,
        terminalDealType: isComboBot
          ? formData.combo.terminalDealType
          : formData.dca.terminalDealType,
        useSmartOrders: isComboBot
          ? formData.combo.useSmartOrders
          : formData.dca.useSmartOrders,
        dcaVolumeRequiredChangeRef: isComboBot
          ? formData.combo.dcaVolumeRequiredChangeRef
          : formData.dca.dcaVolumeRequiredChangeRef,
        moveSL: isComboBot ? formData.combo.moveSL : formData.dca.moveSL,
        baseSlOn: isComboBot ? formData.combo.baseSlOn : formData.dca.baseSlOn,
        trailingSl: isComboBot
          ? formData.combo.trailingSl
          : formData.dca.trailingSl,
        useMultiSl: isComboBot
          ? formData.combo.useMultiSl
          : formData.dca.useMultiSl,
        baseStep: isComboBot ? formData.combo.baseStep : formData.dca.baseStep,
        comboUseSmartGrids: isComboBot
          ? formData.combo.comboUseSmartGrids
          : formData.dca.comboUseSmartGrids,
        comboSmartGridsCount: isComboBot
          ? formData.combo.comboSmartGridsCount
          : formData.dca.comboSmartGridsCount,
        comboActiveMinigrids: isComboBot
          ? formData.combo.comboActiveMinigrids
          : formData.dca.comboActiveMinigrids,
        useActiveMinigrids: isComboBot
          ? formData.combo.useActiveMinigrids
          : formData.dca.useActiveMinigrids,
        feeOrder: isComboBot ? formData.combo.feeOrder : formData.dca.feeOrder,
        gridLevel: isComboBot
          ? formData.combo.gridLevel
          : formData.dca.gridLevel,
        baseGridLevels: isComboBot
          ? formData.combo.baseGridLevels
          : formData.dca.baseGridLevels,
      },
      baseOrderPrice: isComboBot
        ? formData.combo.baseOrderPrice
        : formData.dca.baseOrderPrice,
      startOrderType: isComboBot
        ? formData.combo.startOrderType
        : formData.dca.startOrderType,
      useLimitPrice: isComboBot
        ? formData.combo.useLimitPrice
        : formData.dca.useLimitPrice,
      gridSettings,
      gridLadderEdited:
        savedBot?.type === BotTypesEnum.grid &&
        isGridLadderEdited(savedBot.settings, gridSettings),
    });
  }, [store, exampleOrdersStore, isComboBot, isSkipExampleOrders]);

  useEffect(() => {
    if (isSkipExampleOrders) {
      return;
    }
    exampleOrdersStore.setContext({
      botVars,
    });
  }, [botVars, isSkipExampleOrders, exampleOrdersStore]);

  const updateFormData = useCallback(
    (field: Fields, value: BotFormUpdateValue) => {
      let settingsUpdateResult: HandleSettingsUpdateResult = { dca: {} };
      setFormData((prev) => {
        if (field in prev) {
          if (
            field === 'pair' &&
            Array.isArray(value) &&
            (botType === BotTypesEnum.dca || botType === BotTypesEnum.combo)
          ) {
            const slice = botType === BotTypesEnum.combo ? 'combo' : 'dca';
            const nextMax = maxOpenDealsAfterPairChange(
              Array.isArray(prev.pair) ? prev.pair.length : 0,
              value.length,
              prev[slice].maxNumberOfOpenDeals
            );
            if (nextMax !== null) {
              return {
                ...prev,
                pair: value,
                [slice]: { ...prev[slice], maxNumberOfOpenDeals: nextMax },
              } as typeof prev;
            }
          }
          return {
            ...prev,
            [field]: value,
          };
        }

        if (field in prev.dca && botType === BotTypesEnum.dca) {
          settingsUpdateResult = handleSettingsUpdate(
            prev,
            field,
            value,
            exampleOrdersStore.getInputLatestPrice()
          );
          return {
            ...prev,
            ...settingsUpdateResult,
            dca: {
              ...prev.dca,
              // Apply the raw value first, then let handleSettingsUpdate's
              // explicit field results win — this lets it coerce the active
              // field (e.g. integer-normalizing closeAfterX/closeAfterXopen),
              // matching legacy onChangeInput where newSettings[field] is the
              // computed value, not the raw input.
              [field]: value,
              ...settingsUpdateResult.dca,
            },
          };
        }
        if (field in prev.combo && botType === BotTypesEnum.combo) {
          return {
            ...prev,
            combo: {
              ...prev.combo,
              [field]: value,
            },
          };
        }
        if (field in prev.grid && botType === BotTypesEnum.grid) {
          return {
            ...prev,
            grid: {
              ...prev.grid,
              [field]: value,
            },
          };
        }

        return prev;
      });

      if (field === 'favoriteIndicators') {
        favoriteIndicatorsVersionRef.current += 1;
      }

      /* if (field === 'indicators' || 'indicators' in settingsUpdateResult.dca) {
        indicatorStore.setIndicators(
          field === 'indicators'
            ? ((value ?? []) as SettingsIndicators[])
            : (settingsUpdateResult.dca.indicators ?? [])
        );
      } */

      if (!derivedFields.current.has(field)) {
        setIsDirty(true);
      }

      // NOTE: no synchronous per-field error prune here. Deleting errors[field]
      // on edit while re-validation is debounced (~120ms) opened a window where
      // the form looked error-free (BotFormFooter gates submit on
      // Object.keys(errors).length) even though it wasn't. The debounced
      // wholesale validation now owns the errors object end-to-end: a stale
      // error lingering ≤120ms longer is harmless; a false "no errors" window
      // is not.
    },
    [botType, setFormData, setIsDirty, exampleOrdersStore]
  );

  // Hot validation. Was a formData-dependent React effect that unconditionally
  // called setAlerts each keystroke; now a stable callback driven (debounced)
  // from the store subscription, writing alerts/errors back to the store only
  // when they actually change. The validation body is unchanged — a local
  // `formData` alias over `store.getState()` keeps every reference identical.
  const runValidation = useCallback(() => {
    const formData = store.getState().formData;
    let newErrors: BotFormErrors = {};
    let newAlerts: BotFormAlerts = {};
    if (formData.type === BotTypesEnum.grid) {
      // Same minimum as the "Min budget is X" hint under the budget input,
      // and gated the same way (create only).
      const primaryPair = Array.isArray(formData.pair)
        ? formData.pair[0]
        : formData.pair;
      const seedPrice = Number(formData.initialPrice ?? 0) || undefined;
      const minBudget =
        mode === 'create' && primaryPair
          ? (computeGridBudgetRangeFromForm({
              grid: formData.grid,
              primaryPair,
              pairPrecisionMap: formData.pairPrecisionMap,
              userFee: formData.userFee,
              latestPrice: seedPrice,
              initialPrice: seedPrice,
            })?.min ?? null)
          : null;
      const { errors: _newErrors, alerts: _newAlerts } = validateGridFormData({
        minBudget,
        name: formData.name,
        exchangeUUID: formData.exchangeUUID,
        pair: formData.pair,
        grid: {
          budget: formData.grid.budget,
          topPrice: formData.grid.topPrice,
          lowPrice: formData.grid.lowPrice,
          levels: formData.grid.levels,
          gridStep: formData.grid.gridStep,
          sellDisplacement: formData.grid.sellDisplacement,
          tpSl: formData.grid.tpSl,
          tpSlCondition: formData.grid.tpSlCondition,
          tpPerc: formData.grid.tpPerc,
          tpTopPrice: formData.grid.tpTopPrice,
          sl: formData.grid.sl,
          slCondition: formData.grid.slCondition,
          slLowPrice: formData.grid.slLowPrice,
          slPerc: formData.grid.slPerc,
          strategy: formData.grid.strategy,
          futuresStrategy: formData.grid.futuresStrategy,
          useStartPrice: formData.grid.useStartPrice,
          startPrice: formData.grid.startPrice,
          useOrderInAdvance: formData.grid.useOrderInAdvance,
          ordersInAdvance: formData.grid.ordersInAdvance,
          futures: formData.grid.futures,
          leverage: formData.grid.leverage,
          marginType: formData.grid.marginType,
          trailingUp: formData.grid.trailingUp,
          trailingUpLimit: formData.grid.trailingUpLimit,
          trailingDown: formData.grid.trailingDown,
          trailingDownLimit: formData.grid.trailingDownLimit,
        },
      });
      newErrors = _newErrors;
      newAlerts = _newAlerts ?? {};
    }
    if (
      formData.type === BotTypesEnum.dca ||
      formData.type === BotTypesEnum.combo
    ) {
      const { errors: _newErrors, alerts: _newAlerts } = hotValidateDcaFormData(
        {
          mode,
          dcaOrderGuard: formData.dcaOrderGuard,
          dca: {
            baseOrderSize: isComboBot
              ? formData.combo.baseOrderSize
              : formData.dca.baseOrderSize,
            orderSize: isComboBot
              ? formData.combo.orderSize
              : formData.dca.orderSize,
            tpPerc: isComboBot ? formData.combo.tpPerc : formData.dca.tpPerc,
            slPerc: isComboBot ? formData.combo.slPerc : formData.dca.slPerc,
            step: isComboBot ? formData.combo.step : formData.dca.step,
            volumeScale: isComboBot
              ? formData.combo.volumeScale
              : formData.dca.volumeScale,
            stepScale: isComboBot
              ? formData.combo.stepScale
              : formData.dca.stepScale,
            minOpenDeal: isComboBot
              ? formData.combo.minOpenDeal
              : formData.dca.minOpenDeal,
            maxOpenDeal: isComboBot
              ? formData.combo.maxOpenDeal
              : formData.dca.maxOpenDeal,
            riskMinPositionSize: isComboBot
              ? formData.combo.riskMinPositionSize
              : formData.dca.riskMinPositionSize,
            riskMaxPositionSize: isComboBot
              ? formData.combo.riskMaxPositionSize
              : formData.dca.riskMaxPositionSize,
            riskMinSl: isComboBot
              ? formData.combo.riskMinSl
              : formData.dca.riskMinSl,
            riskSlType: isComboBot
              ? formData.combo.riskSlType
              : formData.dca.riskSlType,
            riskSlAmountValue: isComboBot
              ? formData.combo.riskSlAmountValue
              : formData.dca.riskSlAmountValue,
            riskMaxSl: isComboBot
              ? formData.combo.riskMaxSl
              : formData.dca.riskMaxSl,
            riskTpRatio: isComboBot
              ? formData.combo.riskTpRatio
              : formData.dca.riskTpRatio,
            orderSizeType: isComboBot
              ? formData.combo.orderSizeType
              : formData.dca.orderSizeType,
            baseOrderPrice: isComboBot
              ? formData.combo.baseOrderPrice
              : formData.dca.baseOrderPrice,
            startOrderType: isComboBot
              ? formData.combo.startOrderType
              : formData.dca.startOrderType,
            useLimitPrice: isComboBot
              ? formData.combo.useLimitPrice
              : formData.dca.useLimitPrice,
            cooldownAfterDealStart: isComboBot
              ? formData.combo.cooldownAfterDealStart
              : formData.dca.cooldownAfterDealStart,
            cooldownAfterDealStartInterval: isComboBot
              ? formData.combo.cooldownAfterDealStartInterval
              : formData.dca.cooldownAfterDealStartInterval,
            cooldownAfterDealStop: isComboBot
              ? formData.combo.cooldownAfterDealStop
              : formData.dca.cooldownAfterDealStop,
            cooldownAfterDealStopInterval: isComboBot
              ? formData.combo.cooldownAfterDealStopInterval
              : formData.dca.cooldownAfterDealStopInterval,
            useRiskReward: isComboBot
              ? formData.combo.useRiskReward
              : formData.dca.useRiskReward,
            riskUseTpRatio: isComboBot
              ? formData.combo.riskUseTpRatio
              : formData.dca.riskUseTpRatio,
            maxNumberOfOpenDeals: isComboBot
              ? formData.combo.maxNumberOfOpenDeals
              : formData.dca.maxNumberOfOpenDeals,
            maxDealsPerPair: isComboBot
              ? formData.combo.maxDealsPerPair
              : formData.dca.maxDealsPerPair,
            useTp: isComboBot ? formData.combo.useTp : formData.dca.useTp,
            useMaxDealsPerHigherTimeframe: isComboBot
              ? formData.combo.useMaxDealsPerHigherTimeframe
              : formData.dca.useMaxDealsPerHigherTimeframe,
            maxDealsPerHigherTimeframe: isComboBot
              ? formData.combo.maxDealsPerHigherTimeframe
              : formData.dca.maxDealsPerHigherTimeframe,
            useSl: isComboBot ? formData.combo.useSl : formData.dca.useSl,
            startCondition: isComboBot
              ? formData.combo.startCondition
              : formData.dca.startCondition,
            hodlDay: isComboBot ? formData.combo.hodlDay : formData.dca.hodlDay,
            hodlNextBuy: isComboBot
              ? formData.combo.hodlNextBuy
              : formData.dca.hodlNextBuy,
            activeOrdersCount: isComboBot
              ? formData.combo.activeOrdersCount
              : formData.dca.activeOrdersCount,
            useSmartOrders: isComboBot
              ? formData.combo.useSmartOrders
              : formData.dca.useSmartOrders,
            useDca: isComboBot ? formData.combo.useDca : formData.dca.useDca,
            useDynamicPriceFilter: isComboBot
              ? formData.combo.useDynamicPriceFilter
              : formData.dca.useDynamicPriceFilter,
            dynamicPriceFilterDirection: isComboBot
              ? formData.combo.dynamicPriceFilterDirection
              : formData.dca.dynamicPriceFilterDirection,
            dynamicPriceFilterOverValue: isComboBot
              ? formData.combo.dynamicPriceFilterOverValue
              : formData.dca.dynamicPriceFilterOverValue,
            dynamicPriceFilterUnderValue: isComboBot
              ? formData.combo.dynamicPriceFilterUnderValue
              : formData.dca.dynamicPriceFilterUnderValue,
            futures: isComboBot ? formData.combo.futures : formData.dca.futures,
            marginType: isComboBot
              ? formData.combo.marginType
              : formData.dca.marginType,
            terminalDealType: isComboBot
              ? formData.combo.terminalDealType
              : formData.dca.terminalDealType,
            dcaCondition: isComboBot
              ? formData.combo.dcaCondition
              : formData.dca.dcaCondition,
            ordersCount: isComboBot
              ? formData.combo.ordersCount
              : formData.dca.ordersCount,
            useMulti: isComboBot
              ? formData.combo.useMulti
              : formData.dca.useMulti,
            dcaCustom: isComboBot
              ? formData.combo.dcaCustom
              : formData.dca.dcaCustom,
            dcaVolumeBaseOn: isComboBot
              ? formData.combo.dcaVolumeBaseOn
              : formData.dca.dcaVolumeBaseOn,
            indicators: isComboBot
              ? formData.combo.indicators
              : formData.dca.indicators,
            botStart: isComboBot
              ? formData.combo.botStart
              : formData.dca.botStart,
            useBotController: isComboBot
              ? formData.combo.useBotController
              : formData.dca.useBotController,
            botActualStart: isComboBot
              ? formData.combo.botActualStart
              : formData.dca.botActualStart,
            dealCloseCondition: isComboBot
              ? formData.combo.dealCloseCondition
              : formData.dca.dealCloseCondition,
            dealCloseConditionSL: isComboBot
              ? formData.combo.dealCloseConditionSL
              : formData.dca.dealCloseConditionSL,
            type: isComboBot ? formData.combo.type : formData.dca.type,
            trailingTp: isComboBot
              ? formData.combo.trailingTp
              : formData.dca.trailingTp,
            trailingTpPerc: isComboBot
              ? formData.combo.trailingTpPerc
              : formData.dca.trailingTpPerc,
            useMinTP: isComboBot
              ? formData.combo.useMinTP
              : formData.dca.useMinTP,
            minTp: isComboBot ? formData.combo.minTp : formData.dca.minTp,
            useCloseAfterX: isComboBot
              ? formData.combo.useCloseAfterX
              : formData.dca.useCloseAfterX,
            closeAfterX: isComboBot
              ? formData.combo.closeAfterX
              : formData.dca.closeAfterX,
            useCloseAfterXloss: isComboBot
              ? formData.combo.useCloseAfterXloss
              : formData.dca.useCloseAfterXloss,
            closeAfterXloss: isComboBot
              ? formData.combo.closeAfterXloss
              : formData.dca.closeAfterXloss,
            useCloseAfterXwin: isComboBot
              ? formData.combo.useCloseAfterXwin
              : formData.dca.useCloseAfterXwin,
            closeAfterXwin: isComboBot
              ? formData.combo.closeAfterXwin
              : formData.dca.closeAfterXwin,
            useCloseAfterXconsecutiveWin: isComboBot
              ? formData.combo.useCloseAfterXconsecutiveWin
              : formData.dca.useCloseAfterXconsecutiveWin,
            closeAfterXconsecutiveWin: isComboBot
              ? formData.combo.closeAfterXconsecutiveWin
              : formData.dca.closeAfterXconsecutiveWin,
            useCloseAfterXconsecutiveLoss: isComboBot
              ? formData.combo.useCloseAfterXconsecutiveLoss
              : formData.dca.useCloseAfterXconsecutiveLoss,
            closeAfterXconsecutiveLoss: isComboBot
              ? formData.combo.closeAfterXconsecutiveLoss
              : formData.dca.closeAfterXconsecutiveLoss,
            useCloseAfterXprofit: isComboBot
              ? formData.combo.useCloseAfterXprofit
              : formData.dca.useCloseAfterXprofit,
            closeAfterXprofitValue: isComboBot
              ? formData.combo.closeAfterXprofitValue
              : formData.dca.closeAfterXprofitValue,
            stopBotPriceValue: isComboBot
              ? formData.combo.stopBotPriceValue
              : formData.dca.stopBotPriceValue,
            startBotPriceValue: isComboBot
              ? formData.combo.startBotPriceValue
              : formData.dca.startBotPriceValue,
            useCloseAfterXopen: isComboBot
              ? formData.combo.useCloseAfterXopen
              : formData.dca.useCloseAfterXopen,
            closeAfterXopen: isComboBot
              ? formData.combo.closeAfterXopen
              : formData.dca.closeAfterXopen,
            volumeTop: isComboBot
              ? formData.combo.volumeTop
              : formData.dca.volumeTop,
            volumeValue: isComboBot
              ? formData.combo.volumeValue
              : formData.dca.volumeValue,
            useVolumeFilter: isComboBot
              ? formData.combo.useVolumeFilter
              : formData.dca.useVolumeFilter,
            relativeVolumeTop: isComboBot
              ? formData.combo.relativeVolumeTop
              : formData.dca.relativeVolumeTop,
            useRelativeVolumeFilter: isComboBot
              ? formData.combo.useRelativeVolumeFilter
              : formData.dca.useRelativeVolumeFilter,
            relativeVolumeValue: isComboBot
              ? formData.combo.relativeVolumeValue
              : formData.dca.relativeVolumeValue,
            leverage: isComboBot
              ? formData.combo.leverage
              : formData.dca.leverage,
          },
          userFee: formData.userFee,
          pair: formData.pair,
        }
      );
      newErrors = _newErrors;
      newAlerts = _newAlerts ?? {};
    }

    // Write alerts/errors back to the store, but ONLY when they actually
    // changed. This replaces both the old unconditional setAlerts and the
    // JSON.stringify errors guard, and keeps the store subscription from
    // looping (a no-op validation makes no write, so it fires no callback).
    const current = store.getState();
    // Cheap structural compares instead of 4× JSON.stringify per pass: errors
    // by key-count + per-key string equality, alerts by the same
    // variant/message/navId fingerprint scheme mergeBotFormAlerts uses.
    const alertsChanged = !botFormAlertsEqual(current.alerts, newAlerts);
    const errorsChanged = !botFormErrorsEqual(current.errors, newErrors);
    if (alertsChanged || errorsChanged) {
      store.setState({
        ...(alertsChanged ? { alerts: newAlerts } : {}),
        ...(errorsChanged ? { errors: newErrors } : {}),
      });
    }
  }, [store, mode, isComboBot]);

  // Recompute the chart-indicator context off the store and push it into
  // indicatorStore only when it changes. Replaces the old cluster of formData
  // memos + the effect that fed indicatorStore.setChartIndicatorsContext.
  // Signature of the last context actually pushed to indicatorStore, and the
  // (dca, combo) input references it was derived from. Both are reset to null at
  // the top of the subscription mount effect so a store recreation (isolateStores
  // flip → fresh indicatorStore) always re-seeds instead of short-circuiting on
  // a stale signature. See the effect below.
  const lastIndicatorSigRef = useRef<string | null>(null);
  const indicatorInputsRef = useRef<{
    dca: BotFormData['dca'];
    combo: BotFormData['combo'];
  } | null>(null);
  const pushIndicatorContext = useCallback(() => {
    const formData = store.getState().formData;
    const dca = formData.dca;
    const combo = formData.combo;
    // Early-bail before building the derived context. The output is a pure
    // function of (dca, combo, isComboBot); isComboBot is stable for the
    // provider's life. So if both slice references are unchanged, nothing this
    // reads changed — return immediately. This makes the hottest path (a
    // top-level keystroke like the bot name, which never re-clones dca/combo)
    // do near-zero work instead of rebuilding the nested filter + JSON sig.
    const prevInputs = indicatorInputsRef.current;
    if (prevInputs && prevInputs.dca === dca && prevInputs.combo === combo) {
      return;
    }
    indicatorInputsRef.current = { dca, combo };
    const scaleAr =
      (dca.dcaCondition === DCAConditionEnum.percentage || !dca.dcaCondition) &&
      [ScaleDcaTypeEnum.adr, ScaleDcaTypeEnum.atr].includes(
        dca.scaleDcaType ?? ScaleDcaTypeEnum.percentage
      ) &&
      dca.useDca;
    const tpAr =
      dca.dealCloseCondition === CloseConditionEnum.dynamicAr && dca.useTp;
    const slAr =
      dca.dealCloseConditionSL === CloseConditionEnum.dynamicAr && dca.useSl;
    const indicatorGroupsToUse = (
      (isComboBot ? combo.indicatorGroups : dca.indicatorGroups) ?? []
    )
      .filter((ig) => {
        const indicators = (
          (isComboBot ? combo.indicators : dca.indicators) ?? []
        ).filter((i) => i.groupId === ig.id);
        return indicators.length > 0;
      })
      .map((ig) => ig.id);
    const useCloseIndicators =
      (dca.dealCloseCondition === CloseConditionEnum.techInd &&
        (!dca.useRiskReward ||
          (dca.useRiskReward && !dca.riskUseTpRatio))) ||
      (dca.dealCloseConditionSL === CloseConditionEnum.techInd &&
        !dca.useRiskReward) ||
      tpAr ||
      slAr;
    const useStartDealIndicators =
      (isComboBot ? combo.startCondition : dca.startCondition) ===
      StartConditionEnum.ti;
    const useStartDCAIndicators =
      (dca.dcaCondition === DCAConditionEnum.indicators && dca.useDca) ||
      scaleAr;
    const useStartBotIndicators =
      dca.botActualStart === BotStartTypeEnum.indicators && dca.useBotController;
    const useStopBotIndicators =
      (isComboBot ? combo.botStart : dca.botStart) ===
        BotStartTypeEnum.indicators &&
      (isComboBot ? combo.useBotController : dca.useBotController);
    const useRiskRewardIndicators = dca.useRiskReward;
    const strategy = isComboBot ? combo.strategy : dca.strategy;

    const nextContext = {
      scaleAr,
      tpAr,
      slAr,
      strategy,
      indicatorGroupsToUse,
      useCloseIndicators,
      useStartDealIndicators,
      useStartDCAIndicators,
      useStopBotIndicators,
      useStartBotIndicators,
      useRiskRewardIndicators,
    };
    const sig = JSON.stringify(nextContext);
    if (sig !== lastIndicatorSigRef.current) {
      lastIndicatorSigRef.current = sig;
      indicatorStore.setChartIndicatorsContext(nextContext);
    }
  }, [store, indicatorStore, isComboBot]);

  // Single mount-time subscription that drives every formData-derived side
  // effect OUTSIDE React render, so a keystroke never re-renders the provider.
  //  - indicator chart context: recomputed immediately (guarded, idempotent).
  //  - example-orders settings feed: trailing 200ms debounce, maxWait 300ms.
  //  - hot validation: trailing 120ms debounce, maxWait 250ms; writes
  //    alerts/errors back to the store with an equality guard.
  //  - errors / userFee → example-orders: pushed when those slices change.
  // The maxWait ceiling stops a sustained write stream (holding a number
  // stepper writes faster than the trailing delay) from starving the trailing
  // edge for the whole hold. The timer/pendingSince refs live at component
  // scope (declared near the store) so the external setErrors/setAlerts path
  // can cancel a pending validation pass.
  useEffect(() => {
    // Fresh subscription: reset the indicator-context guards so a store
    // recreation (isolateStores flip → new indicatorStore) always re-seeds
    // rather than short-circuiting on a signature / input tuple left over from
    // the previous store instance.
    lastIndicatorSigRef.current = null;
    indicatorInputsRef.current = null;

    let prevFormData = store.getState().formData;
    let prevErrors = store.getState().errors;
    let prevUserFeeMaker = store.getState().formData.userFee?.makerCommission;

    const scheduleExample = () => {
      const now = Date.now();
      if (examplePendingSinceRef.current === null) {
        examplePendingSinceRef.current = now;
      }
      if (exampleTimerRef.current) {
        clearTimeout(exampleTimerRef.current);
      }
      // trailing 200ms, but never wait longer than 300ms since the burst began.
      const remainingMax = 300 - (now - examplePendingSinceRef.current);
      const delay = Math.max(0, Math.min(200, remainingMax));
      exampleTimerRef.current = setTimeout(() => {
        exampleTimerRef.current = null;
        examplePendingSinceRef.current = null;
        pushExampleOrderSettings();
      }, delay);
    };
    const scheduleValidation = () => {
      const now = Date.now();
      if (validationPendingSinceRef.current === null) {
        validationPendingSinceRef.current = now;
      }
      if (validationTimerRef.current) {
        clearTimeout(validationTimerRef.current);
      }
      // trailing 120ms, but never wait longer than 250ms since the burst began.
      const remainingMax = 250 - (now - validationPendingSinceRef.current);
      const delay = Math.max(0, Math.min(120, remainingMax));
      validationTimerRef.current = setTimeout(() => {
        validationTimerRef.current = null;
        validationPendingSinceRef.current = null;
        runValidation();
      }, delay);
    };

    const onChange = () => {
      const state = store.getState();
      if (state.formData !== prevFormData) {
        prevFormData = state.formData;
        // Chart indicator context — immediate (matches the old effect timing).
        pushIndicatorContext();
        // userFee → example-orders — immediate on change.
        const maker = state.formData.userFee?.makerCommission;
        if (maker !== prevUserFeeMaker) {
          prevUserFeeMaker = maker;
          if (!isSkipExampleOrders) {
            exampleOrdersStore.setContext({ userFee: maker });
          }
        }
        // Example-orders settings — debounced.
        if (!isSkipExampleOrders) {
          scheduleExample();
        }
        // Validation — debounced.
        scheduleValidation();
      }
      if (state.errors !== prevErrors) {
        prevErrors = state.errors;
        if (!isSkipExampleOrders) {
          exampleOrdersStore.setContext({ errors: state.errors });
        }
      }
    };

    const unsubscribe = store.subscribe(onChange);

    // Seed on mount, mirroring the effects that fired on first render.
    pushIndicatorContext();
    if (!isSkipExampleOrders) {
      pushExampleOrderSettings();
      exampleOrdersStore.setContext({ errors: store.getState().errors });
      exampleOrdersStore.setContext({
        userFee: store.getState().formData.userFee?.makerCommission,
      });
    }
    runValidation();

    return () => {
      if (exampleTimerRef.current) {
        clearTimeout(exampleTimerRef.current);
        exampleTimerRef.current = null;
      }
      examplePendingSinceRef.current = null;
      if (validationTimerRef.current) {
        clearTimeout(validationTimerRef.current);
        validationTimerRef.current = null;
      }
      validationPendingSinceRef.current = null;
      unsubscribe();
      if (!isSkipExampleOrders) {
        exampleOrdersStore.setContext({ gridLadderEdited: false });
      }
    };
  }, [
    store,
    exampleOrdersStore,
    isSkipExampleOrders,
    pushIndicatorContext,
    pushExampleOrderSettings,
    runValidation,
  ]);

  useEffect(() => {
    if (isSkipExampleOrders) {
      return;
    }
    const accessToken = tokens?.accessToken ?? null;

    if (!accessToken) {
      favoriteIndicatorsRequestState.current = {
        lastToken: null,
        inflight: false,
      };
      return;
    }

    if (favoriteIndicatorsRequestState.current.inflight) {
      return;
    }

    if (favoriteIndicatorsRequestState.current.lastToken === accessToken) {
      return;
    }

    favoriteIndicatorsRequestState.current.inflight = true;
    const hydrationVersion = favoriteIndicatorsVersionRef.current;
    let isActive = true;

    const hydrateFavoriteIndicators = async () => {
      try {
        const endpoint =
          import.meta.env['VITE_API_ENDPOINT'] || 'http://localhost:4000';
        const client = new GraphQLClient(endpoint, accessToken, !isLiveTrading);

        const payload = await requestFavoriteIndicators(
          client,
          { kind: 'get' },
          { timeoutMs: DEFAULT_READ_TIMEOUT_MS }
        );

        favoriteIndicatorsRequestState.current.inflight = false;
        favoriteIndicatorsRequestState.current.lastToken = accessToken;

        if (!isActive) {
          return;
        }

        if (favoriteIndicatorsVersionRef.current !== hydrationVersion) {
          return;
        }


        if (payload?.status === 'OK') {
          const rawIndicators = payload.data?.indicators ?? [];
          const { favorites, unknownCodes } =
            parseIndicatorFavoriteCodes(rawIndicators);

          setFormData((prev) => {
            const prevFavorites = Array.isArray(prev.favoriteIndicators)
              ? (prev.favoriteIndicators.filter(Boolean) as IndicatorEnum[])
              : [];

            const nextFavorites: IndicatorEnum[] = [];
            const seen = new Set<IndicatorEnum>();

            for (const indicator of favorites) {
              if (!seen.has(indicator)) {
                seen.add(indicator);
                nextFavorites.push(indicator);
              }
            }

            for (const indicator of prevFavorites) {
              if (!seen.has(indicator)) {
                seen.add(indicator);
                nextFavorites.push(indicator);
              }
            }

            if (
              prevFavorites.length === nextFavorites.length &&
              prevFavorites.every(
                (indicator, index) => nextFavorites[index] === indicator
              )
            ) {
              return prev;
            }

            return {
              ...prev,
              favoriteIndicators: nextFavorites as unknown as IndicatorEnum[],
            };
          });

          if (unknownCodes.length > 0) {
            console.warn(
              '[BotFormProvider] Unknown favorite indicator codes received:',
              unknownCodes
            );
          }
        } else {
          const reason = payload?.reason?.trim();
          toast.error(
            reason
              ? `Loading favorite indicators: ${reason}`
              : 'Failed to load favorite indicators.'
          );
        }
      } catch (error) {
        favoriteIndicatorsRequestState.current.inflight = false;
        favoriteIndicatorsRequestState.current.lastToken = accessToken;

        if (!isActive) {
          return;
        }

        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Unexpected error while loading favorite indicators.';
        toast.error(message);
      }
    };

    hydrateFavoriteIndicators();

    return () => {
      isActive = false;
      favoriteIndicatorsRequestState.current.inflight = false;
    };
  }, [isLiveTrading, setFormData, tokens?.accessToken, isSkipExampleOrders]);

  const features = useMemo<BotFormFeatureFlags>(() => {
    const registryFeatures = (botExperience.featureFlags ??
      {}) as BotFormFeatureFlags;
    const metadataFeatures = (botExperience.metadata?.['features'] ??
      {}) as BotFormFeatureFlags;

    return {
      ...registryFeatures,
      ...metadataFeatures,
    };
  }, [botExperience.featureFlags, botExperience.metadata]);

  // Component error registration. componentErrors lives in the store (it feeds
  // the merged-alerts pipeline computed by the consumer hooks). Registration is
  // rare (a component mounting/unmounting an error), never per keystroke.
  const registerComponentError = useCallback(
    (field: string, alert: import('@/types/bots/form').BotFormAlert | null) => {
      store.setState((prevState) => {
        const prev = prevState.componentErrors;
        if (!alert) {
          const next = { ...prev } as Record<
            string,
            (typeof prev)[keyof typeof prev]
          >;
          // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
          delete next[field];
          return { componentErrors: next as typeof prev };
        }
        return {
          componentErrors: {
            ...prev,
            [field]: [alert],
          } as typeof prev,
        };
      });
    },
    [store]
  );

  // The context carries only the STABLE store reference + stable callbacks +
  // rarely-changing flags. The four hot fields (formData/errors/alerts/isDirty)
  // are NOT here — consumers read them from the store. As a result this value's
  // identity does not change on a keystroke, so nothing subscribed to it (via
  // useBotFormSelector's context read) re-renders while typing.
  const value = useMemo<BotFormInternalContextValue>(
    () => ({
      store,
      mode,
      setActiveTab,
      isLoading,
      setIsLoading,
      setErrors,
      setAlerts,
      setIsDirty,
      setFormData,
      updateFormData,
      lockedFields,
      isFieldLocked,
      isEditLocked,
      isReadOnly,
      enableEditing,
      disableEditing,
      toggleEditing,
      features,
      botVars,
      setBotVars,
      resetFormData,
      registerComponentError,
      quickSetupMode,
      setQuickSetupMode,
      selectedPreset,
      setSelectedPreset,
      activeChartPair,
      setActiveChartPair,
      isNestedLeg: !!isNestedLeg,
      draftRestoredAt,
      dismissDraftNotice,
      discardDraft,
      clearDraft,
    }),
    [
      store,
      mode,
      setActiveTab,
      isLoading,
      setIsLoading,
      setErrors,
      setAlerts,
      setIsDirty,
      lockedFields,
      isFieldLocked,
      isEditLocked,
      isReadOnly,
      enableEditing,
      disableEditing,
      toggleEditing,
      features,
      updateFormData,
      botVars,
      setBotVars,
      setFormData,
      resetFormData,
      registerComponentError,
      quickSetupMode,
      setQuickSetupMode,
      selectedPreset,
      setSelectedPreset,
      activeChartPair,
      setActiveChartPair,
      isNestedLeg,
      draftRestoredAt,
      dismissDraftNotice,
      discardDraft,
      clearDraft,
    ]
  );

  return (
    <ExampleOrdersStoreContext.Provider value={exampleOrdersStore}>
      <IndicatorStoreContext.Provider value={indicatorStore}>
        <BotFormStateContext.Provider value={value}>
          <IndicatorVarResolverSync store={indicatorStore} />
          <BotFormActiveTabContext.Provider value={activeTab}>
            {children}
          </BotFormActiveTabContext.Provider>
        </BotFormStateContext.Provider>
      </IndicatorStoreContext.Provider>
    </ExampleOrdersStoreContext.Provider>
  );
};

/**
 * Stitch the stable internal context (store ref + callbacks + rare flags) back
 * together with the hot store state into the PUBLIC `BotFormStateContextValue`
 * shape. Subscribes to the WHOLE store, so consumers of `useBotFormState` /
 * `useOptionalBotFormState` re-render on any hot change — identical broad
 * re-render behavior to the pre-refactor context. (Narrow subscriptions are
 * `useBotFormSelector`'s job.)
 */
const useMergedBotFormState = (
  context: BotFormInternalContextValue | undefined
): BotFormStateContextValue | undefined => {
  // Always subscribe to a store (fallback keeps hook order stable when the
  // hook is used outside a provider via useOptionalBotFormState).
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const state = useStore(store);
  const activeTab = useContext(BotFormActiveTabContext);

  // Merge in its OWN memo keyed on just [alerts, componentErrors] — both are
  // reference-stable across formData-only writes (a keystroke never touches
  // them), so the merged alerts keep their identity while typing instead of
  // being rebuilt every keystroke (as they were when this was folded into a
  // memo keyed on the whole store snapshot).
  const mergedAlerts = useMemo(
    () => mergeBotFormAlerts(state.alerts, state.componentErrors),
    [state.alerts, state.componentErrors]
  );

  return useMemo(() => {
    if (!context) {
      return undefined;
    }
    const { store: _store, ...rest } = context;
    return {
      ...rest,
      activeTab,
      formData: state.formData,
      errors: state.errors,
      alerts: mergedAlerts,
      isDirty: state.isDirty,
    };
  }, [
    context,
    activeTab,
    state.formData,
    state.errors,
    mergedAlerts,
    state.isDirty,
  ]);
};

/**
 * TRANSITIONAL BROAD subscription. Returns the full legacy
 * `BotFormStateContextValue` and re-renders the caller on EVERY hot store write
 * (every keystroke), because it subscribes to the whole store via `useStore`.
 * It exists to keep pre-refactor consumers working unchanged. New code that
 * reads one field should use `useBotFormSelector` (narrow, per-slice
 * subscription) instead of this.
 */
export const useBotFormState = (): BotFormStateContextValue => {
  const context = useContext(BotFormStateContext);
  const merged = useMergedBotFormState(context);

  if (!merged) {
    throw new Error('useBotFormState must be used within a BotFormProvider');
  }

  return merged;
};

/**
 * TRANSITIONAL BROAD subscription — the provider-optional variant of
 * `useBotFormState` (returns `undefined` outside a `BotFormProvider`). Same
 * caveat: it re-renders on every hot store write. Prefer `useBotFormSelector`
 * for new code that only needs a single field.
 */
export const useOptionalBotFormState = ():
  | BotFormStateContextValue
  | undefined => {
  const context = useContext(BotFormStateContext);
  return useMergedBotFormState(context);
};

const useBotFormInternalContext = (
  hook: string
): BotFormInternalContextValue => {
  const context = useContext(BotFormStateContext);
  if (!context) {
    throw new Error(`${hook} must be used within a BotFormProvider`);
  }
  return context;
};

// These three read the stable context only — no store subscription — so a
// keystroke never re-renders their callers.
export const useBotFormFeatures = (): BotFormFeatureFlags =>
  useBotFormInternalContext('useBotFormFeatures').features;

export const useBotFormFieldLock = () =>
  useBotFormInternalContext('useBotFormFieldLock').isFieldLocked;

export const useBotFormEditing = () => {
  const {
    isEditLocked,
    isReadOnly,
    enableEditing,
    disableEditing,
    toggleEditing,
  } = useBotFormInternalContext('useBotFormEditing');

  return useMemo(
    () => ({
      isEditLocked,
      isReadOnly,
      enableEditing,
      disableEditing,
      toggleEditing,
    }),
    [isEditLocked, isReadOnly, enableEditing, disableEditing, toggleEditing]
  );
};

/**
 * Select a single property from the current bot type's settings. Backed by
 * `useStore(store, selector)`, so a consumer re-renders ONLY when the selected
 * slice changes (Object.is) — NOT on unrelated field edits. For unchanged
 * fields the store preserves the reference (dca/combo/grid are spread-cloned
 * per edit but their untouched leaf values keep identity), so Object.is is the
 * correct, stable equality here.
 *
 * Public signature and semantics are unchanged from the previous context-based
 * implementation.
 *
 * The `defaultValue` is PINNED on first use (a `useRef` captures the first value
 * passed) and reused on every subsequent render where the selected field is
 * undefined. Callers routinely pass a fresh literal each render (e.g.
 * `useBotFormSelector('indicators', [])`); returning that fresh literal would
 * hand consumers a new reference on every render and defeat memoization. Pinning
 * restores the stable-reference semantics the old `useMemo`-cached default had.
 *
 * @example
 * const futures = useBotFormSelector('futures');
 * const strategy = useBotFormSelector('strategy');
 *
 * @param key - The property key to select from the current bot settings
 * @returns The value of the property from the active bot type (dca/combo/grid)
 */
export const useBotFormSelector = <
  K extends Fields,
  V = K extends keyof BotFormData['dca']
    ? BotFormData['dca'][K]
    : K extends keyof BotFormData['combo']
      ? BotFormData['combo'][K]
      : K extends keyof BotFormData['grid']
        ? BotFormData['grid'][K]
        : unknown,
>(
  key: K,
  defaultValue?: V
): V => {
  const context = useContext(BotFormStateContext);
  // Keep hook order stable even outside a provider; throw AFTER the hook call.
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;

  // Pin the default to its first-seen value so an undefined field always yields
  // a reference-stable fallback, regardless of the caller passing a fresh
  // literal each render.
  const pinnedDefaultRef = useRef<V | undefined>(undefined);
  const pinnedDefaultSetRef = useRef(false);
  if (!pinnedDefaultSetRef.current) {
    pinnedDefaultSetRef.current = true;
    pinnedDefaultRef.current = defaultValue;
  }

  const selected = useStore(store, (s): V => {
    const fallback = pinnedDefaultRef.current;
    const formData = s.formData;
    switch (formData.type) {
      case BotTypesEnum.dca:
        return (formData.dca[key as keyof BotFormData['dca']] ??
          fallback) as V;
      case BotTypesEnum.combo:
        return (formData.combo[key as keyof BotFormData['combo']] ??
          fallback) as V;
      case BotTypesEnum.grid:
        return (formData.grid[key as keyof BotFormData['grid']] ??
          fallback) as V;
      default:
        return (formData.dca[key as keyof BotFormData['dca']] ??
          fallback) as V;
    }
  });

  if (!context) {
    throw new Error('useBotFormState must be used within a BotFormProvider');
  }

  return selected;
};

/**
 * Stable dispatch/action callbacks + rarely-changing flags from the bot form
 * context, read WITHOUT subscribing to the hot store. A component that only
 * DISPATCHES (updateFormData/setFormData/setBotVars/registerComponentError/…)
 * should read from here instead of `useBotFormState()` so it does NOT re-render
 * on every keystroke — the context identity is stable across keystrokes, so a
 * consumer re-renders only on a rare context change (tab switch, botVars edit),
 * never per keystroke. Every returned callback is itself referentially stable.
 */
export const useBotFormActions = () => {
  const context = useContext(BotFormStateContext);
  if (!context) {
    throw new Error('useBotFormActions must be used within a BotFormProvider');
  }
  const {
    updateFormData,
    setFormData,
    setBotVars,
    setErrors,
    setAlerts,
    setIsDirty,
    setIsLoading,
    setActiveTab,
    registerComponentError,
    resetFormData,
    enableEditing,
    disableEditing,
    toggleEditing,
    isFieldLocked,
    setQuickSetupMode,
    setSelectedPreset,
    setActiveChartPair,
  } = context;
  // Memoize on the (stable) callbacks so the returned object keeps identity even
  // across the rare context changes that don't touch a callback (e.g. botVars).
  return useMemo(
    () => ({
      updateFormData,
      setFormData,
      setBotVars,
      setErrors,
      setAlerts,
      setIsDirty,
      setIsLoading,
      setActiveTab,
      registerComponentError,
      resetFormData,
      enableEditing,
      disableEditing,
      toggleEditing,
      isFieldLocked,
      setQuickSetupMode,
      setSelectedPreset,
      setActiveChartPair,
    }),
    [
      updateFormData,
      setFormData,
      setBotVars,
      setErrors,
      setAlerts,
      setIsDirty,
      setIsLoading,
      setActiveTab,
      registerComponentError,
      resetFormData,
      enableEditing,
      disableEditing,
      toggleEditing,
      isFieldLocked,
      setQuickSetupMode,
      setSelectedPreset,
      setActiveChartPair,
    ]
  );
};

/**
 * Read the bot form `mode` without subscribing to the hot store. `mode` is a
 * provider prop and never changes for a given form, so this is maximally cheap.
 */
export const useBotFormMode = (): BotFormMode => {
  const context = useContext(BotFormStateContext);
  if (!context) {
    throw new Error('useBotFormMode must be used within a BotFormProvider');
  }
  return context.mode;
};

/**
 * Read whether this provider is one leg of a hedge bot, without subscribing to
 * the hot store. `isNestedLeg` is a provider prop and never changes for a given
 * form.
 */
export const useBotFormIsNestedLeg = (): boolean => {
  const context = useContext(BotFormStateContext);
  if (!context) {
    throw new Error(
      'useBotFormIsNestedLeg must be used within a BotFormProvider'
    );
  }
  return context.isNestedLeg;
};

/**
 * Read `botVars` (global-variable bindings) without subscribing to the hot
 * store. `botVars` is ordinary React state on the provider that changes only on
 * an explicit variable edit, never on a keystroke.
 */
export const useBotFormBotVars = (): BotVars | null => {
  const context = useContext(BotFormStateContext);
  if (!context) {
    throw new Error('useBotFormBotVars must be used within a BotFormProvider');
  }
  return context.botVars;
};

/**
 * Narrow subscription to the form `errors` object. `errors` is rewritten only
 * by the DEBOUNCED validation pass (~120ms), not by the synchronous keystroke,
 * so subscribing here does NOT re-render the consumer on each keystroke — unlike
 * the broad `useBotFormState()`. Prefer this in sections that render error
 * state but otherwise read fields via `useBotFormSelector`.
 */
export const useBotFormErrors = (): BotFormErrors => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const errors = useStore(store, (s) => s.errors);
  if (!context) {
    throw new Error('useBotFormErrors must be used within a BotFormProvider');
  }
  return errors;
};

/**
 * Narrow subscription to the MERGED form alerts (hot-validation `alerts` +
 * imperatively-registered `componentErrors`). Both slices change only on the
 * debounced validation pass / a component (un)mounting an error — never on the
 * synchronous keystroke — so this does NOT re-render the consumer per keystroke
 * (unlike the broad `useBotFormState()`). Merged identity is kept stable across
 * keystrokes via its own memo.
 */
export const useBotFormAlerts = (): BotFormAlerts => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const alerts = useStore(store, (s) => s.alerts);
  const componentErrors = useStore(store, (s) => s.componentErrors);
  const merged = useMemo(
    () => mergeBotFormAlerts(alerts, componentErrors),
    [alerts, componentErrors]
  );
  if (!context) {
    throw new Error('useBotFormAlerts must be used within a BotFormProvider');
  }
  return merged;
};

/**
 * Narrow read of a TOP-LEVEL bot-form field — the ones stored on `formData`
 * directly (`pair`, `pairMetadata`, `exchangeUUID`, `userFee`, `terminal`,
 * `name`, `favoriteIndicators`, …) rather than inside the dca/combo/grid
 * settings sub-object. `useBotFormSelector` reaches ONLY the nested settings;
 * this is its top-level sibling. Subscribes to just that one field so the
 * consumer re-renders only when it changes (Object.is) — top-level fields are
 * stable across a numeric keystroke into a settings field.
 */
export const useBotFormTopLevelSelector = <
  K extends keyof BotFormData,
  V = BotFormData[K],
>(
  key: K
): V => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const selected = useStore(store, (s): V => s.formData[key] as unknown as V);
  if (!context) {
    throw new Error(
      'useBotFormTopLevelSelector must be used within a BotFormProvider'
    );
  }
  return selected;
};

/**
 * The form's zustand store, for code that reads state at CALL time (save,
 * backtest, drag handlers, one-off effects) instead of subscribing. The store
 * reference is stable for the provider's life, so a caller does not re-render.
 */
export const useBotFormStoreApi = (): BotFormStore =>
  useBotFormInternalContext('useBotFormStoreApi').store;

/** `updateFormData`, or `undefined` outside a `BotFormProvider`. No store subscription. */
export const useOptionalBotFormUpdate = () =>
  useContext(BotFormStateContext)?.updateFormData;

/** The form store, or `null` outside a `BotFormProvider`. */
export const useOptionalBotFormStoreApi = (): BotFormStore | null =>
  useContext(BotFormStateContext)?.store ?? null;

/**
 * Stable getter for the CURRENT form data. Use it in callbacks that need the
 * whole form (save, backtest, export) so the component that owns the callback
 * does not have to subscribe to every keystroke.
 */
export const useBotFormGetFormData = (): (() => BotFormData) => {
  const store = useBotFormStoreApi();
  return useCallback(() => store.getState().formData, [store]);
};

/**
 * Generic narrow subscription: re-renders only when `selector`'s result changes
 * (Object.is, or `equality` when given). The selector must return a stable
 * value for unchanged input — a primitive, or a slice reference out of the
 * store — or pass `shallow`-style equality.
 */
export function useBotFormStoreSelector<T>(
  selector: (state: BotFormStoreState) => T,
  equality?: (a: T, b: T) => boolean
): T {
  const context = useContext(BotFormStateContext);
  const selected = useStoreSelectorWithFallback(selector, equality);
  if (!context) {
    throw new Error(
      'useBotFormStoreSelector must be used within a BotFormProvider'
    );
  }
  return selected;
}

/**
 * `useBotFormStoreSelector` that reads the empty default form outside a
 * `BotFormProvider` instead of throwing.
 */
function useStoreSelectorWithFallback<T>(
  selector: (state: BotFormStoreState) => T,
  equality?: (a: T, b: T) => boolean
): T {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const lastRef = useRef<{ value: T } | null>(null);
  const selected = useStore(store, (s) => {
    const next = selector(s);
    if (equality && lastRef.current && equality(lastRef.current.value, next)) {
      return lastRef.current.value;
    }
    lastRef.current = { value: next };
    return next;
  });
  return selected;
}

/** Narrow subscription to `isDirty` (flips once per edit session, not per key). */
export const useBotFormIsDirty = (): boolean =>
  useBotFormStoreSelector((s) => s.isDirty);

/**
 * The scroll-spy's active section. Changes while the user scrolls; only the
 * section nav should read it.
 */
export const useBotFormActiveTab = (): BotFormTabId =>
  useContext(BotFormActiveTabContext);

/**
 * Provider-optional read of what a variable-binding control needs: the form
 * `mode`, the `botVars` bindings and their setter. Reads the stable context
 * only (never the hot store), so a keystroke does not re-render the ~90 binding
 * controls in the form. Returns null outside a provider.
 */
export const useOptionalBotFormBinding = (): {
  mode: BotFormMode;
  botVars: BotVars | null;
  setBotVars: Dispatch<SetStateAction<BotVars | null>>;
} | null => {
  const context = useContext(BotFormStateContext);
  // A settings form outside a bot form (Signal Bot) provides the slice alone.
  const standalone = useContext(BotVarBindingContext);
  const mode = context?.mode ?? standalone?.mode;
  const botVars = (context ? context.botVars : standalone?.botVars) ?? null;
  const setBotVars = context?.setBotVars ?? standalone?.setBotVars;
  return useMemo(
    () =>
      mode && setBotVars ? { mode, botVars, setBotVars } : null,
    [mode, botVars, setBotVars]
  );
};

/**
 * Provider-optional narrow read of one TOP-LEVEL form field (`terminal`,
 * `pair`, …). `undefined` outside a provider.
 */
export const useOptionalBotFormTopLevelSelector = <K extends keyof BotFormData>(
  key: K
): BotFormData[K] | undefined => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const selected = useStore(store, (s) => s.formData[key]);
  return context ? selected : undefined;
};

/**
 * Provider-optional read of the STABLE form context (callbacks, mode, quick
 * setup mode, locks, …) without subscribing to the hot store. `undefined`
 * outside a provider. Hot fields (formData / errors / alerts / isDirty) are not
 * part of it — use the narrow hooks for those.
 */
export const useOptionalBotFormContext = ():
  | Omit<BotFormInternalContextValue, 'store'>
  | undefined => useContext(BotFormStateContext);

/**
 * Provider-optional narrow subscription to the merged alerts (see
 * `useBotFormAlerts`). `undefined` outside a provider.
 */
export const useOptionalBotFormAlerts = (): BotFormAlerts | undefined => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const alerts = useStore(store, (s) => s.alerts);
  const componentErrors = useStore(store, (s) => s.componentErrors);
  const merged = useMemo(
    () => mergeBotFormAlerts(alerts, componentErrors),
    [alerts, componentErrors]
  );
  return context ? merged : undefined;
};

/**
 * The STABLE form context (callbacks, mode, quick-setup mode, locks, draft
 * notice, …) without a store subscription. Throws outside a provider.
 */
export const useBotFormContext = (): Omit<
  BotFormInternalContextValue,
  'store'
> => useBotFormInternalContext('useBotFormContext');

/**
 * BROAD subscription to the whole `formData` (re-renders on every keystroke).
 * Only for components that genuinely render from most of the form; everything
 * else should use a narrow selector.
 */
export const useBotFormData = (): BotFormData =>
  useBotFormStoreSelector((s) => s.formData);

const pickInto = (
  source: Record<string, unknown> | undefined,
  keys: readonly string[]
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (!source) return out;
  for (const key of keys) {
    if (key in source) out[key] = source[key];
  }
  return out;
};

const pickedEqual = (
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  keys: readonly string[]
) => keys.every((key) => Object.is(a[key], b[key]));

/**
 * Narrow projection of the form: `type`, the listed top-level fields, and the
 * listed settings keys of each slice (dca / combo / grid). The result has the
 * `BotFormData` shape (so code written against `formData.x` keeps working) but
 * the caller re-renders ONLY when one of the picked values changes.
 */
export const useBotFormPick = (
  topKeys: readonly (keyof BotFormData)[],
  sliceKeys: readonly string[]
): BotFormData => {
  const context = useContext(BotFormStateContext);
  const picked = usePickImpl(topKeys, sliceKeys);
  if (!context) {
    throw new Error('useBotFormPick must be used within a BotFormProvider');
  }
  return picked;
};

/**
 * `useBotFormPick` that returns the picked fields of the empty default form
 * outside a `BotFormProvider` instead of throwing — for a control shared by
 * the bot form and standalone pages.
 */
export const useOptionalBotFormPick = (
  topKeys: readonly (keyof BotFormData)[],
  sliceKeys: readonly string[]
): BotFormData => usePickImpl(topKeys, sliceKeys);

const usePickImpl = (
  topKeys: readonly (keyof BotFormData)[],
  sliceKeys: readonly string[]
): BotFormData => {
  const topRef = useRef(topKeys);
  const sliceRef = useRef(sliceKeys);
  topRef.current = topKeys;
  sliceRef.current = sliceKeys;
  return useStoreSelectorWithFallback(
    (s) => {
      const fd = s.formData as unknown as Record<string, unknown>;
      return {
        ...pickInto(fd, ['type', ...(topRef.current as string[])]),
        dca: pickInto(fd['dca'] as Record<string, unknown>, sliceRef.current),
        combo: pickInto(fd['combo'] as Record<string, unknown>, sliceRef.current),
        grid: pickInto(fd['grid'] as Record<string, unknown>, sliceRef.current),
      } as unknown as BotFormData;
    },
    (a, b) => {
      const ra = a as unknown as Record<string, Record<string, unknown>>;
      const rb = b as unknown as Record<string, Record<string, unknown>>;
      return (
        pickedEqual(
          ra as unknown as Record<string, unknown>,
          rb as unknown as Record<string, unknown>,
          ['type', ...(topRef.current as string[])]
        ) &&
        pickedEqual(ra['dca'], rb['dca'], sliceRef.current) &&
        pickedEqual(ra['combo'], rb['combo'], sliceRef.current) &&
        pickedEqual(ra['grid'], rb['grid'], sliceRef.current)
      );
    }
  );
};

/**
 * `given` when the caller was handed form data (legacy hosts that still pass
 * it down as a prop), else the store's current form data. With `given` set the
 * caller does NOT re-render on store writes.
 */
export const useBotFormDataOr = (given?: BotFormData): BotFormData =>
  useBotFormStoreSelector((s) => given ?? s.formData);

/** Same as `useBotFormDataOr`, for the errors object. */
export const useBotFormErrorsOr = (given?: BotFormErrors): BotFormErrors =>
  useBotFormStoreSelector((s) => given ?? s.errors);

// ---------------------------------------------------------------------------
// Tracked form data
//
// Large legacy sections read `formData.something` in many places — directly,
// in memos and effects, and by handing `formData` to helpers. Listing every
// field by hand for a narrow selector is error-prone (a missed field freezes
// on screen), so these sections use a TRACKED read instead: the hook returns a
// proxy that records which fields the component (and anything it hands the
// proxy to) reads — top-level fields and settings fields one level down, e.g.
// `pair` or `dca.tpPerc` — and the component re-renders only when one of
// THOSE fields changes.
//
// Safety rules, so a read can over-subscribe but never under-subscribe:
//  - the recorded set only grows for the life of the component (a field read
//    once inside a memo stays subscribed even when the memo is later cached);
//  - enumerating a slice (spread, Object.keys, JSON.stringify) subscribes the
//    whole slice; enumerating the root subscribes everything;
//  - every read returns the store's CURRENT value, never an older snapshot.
// The proxy's identity changes exactly when a subscribed field changes, so
// memos and effects keyed on `[formData]` recompute when they must.

type TrackedSet = Set<string>;

const SLICE_KEYS = new Set(['dca', 'combo', 'grid']);

/** Reading this key off a tracked view returns the plain object behind it. */
const TRACKED_RAW = Symbol('botFormTrackedRaw');

/**
 * The plain form data behind a tracked view (or the value itself when it is
 * not one). Call it before handing form data to anything that KEEPS it — a
 * store, a template, component state — so the kept object is a plain
 * snapshot, not a live view.
 */
export const unwrapTrackedFormData = <T,>(value: T): T => {
  if (value !== null && typeof value === 'object') {
    const raw = (value as Record<symbol, unknown>)[TRACKED_RAW];
    if (raw) return raw as T;
  }
  return value;
};

const createTrackedView = (
  snapshot: BotFormData,
  tracked: TrackedSet,
  getLive: () => BotFormData
): BotFormData => {
  const sliceViews = new Map<string, { target: object; view: object }>();
  const sliceView = (sliceKey: string, sliceObj: object): object => {
    const hit = sliceViews.get(sliceKey);
    if (hit && hit.target === sliceObj) return hit.view;
    const view = new Proxy(sliceObj, {
      get(target, prop, receiver) {
        if (prop === TRACKED_RAW) return target;
        if (typeof prop === 'string') tracked.add(`${sliceKey}.${prop}`);
        return Reflect.get(target, prop, receiver);
      },
      has(target, prop) {
        if (typeof prop === 'string') tracked.add(`${sliceKey}.${prop}`);
        return Reflect.has(target, prop);
      },
      ownKeys(target) {
        tracked.add(`${sliceKey}.*`);
        return Reflect.ownKeys(target);
      },
    });
    sliceViews.set(sliceKey, { target: sliceObj, view });
    return view;
  };

  return new Proxy(snapshot as object, {
    get(_target, prop) {
      const live = getLive() as unknown as Record<string | symbol, unknown>;
      if (prop === TRACKED_RAW) return live;
      if (typeof prop !== 'string') return live[prop];
      tracked.add(prop);
      const value = live[prop];
      if (
        SLICE_KEYS.has(prop) &&
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        return sliceView(prop, value as object);
      }
      return value;
    },
    has(_target, prop) {
      if (typeof prop === 'string') tracked.add(prop);
      return Reflect.has(getLive() as unknown as object, prop);
    },
    ownKeys() {
      tracked.add('*');
      return Reflect.ownKeys(getLive() as unknown as object);
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'string') tracked.add(prop);
      const d = Reflect.getOwnPropertyDescriptor(
        getLive() as unknown as object,
        prop
      );
      // Proxy invariant: report as configurable (the target is a different
      // object than the live one).
      return d ? { ...d, configurable: true } : d;
    },
  }) as BotFormData;
};

const trackedFieldsEqual = (
  prev: BotFormData,
  next: BotFormData,
  tracked: TrackedSet
): boolean => {
  if (prev === next) return true;
  if (tracked.has('*')) return false;
  const p = prev as unknown as Record<string, Record<string, unknown>>;
  const n = next as unknown as Record<string, Record<string, unknown>>;
  for (const path of tracked) {
    const dot = path.indexOf('.');
    if (dot === -1) {
      // A bare slice key means the slice was only passed along; its fields are
      // tracked individually through the slice view.
      if (SLICE_KEYS.has(path)) continue;
      if (!Object.is(p[path], n[path])) return false;
      continue;
    }
    const slice = path.slice(0, dot);
    const key = path.slice(dot + 1);
    if (key === '*') {
      if (p[slice] !== n[slice]) return false;
      continue;
    }
    if (!Object.is(p[slice]?.[key], n[slice]?.[key])) return false;
  }
  return true;
};

/**
 * Tracked read of the form data (see the block comment above). Pass `given`
 * when a legacy host handed the component its form data as a prop: it is then
 * returned untouched and nothing is subscribed.
 */
export const useTrackedBotFormData = (given?: BotFormData): BotFormData => {
  const context = useContext(BotFormStateContext);
  const store = context?.store ?? EMPTY_BOT_FORM_STORE;
  const trackedRef = useRef<TrackedSet | null>(null);
  if (trackedRef.current === null) trackedRef.current = new Set();
  const tracked = trackedRef.current;
  const lastRef = useRef<BotFormData | null>(null);

  const snapshot = useStore(store, (s) => {
    if (given) return given;
    const next = s.formData;
    const last = lastRef.current;
    // Keep the snapshot this component last rendered with while none of the
    // fields it reads changed, so it does not re-render.
    if (last && trackedFieldsEqual(last, next, tracked)) return last;
    return next;
  });
  lastRef.current = given ? null : snapshot;

  const view = useMemo(
    () =>
      given
        ? null
        : createTrackedView(snapshot, tracked, () => store.getState().formData),
    [given, snapshot, tracked, store]
  );
  return given ?? (view as BotFormData);
};

/**
 * Drop-in replacement for `useBotFormState()` that does NOT re-render on every
 * keystroke: same shape, but `formData` is the tracked view (re-renders only
 * for fields the caller reads), and errors / alerts / isDirty are their own
 * narrow subscriptions (they change on the debounced validation pass or once
 * per edit session, never per keystroke).
 */
export const useTrackedBotFormState = (): BotFormStateContextValue => {
  const context = useBotFormInternalContext('useTrackedBotFormState');
  const activeTab = useContext(BotFormActiveTabContext);
  const formData = useTrackedBotFormData();
  const errors = useBotFormErrors();
  const alerts = useBotFormAlerts();
  const isDirty = useBotFormIsDirty();
  return useMemo(() => {
    const { store: _store, ...rest } = context;
    return { ...rest, activeTab, formData, errors, alerts, isDirty };
  }, [context, activeTab, formData, errors, alerts, isDirty]);
};
