import { motion } from 'framer-motion';
import GridStartBotDialog from '@/features/bots/shared/runtime/dialogs/GridStartBotDialog';
import { gridEditNeedsRebalance } from '@/utils/bots/grid/rebalance-on-edit';
import {
  ChevronDown,
  Loader2,
  Lock,
  /*  Merge, */
  Sparkles,
  Zap,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { mapWidgetMenuItemsToPanelMenu } from '@/components/bots/panels/menuUtils';
import { Celebration } from '@/components/onboarding/Celebration';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { useSinglePositionFormBridge } from '@/features/bots/bot-types/dca/form/hooks/useSinglePositionFormBridge';
import { useBaseFundingFormBridge } from '@/features/bots/bot-types/dca/form/hooks/useBaseFundingFormBridge';
// Dialog and input/label components are not used here; render logic moved to footer menu
import { Button } from '@/components/ui/button';
import {
  ScrollableFormTabNavigation,
  type ScrollableTabItem,
} from '@/components/ui/ScrollableFormTabNavigation';
import { SectionHeader } from '@/features/bots/shared/components/SectionHeader';
import {
  bindUserScrollIntent,
  isScrolledToBottom,
  measureSectionTops,
  pickActiveSection,
} from '@/features/bots/widgets/BotForm/sectionScrollSpy';
import {
  useBotFormSectionsVersion,
  withBotFormExtensionSections,
} from '@/lib/extensions/botFormExtensions';
import {
  BotFieldExtensionControl,
  BotFieldExtensionSlot,
  BotFormSectionHeaderFrame,
  BotFormSectionPanels,
} from '@/lib/extensions/botFieldExtensions';
import { Switch } from '@/components/ui/switch';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import WidgetWrapper, {
  type WidgetMenuActionItem,
} from '@/components/widgets/WidgetWrapper';
import {
  useBotFormActiveTab,
  useBotFormBotVars,
  useBotFormContext,
  useBotFormEditing,
  useBotFormGetFormData,
  useBotFormIsDirty,
  useBotFormSelector,
  useBotFormStoreApi,
  useBotFormStoreSelector,
  useBotFormTopLevelSelector,
  type BotFormMode,
  type BotFormTabId,
  type Fields,
} from '@/contexts/bots/form/BotFormProvider';
import { useLiveUpdate } from '@/contexts/LiveUpdateContext';
import { ShareBotDialog } from '@/features/bots/bot-types/dca/form/dialogs/ShareBotDialog';
/* import { SmartOrderMergeDialog } from '@/features/bots/bot-types/dca/form/dialogs/SmartOrderMergeDialog'; */
import { dcaTabDescriptors } from '@/features/bots/bot-types/dca/form/tabs';
import { gridTabDescriptors } from '@/features/bots/bot-types/grid/form/tabs';
/* import { validateHedgeFormData } from '@/features/bots/bot-types/hedge/form/validation'; */
/* import {
  HEDGE_BOT_TYPE_ID,
  HEDGE_COMBO_BOT_TYPE_ID,
  HEDGE_DCA_BOT_TYPE_ID,
} from '@/features/bots/modules/hedgeModule'; */
import SettingsAlert from '@/components/ui/SettingsAlert';
import { BotPlacementProgress } from '@/features/bots/widgets/BotForm/BotPlacementProgress';
import { useBalanceStore } from '@/stores/live/balanceStore';
import { useGridBotsStore } from '@/stores/live/gridBotsStore';
import { GRID_BOT_TYPE_ID } from '@/features/bots/registry/entries/grid';
import {
  AddFundsDialog,
  ReduceFundsDialog,
} from '@/features/bots/shared/runtime/dialogs';
import {
  useBotFormMutations,
  type RefreshBalancesResult,
} from '@/hooks/bots/base/useBotFormMutations';
import {
  useFormHandlers,
  type SaveExtraInput,
} from '@/hooks/bots/dca/useFormHandlers';
import {
  useBotFormInitialization,
  type BotSettingsMapper,
} from '@/hooks/bots/forms/useBotFormInitialization';
import {
  useExchangeMinimumBump,
  type ExchangeMinimumBumpEvent,
} from '@/hooks/bots/forms/useExchangeMinimumBump';
import { useBacktestPersistence } from '@/hooks/useBacktestPersistence';
import {
  extractPairAssets,
  normalizePairKey,
  resolveNativePairSymbol,
} from '@/utils/pairs';
import { useBotActions } from '@/hooks/useBotActions';
import {
  buildSurfaceItems,
  type BotActionId,
  type BotFormActionContext,
} from '@/features/bots/actions/botActions';
import {
  botKindFromType,
  formBotRef as formBotRefFor,
} from '@/features/bots/actions/botRef';
import { useBotTemplateShortcuts } from '@/hooks/useBotTemplatesSync';
import { getLocalPrices } from '@/helper/price';
import GridBacktestingEngine from '@/lib/backtester/gridWrapper';
import DCABacktesting from '@/lib/backtester/wrapper';
import {
  rememberRandomTestSource,
  type RandomTestSource,
} from '@/lib/backtester/randomRuns/client';
import logger from '@/lib/loggerInstance';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { mapFormDataToPayload } from '@/mappers/bots/dca/map-form-data-to-payload';
import {
  mapGridBotSettingsToFormData,
  type MapGridBotSettingsOptions,
} from '@/mappers/bots/grid/map-grid-bot-settings-to-form-data';
import { mapGridFormDataToPayload } from '@/mappers/bots/grid/map-grid-form-data-to-payload';
import { useBacktestPeriodStore } from '@/stores/backtestPeriodStore';
import {
  useBotTemplatesStore,
  type BotTemplate,
} from '@/stores/botTemplatesStore';
import {
  BotStartTypeEnum,
  BotTypesEnum,
  type BotVars,
  CloseConditionEnum,
  DCAOrderTypeEnum,
  ExchangeEnum,
  ExchangeIntervals,
  IndicatorAction,
  IndicatorSection,
  IndicatorsLogicEnum,
  InitialPriceFromEnum,
  StartConditionEnum,
  StrategyEnum,
  TerminalDealTypeEnum,
  type BacktestingSettings,
  type BacktestProgress,
  type Bot,
  BuyTypeEnum,
  type BotChartData,
  type DCABacktestingInput,
  type DCABacktestingResult,
  type DCABot,
  type DCABotSettings,
  type GRIDBacktestingInput,
  type GRIDBacktestingResultHistory,
  type GridBacktestingResult,
  type Settings,
  type SettingsIndicatorGroup,
  type SettingsIndicators,
  type Symbols,
} from '@/types';
import type { BotFormData } from '@/types/bots/form';
import {
  applyBacktestBudget,
  backtestBudgetAsset,
  localBacktestBalances,
  localDcaBacktestSettings,
} from './localBacktestSettings';
import { botStartTime } from './botStartBacktestPeriod';
import type { ComboBot } from '@/types/comboBot';
import type { GridBot } from '@/types/gridBot';
import { useExampleOrdersStore } from '@/contexts/bots/form/formStoreContexts';
import type { ExampleOrdersStoreContext } from '@/utils/bots/dca/example-orders-core';
import { validateDcaFormData } from '@/utils/bots/dca/validation';
import {
  readGridBacktestNumbers,
  validateGridFormData,
} from '@/utils/bots/grid/validation';
import { buildBotListRoute, buildBotViewRoute } from '@/utils/bots/navigation';
import { isFuturesExchange } from '@/utils/exchangeUtils';
import { COMBO_BOT_TYPE_ID } from '../../registry';
import { useBacktestLimitationsGate } from '@/features/bots/backtest-limitations/useBacktestLimitationsGate';
import {
  useBotFormBacktestActions,
  type BotFormBacktestSnapshot,
} from '@/lib/extensions/botFormBacktestActions';
import BacktestSettingsDialog, {
  type BacktestConfig,
} from './components/BacktestSettingsDialog';
import { toBacktestFee } from '@/utils/bots/backtestFee';
import {
  BacktestResultsFullModal,
  buildBacktestViewModel,
  type BacktestViewModelMeta,
} from '@/components/widgets/bots/backtest/redesign';
import { BotFormAlertButton } from './components/BotFormAlertButton';
import { DraftRestoredNotice } from './components/DraftRestoredNotice';
import {
  BotFormFooter,
  type ToggleStatusPayload,
} from './components/BotFormFooter';
import { BotSettingsImportExportDialog } from './components/BotSettingsImportExportDialog';
import { QuickBotForm } from './QuickBotForm';
import { QuickGridBotForm } from './QuickGridBotForm';
import { QuickModeToggle } from './components/QuickModeToggle';
import {
  AllStrategiesPanelContext,
  type AllStrategiesPanelContextValue,
  type AllStrategiesPanelState,
} from './components/allStrategiesPanelContext';
import { Slot } from '@/lib/extensions';
import { useContainerWidth } from '@/hooks/useContainerWidth';
import { useRenderLoopTripwire } from '@/hooks/useRenderLoopTripwire';
import { registerCrashStateProvider } from '@/lib/crashBreadcrumbs';
import { useBotFormRegistryContext } from './context';
import type { BotSettingsMapperContext } from './hooks/useBotFormInitialization';
/* import { useBotSmartOrders } from './hooks/useBotSmartOrders';
import { useMergeSmartOrders } from './hooks/useMergeSmartOrders'; */
import { resolveChartSymbol } from './chartSymbol';
import { buildBotFormPayloadMapper } from './payloadMapper';
import {
  pickDefaultPair,
  useBotFormQuery,
} from './providers/BotFormQueryProvider';
import type {
  BotFormProps,
  BotFormTabComponentProps,
  BotFormTabDescriptor,
  GetBalanceFn,
} from './types';

export const NEW_SHELL_DEBUG_FLAG = 'VITE_BOT_FORM_DEBUG';

const createWidgetMetadata = (widgetId: string) => ({
  id: widgetId,
  type: 'bot-form' as const,
  category: 'Management',
  defaultSize: { w: 4, h: 8 },
  minSize: { w: 4, h: 6 },
  maxSize: { w: 6, h: 12 },
  hasOptions: true,
});

const resolveWidgetValue = (
  mode: BotFormMode,
  formData: Pick<BotFormData, 'name' | 'pair'>,
  bot: { settings?: unknown; status?: string } | null
) => {
  if (mode === 'create') {
    return {
      primary: formData.name || 'New Bot',
      secondary:
        formData.pair?.[0] ||
        (Array.isArray(formData.pair) && formData.pair.length > 0
          ? formData.pair[0]
          : 'Configure pair'),
    };
  }

  const botName = (bot?.settings as { name?: string } | undefined)?.name;
  const botPairs = (bot?.settings as { pair?: string | string[] } | undefined)
    ?.pair;
  const pairLabel = Array.isArray(botPairs)
    ? botPairs[0]
    : typeof botPairs === 'string'
      ? botPairs
      : 'No pair';

  return {
    primary: botName || 'Unnamed Bot',
    secondary: `${bot?.status || 'Unknown'} - ${pairLabel}`,
  };
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A fresh local backtest result captured for the redesigned results modal.
 * `strategy` tells the modal which view to render (DCA / Combo / Grid). The
 * `summary` powers the footer "VIEW RESULTS" chip without re-deriving it.
 */
interface BacktestResultCapture {
  result:
    | DCABacktestingResult
    | GRIDBacktestingResultHistory;
  strategy: string;
  settings: DCABotSettings;
  meta: BacktestViewModelMeta;
  summary: { netPerc: number; winRate: number; deals: number };
  /** DCA only: the run's engine input + result, for the random-entry band (spec 150). */
  randomTest?: RandomTestSource;
}

const isGridBotEntity = (
  value: DCABot | GridBot | ComboBot | null
): value is GridBot => Boolean(value && 'levels' in value);

const isDcaBotEntity = (
  value: DCABot | GridBot | ComboBot | null
): value is DCABot => Boolean(value && 'usage' in value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const stringifyInitialPrice = (value: unknown): string | undefined => {
  if (isFiniteNumber(value)) {
    return value.toString();
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  return undefined;
};

const pickInitialPriceFrom = (
  source: unknown
): InitialPriceFromEnum | undefined => {
  if (!source || typeof source !== 'object') {
    return undefined;
  }

  const from = (source as { initialPriceFrom?: unknown }).initialPriceFrom;

  if (typeof from === 'string' && from.trim()) {
    return from.trim() as InitialPriceFromEnum;
  }

  return undefined;
};

type ComparableField = Fields;

const TRACKED_FIELDS: Array<Fields> = [
  'name',
  'pair',
  'topPrice',
  'lowPrice',
  'budget',
  'ordersInAdvance',
  'useOrderInAdvance',
  'gridStep',
  'levels',
  'sellDisplacement',
  'gridType',
  'profitCurrency',
  'orderFixedIn',
  'tpSl',
  'tpSlLimit',
  'sl',
  'slLimit',
  'tpSlCondition',
  'slCondition',
  'tpSlAction',
  'slAction',
  'useStartPrice',
  'startPrice',
  'tpTopPrice',
  'slLowPrice',
  'leverage',
  'prioritize',
  'futures',
  'coinm',
  'marginType',
];

const NUMERIC_FIELDS = new Set<ComparableField>([
  'topPrice',
  'lowPrice',
  'budget',
  'ordersInAdvance',
  'gridStep',
  'sellDisplacement',
  'startPrice',
  'levels',
  'leverage',
  'tpTopPrice',
  'slLowPrice',
  'initialPrice',
]);

const BOOLEAN_FIELDS = new Set<ComparableField>([
  'useOrderInAdvance',
  'tpSl',
  'tpSlLimit',
  'sl',
  'slLimit',
  'useStartPrice',
  'futures',
  'coinm',
]);

const ARRAY_FIELDS = new Set<ComparableField>(['pair']);

const normalizeValue = (field: ComparableField, value: unknown): unknown => {
  if (NUMERIC_FIELDS.has(field)) {
    if (value === '' || value === null || value === undefined) {
      return undefined;
    }

    const parsed =
      typeof value === 'number'
        ? value
        : typeof value === 'string'
          ? Number.parseFloat(value)
          : Number.NaN;

    return Number.isFinite(parsed) ? parsed : undefined;
  }

  if (BOOLEAN_FIELDS.has(field)) {
    return Boolean(value);
  }

  if (ARRAY_FIELDS.has(field)) {
    if (!Array.isArray(value)) {
      return undefined;
    }

    return [...value].map(String).sort().join('|');
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  return value ?? undefined;
};

interface GridSnapshot {
  values: Record<string, unknown>;
  initialPrice: number | undefined;
}

const createSnapshot = (data: BotFormData): GridSnapshot => {
  const values: Record<string, unknown> = {};
  for (const field of TRACKED_FIELDS) {
    values[field] = normalizeValue(
      field,
      field in data
        ? data[field as keyof BotFormData]
        : field in data['dca']
          ? data['dca'][field as keyof BotFormData['dca']]
          : field in data['combo']
            ? data['combo'][field as keyof BotFormData['combo']]
            : field in data['grid']
              ? data['grid'][field as keyof BotFormData['grid']]
              : undefined
    );
  }

  const initialPrice = normalizeValue('initialPrice', data.initialPrice) as
    | number
    | undefined;

  return {
    values,
    initialPrice,
  };
};

const evaluateAskToReset = (
  snapshot: GridSnapshot,
  current: BotFormData
): {
  askToReset: boolean;
  changedFields: string[];
  initialPriceChanged: boolean;
} => {
  const changedFields = TRACKED_FIELDS.filter((field) => {
    const baseline = snapshot.values[field];
    const nextValue = normalizeValue(
      field,
      field in current
        ? current[field as keyof BotFormData]
        : field in current['dca']
          ? current['dca'][field as keyof BotFormData['dca']]
          : field in current['combo']
            ? current['combo'][field as keyof BotFormData['combo']]
            : field in current['grid']
              ? current['grid'][field as keyof BotFormData['grid']]
              : undefined
    );
    return baseline !== nextValue;
  });

  const currentInitialPrice = normalizeValue(
    'initialPrice',
    current.initialPrice
  ) as number | undefined;
  const initialPriceChanged = snapshot.initialPrice !== currentInitialPrice;

  let askToReset = changedFields.length > 0;

  if (changedFields.length === 1 && changedFields[0] === 'name') {
    askToReset = false;
  }

  if (initialPriceChanged && (changedFields.length === 0 || !askToReset)) {
    askToReset = false;
  }

  return {
    askToReset,
    changedFields,
    initialPriceChanged,
  };
};

/**
 * Import / export dialog with its export JSON built from the CURRENT form —
 * but only while it is open. Closed, it subscribes to nothing (the shell used
 * to rebuild the whole export payload on every render, i.e. every keystroke).
 */
const ImportExportDialogHost: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  botTypeLabel: string;
  mode: BotFormMode;
  exportSettings: (formData: BotFormData) => string | null;
  onImport: React.ComponentProps<
    typeof BotSettingsImportExportDialog
  >['onImport'];
}> = ({ open, onOpenChange, botTypeLabel, mode, exportSettings, onImport }) => {
  const openFormData = useBotFormStoreSelector((s) =>
    open ? s.formData : null
  );
  const getFormData = useBotFormGetFormData();
  const initialJson = useMemo(
    () => (openFormData ? (exportSettings(openFormData) ?? undefined) : undefined),
    [openFormData, exportSettings]
  );
  return (
    <BotSettingsImportExportDialog
      open={open}
      onOpenChange={onOpenChange}
      botTypeLabel={botTypeLabel}
      mode={mode}
      initialJson={initialJson}
      onImport={onImport}
      onExport={() => {
        const result = exportSettings(getFormData());
        if (!result)
          throw new Error('Failed to generate bot settings export payload.');
        return result;
      }}
    />
  );
};

const BotForm: React.FC<BotFormProps> = ({
  widgetId = 'bot-form',
  isEditable = true,
  mode: propMode,
  botId: _botId,
  defaultTab,
  onCollapse,
  onTabMove,
  menuActions,
  data,
  settings: _settings,
  onSubmitSuccess: _onSubmitSuccess,
  debug: debugProp,
  variant = 'widget',
  hideSectionNavigation = false,
  forceSubmitDisabled = false,
  hideFooter = false,
  footerOverride,
  initialBot,
  skipInitialBotHydration,
  onPanelMenuChange,
  onFormDataChange,
  tabDescriptorsFilter,
  onBacktestComplete,
}) => {
  // Active example-orders store — the shared global for regular bots, or this
  // form's isolated instance when rendered inside an isolateStores
  // BotFormProvider (hedge leg).
  const exampleOrdersStore = useExampleOrdersStore();
  // Register template shortcuts and remove stale ones
  useBotTemplateShortcuts();
  const dataMode = data?.['mode'] as BotFormMode | undefined;
  const mode: BotFormMode = propMode ?? dataMode ?? 'edit';

  const debugEnabled =
    debugProp ?? import.meta.env['VITE_BOT_FORM_DEBUG'] === 'true';

  // Render-loop tripwire (additive, non-fatal). This component is the innermost
  // app frame of the React #185 crashes reported as Claus #575 / #503 / #425 —
  // by the time the boundary catches one, the oscillating prop is gone, so the
  // report can only name the component. The wire captures the changed-prop
  // history BEFORE the crash. Kill via localStorage['gainium:tripwire']='off'.
  useRenderLoopTripwire('BotFormShell', {
    widgetId,
    isEditable,
    mode: propMode,
    defaultTab,
    onCollapse,
    onTabMove,
    menuActions,
    data,
    debug: debugProp,
    variant,
    hideSectionNavigation,
    forceSubmitDisabled,
    hideFooter,
    footerOverride,
    initialBot,
    onPanelMenuChange,
    onFormDataChange,
    tabDescriptorsFilter,
    onBacktestComplete,
  });

  const { botExperience } = useBotFormRegistryContext();
  const experienceAdapters = botExperience.adapters;
  const experienceFormContract = botExperience.form;

  const resolvedWidgetId = widgetId ?? 'bot-form';
  const isGridBot = useMemo(
    () => botExperience.id === GRID_BOT_TYPE_ID,
    [botExperience.id]
  );
  const isComboBot = useMemo(
    () => botExperience.id === COMBO_BOT_TYPE_ID,
    [botExperience.id]
  );

  /*  const isHedgeBot = useMemo(() => {
    switch (botExperience.id) {
      case HEDGE_BOT_TYPE_ID:
      case HEDGE_DCA_BOT_TYPE_ID:
      case HEDGE_COMBO_BOT_TYPE_ID:
        return true;
      default:
        return false;
    }
  }, [botExperience.id]); */

  const useRiskReward = useBotFormSelector('useRiskReward');

  const { balanceSelectors } = useLiveUpdate();
  const { getBalance } = balanceSelectors;
  const { persistBacktestResult, persistGridBacktestResult } =
    useBacktestPersistence();
  const getPeriod = useBacktestPeriodStore((state) => state.getPeriod);

  // The shell reads the STABLE context plus a handful of narrow slices. It
  // never subscribes to the whole form state: a keystroke must not re-render
  // the shell (and through it every section). Callbacks that need the whole
  // form (save, backtest, export, chart drag) read it at call time through
  // `getFormData()`.
  const {
    setActiveTab,
    isLoading,
    setErrors,
    setIsDirty,
    setFormData,
    resetFormData,
    isFieldLocked,
    features,
    updateFormData,
    quickSetupMode,
    setQuickSetupMode,
    isNestedLeg,
    activeChartPair,
    draftRestoredAt,
    dismissDraftNotice,
    discardDraft,
    clearDraft,
  } = useBotFormContext();
  const activeTab = useBotFormActiveTab();
  const isDirty = useBotFormIsDirty();
  const botFormStore = useBotFormStoreApi();
  const getFormData = useBotFormGetFormData();
  const formExchangeUUID = useBotFormTopLevelSelector('exchangeUUID');
  const formBotType = useBotFormTopLevelSelector('type');
  const formTerminal = useBotFormTopLevelSelector('terminal');
  const formPair = useBotFormTopLevelSelector('pair');
  const formName = useBotFormTopLevelSelector('name');
  const formPairMetadata = useBotFormTopLevelSelector('pairMetadata');
  const formAskToReset = useBotFormTopLevelSelector('askToReset');
  const formUserFee = useBotFormTopLevelSelector('userFee');
  const terminalDealType = useBotFormStoreSelector(
    (s) => s.formData.dca?.terminalDealType
  );
  const dcaStrategy = useBotFormStoreSelector((s) => s.formData.dca?.strategy);
  const dcaFutures = useBotFormStoreSelector((s) => s.formData.dca?.futures);
  const { isReadOnly } = useBotFormEditing();

  // Contribute the form's CONFIGURATION to any crash report raised while this
  // form is mounted. Breadcrumbs already record what the user did; this records
  // what the form was set to, which is the half that made #575 and its
  // predecessors unreproducible — a componentStack cannot say which tab, bot
  // type or preset was selected.
  //
  // Enum-ish values and error/alert FIELD NAMES only. Deliberately no formData
  // values: it carries the bot name and other free text, and this payload lands
  // in a long-lived feed readable by anything holding `userErrorsRead`.
  const crashStateRef = useRef<Record<string, unknown>>({});
  crashStateRef.current = {
    botType: botExperience.id,
    mode,
    variant,
    activeTab,
    quickSetupMode,
    isNestedLeg,
    isDirty,
    isReadOnly,
    isLoading,
    isEditable,
    hasRestoredDraft: draftRestoredAt !== null,
    hasActiveChartPair: activeChartPair !== null,
  };
  useEffect(
    () =>
      registerCrashStateProvider(`botForm:${resolvedWidgetId}`, () => {
        // Read the hot values at crash time instead of subscribing to them.
        const { formData, errors } = botFormStore.getState();
        return {
          ...crashStateRef.current,
          pairCount: Array.isArray(formData?.['pair'])
            ? (formData['pair'] as unknown[]).length
            : undefined,
          errorFields: Object.keys(errors ?? {}),
        };
      }),
    [resolvedWidgetId, botFormStore]
  );

  const {
    bot: queryBot,
    botSettings,
    exchanges,
    exchangesLoading,
    refetchExchanges,
    currentExchange,
    pairMetadata,
  } = useBotFormQuery();
  // Prefer a caller-supplied bot (e.g. hedge legs which can't be fetched
  // via the standard botId-based query) over the query result.
  const bot = initialBot ?? queryBot;

  // Single position per pair (DCA bots only): backend capability, the saved
  // value (merged into the settings the form initializes from), the save
  // confirmation and the backtest refusal.
  const singlePositionSaveRef = useRef<(extra: SaveExtraInput) => void>(
    () => undefined
  );
  const singlePosition = useSinglePositionFormBridge({
    enabled:
      !isGridBot &&
      !isComboBot &&
      !isNestedLeg &&
      !formTerminal &&
      (mode === 'create' || mode === 'edit'),
    mode,
    botId: _botId ?? (bot as { _id?: string } | null | undefined)?._id,
    bot,
    botSettings,
    getFormData,
    setFormData,
    setErrors,
    save: (extra) => singlePositionSaveRef.current(extra),
  });
  const { interceptSave: interceptSinglePositionSave } = singlePosition;
  // Base funding (short spot DCA / combo): backend capability and the saved
  // value, merged into the settings the form initializes from.
  const baseFunding = useBaseFundingFormBridge({
    enabled:
      !isGridBot &&
      !isNestedLeg &&
      !formTerminal &&
      (mode === 'create' || mode === 'edit'),
    kind: isComboBot ? 'combo' : 'dca',
    mode,
    botId: _botId ?? (bot as { _id?: string } | null | undefined)?._id,
    bot: singlePosition.bot,
    botSettings: singlePosition.botSettings,
    setFormData,
  });

  const navigate = useNavigate();

  const [showImportExportDialog, setShowImportExportDialog] = useState(false);
  // Template creation/edit state moved to footer templates menu component
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [showBacktestDialog, setShowBacktestDialog] = useState(false);
  const [backtestProgress, setBacktestProgress] =
    useState<BacktestProgress | null>(null);
  // Redesigned backtest results: the fresh in-memory result is captured the
  // moment a local run completes (the deals/portfolio/transaction arrays are
  // discarded after persistence, so this is the only place to capture them).
  // The footer's "VIEW RESULTS" chip and the full-screen modal both render
  // against it. Works for any bot type — `strategy` drives how the modal
  // renders (DCA / Combo / Grid). Reset to null at the start of every run so
  // it never shows stale data.
  const [backtestResult, setBacktestResult] =
    useState<BacktestResultCapture | null>(null);
  const [resultsModalOpen, setResultsModalOpen] = useState(false);

  // Footer summary chip (net %, win %, deals) — derived from the captured
  // result. Grid has no deals/win-rate, so those read 0 there (acceptable).
  const backtestSummary = useMemo(
    () =>
      backtestResult
        ? {
            netPerc: backtestResult.summary.netPerc,
            winRate: backtestResult.summary.winRate,
            deals: backtestResult.summary.deals,
          }
        : null,
    [backtestResult]
  );
  const backtesterInstanceRef = useRef<DCABacktesting | null>(null);
  const gridBacktesterInstanceRef = useRef<GridBacktestingEngine | null>(null);
  const cancelLocalBacktest = useCallback(() => {
    logger.info('[backtester] Cancel local backtest requested', {
      hasInstance:
        !!backtesterInstanceRef.current || !!gridBacktesterInstanceRef.current,
    });
    try {
      if (backtesterInstanceRef.current?.stopBacktest) {
        logger.info('[backtester] Calling stopBacktest on DCA instance');
        backtesterInstanceRef.current.stopBacktest();
      } else if (backtesterInstanceRef.current?.stop) {
        logger.info('[backtester] Setting stop flag on DCA instance');
        backtesterInstanceRef.current.stop = true;
      }
      if (gridBacktesterInstanceRef.current?.stopBacktest) {
        logger.info('[backtester] Calling stopBacktest on Grid instance');
        gridBacktesterInstanceRef.current.stopBacktest();
      } else if (gridBacktesterInstanceRef.current?.stop) {
        logger.info('[backtester] Setting stop flag on Grid instance');
        gridBacktesterInstanceRef.current.stop = true;
      }
    } catch (e) {
      logger.warn('[backtester] error invoking stop', {
        err: e instanceof Error ? e.message : String(e),
      });
    }
    setBacktestProgress(null);
    logger.info('[backtester] Cancel local backtest completed');
  }, [backtesterInstanceRef, gridBacktesterInstanceRef]);
  const [showCelebration, setShowCelebration] = useState(false);
  const [createdBotId, setCreatedBotId] = useState<string | undefined>();

  const exchangeUUIDForMutations = useMemo(() => {
    if (bot?.exchangeUUID) {
      return bot.exchangeUUID;
    }

    const exchangeValue =
      typeof formExchangeUUID === 'string' &&
      formExchangeUUID.trim().length > 0
        ? formExchangeUUID
        : undefined;

    return exchangeValue;
  }, [bot?.exchangeUUID, formExchangeUUID]);

  const {
    updateMutation,
    statusToggleMutation,
    createMutationAdapter,
    getBalances,
    updateBalances,
  } = useBotFormMutations({
    mode,
    ...(exchangeUUIDForMutations
      ? { exchangeUUID: exchangeUUIDForMutations }
      : {}),
    debug: debugEnabled,
    botType: formBotType,
  });

  // The exchange whose balances the form should hydrate. In edit mode the
  // exchange is locked to the persisted bot. In create/clone mode the user's
  // live selection (`formData.exchangeUUID`) is authoritative — a bot cloned
  // from a source on another exchange must NOT keep reading the source's
  // balances, which left the base order showing $0 for the picked exchange.
  const effectiveBalanceExchangeUUID = useMemo(() => {
    const trimmedExchangeUUID =
      typeof formExchangeUUID === 'string' &&
      formExchangeUUID.trim().length > 0
        ? formExchangeUUID.trim()
        : undefined;

    return mode === 'edit'
      ? (bot?.exchangeUUID ?? trimmedExchangeUUID)
      : (trimmedExchangeUUID ?? bot?.exchangeUUID);
  }, [mode, bot?.exchangeUUID, formExchangeUUID]);

  useEffect(() => {
    // Load balances for the currently-selected exchange. A clone seeds a
    // non-null `bot` while in create mode, so we must NOT early-out on
    // `bot?._id` here (that skipped balance loading entirely and left the
    // base-order balance stuck at $0). `isLoading` already defaults to false
    // in create mode, so nothing else needs clearing.
    if (effectiveBalanceExchangeUUID) {
      getBalances(effectiveBalanceExchangeUUID).catch((error: unknown) => {
        console.error('❌ [BotFormShell] Failed to load balances', error);
      });
      return;
    }

    // No specific exchange yet (fresh create before a pick) — fetch all.
    if (!bot?._id) {
      getBalances(undefined, true).catch((error: unknown) => {
        console.error('❌ [BotFormShell] Failed to load balances', error);
      });
    }
  }, [effectiveBalanceExchangeUUID, bot?._id, getBalances]);

  const handleUpdateBalances =
    useCallback(async (): Promise<RefreshBalancesResult> => {
      // Refresh the exchange the user is actually configuring — in clone mode
      // that's the picked exchange, not the source bot's (which made the
      // "Update balance" button refresh the wrong account and stay at $0).
      const targetExchangeUUID = effectiveBalanceExchangeUUID;

      if (!targetExchangeUUID) {
        if (debugEnabled) {
          console.warn(
            '⚠️ [BotFormShell] No exchange UUID available for balance update'
          );
        }
        return {
          status: 'skipped',
          reason: 'No exchange selected',
        };
      }

      const outcome = await updateBalances(targetExchangeUUID);

      if (outcome.status === 'ok') {
        const message = outcome.message?.trim().length
          ? outcome.message
          : 'Balances refreshed successfully.';
        toast.success(message);
      } else if (outcome.status === 'error') {
        const reason = outcome.reason?.trim().length
          ? outcome.reason
          : 'Failed to refresh balances.';
        toast.error(`Failed to refresh balances: ${reason}`);
      } else if (outcome.status === 'skipped' && outcome.reason) {
        toast.warning(outcome.reason);
      }
      return outcome;
    }, [effectiveBalanceExchangeUUID, debugEnabled, updateBalances]);

  const handleCreateSuccess = useCallback(
    (created: unknown) => {
      type CreatedBotLike = Partial<DCABot> & { id?: string; botId?: string };
      const createdBot = (created ?? null) as CreatedBotLike | null;

      const newBotId =
        typeof createdBot?._id === 'string'
          ? createdBot._id
          : typeof createdBot?.id === 'string'
            ? createdBot.id
            : typeof createdBot?.botId === 'string'
              ? createdBot.botId
              : undefined;

      if (!newBotId) {
        toast.warning(
          'Bot created, but the new bot ID was not returned. Please refresh the bots list to continue.'
        );
        if (debugEnabled) {
          console.warn(
            '[BotFormShell] Missing bot identifier in create response',
            createdBot
          );
        }
        return;
      }

      if (createdBot?.exchangeUUID) {
        getBalances(createdBot.exchangeUUID).catch((error: unknown) => {
          if (debugEnabled) {
            console.error(
              '[BotFormShell] Failed to refresh balances after creation',
              error
            );
          }
        });
      }

      void refetchExchanges().catch((error: unknown) => {
        if (debugEnabled) {
          console.error(
            '[BotFormShell] Failed to refetch exchanges after creation',
            error
          );
        }
      });

      // The bot is on the server now — the local draft is no longer
      // "unsaved work" and must not resurface on the next New Bot visit.
      clearDraft();

      // Show celebration instead of immediately navigating
      setCreatedBotId(newBotId);
      setShowCelebration(true);
    },
    [debugEnabled, refetchExchanges, getBalances, clearDraft]
  );

  // Post-create dialog actions. Celebration calls onClose after each one,
  // which clears createdBotId — so read it before navigating.
  const startCreatedBot = useCallback(
    (
      id: string,
      grid?: { buyType: BuyTypeEnum; buyCount?: string; buyAmount?: number }
    ) => {
      statusToggleMutation.mutate(
        { id, status: 'open', ...(grid ?? {}) },
        { onSuccess: () => toast.success('Bot started') }
      );
      // Don't wait for the mutation: `{base}/view/:id` is the list page with
      // the bot open in its sidebar, which reflects the status once it lands.
      navigate(buildBotViewRoute(botExperience.id, id));
    },
    [botExperience.id, navigate, statusToggleMutation]
  );

  // A grid start goes through the start dialog, as it does from the footer:
  // the dialog is where the balance is checked and the buy type chosen.
  // Starting straight from here skipped both — the bot started on an empty
  // wallet and every grid order failed. The celebration clears
  // `createdBotId` on close, so the id is held separately.
  const [celebrationGridStartId, setCelebrationGridStartId] = useState<
    string | undefined
  >(undefined);

  const handleCelebrationStartBot = useCallback(() => {
    if (!createdBotId) return;
    if (isGridBot) {
      setCelebrationGridStartId(createdBotId);
      return;
    }
    startCreatedBot(createdBotId);
  }, [createdBotId, isGridBot, startCreatedBot]);

  const handleCelebrationGridStartConfirm = useCallback(
    (buyType: BuyTypeEnum, buyCount?: string, buyAmount?: number) => {
      if (!celebrationGridStartId) return;
      const id = celebrationGridStartId;
      setCelebrationGridStartId(undefined);
      startCreatedBot(id, {
        buyType,
        ...(buyCount ? { buyCount } : {}),
        ...(buyAmount !== undefined ? { buyAmount } : {}),
      });
    },
    [celebrationGridStartId, startCreatedBot]
  );

  const celebrationGridStartDialog = isGridBot ? (
    <GridStartBotDialog
      open={!!celebrationGridStartId}
      onOpenChange={(open) => {
        if (!open) setCelebrationGridStartId(undefined);
      }}
      onConfirm={handleCelebrationGridStartConfirm}
      isProcessing={statusToggleMutation.isPending}
      botCreated
    />
  ) : null;

  const handleCelebrationAllBots = useCallback(() => {
    navigate(buildBotListRoute(botExperience.id));
  }, [botExperience.id, navigate]);

  const handleCelebrationNewBot = useCallback(() => {
    // Already on the create page, so the route alone would not remount the
    // form — clear the just-submitted settings explicitly.
    resetFormData();
    navigate(`${buildBotListRoute(botExperience.id)}/new`);
  }, [botExperience.id, navigate, resetFormData]);

  const handleCelebrationClose = useCallback(() => {
    setShowCelebration(false);
    setCreatedBotId(undefined);
  }, []);

  const gridMapper = useMemo<BotSettingsMapper | undefined>(() => {
    if (!isGridBot) {
      return undefined;
    }

    return (
      _botType: BotTypesEnum,
      settings: unknown,
      context: { bot?: unknown; debug?: boolean }
    ) => {
      const mapperOptions: Parameters<typeof mapGridBotSettingsToFormData>[1] =
        {
          bot:
            (context.bot as {
              exchange?: string;
              exchangeUUID?: string;
              settings?: Record<string, unknown>;
            }) || null,
        };

      if (context.debug !== undefined) {
        mapperOptions.debug = context.debug;
      }

      return mapGridBotSettingsToFormData(settings, mapperOptions);
    };
  }, [isGridBot]);

  const moduleMapper = useMemo<BotSettingsMapper | undefined>(() => {
    if (!experienceAdapters?.mapBackendToForm) {
      return undefined;
    }

    return (
      _botType: BotTypesEnum,
      settings: unknown,
      context: BotSettingsMapperContext
    ) => {
      // The dca/combo `mapBackendToForm` adapters call
      // `mapBotSettingsToFormData` without forwarding the bot context, so
      // the mapper's `exchangeUUID` fallback chain (`options.bot.exchangeUUID`)
      // can't fire. For standalone bots this is fine — `settingsSource`
      // upstream is the wrapper from `useBotSettings` (it already carries
      // `exchangeUUID` at the top level). For hedge legs we don't have that
      // wrapper (legs aren't reachable via `useBotSettings`), so synthesize
      // a wrapper-shaped object using `context.bot` whenever the incoming
      // payload looks like an inner settings object only. The dca mapper
      // unwraps via `settingsWrapper.settings ?? settingsWrapper`, so
      // both shapes work.
      const ctxBot = context.bot as
        | { exchangeUUID?: string }
        | null
        | undefined;
      const settingsObj =
        settings && typeof settings === 'object'
          ? (settings as Record<string, unknown>)
          : null;
      const looksLikeWrapper = !!settingsObj && 'settings' in settingsObj;
      const payload =
        ctxBot?.exchangeUUID && settingsObj && !looksLikeWrapper
          ? { settings: settingsObj, exchangeUUID: ctxBot.exchangeUUID }
          : settings;
      const mapped = experienceAdapters.mapBackendToForm?.(payload) ?? {};
      return {
        formData: {
          ...(mapped as Partial<BotFormData>),
        } as BotFormData,
      };
    };
  }, [experienceAdapters]);

  const initializationMapper = useMemo<BotSettingsMapper | undefined>(() => {
    if (isGridBot && gridMapper) {
      return gridMapper;
    }

    return moduleMapper;
  }, [gridMapper, isGridBot, moduleMapper]);

  useBotFormInitialization({
    botType: isGridBot
      ? BotTypesEnum.grid
      : isComboBot
        ? BotTypesEnum.combo
        : BotTypesEnum.dca,
    mode,
    bot: baseFunding.bot,
    botSettings: baseFunding.botSettings,
    ...(initializationMapper ? { mapper: initializationMapper } : {}),
    debug: debugEnabled,
    skipHydration: skipInitialBotHydration === true,
  });

  // Silently raise persisted amount fields up to the exchange/pair
  // minimum on first load and on exchange/pair switches. The bump
  // writes through `setFormData`, so persistence picks it up
  // automatically. See `useExchangeMinimumBump` for behavior + scope.
  // We coalesce multiple field bumps in the same pass into one toast
  // via a microtask flag so the user sees a single notice.
  const bumpToastPendingRef = useRef(false);
  useExchangeMinimumBump({
    onBump: useCallback((event: ExchangeMinimumBumpEvent) => {
      logger.info('[BotFormShell] Auto-bumped amount to exchange minimum', {
        field: event.field,
        from: event.from,
        to: event.to,
        unit: event.unit,
      });
      if (bumpToastPendingRef.current) return;
      bumpToastPendingRef.current = true;
      queueMicrotask(() => {
        bumpToastPendingRef.current = false;
        toast.info('Adjusted amounts to exchange minimum');
      });
    }, []),
  });

  const shouldTrackGridEdit = useMemo(
    () => isGridBot && mode === 'edit',
    [isGridBot, mode]
  );

  const hasAppliedInitialPriceRef = useRef(false);
  const hasAppliedLeverageRef = useRef(false);
  const initialSnapshotRef = useRef<GridSnapshot | null>(null);
  const trackedBotIdRef = useRef<string | undefined>(undefined);

  const gridBot = useMemo<GridBot | null>(() => {
    if (!shouldTrackGridEdit) {
      return null;
    }

    const candidate = bot;
    if (candidate && isGridBotEntity(candidate)) {
      return candidate;
    }

    return null;
  }, [bot, shouldTrackGridEdit]);

  useEffect(() => {
    if (!shouldTrackGridEdit) {
      trackedBotIdRef.current = undefined;
      initialSnapshotRef.current = null;
      hasAppliedInitialPriceRef.current = false;
      hasAppliedLeverageRef.current = false;
      return;
    }

    const identifier = gridBot?._id ?? gridBot?.exchangeUUID;
    if (trackedBotIdRef.current !== identifier) {
      trackedBotIdRef.current = identifier;
      initialSnapshotRef.current = null;
      hasAppliedInitialPriceRef.current = false;
      hasAppliedLeverageRef.current = false;
    }
  }, [gridBot, shouldTrackGridEdit]);

  useEffect(() => {
    if (!shouldTrackGridEdit || !gridBot) {
      return;
    }

    const nextInitialPrice = stringifyInitialPrice(gridBot.initialPrice);
    const nextInitialPriceFrom = pickInitialPriceFrom(gridBot.settings);
    const nextLeverage = gridBot.settings?.leverage;

    setFormData((previous) => {
      const previouslyAppliedInitialPrice = hasAppliedInitialPriceRef.current;
      const previouslyAppliedLeverage = hasAppliedLeverageRef.current;
      const path =
        previous.type === BotTypesEnum.dca
          ? 'dca'
          : previous.type === BotTypesEnum.combo
            ? 'combo'
            : 'grid';
      const updates: Partial<BotFormData[typeof path]> = {};
      const updatesObject: Partial<BotFormData> = {};
      let shouldFlagInitialPrice = hasAppliedInitialPriceRef.current;
      let shouldFlagLeverage = hasAppliedLeverageRef.current;

      if (!shouldFlagInitialPrice) {
        if (
          nextInitialPrice &&
          (!previous.initialPrice || previous.initialPrice === '0')
        ) {
          updatesObject.initialPrice = nextInitialPrice;
          shouldFlagInitialPrice = true;
        }

        if (nextInitialPriceFrom && !previous.initialPriceFrom) {
          updatesObject.initialPriceFrom = nextInitialPriceFrom;
          shouldFlagInitialPrice = true;
        }
      }

      if (!shouldFlagLeverage && isFiniteNumber(nextLeverage)) {
        const currentLeverage =
          typeof previous[path].leverage === 'number'
            ? previous[path].leverage
            : Number(previous[path].leverage);
        if (!Number.isFinite(currentLeverage) || currentLeverage === 1) {
          updates.leverage = nextLeverage;
          shouldFlagLeverage = true;
        }
      }

      if (Object.keys(updates).length === 0) {
        hasAppliedInitialPriceRef.current = shouldFlagInitialPrice;
        hasAppliedLeverageRef.current = shouldFlagLeverage;
        return previous;
      }

      if (debugEnabled) {
        console.log('[BotForm] Applied grid auto-updates', updates);
      }

      const appliedAutoUpdate =
        (!previouslyAppliedInitialPrice && shouldFlagInitialPrice) ||
        (!previouslyAppliedLeverage && shouldFlagLeverage);

      if (appliedAutoUpdate) {
        initialSnapshotRef.current = null;
      }

      hasAppliedInitialPriceRef.current = shouldFlagInitialPrice;
      hasAppliedLeverageRef.current = shouldFlagLeverage;

      return {
        ...previous,
        ...updatesObject,
        [path]: {
          ...previous[path],
          ...updates,
        },
      };
    });
  }, [shouldTrackGridEdit, gridBot, debugEnabled, setFormData]);

  // Grid edit: flag `askToReset` when a tracked field moves away from the
  // snapshot, and re-baseline the snapshot while the form is clean. Driven by a
  // store subscription (same order and conditions as the two former
  // formData-keyed effects) so the shell does not re-render per keystroke.
  useEffect(() => {
    if (!shouldTrackGridEdit) {
      initialSnapshotRef.current = null;
      return;
    }

    const evaluate = (formData: BotFormData, isDirtyNow: boolean) => {
      if (!initialSnapshotRef.current) {
        initialSnapshotRef.current = createSnapshot(formData);
      } else {
        const { askToReset } = evaluateAskToReset(
          initialSnapshotRef.current,
          formData
        );
        if (formData.askToReset !== askToReset) {
          setFormData((previous) => {
            if (previous.askToReset === askToReset) {
              return previous;
            }

            if (debugEnabled) {
              console.log('[BotForm] Updated grid askToReset flag', {
                askToReset,
              });
            }

            return {
              ...previous,
              askToReset,
            };
          });
        }
      }

      if (initialSnapshotRef.current && !isDirtyNow) {
        initialSnapshotRef.current = createSnapshot(
          botFormStore.getState().formData
        );
      }
    };

    let prev = botFormStore.getState();
    evaluate(prev.formData, prev.isDirty);
    return botFormStore.subscribe((state) => {
      if (state.formData === prev.formData && state.isDirty === prev.isDirty) {
        return;
      }
      prev = state;
      evaluate(state.formData, state.isDirty);
    });
  }, [shouldTrackGridEdit, debugEnabled, setFormData, botFormStore]);

  const payloadMapper = useMemo(
    () => buildBotFormPayloadMapper(isGridBot, experienceAdapters),
    [experienceAdapters, isGridBot]
  );

  const formHandlerOptions = useMemo(() => {
    const options: Parameters<typeof useFormHandlers>[5] = { mode };

    if (createMutationAdapter) {
      options.createMutation = createMutationAdapter;
    }

    if (isGridBot) {
      options.validate = validateGridFormData;
    } /* else if (isHedgeBot) {
      options.validate = validateHedgeFormData;
    }  */ else {
      options.validate = validateDcaFormData;
    }

    if (payloadMapper) {
      options.payloadMapper = payloadMapper;
    }

    if (mode === 'create') {
      options.onCreateSuccess = handleCreateSuccess;
    }

    options.onSaveError = singlePosition.onSaveError;
    options.onUpdateSuccess = singlePosition.onSaveSuccess;

    return options;
  }, [
    mode,
    createMutationAdapter,
    handleCreateSuccess,
    isGridBot,
    /* isHedgeBot, */
    payloadMapper,
    singlePosition.onSaveError,
    singlePosition.onSaveSuccess,
  ]);

  const isTerminal = !!formTerminal;
  const isTerminalSimpleSelected =
    terminalDealType === TerminalDealTypeEnum.simple;
  const isTerminalImportSelected =
    terminalDealType === TerminalDealTypeEnum.import;
  // Legacy parity: the terminal order entry has no Quick/Manual mode for
  // Simple (plain buy/sell) or Import (manual position declaration). Only
  // Smart keeps the redesign's Quick mode. Force Manual when those deal
  // types are active so the proper sectioned form renders.
  useEffect(() => {
    if (
      isTerminal &&
      (isTerminalSimpleSelected || isTerminalImportSelected) &&
      quickSetupMode === 'quick'
    ) {
      setQuickSetupMode('manual');
    }
  }, [
    isTerminal,
    isTerminalSimpleSelected,
    isTerminalImportSelected,
    quickSetupMode,
    setQuickSetupMode,
  ]);

  const {
    /* updateFormData, */ handleSave,
    handleBacktest: handleFormBacktest,
    backtestPending,
    buildSettingsPayload,
  } = useFormHandlers(
    setFormData,
    setIsDirty,
    setErrors,
    bot,
    updateMutation,
    formHandlerOptions,
    isTerminal
  );
  singlePositionSaveRef.current = (extra) => {
    void handleSave(undefined, undefined, extra);
  };

  // Seed for the settings dialog. The footer's "More backtest settings"
  // button hands over the period + timeframe its own bar is showing; without
  // this the dialog opened on a hardcoded 1h/Auto and ran the backtest on
  // those instead of on what the user had picked.
  const [backtestDialogInitial, setBacktestDialogInitial] = useState<
    Partial<BacktestConfig>
  >({ mode: 'local', timeframe: ExchangeIntervals.oneH });

  const onBacktestClick = useCallback(
    (_formData?: BotFormData, cfg?: Partial<BacktestConfig>) => {
      if (cfg) {
        setBacktestDialogInitial((prev) => ({ ...prev, ...cfg }));
      }
      setShowBacktestDialog(true);
    },
    [setShowBacktestDialog]
  );

  // Grid validation is the provider's debounced pass (same validator, same
  // fields). The synchronous per-keystroke copy that used to run here also
  // cancelled that pass, so the two fought on every keystroke.

  const handleLoadTemplate = useCallback(
    (template: BotTemplate) => {
      setFormData((prev) => ({
        ...prev,
        ...template.formData,
        type: prev.type,
        dca: {
          ...prev.dca,
          ...(template.formData.dca || {}),
        },
        combo: {
          ...prev.combo,
          ...(template.formData.combo || {}),
        },
        grid: {
          ...prev.grid,
          ...(template.formData.grid || {}),
        },
      }));
      toast.success(`Template "${template.name}" loaded successfully`);
    },
    [setFormData]
  );

  // Listen for global template load events (triggered by global shortcuts)
  useEffect(() => {
    const handler = (ev: Event) => {
      try {
        const detail = (ev as CustomEvent).detail; // { id }
        if (!detail || !detail.id) return;
        const t = useBotTemplatesStore.getState().getTemplate(detail.id);
        if (!t) return;
        // Only load the template if it belongs to current botType
        if (
          (isGridBot && t.botType === BotTypesEnum.grid) ||
          (!isGridBot && !isComboBot && t.botType === BotTypesEnum.dca) ||
          (isComboBot && t.botType === BotTypesEnum.combo)
        ) {
          handleLoadTemplate(t);
        }
      } catch (e) {
        logger.warn(
          '[BotFormPersistence] Failed to apply template from event',
          { e }
        );
      }
    };
    window.addEventListener('bot-template-load', handler as EventListener);
    return () => {
      window.removeEventListener('bot-template-load', handler as EventListener);
    };
  }, [isGridBot, isComboBot, handleLoadTemplate]);

  const handleImportFromDialog = useCallback(
    async ({ parsed }: { raw: string; parsed: unknown }) => {
      if (!isPlainRecord(parsed)) {
        throw new Error('Unsupported JSON payload for import.');
      }

      const payload = parsed;

      const hasEnvelope =
        isPlainRecord(payload['form']) ||
        isPlainRecord(payload['settings']) ||
        typeof payload['schemaVersion'] === 'string';

      const payloadType = payload['type'];
      if (
        hasEnvelope &&
        typeof payloadType === 'string' &&
        payloadType !== botExperience.id
      ) {
        // Check if the type matches any legacy IDs for this bot experience
        const legacyIds = botExperience.legacyIds || [];
        const isLegacyMatch = legacyIds.includes(payloadType as BotTypesEnum);

        if (!isLegacyMatch) {
          throw new Error(
            `Imported settings target bot type "${payloadType}" but this form is for "${botExperience.id}".`
          );
        }
      }
      let resolvedForm: Partial<BotFormData> | null = null;

      // When importing raw DCA/Combo settings (not grid, not envelope) we
      // do a direct‑set like the legacy system: spread the raw JSON straight
      // into formData.dca (or .combo).  This variable holds the raw payload
      // + target slice so the setFormData below can merge it with defaults.
      let directSettingsImport: {
        slice: 'dca' | 'combo';
        raw: Record<string, unknown>;
      } | null = null;

      const formSection = payload['form'];
      if (isPlainRecord(formSection)) {
        resolvedForm = formSection as Partial<BotFormData>;
      } else {
        const settingsSection = isPlainRecord(payload['settings'])
          ? payload['settings']
          : payload;
        if (isPlainRecord(settingsSection)) {
          if (isGridBot) {
            const gridMapperOptions: MapGridBotSettingsOptions = {
              debug: debugEnabled,
            };

            if (isGridBotEntity(bot)) {
              const botContext: NonNullable<MapGridBotSettingsOptions['bot']> =
                {};

              if (typeof bot.exchange === 'string') {
                botContext.exchange = bot.exchange;
              }

              if (typeof bot.exchangeUUID === 'string') {
                botContext.exchangeUUID = bot.exchangeUUID;
              }

              if (bot.settings && typeof bot.settings === 'object') {
                (botContext as Record<string, unknown>)['settings'] =
                  bot.settings;
              }

              gridMapperOptions.bot = botContext;
            }

            resolvedForm = mapGridBotSettingsToFormData(
              settingsSection,
              gridMapperOptions
            ).formData;
          } else {
            // ── DCA / Combo: Direct-set like legacy ──
            // The legacy import does `setSettings(JSON.parse(json))` with no
            // mapper.  We replicate that here by spreading the raw settings
            // directly into the active bot-type slice (dca / combo).
            const raw = settingsSection as Record<string, unknown>;

            // --- Old-format indicatorGroups migration (matches legacy) ---
            const hasIndicatorGroups = 'indicatorGroups' in raw;
            if (!hasIndicatorGroups) {
              const needsMigration =
                raw['dealCloseConditionSL'] === CloseConditionEnum.techInd ||
                raw['dealCloseCondition'] === CloseConditionEnum.techInd ||
                raw['botStart'] === BotStartTypeEnum.indicators ||
                raw['botActualStart'] === BotStartTypeEnum.indicators ||
                raw['startCondition'] === StartConditionEnum.ti;

              if (needsMigration) {
                const groups: SettingsIndicatorGroup[] = [];
                const indicators = (
                  Array.isArray(raw['indicators']) ? raw['indicators'] : []
                ) as SettingsIndicators[];

                raw['indicators'] = indicators.map((ind) => {
                  if (
                    [
                      IndicatorAction.closeDeal,
                      IndicatorAction.startBot,
                      IndicatorAction.startDeal,
                      IndicatorAction.stopBot,
                    ].includes(ind.indicatorAction)
                  ) {
                    let group = groups.find(
                      (g) =>
                        g.action === ind.indicatorAction &&
                        g.section === ind.section
                    );
                    if (!group) {
                      const logicKey =
                        ind.indicatorAction === IndicatorAction.closeDeal &&
                        ind.section === IndicatorSection.sl
                          ? 'stopDealSlLogic'
                          : ind.indicatorAction === IndicatorAction.closeDeal &&
                              ind.section !== IndicatorSection.sl
                            ? 'stopDealLogic'
                            : ind.indicatorAction === IndicatorAction.startBot
                              ? 'startBotLogic'
                              : ind.indicatorAction === IndicatorAction.stopBot
                                ? 'stopBotLogic'
                                : 'startDealLogic';
                      group = {
                        id: crypto.randomUUID(),
                        action: ind.indicatorAction,
                        section: ind.section,
                        logic:
                          (raw[logicKey] as IndicatorsLogicEnum) ??
                          IndicatorsLogicEnum.and,
                      };
                      groups.push(group);
                    }
                    return { ...ind, groupId: group.id };
                  }
                  return ind;
                });
                raw['indicatorGroups'] = groups;
              } else {
                raw['indicatorGroups'] = [];
                raw['indicators'] = (
                  Array.isArray(raw['indicators']) ? raw['indicators'] : []
                ).map((ind: unknown) => ({
                  ...(ind as Record<string, unknown>),
                  groupId: '',
                }));
              }
            }

            // Extract top-level form fields from raw settings
            const importedName =
              typeof raw['name'] === 'string' ? raw['name'] : undefined;
            const importedPair = Array.isArray(raw['pair'])
              ? raw['pair']
              : typeof raw['pair'] === 'string'
                ? [raw['pair']]
                : undefined;
            const importedExchangeUUID =
              typeof raw['exchangeUUID'] === 'string'
                ? raw['exchangeUUID']
                : undefined;

            const slice: 'dca' | 'combo' = isComboBot ? 'combo' : 'dca';

            resolvedForm = {
              ...(importedName !== undefined ? { name: importedName } : {}),
              ...(importedPair !== undefined ? { pair: importedPair } : {}),
              ...(importedExchangeUUID !== undefined
                ? { exchangeUUID: importedExchangeUUID }
                : {}),
            } as Partial<BotFormData>;

            directSettingsImport = { slice, raw };
          }
        }
      }

      if (!resolvedForm) {
        if (
          typeof payload['name'] === 'string' ||
          Array.isArray(payload['pair'])
        ) {
          resolvedForm = payload as Partial<BotFormData>;
        }
      }

      if (!resolvedForm && !directSettingsImport) {
        throw new Error(
          'Could not resolve form data from provided JSON payload.'
        );
      }

      setFormData((previous) => {
        let next = { ...previous, ...resolvedForm } as typeof previous;

        if (directSettingsImport) {
          // Merge raw settings INTO the previous dca/combo slice so any
          // form-only defaults that are absent from the imported JSON are
          // kept (e.g. useExperimental, pairMetadata).
          const { slice, raw } = directSettingsImport;
          next = {
            ...next,
            [slice]: {
              ...previous[slice],
              ...raw,
            },
          };
        }

        return next;
      });
      setIsDirty(true);
      setErrors({});
    },
    [
      bot,
      botExperience.id,
      botExperience.legacyIds,
      debugEnabled,
      isGridBot,
      setErrors,
      setFormData,
      setIsDirty,
      isComboBot,
    ]
  );

  const handleExportToDialog = useCallback((formData: BotFormData) => {
    let exportedSettings: Record<string, unknown> | null = null;

    // Shape the export so it matches the legacy dashboard's
    // `DCABotSettings` import contract (the legacy importer does
    // `JSON.parse(json) as DCABotSettings` and assigns the result
    // straight to the form state). Three divergences from our
    // create-mode payload would otherwise break the legacy form:
    //   • numeric `ordersCount` / `activeOrdersCount` — legacy types
    //     these as `string`; the form inputs render them blank when
    //     handed a number, and saving fails type validation.
    //   • create-only envelope fields (`exchange`, `exchangeUUID`,
    //     `uuid`, `vars`, `baseAsset`, `quoteAsset`) — not part of
    //     `DCABotSettings`; legacy carries them along in state but
    //     they pollute the parsed payload.
    //   • `useExperimental` — a redesign-only feature flag rejected
    //     by legacy's `createDCABotInput` schema (the redesign mapper
    //     already strips it for its own create mutation, but only when
    //     the create-payload branch is taken).
    const stripForLegacyImport = (
      payload: Record<string, unknown>
    ): Record<string, unknown> => {
      const {
        exchange: _exchange,
        exchangeUUID: _exchangeUUID,
        uuid: _uuid,
        vars: _vars,
        baseAsset: _baseAsset,
        quoteAsset: _quoteAsset,
        useExperimental: _useExperimental,
        ordersCount,
        activeOrdersCount,
        ...rest
      } = payload;

      const result: Record<string, unknown> = { ...rest };
      if (ordersCount !== undefined && ordersCount !== null) {
        result['ordersCount'] = String(ordersCount);
      }
      if (activeOrdersCount !== undefined && activeOrdersCount !== null) {
        result['activeOrdersCount'] = String(activeOrdersCount);
      }
      return result;
    };

    const modulePayloadAdapter = experienceAdapters?.mapFormToBackend;

    if (modulePayloadAdapter) {
      try {
        const modulePayload = modulePayloadAdapter(formData);

        if (modulePayload && Object.keys(modulePayload).length > 0) {
          exportedSettings = modulePayload;
        }
      } catch {
        exportedSettings = null;
      }
    }

    // Grid bot: try mapGridFormDataToPayload
    if (!exportedSettings && isGridBot) {
      try {
        const gridMapping = mapGridFormDataToPayload(formData, {
          mode,
          debug: debugEnabled,
        });

        const gridPayload =
          mode === 'create'
            ? (gridMapping.createPayload ?? gridMapping.updatePayload)
            : gridMapping.updatePayload;

        if (gridPayload && Object.keys(gridPayload).length > 0) {
          exportedSettings = gridPayload as Record<string, unknown>;
        }
      } catch {
        exportedSettings = null;
      }
    }

    // Grid bot fallback: use botSettings from the loaded bot entity
    if (
      !exportedSettings &&
      isGridBot &&
      botSettings &&
      typeof botSettings === 'object'
    ) {
      exportedSettings = botSettings as unknown as Record<string, unknown>;
    }

    const shouldRunDcaMapping =
      !exportedSettings &&
      (!modulePayloadAdapter || botExperience.id === 'dca');

    if (!isGridBot && shouldRunDcaMapping) {
      try {
        const mapping = mapFormDataToPayload(formData, {
          mode,
          debug: debugEnabled,
        });

        const settingsPayload =
          mode === 'create'
            ? (mapping.createPayload ?? mapping.updatePayload)
            : mapping.updatePayload;

        if (settingsPayload && Object.keys(settingsPayload).length > 0) {
          exportedSettings = settingsPayload;
        }
      } catch {
        exportedSettings = null;
      }
    }

    if (!exportedSettings) {
      logger.warn('[BotForm] Could not generate bot settings export payload');
      return null;
    }

    return JSON.stringify(stripForLegacyImport(exportedSettings), null, 2);
  }, [
    botExperience.id,
    botSettings,
    debugEnabled,
    experienceAdapters,
    isGridBot,
    mode,
  ]);

  const moduleTabDescriptors = experienceFormContract?.tabs;
  const metadataTabDescriptors = useMemo(() => {
    const metadataTabs = botExperience.metadata?.['formTabs'];
    if (Array.isArray(metadataTabs)) {
      return metadataTabs as BotFormTabDescriptor[];
    }

    return undefined;
  }, [botExperience]);

  const fallbackTabDescriptors = useMemo<BotFormTabDescriptor[]>(() => {
    return isGridBot ? gridTabDescriptors : dcaTabDescriptors;
  }, [isGridBot]);

  // Host sections re-check `isVisible` when the host invalidates them.
  const extensionSectionsVersion = useBotFormSectionsVersion();
  const tabDescriptors = useMemo<BotFormTabDescriptor[]>(() => {
    // A host invalidation (version bump) re-runs the sections' isVisible.
    void extensionSectionsVersion;
    return withBotFormExtensionSections(
      (moduleTabDescriptors?.length
        ? moduleTabDescriptors
        : (metadataTabDescriptors ?? fallbackTabDescriptors)
      ).filter((d) =>
        isGridBot ? true : isTerminal ? d.isTerminal : d.isDca
      ),
      {
        botType: isGridBot
          ? BotTypesEnum.grid
          : isComboBot
            ? BotTypesEnum.combo
            : BotTypesEnum.dca,
        mode,
        isTerminal,
        isNestedLeg,
      }
    ).filter((d) => (tabDescriptorsFilter ? tabDescriptorsFilter(d) : true));
  }, [
    moduleTabDescriptors,
    metadataTabDescriptors,
    fallbackTabDescriptors,
    isTerminal,
    tabDescriptorsFilter,
    isGridBot,
    isComboBot,
    mode,
    isNestedLeg,
    extensionSectionsVersion,
  ]);

  const visibleDescriptors = useMemo(() => {
    const filtered = tabDescriptors.filter((descriptor) => {
      if (!descriptor.featureFlag) {
        return true;
      }

      if (descriptor.featureFlag in features) {
        return features[descriptor.featureFlag] !== false;
      }

      return true;
    });
    // In quick setup mode, QuickBotForm renders its own compact UI
    // (basic identity inputs + preset picker + summary), so we skip
    // the section descriptors entirely.
    if (quickSetupMode === 'quick') {
      return [];
    }
    return filtered;
  }, [tabDescriptors, features, quickSetupMode]);

  const sectionToggleMap: Record<string, string> = useMemo(
    () => ({
      dca: 'useDca',
      'take-profit': isGridBot ? 'tpSl' : 'useTp',
      'stop-loss': isGridBot ? 'sl' : 'useSl',
      'risk-reward': 'useRiskReward',
      'bot-controller': 'useBotController',
      experimental: 'useExperimental',
    }),
    [isGridBot]
  );

  // Per-section collapse state. By default the webhook helper is collapsed.
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >(() => ({ webhook: true }));

  const isSectionCollapsed = useCallback(
    (id: string) => Boolean(collapsedSections[id]),
    [collapsedSections]
  );

  const toggleSectionCollapsed = useCallback((id: string) => {
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // On/off state of every section toggle, as one string ("1010…") so the
  // shell re-renders only when a toggle flips — never on a value keystroke.
  const sectionToggleBits = useBotFormStoreSelector((s) => {
    const slice = (
      isComboBot
        ? s.formData.combo
        : isGridBot
          ? s.formData.grid
          : s.formData.dca
    ) as Record<string, unknown> | undefined;
    return Object.values(sectionToggleMap)
      .map((field) => (slice?.[field] ? '1' : '0'))
      .join('');
  });
  const isSectionToggleOn = useCallback(
    (toggleField: string) => {
      const index = Object.values(sectionToggleMap).indexOf(toggleField);
      return index >= 0 && sectionToggleBits[index] === '1';
    },
    [sectionToggleMap, sectionToggleBits]
  );

  const navigationTabs = useMemo<ScrollableTabItem[]>(() => {
    // Filter out disabled tabs completely (user requested removal instead of just disabling)
    return visibleDescriptors
      .filter(({ id }) => {
        const toggleField = sectionToggleMap[id];
        // If no toggle field, always show the tab
        if (!toggleField) return true;
        // Only show the tab if the toggle is enabled
        return isSectionToggleOn(toggleField);
      })
      .map(({ id, label, icon, description }) => ({
        id,
        label,
        icon,
        ...(description ? { description } : {}),
      }));
  }, [visibleDescriptors, sectionToggleMap, isSectionToggleOn]);

  const getBalanceFn = useMemo<GetBalanceFn>(
    () => getBalance as unknown as GetBalanceFn,
    [getBalance]
  );

  useEffect(() => {
    if (visibleDescriptors.length === 0) {
      return;
    }

    if (!visibleDescriptors.some((descriptor) => descriptor.id === activeTab)) {
      setActiveTab(visibleDescriptors[0].id as BotFormTabId);
    }
  }, [visibleDescriptors, activeTab, setActiveTab]);

  useEffect(() => {
    if (!defaultTab) {
      return;
    }

    if (visibleDescriptors.some((descriptor) => descriptor.id === defaultTab)) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab, visibleDescriptors, setActiveTab]);

  const widgetMetadata = useMemo(
    () => createWidgetMetadata(resolvedWidgetId),
    [resolvedWidgetId]
  );

  const widgetTitle =
    mode === 'create'
      ? 'Create Bot'
      : `Edit Bot - ${
          (bot?.settings as { name?: string } | undefined)?.name ?? 'Unnamed'
        }`;

  const widgetValue = useMemo(
    () => resolveWidgetValue(mode, { name: formName, pair: formPair }, bot),
    [mode, formName, formPair, bot]
  );

  const submitIsPending =
    mode === 'create'
      ? (createMutationAdapter?.isPending ?? false)
      : updateMutation.isPending;

  const submitDisabled =
    submitIsPending ||
    (mode === 'edit' ? !isDirty : false) ||
    isReadOnly ||
    // Legacy parity (TerminalBotSettings.tsx:1776-1778): Simple terminal deals
    // are spot-only, so block submit when a futures exchange is selected.
    (isTerminal &&
      isTerminalSimpleSelected &&
      !!currentExchange &&
      isFuturesExchange(currentExchange.provider)) ||
    // Caller-imposed disable (used by HedgeBotEditLayout to prevent the
    // per-leg footer from saving a standalone bot — saves go through the
    // unified hedge mutation in the outer layout instead).
    forceSubmitDisabled;


  const [showRestartDialog, setShowRestartDialog] = useState(false);
  const [showGridRebalanceDialog, setShowGridRebalanceDialog] =
    useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  /* const [showSmartOrderMergeDialog, setShowSmartOrderMergeDialog] =
    useState(false);
  const [smartOrderMergeDefaults, setSmartOrderMergeDefaults] = useState<
    string[] | undefined
  >(undefined); */
  const [fundsDialogMode, setFundsDialogMode] = useState<
    'add' | 'reduce' | null
  >(null);

  const botId = bot?._id ?? null;

  // Live order-placement progress (grid). The engine streams a `progress`
  // field ({ stage, total, text, isAllowedToCancel }) into the grid socket
  // store while it places the grid ladder. While placement is in flight we
  // replace the settings body with a blocking progress panel and gate the
  // footer, matching the legacy dashboard.
  const gridPlacementProgress = useGridBotsStore((s) =>
    isGridBot && botId ? (s.getBot(botId)?.progress ?? null) : null
  );
  const isPlacingOrders =
    !!gridPlacementProgress &&
    typeof gridPlacementProgress.stage === 'number' &&
    typeof gridPlacementProgress.total === 'number' &&
    gridPlacementProgress.total > 0 &&
    gridPlacementProgress.stage !== gridPlacementProgress.total;

  // Saved bot's start, for the backtest bar's default period (edit only).
  const botBacktestStart = useMemo(
    () => (mode === 'edit' ? botStartTime(bot) : null),
    [mode, bot]
  );

  const botForOperations = useMemo(() => {
    if (isDcaBotEntity(bot)) {
      return bot as DCABot;
    }

    return null;
  }, [bot]);

  const gridBotForOperations = useMemo(() => {
    if (isGridBot && bot && 'levels' in bot) {
      return bot as GridBot;
    }

    return null;
  }, [isGridBot, bot]);

  // Share state is read off the loaded bot of any type (grid bots carry it
  // too, but never pass `isDcaBotEntity`).
  const shareSource = bot as {
    shareId?: string | null;
    share?: boolean;
    settings?: { name?: unknown };
  } | null;
  const botShareId = shareSource?.shareId ?? null;
  const botShareEnabled = Boolean(shareSource?.share);
  const botShareName =
    (shareSource?.settings?.name as string | undefined) ?? null;

  /*   const mergeBotName =
    botShareName ?? (botForOperations?.settings?.name as string | undefined); */

  /*   const {
    eligibleDeals: mergeEligibleDeals,
    eligibleCount: mergeEligibleCount,
    extraMessage: mergeDialogMessage,
    isLoading: smartOrdersLoading,
    hasValidResponse: smartOrdersHaveData,
    refetch: smartOrdersRefetch,
  } = useBotSmartOrders({
    botId,
    botName: mergeBotName ?? null,
  });

  const mergeSmartOrdersMutation = useMergeSmartOrders(); */
  /* const smartOrderMergePending = mergeSmartOrdersMutation.isPending;

  const smartOrderMergeLabel = useMemo(() => {
    if (mergeEligibleCount > 1) {
      return `Merge smart orders (${mergeEligibleCount})`;
    }
    return 'Merge smart orders';
  }, [mergeEligibleCount]);

  const smartOrderMergeActionDisabled =
    !botId ||
    smartOrdersLoading ||
    !smartOrdersHaveData ||
    mergeEligibleCount < 2; */

  const primaryPair = useMemo(() => {
    if (Array.isArray(formPair) && formPair.length > 0) {
      return formPair[0];
    }

    const gridPairCandidate = gridBotForOperations?.settings?.pair;
    if (typeof gridPairCandidate === 'string' && gridPairCandidate.trim()) {
      return gridPairCandidate.trim();
    }

    const settingsPairCandidate = (
      botSettings as { pair?: unknown } | null | undefined
    )?.pair;

    if (
      typeof settingsPairCandidate === 'string' &&
      settingsPairCandidate.trim()
    ) {
      return settingsPairCandidate.trim();
    }

    return undefined;
  }, [formPair, gridBotForOperations?.settings?.pair, botSettings]);

  const [baseAsset, quoteAsset] = useMemo(() => {
    if (!primaryPair || typeof primaryPair !== 'string') {
      return [undefined, undefined] as const;
    }

    const segments = primaryPair.split('/');
    if (segments.length === 2) {
      return [segments[0], segments[1]] as const;
    }

    return [undefined, undefined] as const;
  }, [primaryPair]);

  // Legacy terminal parity (TerminalBotSettings.tsx:1782-1793): the submit
  // button reads "Import deal" for Import, otherwise
  // "Place order (Buy/Sell|Long/Short {base})".
  const submitLabel = useMemo(() => {
    if (submitIsPending) {
      return mode === 'create'
        ? isTerminal
          ? 'PLACING ORDER...'
          : 'CREATING...'
        : 'SAVING...';
    }
    if (mode !== 'create') {
      return 'SAVE SETTINGS';
    }
    if (!isTerminal) {
      return 'CREATE BOT';
    }
    if (isTerminalImportSelected) {
      return 'Import deal';
    }
    const terminalStrategy = dcaStrategy;
    const terminalFutures = dcaFutures;
    const sideLabel =
      terminalStrategy === StrategyEnum.long
        ? terminalFutures
          ? 'Long'
          : 'Buy'
        : terminalFutures
          ? 'Short'
          : 'Sell';
    return `Place order (${sideLabel} ${baseAsset ?? ''})`.trim();
  }, [
    mode,
    submitIsPending,
    isTerminal,
    isTerminalImportSelected,
    dcaStrategy,
    dcaFutures,
    baseAsset,
  ]);

  const fundsTargetName = useMemo(() => {
    if (typeof formName === 'string' && formName.trim()) {
      return formName.trim();
    }

    const gridNameCandidate = gridBotForOperations?.settings?.name;
    if (typeof gridNameCandidate === 'string' && gridNameCandidate.trim()) {
      return gridNameCandidate.trim();
    }

    const settingsNameCandidate = (
      botSettings as { name?: unknown } | null | undefined
    )?.name;

    if (
      typeof settingsNameCandidate === 'string' &&
      settingsNameCandidate.trim()
    ) {
      return settingsNameCandidate.trim();
    }

    return undefined;
  }, [formName, gridBotForOperations?.settings?.name, botSettings]);

  const fundsActionsDisabled = !botId || mode !== 'edit';

  const botTypeEnum = useMemo(() => {
    const enumValue =
      BotTypesEnum[botExperience.id as keyof typeof BotTypesEnum];
    return enumValue ?? BotTypesEnum.dca;
  }, [botExperience.id]);

  // Keep the latest drag handler in a ref so we can hand the store a stable
  // callback. If we let the callback identity change on every keystroke
  // (multiTp / multiSl / dcaCustom are fresh references each render), the
  // setContext({ onDrag }) effect would fire on every keystroke and the
  // store's scheduleNotify() would race with BotFormProvider's settings push,
  // blowing away form-driven chart updates.
  const dragHandlerRef = useRef<ExampleOrdersStoreContext['onDrag']>(undefined);
  dragHandlerRef.current = (price, type, index, meta) => {
    // Read the form at drag time: the handler must see the latest values,
    // and the shell does not subscribe to them.
    const formData = getFormData();
    const strategy = formData.dca?.strategy;
    const long = strategy !== StrategyEnum.short;
    const latestPrice = meta?.latestPrice;

    // The bot form exposes TP/SL as a percentage (tpPerc / multiTp[i].target,
    // slPerc / multiSl[i].target) and has no UI for `useFixedTPPrices` /
    // `useFixedSLPrices`. Flipping those flags from a drag would silently
    // lock the form into a state the user can't undo. So convert the dragged
    // price back to a percentage instead and write to the field the form
    // actually uses.
    const toPerc = (p: number) => {
      if (!latestPrice || latestPrice <= 0) return undefined;
      const raw = ((p - latestPrice) / latestPrice) * 100 * (long ? 1 : -1);
      if (!Number.isFinite(raw)) return undefined;
      return raw;
    };

    if (type === DCAOrderTypeEnum.tp) {
      const perc = toPerc(price);
      if (perc === undefined) return;
      if (typeof index !== 'undefined' && formData.dca?.useMultiTp) {
        // multiTp `target` is the absolute % distance from entry (always
        // positive for a TP); chart formula uses (long?1:-1) * (target/100).
        const target = Math.abs(perc);
        const mtp = (formData.dca?.multiTp || []).map((tp, i) =>
          i === index ? { ...tp, target: target.toFixed(2) } : tp
        );
        updateFormData('multiTp', mtp);
      } else {
        const next = Math.abs(perc).toFixed(2);
        updateFormData('tpPerc', next);
      }
    }
    if (type === DCAOrderTypeEnum.sl) {
      // slPerc is stored as a negative percentage (validation requires
      // slPerc < -MIN_DCA_TP). Chart formula is
      //   latestPrice * (1 + (long?1:-1) * slPerc/100 + fees)
      // so for a valid SL the stored value is negative in both long and
      // short. Drag conversion: slPerc = (long?1:-1) * (price-latest)/latest.
      if (!latestPrice || latestPrice <= 0) return;
      const slPerc =
        ((price - latestPrice) / latestPrice) * 100 * (long ? 1 : -1);
      if (!Number.isFinite(slPerc)) return;
      // Guard against drags onto the wrong side of entry — that would
      // produce a positive slPerc which the form rejects.
      const signed = -Math.abs(slPerc);
      if (typeof index !== 'undefined' && formData.dca?.useMultiSl) {
        const msl = (formData.dca?.multiSl || []).map((sl, i) =>
          i === index ? { ...sl, target: signed.toFixed(2) } : sl
        );
        updateFormData('multiSl', msl);
      } else {
        updateFormData('slPerc', signed.toFixed(2));
      }
    }
    if (type === DCAOrderTypeEnum.limit) {
      updateFormData('baseOrderPrice', `${price}`);
    }
    if (type === DCAOrderTypeEnum.dca && typeof index !== 'undefined') {
      const custom = (formData.dca?.dcaCustom || []).map((o, i) => {
        if (i === index) {
          const prev = meta?.prevPrice;
          let nextStep: string | undefined;
          if (typeof prev === 'number' && Number.isFinite(prev) && prev > 0) {
            const stepCalc =
              strategy === StrategyEnum.short
                ? Math.abs(((price - prev) / prev) * 100)
                : Math.abs(((prev - price) / prev) * 100);
            if (Number.isFinite(stepCalc)) {
              nextStep = stepCalc.toFixed(2);
            }
          }
          return {
            ...o,
            fixed: `${price}`,
            ...(nextStep ? { step: nextStep } : null),
          };
        }
        return o;
      });
      updateFormData('dcaCustom', custom);
    }
    if (type === DCAOrderTypeEnum.grid && meta?.gridBound) {
      // Drag of the top/bottom grid-line directly edits the form's
      // topPrice / lowPrice. We CLAMP instead of bailing on invalid
      // drops so the form always updates — that triggers an order
      // regen which snaps the line back to the clamped value on the
      // chart. Bailing would leave the line stranded wherever the user
      // dropped it (e.g. below zero) because TradingView doesn't know
      // we rejected the value.
      if (!Number.isFinite(price)) return;
      const otherBound =
        meta.gridBound === 'top'
          ? Number(formData.grid?.lowPrice)
          : Number(formData.grid?.topPrice);
      const hasOther = Number.isFinite(otherBound) && otherBound > 0;
      // Minimum valid price = one tick of the exchange's price
      // precision (10^-pricePrecision). 0 is technically invalid for
      // every exchange — the bot needs at least one tick of headroom.
      const pair = Array.isArray(formData.pair)
        ? formData.pair[0]
        : formData.pair;
      const normalized = pair ? pair.replace(/[\s\-/]/g, '').toUpperCase() : '';
      const precision =
        formData.pairPrecisionMap?.[normalized]?.pricePrecision ??
        formData.pairPrecisionMap?.[pair ?? '']?.pricePrecision;
      const priceTick =
        typeof precision === 'number' && precision >= 0
          ? Math.pow(10, -precision)
          : 1e-8;
      let next = price;
      if (meta.gridBound === 'top') {
        // top must stay strictly above lowPrice — pad by 0.1% so the
        // grid math (geometric step requires top > low) doesn't choke.
        const floor = hasOther ? otherBound * 1.001 : priceTick;
        if (next < floor) next = floor;
      } else {
        // low must stay below topPrice — same 0.1% pad — and >= one tick.
        const ceil = hasOther ? otherBound * 0.999 : Number.POSITIVE_INFINITY;
        if (next > ceil) next = ceil;
        if (next < priceTick) next = priceTick;
      }
      updateFormData(meta.gridBound === 'top' ? 'topPrice' : 'lowPrice', next);
    }
  };

  useEffect(() => {
    exampleOrdersStore.setContext({
      onDrag: (price, type, index, meta) =>
        dragHandlerRef.current?.(price, type, index, meta),
    });
  }, [exampleOrdersStore]);

  // An existing grid bot's levels are sized from its saved start price, which
  // the engine keeps across edits, so the edit preview is sized from it too.
  const savedGrid =
    isGridBot && mode === 'edit'
      ? (bot as
          | {
              initialPriceStart?: number;
              initialPrice?: number;
              settings?: { lowPrice?: string | number; topPrice?: string | number };
            }
          | null
          | undefined)
      : undefined;
  const anchorStart = savedGrid?.initialPriceStart;
  const anchorInitial = savedGrid?.initialPrice;
  const anchorLow = savedGrid?.settings?.lowPrice;
  const anchorTop = savedGrid?.settings?.topPrice;
  useEffect(() => {
    const gridEditAnchor =
      anchorStart && anchorStart > 0
        ? {
            startPrice: anchorStart,
            initialPrice: anchorInitial || undefined,
            lowPrice: +(anchorLow ?? 0),
            topPrice: +(anchorTop ?? 0),
          }
        : undefined;
    exampleOrdersStore.setContext({ gridEditAnchor });
    return () => exampleOrdersStore.setContext({ gridEditAnchor: undefined });
  }, [exampleOrdersStore, anchorStart, anchorInitial, anchorLow, anchorTop]);

  useEffect(() => {
    // The chart follows the first pair by default, but a clicked pair chip
    // (activeChartPair) takes precedence as long as it's still a member of
    // the current selection — otherwise it falls back to the first pair.
    const primaryPair =
      activeChartPair &&
      Array.isArray(formPair) &&
      formPair.includes(activeChartPair)
        ? activeChartPair
        : Array.isArray(formPair) && formPair.length > 0
          ? formPair[0]
          : undefined;

    // pairMetadata is keyed by the normalized `${base}${quote}` (no dash),
    // but a TradingPair's `.pair` field can use any exchange-specific form
    // (e.g. 'BTC-USDT' on KuCoin). Try the direct key lookup first and fall
    // back to scanning values for a match by `.pair`. This matters for
    // hedge create-mode where the chart reports the dashed pair via
    // setOnChangeSymbol and a strict-key lookup would miss it.
    const selectedPair = primaryPair
      ? (formPairMetadata[primaryPair] ??
        Object.values(formPairMetadata).find((p) => p.pair === primaryPair))
      : undefined;
    // With no pair selected, show the exchange's default pair rather than
    // letting the chart fall back to a hardcoded BTCUSDT. `byPair` is already
    // scoped to what the account can trade, so an OKX Europe account gets a
    // USDC/EUR pair instead of a USDT one it cannot trade.
    const defaultPairKey = primaryPair
      ? null
      : pickDefaultPair(pairMetadata.byPair);
    const chartPair =
      selectedPair ??
      (defaultPairKey ? pairMetadata.byPair[defaultPairKey] : undefined);

    if (selectedPair) {
      exampleOrdersStore.setContext({
        symbol: { ...selectedPair, maxOrders: 200 },
      });
    }

    if (!onFormDataChange) {
      return;
    }

    const payload: BotChartData = {};

    const symbol = resolveChartSymbol({
      mode,
      primaryPair,
      selectedPair,
      chartPair,
      provider: currentExchange?.provider,
    });
    if (symbol) {
      payload.symbol = symbol;
    }

    if (currentExchange) {
      payload.exchangeUUID = currentExchange.uuid;
      payload.exchange = currentExchange.provider;
    }

    if (botId && mode === 'edit') {
      payload.botId = botId;
    }

    onFormDataChange(payload);
  }, [
    formPair,
    activeChartPair,
    botId,
    mode,
    onFormDataChange,
    formPairMetadata,
    pairMetadata.byPair,
    currentExchange,
    exampleOrdersStore,
  ]);

  // Bot actions for this form: the overflow menu's bot-level operations and
  // the footer's Start/Stop run through the shared runner. Built from the
  // loaded bot of ANY type (grid bots have no `usage`, so `botForOperations`
  // is null for them) and addressed by the route id. Only a saved bot (edit
  // mode) has an id; the create form gets the form-local items only.
  const formBotRef = useMemo(
    () =>
      formBotRefFor({
        bot,
        kind: botKindFromType(botTypeEnum),
        mode,
        botId,
      }),
    [bot, botTypeEnum, mode, botId]
  );
  const formBotSaved = formBotRef.id !== '';
  const savedGridSettings = (bot as { settings?: Record<string, unknown> } | null | undefined)
    ?.settings;
  const trailingFuturesGrid =
    botTypeEnum === BotTypesEnum.grid &&
    !!savedGridSettings?.['futures'] &&
    !!(savedGridSettings?.['trailingUp'] || savedGridSettings?.['trailingDown']);
  const formActionContext = useMemo<BotFormActionContext>(
    () => ({
      mode: mode === 'edit' ? 'edit' : 'create',
      shareEnabled: botShareEnabled,
      ...(fundsActionsDisabled
        ? { fundsDisabledReason: 'Save the bot before adjusting funds.' }
        : {}),
      // Spec 433: a trailing futures grid keeps its size; it shifts instead.
      ...(trailingFuturesGrid
        ? { addFundsDisabledReason: 'Not available while a futures grid trails' }
        : {}),
    }),
    [mode, botShareEnabled, fundsActionsDisabled, trailingFuturesGrid]
  );
  const formActions = useBotActions(formBotRef, {
    form: formActionContext,
    ...(botShareId ? { shareId: botShareId } : {}),
  });
  const formChangeStatus = formActions.changeStatus;
  const runFormAction = formActions.run;

  // Start/Stop from the footer goes through the shared bot-actions runner
  // (same mutation, toasts and optimistic update as every other surface);
  // the footer's own dialogs collected the close / buy options already.
  const handleStatusToggle = useCallback(
    (payload: ToggleStatusPayload) => {
      if (!formBotSaved) {
        toast.error('Bot ID missing. Unable to update status.');
        return;
      }
      // The footer shows "Starting…"/"Stopping…" until the server reports
      // the new status, then a toast confirms it (failures toast too).
      formChangeStatus(payload);
    },
    [formBotSaved, formChangeStatus]
  );

  /* const handleSmartOrderMergeDialogChange = useCallback(
    (open: boolean) => {
      setShowSmartOrderMergeDialog(open);
      if (!open && !smartOrderMergePending) {
        setSmartOrderMergeDefaults(undefined);
      }
    },
    [smartOrderMergePending]
  );

  const handleOpenSmartOrderMerge = useCallback(() => {
    if (!botId) {
      toast.error('Save the bot before merging smart orders.');
      return;
    }

    if (smartOrdersLoading) {
      toast.info('Smart orders are still loading. Try again in a moment.');
      return;
    }

    if (!smartOrdersHaveData) {
      toast.error('Unable to load smart orders. Please try again later.');
      return;
    }

    if (mergeEligibleCount < 2) {
      if (mergeDialogMessage) {
        toast.info(mergeDialogMessage);
      } else {
        toast.info('Select at least two open smart orders to enable merging.');
      }
      return;
    }

    setSmartOrderMergeDefaults(mergeEligibleDeals.map((deal) => deal.id));
    setShowSmartOrderMergeDialog(true);
  }, [
    botId,
    mergeDialogMessage,
    mergeEligibleCount,
    mergeEligibleDeals,
    smartOrdersHaveData,
    smartOrdersLoading,
  ]); */

  /*  const handleSmartOrderMergeConfirm = useCallback(
    async ({ dealIds }: { dealIds: string[] }) => {
      setSmartOrderMergeDefaults(dealIds);

      if (!botId) {
        toast.error('Bot ID missing. Unable to merge smart orders.');
        return;
      }

      if (dealIds.length < 2) {
        toast.error('Select at least two open smart orders to enable merging.');
        return;
      }

      try {
        const result = await mergeSmartOrdersMutation.mutateAsync({
          botId,
          dealIds,
        });

        const successMessage =
          result?.data || 'Smart orders merged successfully.';
        toast.success(successMessage);

        setShowSmartOrderMergeDialog(false);
        setSmartOrderMergeDefaults(undefined);
        void smartOrdersRefetch();
      } catch (error) {
        const reason =
          error instanceof Error
            ? error.message
            : 'Failed to merge smart orders. Please try again.';
        toast.error(reason);
      }
    },
    [botId, mergeSmartOrdersMutation, smartOrdersRefetch]
  ); */

  const handleAddFundsClick = useCallback(() => {
    if (!botId) {
      toast.error('Save the bot before adjusting funds.');
      return;
    }

    setFundsDialogMode('add');
  }, [botId]);

  const handleReduceFundsClick = useCallback(() => {
    if (!botId) {
      toast.error('Save the bot before adjusting funds.');
      return;
    }

    setFundsDialogMode('reduce');
  }, [botId]);

  const handleFundsDialogConfirm = useCallback((_: unknown) => {
    toast.info(
      'Grid funds adjustments will be wired soon. Please continue using the classic runtime controls for now.'
    );
    setFundsDialogMode(null);
  }, []);

  const handleAddFundsDialogChange = useCallback((open: boolean) => {
    if (!open) {
      setFundsDialogMode(null);
      return;
    }

    setFundsDialogMode('add');
  }, []);

  const handleReduceFundsDialogChange = useCallback((open: boolean) => {
    if (!open) {
      setFundsDialogMode(null);
      return;
    }

    setFundsDialogMode('reduce');
  }, []);

  const resolvedMenuActions = useMemo(() => {
    const baseActions = menuActions ?? {};

    const mergedOptions: WidgetMenuActionItem[] = [];

    if (Array.isArray(baseActions.optionsMenuItems) && !isTerminal) {
      mergedOptions.push(...baseActions.optionsMenuItems);
    }

    const openImportExport = () => {
      baseActions.onOptions?.();
      setShowImportExportDialog(true);
    };

    if (!isTerminal) {
      // The bot-level operations come from the actions registry (`form`
      // surface); this form only supplies the dialogs it owns.
      const formHandlers: Partial<Record<BotActionId, () => void>> = {
        importExport: openImportExport,
        resetDefaults: () => setShowResetConfirm(true),
        shareAccess: () => setShowShareDialog(true),
        addFunds: handleAddFundsClick,
        reduceFunds: handleReduceFundsClick,
      };
      for (const item of buildSurfaceItems(
        'form',
        formActions.bot,
        formActions.ctx
      )) {
        mergedOptions.push({
          label: item.label,
          icon: item.icon,
          onSelect: formHandlers[item.id] ?? (() => runFormAction(item.id)),
          disabled: item.disabled,
          ...(item.id === 'shareAccess' ? { isChecked: !!item.checked } : {}),
        });
      }
    }

    return {
      ...baseActions,
      onOptions: openImportExport,
      optionsMenuItems: mergedOptions,
    };
  }, [
    menuActions,
    isTerminal,
    formActions.bot,
    formActions.ctx,
    runFormAction,
    handleAddFundsClick,
    handleReduceFundsClick,
  ]);

  const panelMenuConfig = useMemo(() => {
    return mapWidgetMenuItemsToPanelMenu(resolvedMenuActions.optionsMenuItems, {
      triggerAriaLabel: 'Open form options',
      idPrefix: `${resolvedWidgetId}-form-menu`,
    });
  }, [resolvedMenuActions.optionsMenuItems, resolvedWidgetId]);

  useEffect(() => {
    if (!onPanelMenuChange) {
      return;
    }

    if (variant === 'panel') {
      onPanelMenuChange(null);
      return () => {
        onPanelMenuChange(null);
      };
    }

    onPanelMenuChange(panelMenuConfig);

    return () => {
      onPanelMenuChange(null);
    };
  }, [variant, panelMenuConfig, onPanelMenuChange]);

  const botStatus =
    typeof bot?.status === 'string' ? bot.status.toLowerCase() : undefined;
  const shouldWarnRestart = useMemo(() => {
    if (!isGridBot || mode !== 'edit') {
      return false;
    }

    return Boolean(formAskToReset);
  }, [isGridBot, mode, formAskToReset]);

  const requiresActiveRestartConfirmation = useMemo(() => {
    if (!shouldWarnRestart) {
      return false;
    }

    if (!botStatus) {
      return false;
    }

    const activeStatuses = new Set(['open', 'range', 'monitoring', 'active']);
    return activeStatuses.has(botStatus);
  }, [shouldWarnRestart, botStatus]);

  const handleSubmit = useCallback(async () => {
    // Single position per pair turned on over open deals: confirm the
    // adoption first (spec 139 §5.1.3). The confirmation runs the save.
    if (await interceptSinglePositionSave()) {
      return;
    }
    // Legacy parity: when the edited grid needs different balances than the
    // bot holds, ask how to cover the difference first (start dialog in
    // update mode). Its answer rides on the changeBot call, so the restart
    // confirmation is not asked on top of it.
    if (
      shouldWarnRestart &&
      bot &&
      gridEditNeedsRebalance(getFormData(), bot as unknown as Bot)
    ) {
      setShowGridRebalanceDialog(true);
      return;
    }
    if (requiresActiveRestartConfirmation) {
      setShowRestartDialog(true);
      return;
    }

    void handleSave();
  }, [
    requiresActiveRestartConfirmation,
    handleSave,
    shouldWarnRestart,
    bot,
    getFormData,
    interceptSinglePositionSave,
  ]);

  const resumeSaveAfterConfirmation = useCallback(() => {
    void handleSave();
  }, [handleSave]);

  const handleGridRebalanceConfirm = useCallback(
    (buyType: BuyTypeEnum, _buyCount?: string, buyAmount?: number) => {
      setShowGridRebalanceDialog(false);
      void handleSave(undefined, {
        buyType,
        ...(typeof buyAmount === 'number' ? { buyAmount } : {}),
      });
    },
    [handleSave]
  );

  useEffect(() => {
    if (!shouldWarnRestart && showRestartDialog) {
      setShowRestartDialog(false);
    }
  }, [shouldWarnRestart, showRestartDialog]);

  // Refs for each section to enable scrolling
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isScrolling = useRef(false);
  const clickedTab = useRef<string | null>(null);

  // Handle tab change by scrolling to the section
  const handleTabChangeWithScroll = useCallback(
    (tabId: string) => {
      setActiveTab(tabId as BotFormTabId);

      const sectionElement = sectionRefs.current[tabId];
      const scrollContainer = scrollContainerRef.current;

      if (sectionElement && scrollContainer) {
        // Keep the clicked tab until the user scrolls by hand: a short or
        // last section would otherwise lose to the scroll-spy.
        clickedTab.current = tabId;

        // Calculate the offset to scroll to
        const containerTop = scrollContainer.getBoundingClientRect().top;
        const sectionTop = sectionElement.getBoundingClientRect().top;
        const offset =
          sectionTop - containerTop + scrollContainer.scrollTop - 16; // 16px padding

        scrollContainer.scrollTo({
          top: offset,
          behavior: 'smooth',
        });
      }
    },
    [setActiveTab]
  );

  // Reset scroll to top when toggling between quick and manual modes.
  // Without this, the previous scrollTop is preserved and the scroll-spy
  // promotes whichever section (typically DCA) is most visible at that offset.
  const prevQuickSetupMode = useRef(quickSetupMode);
  useEffect(() => {
    if (prevQuickSetupMode.current === quickSetupMode) return;
    prevQuickSetupMode.current = quickSetupMode;
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;
    isScrolling.current = true;
    clickedTab.current = null;
    scrollContainer.scrollTo({ top: 0, behavior: 'auto' });
    setTimeout(() => {
      isScrolling.current = false;
    }, 50);
  }, [quickSetupMode]);

  // Update active tab based on scroll position. At most one measurement pass
  // per animation frame (a scroll event can fire several times per frame),
  // and the current tab is read from a ref so the listener is not torn down
  // and re-attached on every section change.
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;

    let frame: number | null = null;
    const measure = () => {
      frame = null;
      if (isScrolling.current || clickedTab.current) return;

      // Highlight the section whose header the user has scrolled to.
      const sections = measureSectionTops(
        scrollContainer,
        navigationTabs.map(({ id }) => id),
        (id) => sectionRefs.current[id]
      );
      const activeSection = pickActiveSection(
        sections,
        isScrolledToBottom(scrollContainer)
      );

      if (activeSection && activeSection !== activeTabRef.current) {
        setActiveTab(activeSection as BotFormTabId);
      }
    };
    const handleScroll = () => {
      if (frame === null) {
        frame = requestAnimationFrame(measure);
      }
    };

    // Initial check
    measure();

    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    const unbindUserScroll = bindUserScrollIntent(scrollContainer, () => {
      clickedTab.current = null;
    });
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll);
      unbindUserScroll();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [setActiveTab, navigationTabs]);

  const loadingContent = (
    <div className="flex h-full flex-col items-center justify-center space-y-md">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">
        Loading bot configuration...
      </p>
    </div>
  );

  // Fee of the last settings-dialog run, keyed by exchange + pair. The footer's
  // quick-run hands over no fee, so it used to ignore what the dialog shows and
  // fall back to the looked-up account fee — or to 0 whenever that lookup had
  // failed, silently backtesting without fees.
  const lastDialogFeeRef = useRef<{ key: string; fee: number } | null>(null);

  // Settings this bot has on that the backtester cannot simulate: listed in
  // an informational dialog before a DCA / Combo run (never blocks it).
  const [searchParams] = useSearchParams();
  const backtestBotVars = useBotFormBotVars();
  const backtestBotVarsRef = useRef<BotVars | null>(null);
  backtestBotVarsRef.current = backtestBotVars;
  // Other ways to backtest the form, offered by host builds next to the
  // footer's Backtest button (botFormBacktestActions). They run on the form
  // as Save would send it.
  const getBacktestSnapshot = useCallback(():
    | BotFormBacktestSnapshot
    | null => {
    const settings = buildSettingsPayload();
    if (!settings) return null;
    return {
      mode: mode === 'edit' ? 'edit' : 'create',
      botType: String(botTypeEnum),
      botId: botId ?? undefined,
      settings,
    };
  }, [buildSettingsPayload, mode, botTypeEnum, botId]);
  const extraBacktestActions = useBotFormBacktestActions({
    mode: mode === 'edit' ? 'edit' : 'create',
    formMode: mode,
    botType: String(botTypeEnum),
    botId: botId ?? undefined,
    isTerminal,
  });

  const backtestLimitations = useBacktestLimitationsGate({
    getSnapshot: getBacktestSnapshot,
    botType: isTerminal ? undefined : botTypeEnum,
    botId: botId ?? undefined,
    sourceBotId: mode === 'edit' ? undefined : (searchParams.get('load') ?? undefined),
    getSettings: () => {
      const data = getFormData();
      const slice =
        botTypeEnum === BotTypesEnum.combo
          ? data.combo
          : botTypeEnum === BotTypesEnum.dca
            ? data.dca
            : undefined;
      if (!slice) return undefined;
      // Variable bindings live beside the settings, not in them.
      return {
        ...(slice as unknown as Record<string, unknown>),
        vars: backtestBotVarsRef.current,
      };
    },
  });
  const confirmBacktestLimitations = backtestLimitations.confirm;

  const onRunBacktest = useCallback(
    async (cfg: BacktestConfig) => {
      if (!(await confirmBacktestLimitations())) return;
      // The form as it is now, read once at run time (the shell does not
      // subscribe to it).
      const formData = getFormData();
      const feeKey = `${currentExchange?.uuid ?? ''}::${[formData.pair].flat().join(',')}`;
      // A dialog run always carries its field (possibly cleared); quick-run
      // carries none and reuses the dialog's last fee, then the account fee.
      const fromDialog = cfg.userFee !== undefined;
      const userFee = fromDialog
        ? toBacktestFee(cfg.userFee)
        : lastDialogFeeRef.current?.key === feeKey
          ? lastDialogFeeRef.current.fee
          : toBacktestFee(formData.userFee?.takerCommission);
      if (userFee === null) {
        toast.error(
          'Exchange fee is unknown for this pair. Set it in the backtest settings, then run again.'
        );
        setShowBacktestDialog(true);
        return;
      }
      if (fromDialog) {
        lastDialogFeeRef.current = { key: feeKey, fee: userFee };
      }

      if (cfg.mode === 'server') {
        // Use the existing handler from useFormHandlers which runs the server
        // mutation — and hand it what the dialog collected. Calling it bare
        // dropped every field the user picked, so each server run silently
        // tested the last 365 days at 1h with 0% slippage.
        await handleFormBacktest({
          timeframe: cfg.timeframe,
          startDate: cfg.startDate,
          endDate: cfg.endDate,
          slippagePercent: cfg.slippagePercent,
          userFee,
        });
      } else {
        try {
          if (!currentExchange) {
            throw new Error('Exchange not selected or unavailable');
          }
          if (currentExchange.provider === ExchangeEnum.ManualBacktesting) {
            throw new Error(
              'Manual Backtesting exchange cannot run local backtests'
            );
          }
          // The grid inputs are free text and the engine reads them with
          // `parseFloat` / `+`, so read them the way save does: `1,5` is 1.5,
          // and text that is not a number refuses the run.
          const { grid: gridNumbers, errors: gridNumberErrors } =
            readGridBacktestNumbers(formData.grid);
          if (isGridBot && Object.keys(gridNumberErrors).length > 0) {
            setErrors((prev) => ({ ...prev, ...gridNumberErrors }));
            toast.error(Object.values(gridNumberErrors).join(' '));
            return;
          }
          const resolvedPeriodName =
            cfg.periodId && !['auto', 'custom'].includes(cfg.periodId)
              ? getPeriod?.(cfg.periodId)?.name
              : undefined;
          toast.info('Local backtest start (this may take a while)');
          // Clear any prior result so the footer's "VIEW RESULTS" chip never
          // shows stale data while a fresh run is in flight.
          setBacktestResult(null);
          logger.info('[backtester] Local backtest start', {
            exchange: currentExchange?.provider,
            interval: cfg.timeframe,
            from: cfg.startDate,
            to: cfg.endDate,
            isGrid: isGridBot,
          });

          // Resolve pair and symbol metadata (common to both grid and DCA)
          const resolvedPairs: string[] = Array.isArray(formData.pair)
            ? formData.pair
            : typeof formData.pair === 'string' && formData.pair.trim()
              ? [formData.pair]
              : [];

          const symbols: Symbols[] = resolvedPairs.map((p) => {
            // `pairMetadata`/`pairMetadata.byPair` are keyed via
            // `normalizePairKey`, which strips `[\s/_-]` — not just `-`.
            // A dash-only strip leaves `_UM_XPERP` intact for X-Perp pairs
            // (`AAVE-USD_UM_XPERP`), so the lookup always missed for them.
            const normalized = normalizePairKey(p);
            const meta =
              (formData.pairMetadata ?? {})[normalized] ||
              pairMetadata?.byPair?.[normalized] ||
              null;
            // Fall back to the suffix-aware parser, not a midpoint slice of
            // the (possibly still contract-suffixed) normalized string.
            const fallback = extractPairAssets(p);
            const base = meta?.baseAsset?.name ?? fallback.baseAsset;
            const quote = meta?.quoteAsset?.name ?? fallback.quoteAsset;
            return {
              // Case-sensitive venues (HIP-3 `xyz:EUR-USDC`) reject the
              // upper-cased stored pair: 0 candles, 0 deals.
              pair: resolveNativePairSymbol(p, meta),
              baseAsset: {
                name: base,
                minAmount: meta?.baseAsset?.minAmount,
                maxAmount: meta?.baseAsset?.maxAmount,
                step: meta?.baseAsset?.step,
              },
              quoteAsset: {
                name: quote,
                minAmount: meta?.quoteAsset?.minAmount,
              },
              exchange: currentExchange?.provider,
              maxOrders: 200,
              priceAssetPrecision: meta?.priceAssetPrecision ?? 8,
            };
          });
          const persistenceSymbol = symbols[0];

          if (!Array.isArray(symbols) || symbols.length === 0) {
            logger.warn(
              '[backtester] No symbols available for local backtest',
              { resolvedPairs }
            );
            throw new Error('No symbols provided for backtest');
          }

          const primaryPair =
            persistenceSymbol?.pair ??
            (Array.isArray(formData.pair)
              ? formData.pair[0]
              : typeof formData.pair === 'string' && formData.pair.trim()
                ? formData.pair
                : '');

          const firstDataTime = new Date(cfg.startDate).getTime();
          const lastDataTime = new Date(cfg.endDate).getTime();

          const resolvedBacktestConfig: BacktestingSettings = {
            userFee: `${userFee}`,
            slippage: `${cfg.slippagePercent ?? 0}`,
            RFR: cfg.RFR ?? '2',
            MAR: cfg.MAR ?? '7',
          };
          if (Number.isFinite(firstDataTime)) {
            resolvedBacktestConfig.firstDataTime = firstDataTime;
          }
          if (Number.isFinite(lastDataTime)) {
            resolvedBacktestConfig.lastDataTime = lastDataTime;
          }
          if (primaryPair) {
            resolvedBacktestConfig.pair = primaryPair;
          }

          const progressHandler = (
            progress: number,
            text?: string,
            step?: number
          ) => {
            logger.info('[backtester] progress', { progress, text, step });
            setBacktestProgress({
              progress,
              text: text ?? '',
              step: step ?? 0,
            });
          };
          // Candles that cannot be loaded stop the run: finishing on part of
          // the period would report a result for a test that did not happen.
          const errorHandler = (msg: string) => {
            logger.error('[backtester] runtime error', { msg });
            toast.error(`Backtest stopped: ${msg}`);
            backtesterInstanceRef.current?.stopBacktest();
            gridBacktesterInstanceRef.current?.stopBacktest();
          };

          if (isGridBot) {
            // ── Grid Bot Local Backtest ──
            const gridSettings = {
              ...gridNumbers,
              pair: primaryPair,
              name: formData.name || 'New Bot',
              // Legacy forces this flag true at backtest time (gridbot
              // `{ ...settings, updatedBudget: true }`). The form mapper
              // defaults it to `false` for edited/cloned bots (the stored
              // payload strips `updatedBudget`), which makes the backtester
              // fee-reduce the budget (`budget / (1 + userFee*100)`) and
              // diverge from legacy order sizes / ROI. Force true for parity.
              updatedBudget: true,
            } as unknown as Settings;

            const gridBacktesterInput: GRIDBacktestingInput = {
              exchange: currentExchange.provider,
              symbols,
              settings: gridSettings,
              userFee,
              prices: getLocalPrices(),
              balances: localBacktestBalances(
                useBalanceStore.getState().balances,
                currentExchange
              ),
              interval: cfg.timeframe,
              from: firstDataTime,
              to: lastDataTime,
              slippage: cfg.slippagePercent ?? 0,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            };

            logger.info('[backtester] Grid local run settingsInput', {
              symbols: gridBacktesterInput.symbols?.map((s) => s.pair),
              interval: gridBacktesterInput.interval,
              from: gridBacktesterInput.from,
              to: gridBacktesterInput.to,
              gridSettings: {
                topPrice: gridSettings.topPrice,
                lowPrice: gridSettings.lowPrice,
                levels: gridSettings.levels,
                budget: gridSettings.budget,
                gridStep: gridSettings.gridStep,
              },
            });

            const gb = new GridBacktestingEngine(
              //@ts-expect-error different exchange enums between local types and backtester package
              gridBacktesterInput,
              progressHandler,
              errorHandler
            );
            gridBacktesterInstanceRef.current = gb;
            logger.info('[backtester] Grid backtester instance created');

            if (typeof gb.test === 'function') {
              logger.info('[backtester] Running grid test()...');
              const result = await gb.test(undefined, progressHandler);
              logger.info('[backtester] Grid test() returned');

              logger.info('[backtester] Grid backtest results', {
                result,
                summary:
                  result && typeof result === 'object'
                    ? {
                        profitTotalPerc: result.financial?.profitTotalPerc ?? 0,
                        transactions: result.numerical?.all ?? 0,
                        sharpe: result.ratios?.sharpe ?? 0,
                      }
                    : 'No result data',
              });

              if (result) {
                toast.success('Grid backtest finished successfully');
                try {
                  if (!persistenceSymbol || !currentExchange) {
                    throw new Error('Missing symbol metadata for persistence');
                  }
                  const typedResult =
                    result as unknown as GridBacktestingResult;

                  // Capture the fresh grid result for the redesigned modal
                  // BEFORE persistence strips its transaction/values arrays.
                  // Synthesize the History identity fields the grid tabs read
                  // (symbol / exchange / base / quote) from the run metadata.
                  const gridMeta: BacktestViewModelMeta = {
                    symbol: persistenceSymbol.pair,
                    exchange: currentExchange.provider,
                    baseAsset: persistenceSymbol.baseAsset?.name ?? '',
                    quoteAsset: persistenceSymbol.quoteAsset?.name ?? '',
                  };
                  const gridHistory = {
                    ...typedResult,
                    symbol: persistenceSymbol.pair,
                    baseAsset: persistenceSymbol.baseAsset?.name ?? '',
                    quoteAsset: persistenceSymbol.quoteAsset?.name ?? '',
                    exchange: currentExchange.provider,
                    // Mirror the persisted shape: the results header reads the
                    // REQUESTED window off `config` (a saved run always has it)
                    // to flag a run the venue's candle-history ceiling cut short.
                    config: { firstDataTime, lastDataTime },
                  } as unknown as GRIDBacktestingResultHistory;
                  setBacktestResult({
                    result: gridHistory,
                    strategy: 'Grid',
                    settings: gridSettings as unknown as DCABotSettings,
                    meta: gridMeta,
                    summary: {
                      netPerc: Number(
                        typedResult.financial?.profitTotalPerc ?? 0
                      ),
                      winRate: 0,
                      deals: 0,
                    },
                  });

                  const savedId = await persistGridBacktestResult({
                    result: typedResult,
                    config: resolvedBacktestConfig,
                    settings: gridSettings,
                    symbol: persistenceSymbol,
                    exchange: currentExchange,
                    ...(resolvedPeriodName
                      ? { periodName: resolvedPeriodName }
                      : {}),
                  });
                  toast.success('Grid backtest saved to server and Local Data');
                  if (savedId) {
                    onBacktestComplete?.(savedId);
                  }
                } catch (persistError) {
                  logger.error(
                    '[backtester] Failed to persist grid backtest result',
                    {
                      error:
                        persistError instanceof Error
                          ? {
                              message: persistError.message,
                              stack: persistError.stack,
                            }
                          : String(persistError),
                    }
                  );
                  const persistMessage =
                    persistError instanceof Error
                      ? persistError.message
                      : String(persistError);
                  toast.warning(
                    `Grid backtest finished but saving failed: ${persistMessage}`
                  );
                }
              }
              setBacktestProgress(null);
            } else {
              logger.info(
                '[backtester] Grid backtester has no test()/run() API'
              );
              toast.warning(
                'Grid backtest executed (no run/test API available)'
              );
              setBacktestProgress(null);
            }
          } else {
            // ── DCA / Combo Bot Local Backtest ──
            const mapped = mapFormDataToPayload(
              formData,
              { mode: 'create', debug: true },
              undefined,
              currentExchange ?? undefined
            );

            if (!mapped.success || mapped.errors?.length) {
              logger.warn('[backtester] Form-to-payload mapping errors', {
                errors: mapped.errors,
                warnings: mapped.warnings,
              });
            }

            const settingsFromMapping = mapped.createPayload;
            if (!settingsFromMapping) {
              const details = mapped.errors?.length
                ? mapped.errors.join('; ')
                : 'unknown reason';
              throw new Error(
                `Failed to map form data to backtest settings: ${details}`
              );
            }
            settingsFromMapping.indicators =
              settingsFromMapping.indicators ?? [];
            settingsFromMapping.indicatorGroups =
              settingsFromMapping.indicatorGroups ?? [];
            settingsFromMapping.multiTp = settingsFromMapping.multiTp ?? [];
            settingsFromMapping.multiSl = settingsFromMapping.multiSl ?? [];

            if (typeof settingsFromMapping.useMulti === 'boolean') {
              resolvedBacktestConfig.multiCombined =
                settingsFromMapping.useMulti;
              resolvedBacktestConfig.multiIdependent =
                settingsFromMapping.useMulti;
            }

            const isComboBacktest = formData.type === BotTypesEnum.combo;
            // Budget (spec 162): the dialog sends it only for a spot DCA bot
            // run client side; empty = today's unlimited run.
            const budgeted =
              !isComboBacktest &&
              !!cfg.budgetAsset &&
              typeof cfg.budget === 'number' &&
              cfg.budget > 0;
            const backtesterInput: DCABacktestingInput = {
              exchange: currentExchange?.provider,
              symbols,
              settings: localDcaBacktestSettings(formData, settingsFromMapping),
              userFee,
              prices: getLocalPrices(),
              balances: budgeted
                ? applyBacktestBudget(
                    localBacktestBalances(
                      useBalanceStore.getState().balances,
                      currentExchange
                    ),
                    cfg.budgetAsset as string,
                    cfg.budget as number
                  )
                : localBacktestBalances(
                    useBalanceStore.getState().balances,
                    currentExchange
                  ),
              ...(budgeted ? { enforceBalances: true } : {}),
              interval: cfg.timeframe,
              from: firstDataTime,
              to: lastDataTime,
              slippage: cfg.slippagePercent ?? 0,
              combo: isComboBacktest,
              multi: settingsFromMapping?.useMulti ?? false,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            };

            logger.info('[backtester] Local run settingsInput', {
              symbols: backtesterInput.symbols?.map((s) => s.pair),
              interval: backtesterInput.interval,
              from: backtesterInput.from,
              to: backtesterInput.to,
            });

            const b = new DCABacktesting(
              //@ts-expect-error different exchange enums
              backtesterInput,
              progressHandler,
              errorHandler
            );
            backtesterInstanceRef.current = b;
            logger.info('[backtester] Backtester instance created', {
              instance: typeof b,
              hasStop: !!b.stopBacktest || !!b.stop,
            });
            // Prefer legacy API test(), then run()
            if (typeof b.test === 'function') {
              logger.info(
                '[backtester] Using legacy test() method on instance'
              );
              logger.info('[backtester] Running test()...');
              const result = await b.test(undefined, progressHandler);
              logger.info('[backtester] test() method returned');

              // Log the detailed backtest results
              logger.info('[backtester] Backtest results', {
                result,
                summary:
                  result && typeof result === 'object'
                    ? {
                        totalDeals: Array.isArray(result.deals)
                          ? result.deals.length
                          : 0,
                        profitLoss: result.financial.netProfitTotalPerc ?? 0,
                        winRate:
                          (result.numerical.profit / result.numerical.all) *
                          100,
                        maxDrawdown: result.financial.maxDrawDownPerc ?? 0,
                        sharpeRatio: result.ratios.sharpe ?? 0,
                      }
                    : 'No result data',
              });

              if (result) {
                toast.success('Local backtest finished successfully');
                if (
                  budgeted &&
                  !(result as unknown as DCABacktestingResult).budgetLimit
                ) {
                  // An engine without the budget cap ran without a limit.
                  toast.error(
                    'Budget was not applied: this backtest ran without a limit.'
                  );
                }
                try {
                  if (!persistenceSymbol || !currentExchange) {
                    throw new Error('Missing symbol metadata for persistence');
                  }
                  const typedResult = result as unknown as DCABacktestingResult;

                  const historySettings: DCABotSettings = {
                    ...(formData.type === BotTypesEnum.combo
                      ? (formData.combo as unknown as DCABotSettings)
                      : (formData.dca as unknown as DCABotSettings)),
                    name: formData.name,
                    pair: [formData.pair].flat() as string[],
                  };
                  // Capture the fresh result BEFORE it's persisted (and its
                  // deals/portfolio/buyAndHold stripped). Drives the footer
                  // "VIEW RESULTS" chip + the full modal. The summary is
                  // derived once from a VM so the chip needs no rebuild.
                  const dcaMeta: BacktestViewModelMeta = {
                    symbol: persistenceSymbol.pair,
                    exchange: currentExchange.provider,
                    baseAsset: persistenceSymbol.baseAsset?.name ?? '',
                    quoteAsset: persistenceSymbol.quoteAsset?.name ?? '',
                    // The window the user asked for. A saved result carries it
                    // as `config.firstDataTime/lastDataTime`; this fresh one
                    // doesn't, so the results header can only tell the user the
                    // run was cut short (venue history ceiling / late listing)
                    // if we hand it over here.
                    requestedFrom: firstDataTime,
                    requestedTo: lastDataTime,
                  };
                  const dcaVm = buildBacktestViewModel(
                    typedResult,
                    historySettings,
                    dcaMeta
                  );
                  // the random-entry band reruns this input (DCA only)
                  const randomTest: RandomTestSource | undefined =
                    isComboBacktest
                      ? undefined
                      : { input: backtesterInput, result: typedResult };
                  setBacktestResult({
                    result: typedResult,
                    strategy:
                      formData.type === BotTypesEnum.combo ? 'Combo' : 'DCA',
                    settings: historySettings,
                    meta: dcaMeta,
                    summary: {
                      netPerc: dcaVm.netPerc,
                      winRate: dcaVm.winRate,
                      deals: dcaVm.deals,
                    },
                    ...(randomTest ? { randomTest } : {}),
                  });
                  const savedId = await persistBacktestResult({
                    result: typedResult,
                    config: resolvedBacktestConfig,
                    settings: settingsFromMapping,
                    historySettings,
                    symbol: persistenceSymbol,
                    exchange: currentExchange,
                    botType: formData.type,
                    ...(resolvedPeriodName
                      ? { periodName: resolvedPeriodName }
                      : {}),
                  });
                  toast.success('Backtest saved to server and Local Data');
                  if (savedId) {
                    if (randomTest) rememberRandomTestSource(savedId, randomTest);
                    onBacktestComplete?.(savedId);
                  }
                } catch (persistError) {
                  logger.error(
                    '[backtester] Failed to persist backtest result',
                    {
                      error:
                        persistError instanceof Error
                          ? {
                              message: persistError.message,
                              stack: persistError.stack,
                            }
                          : String(persistError),
                    }
                  );
                  const persistMessage =
                    persistError instanceof Error
                      ? persistError.message
                      : String(persistError);
                  toast.warning(
                    `Backtest finished but saving failed: ${persistMessage}`
                  );
                }
              }
              setBacktestProgress(null);
              logger.debug('[backtester] Backtest result:', result);
            } else {
              logger.info(
                '[backtester] Backtester executed without a test()/run() API'
              );
              toast.warning(
                'Local backtest executed (no run/test API available)'
              );
              setBacktestProgress(null);
            }
          }
        } catch (err: unknown) {
          logger.error('[backtester] Local backtest error', {
            error:
              err instanceof Error
                ? { message: err.message, stack: err.stack }
                : String(err),
            formData,
            settings: cfg,
          });
          const message = err instanceof Error ? err.message : String(err);
          toast.error(`Local backtest not available: ${message}`);
          setBacktestProgress(null);
        }
      }
    },
    [
      confirmBacktestLimitations,
      currentExchange,
      getFormData,
      getPeriod,
      handleFormBacktest,
      isGridBot,
      pairMetadata.byPair,
      persistBacktestResult,
      persistGridBacktestResult,
      onBacktestComplete,
      setErrors,
    ]
  );

  const isContentReadOnly = mode === 'edit' ? isReadOnly : false;

  // The settings dialog only reads the account fee off the form.
  const backtestDialogFormData = useMemo(
    () => ({ userFee: formUserFee }) as BotFormData,
    [formUserFee]
  );
  // Budget (spec 162): what the dialog's Budget field is counted in, or why
  // this bot cannot take one. Built from narrow selectors, like the fee above.
  const backtestBudgetTarget = useMemo(
    () =>
      backtestBudgetAsset({
        type: formBotType,
        pair: formPair,
        pairMetadata: formPairMetadata,
        dca: { strategy: dcaStrategy, futures: dcaFutures },
      }),
    [formBotType, formPair, formPairMetadata, dcaStrategy, dcaFutures]
  );

  // Memoized so unrelated re-renders of BotFormShell don't hand every
  // section a fresh props object. Identity still changes when formData
  // (or any other listed input) changes — that's expected; the win is
  // for renders that don't touch these values. The functions below
  // (updateFormData, isFieldLocked, getBalanceFn, handleUpdateBalances,
  // handleTabChangeWithScroll) are already stable references.
  // No hot state in here: sections read formData / errors from the store
  // through their own narrow selectors, so these props keep their identity
  // while the user types and every section's memo holds.
  const componentProps = useMemo<BotFormTabComponentProps>(
    () => ({
      currentExchange,
      updateFormData:
        updateFormData as BotFormTabComponentProps['updateFormData'],
      mode,
      isFieldLocked,
      getBalance: getBalanceFn,
      bot,
      handleUpdateBalances,
      exchangesData: exchanges,
      exchangesLoading,
      onTabChange: handleTabChangeWithScroll,
      features,
    }),
    [
      currentExchange,
      updateFormData,
      mode,
      isFieldLocked,
      getBalanceFn,
      bot,
      handleUpdateBalances,
      exchanges,
      exchangesLoading,
      handleTabChangeWithScroll,
      features,
    ]
  );

  // For terminal mode, only hide navigation if it's "simple" mode (only basic tab)
  const hasManualNavigation =
    !hideSectionNavigation &&
    quickSetupMode !== 'quick' &&
    (!isTerminal || visibleDescriptors.length > 1);
  // The sticky header is shown in both modes when the form supports
  // the Quick/Manual toggle (DCA create) — even in Quick mode it
  // shows a title + alerts + the mode toggle, anchored to the top.
  const showQuickHeader =
    !hideSectionNavigation &&
    quickSetupMode === 'quick' &&
    mode === 'create' &&
    (botExperience.id === BotTypesEnum.dca ||
      botExperience.id === BotTypesEnum.combo ||
      botExperience.id === BotTypesEnum.grid) &&
    !isNestedLeg;
  const showStickyHeader = hasManualNavigation || showQuickHeader;
  const showModeToggle =
    mode === 'create' &&
    (botExperience.id === BotTypesEnum.dca ||
      botExperience.id === BotTypesEnum.combo ||
      botExperience.id === BotTypesEnum.grid) &&
    !isNestedLeg &&
    // Legacy parity: no Quick/Manual toggle for terminal Simple or Import.
    !(isTerminal && (isTerminalSimpleSelected || isTerminalImportSelected));

  const [headerRef, headerWidth] = useContainerWidth();
  // Width thresholds below which we strip text from the header so the
  // Quick/Manual toggle keeps fitting on one line beside the title.
  const compactToggle = headerWidth > 0 && headerWidth < 280;
  const hideTitleText = headerWidth > 0 && headerWidth < 200;

  const [allStrategiesState, setAllStrategiesState] =
    useState<AllStrategiesPanelState>({ open: false, botType: null });
  const allStrategiesCtxValue = useMemo<AllStrategiesPanelContextValue>(
    () => ({
      state: allStrategiesState,
      openPanel: (botType) => setAllStrategiesState({ open: true, botType }),
      closePanel: () => setAllStrategiesState({ open: false, botType: null }),
    }),
    [allStrategiesState]
  );
  const allStrategiesOpen =
    allStrategiesState.open && allStrategiesState.botType !== null;

  // Seated inside each shell's own flex column (never as a sibling above it):
  // the shells are `h-full` / `fixed inset-0`, so a notice outside them adds
  // its height on top of 100% and pushes the footer out of the panel.
  const draftNotice =
    draftRestoredAt !== null ? (
      <DraftRestoredNotice
        savedAt={draftRestoredAt}
        onKeep={dismissDraftNotice}
        onDiscard={discardDraft}
      />
    ) : null;

  const shellContent = (
    <>
      <div className="flex h-full flex-col">
        <div className="flex h-full flex-col">
          {draftNotice && <div className="shrink-0">{draftNotice}</div>}
          {(showStickyHeader || allStrategiesOpen) && (
            <motion.div
              className={cn(
                'sticky top-2 z-30 mb-3 mx-1 rounded-lg bg-background/95 px-2 py-1.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80'
              )}
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >
              <div ref={headerRef} className="flex items-center gap-2">
                {allStrategiesOpen ? (
                  <Slot
                    name="bots.all-strategies.header"
                    botType={allStrategiesState.botType ?? ''}
                    onBack={allStrategiesCtxValue.closePanel}
                  />
                ) : (
                  <>
                    <div className="flex flex-1 min-w-0 items-center gap-1">
                      {showQuickHeader ? (
                        <div className="flex min-w-0 items-center gap-xs px-1">
                          <Zap className="h-4 w-4 shrink-0 text-muted-foreground" />
                          {!hideTitleText && (
                            <h2 className="truncate text-sm font-semibold">
                              Quick Setup
                            </h2>
                          )}
                        </div>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <ScrollableFormTabNavigation
                            tabs={navigationTabs}
                            activeTab={activeTab}
                            onTabChange={handleTabChangeWithScroll}
                          />
                        </div>
                      )}
                      <BotFormAlertButton />
                    </div>
                    {showModeToggle && (
                      <div className="flex shrink-0 items-center">
                        <QuickModeToggle compact={compactToggle} />
                      </div>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          )}

          <div className="flex-1 min-h-0">
            {allStrategiesOpen ? (
              <div className="h-full px-2 pb-2">
                <Slot
                  name="bots.all-strategies.body"
                  botType={allStrategiesState.botType ?? ''}
                />
              </div>
            ) : (
              <div
                ref={scrollContainerRef}
                className="custom-scrollbar h-full overflow-y-auto px-2"
              >
                {isPlacingOrders && gridPlacementProgress ? (
                  <BotPlacementProgress progress={gridPlacementProgress} />
                ) : (
                  <>
                {isContentReadOnly && (
                  <div className="mb-4 flex items-center gap-xs rounded-md border border-border/60 bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                    <Lock className="h-4 w-4" />
                    <span>Fields are locked. Press Edit to make changes.</span>
                  </div>
                )}

                <fieldset
                  disabled={isContentReadOnly}
                  // min-w-0: a fieldset defaults to min-width: min-content, so
                  // one wide row would push the whole form past a phone screen.
                  className="m-0 min-w-0 border-0 p-0 space-y-md pb-2"
                  aria-disabled={isContentReadOnly}
                >
                  {quickSetupMode === 'quick' &&
                    (isGridBot ? (
                      <QuickGridBotForm
                        currentExchange={currentExchange}
                        {...(exchanges !== undefined
                          ? { exchangesData: exchanges }
                          : {})}
                        {...(exchangesLoading !== undefined
                          ? { exchangesLoading }
                          : {})}
                      />
                    ) : (
                      <QuickBotForm
                        currentExchange={currentExchange}
                        {...(exchanges !== undefined
                          ? { exchangesData: exchanges }
                          : {})}
                        {...(exchangesLoading !== undefined
                          ? { exchangesLoading }
                          : {})}
                        slice={isComboBot ? 'combo' : 'dca'}
                      />
                    ))}
                  {visibleDescriptors.map((descriptor) => {
                    const SectionComponent = descriptor.Component;
                    const toggleField = sectionToggleMap[
                      descriptor.id
                    ] as keyof BotFormData['dca'];
                    const hasToggle = toggleField !== undefined;
                    const toggleEnabled = hasToggle
                      ? isSectionToggleOn(toggleField)
                      : false;

                    return (
                      <div
                        key={descriptor.id}
                        ref={(el) => {
                          sectionRefs.current[descriptor.id] = el;
                        }}
                        id={`section-${descriptor.id}`}
                        className={cn(
                          'transition-opacity scroll-mt-4',
                          isContentReadOnly ? 'opacity-75' : ''
                        )}
                        data-form-readonly={
                          isContentReadOnly ? 'true' : 'false'
                        }
                        data-section-id={descriptor.id}
                      >
                        <SectionHeader
                          icon={descriptor.icon}
                          label={descriptor.label}
                          {...(descriptor.tooltipText || descriptor.description
                            ? {
                                tooltip:
                                  descriptor.tooltipText ??
                                  descriptor.description ??
                                  '',
                              }
                            : {})}
                          {...(descriptor.tooltipUrl
                            ? { tooltipUrl: descriptor.tooltipUrl }
                            : {})}
                          showRiskRewardAlert={
                            (descriptor.id === 'stop-loss' ||
                              descriptor.id === 'take-profit' ||
                              descriptor.id === 'dca') &&
                            !!useRiskReward
                          }
                          ariaControlsId={`section-${descriptor.id}`}
                          showCollapse={hasToggle ? toggleEnabled : true}
                          collapsed={isSectionCollapsed(descriptor.id)}
                          onToggleCollapse={() =>
                            toggleSectionCollapsed(descriptor.id)
                          }
                          collapseDisabled={isContentReadOnly}
                          hasToggle={hasToggle}
                          toggleChecked={toggleEnabled}
                          onToggleChange={(checked) =>
                            updateFormData(toggleField, checked)
                          }
                          toggleDisabled={
                            isContentReadOnly || !!isFieldLocked(toggleField)
                          }
                          toggleId={`toggle-${descriptor.id}`}
                          sectionId={descriptor.id}
                          {...(descriptor.HeaderControls
                            ? { HeaderControls: descriptor.HeaderControls }
                            : {})}
                          {...(hasToggle ? { toggleField } : {})}
                          className={cn(
                            isTerminalSimpleSelected &&
                              descriptor.id === 'basic'
                              ? 'mt-2'
                              : ''
                          )}
                        />
                        {!isSectionCollapsed(descriptor.id) && (
                          <>
                            <BotFormSectionPanels
                              sectionId={descriptor.id}
                              toggleField={hasToggle ? toggleField : undefined}
                              className="mb-md"
                            />
                            <SectionComponent {...componentProps} />
                          </>
                        )}
                      </div>
                    );
                  })}
                </fieldset>
                  </>
                )}
              </div>
            )}
          </div>

          <motion.div
            initial={footerOverride ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.4 }}
          >
            {shouldWarnRestart && !allStrategiesOpen && (
              <SettingsAlert
                className="mb-4"
                variant="warning"
                title="Bot restart required"
                description={
                  requiresActiveRestartConfirmation
                    ? 'You will be asked to confirm the restart before saving.'
                    : 'Save the changes, then restart the bot when ready.'
                }
              />
            )}
            {!hideFooter && !allStrategiesOpen && (
              <BotFormFooter
                currentExchange={currentExchange}
                botType={
                  isGridBot
                    ? BotTypesEnum.grid
                    : isComboBot
                      ? BotTypesEnum.combo
                      : BotTypesEnum.dca
                }
                mode={mode}
                submitLabel={footerOverride?.submitLabel ?? submitLabel}
                submitDisabled={
                  footerOverride?.submitDisabled ??
                  (submitDisabled || isPlacingOrders)
                }
                submitIsPending={
                  footerOverride?.submitIsPending ?? submitIsPending
                }
                onSubmit={footerOverride?.onSubmit ?? handleSubmit}
                backtestPending={
                  footerOverride?.backtestPending ?? backtestPending
                }
                onBacktest={footerOverride?.onBacktest ?? onBacktestClick}
                // Hedge passes its own runner through the override so
                // direct-run / progress / cancel hit the hedge engine
                // instead of the DCA one wired up at this layer.
                onRunBacktestDirect={
                  footerOverride?.onRunBacktestDirect ?? onRunBacktest
                }
                extraBacktestActions={
                  footerOverride ? undefined : extraBacktestActions
                }
                getBacktestSnapshot={getBacktestSnapshot}
                backtestPeriodStart={
                  footerOverride?.backtestPeriodStart ?? botBacktestStart
                }
                backtestProgress={
                  footerOverride?.backtestProgress ?? backtestProgress
                }
                onCancelBacktest={
                  footerOverride?.onCancelBacktest ?? cancelLocalBacktest
                }
                backtestSummary={
                  footerOverride?.backtestSummary ?? backtestSummary
                }
                onViewResults={
                  footerOverride?.onViewResults ??
                  (() => setResultsModalOpen(true))
                }
                onDismissResults={
                  footerOverride?.onDismissResults ??
                  (() => {
                    setBacktestResult(null);
                    setResultsModalOpen(false);
                  })
                }
                onLoadTemplate={handleLoadTemplate}
                onToggleStatus={
                  footerOverride?.onToggleStatus ??
                  (mode === 'edit' ? handleStatusToggle : undefined)
                }
                toggleDisabled={
                  footerOverride?.toggleDisabled ??
                  (formActions.statusPending ||
                    !formBotSaved ||
                    (isPlacingOrders &&
                      !gridPlacementProgress?.isAllowedToCancel))
                }
                togglePending={
                  footerOverride?.togglePending ??
                  formActions.statusPending
                }
                {...(footerOverride?.togglePending === undefined &&
                formActions.statusPendingLabel
                  ? { togglePendingLabel: formActions.statusPendingLabel }
                  : {})}
                botStatus={footerOverride?.botStatus ?? bot?.status ?? null}
                bot={botForOperations}
                menuConfig={
                  footerOverride?.menuConfig !== undefined
                    ? footerOverride.menuConfig
                    : variant === 'panel'
                      ? panelMenuConfig
                      : null
                }
                showCredits={
                  footerOverride?.showCredits ??
                  (mode === 'create' &&
                    !(isTerminal && isTerminalSimpleSelected))
                }
                hideTemplates={footerOverride?.hideTemplates ?? false}
                creditsMultiplier={footerOverride?.creditsMultiplier ?? 1}
                {...(footerOverride?.activeDeals !== undefined
                  ? { activeDealsOverride: footerOverride.activeDeals }
                  : {})}
              />
            )}
          </motion.div>
        </div>
      </div>

      {singlePosition.dialog}
      <ConfirmationDialog
        open={showRestartDialog}
        onOpenChange={setShowRestartDialog}
        title="Confirm restart"
        description="These updates require restarting the bot. Do you want to proceed?"
        confirmText="Continue"
        cancelText="Cancel"
        onConfirm={resumeSaveAfterConfirmation}
      />
      {isGridBot && mode === 'edit' && (
        <GridStartBotDialog
          update
          open={showGridRebalanceDialog}
          onOpenChange={setShowGridRebalanceDialog}
          onConfirm={handleGridRebalanceConfirm}
          isProcessing={submitIsPending}
        />
      )}
      <ConfirmationDialog
        open={showResetConfirm}
        onOpenChange={setShowResetConfirm}
        title="Reset to defaults?"
        description="This resets all settings to their defaults and cannot be undone."
        confirmText="Reset"
        variant="destructive"
        onConfirm={() => {
          resetFormData();
          toast.success('Settings reset to defaults');
        }}
      />
      <ImportExportDialogHost
        open={showImportExportDialog}
        onOpenChange={setShowImportExportDialog}
        botTypeLabel={botExperience.label ?? 'Bot'}
        mode={mode}
        exportSettings={handleExportToDialog}
        onImport={handleImportFromDialog}
      />

      {/* Templates now rendered inside the footer as a dedicated dropdown */}
      <ShareBotDialog
        open={showShareDialog}
        onOpenChange={setShowShareDialog}
        botId={botId}
        botName={botShareName ?? widgetValue.primary?.toString()}
        botType={botTypeEnum}
        initialShareEnabled={botShareEnabled}
        initialShareId={botShareId}
      />
      <BacktestSettingsDialog
        open={showBacktestDialog}
        initialData={backtestDialogInitial}
        onClose={() => setShowBacktestDialog(false)}
        formData={backtestDialogFormData}
        budgetTarget={backtestBudgetTarget}
        backtestProgress={backtestProgress}
        onCancelLocal={cancelLocalBacktest}
        onRun={onRunBacktest}
      />
      {backtestLimitations.dialog}
      {/* Host-provided backtest actions' own UI (e.g. their dialog). */}
      {extraBacktestActions.map((a) =>
        a.element ? <Fragment key={a.key}>{a.element}</Fragment> : null
      )}
      {backtestResult && (
        <BacktestResultsFullModal
          open={resultsModalOpen}
          onOpenChange={setResultsModalOpen}
          result={backtestResult.result}
          strategy={backtestResult.strategy}
          settings={backtestResult.settings}
          meta={backtestResult.meta}
          randomTest={backtestResult.randomTest}
        />
      )}
      {/* <SmartOrderMergeDialog
        open={showSmartOrderMergeDialog}
        onOpenChange={handleSmartOrderMergeDialogChange}
        onConfirm={handleSmartOrderMergeConfirm}
        deals={mergeEligibleDeals}
        isProcessing={smartOrderMergePending}
        {...(smartOrderMergeDefaults
          ? { defaultSelectedIds: smartOrderMergeDefaults }
          : {})}
        {...(mergeBotName ? { botName: mergeBotName } : {})}
        {...(mergeDialogMessage ? { extraMessage: mergeDialogMessage } : {})}
      /> */}
      <AddFundsDialog
        open={fundsDialogMode === 'add'}
        onOpenChange={handleAddFundsDialogChange}
        onConfirm={handleFundsDialogConfirm}
        isProcessing={false}
        {...(fundsTargetName ? { targetName: fundsTargetName } : {})}
        {...(baseAsset ? { baseAsset } : {})}
        {...(quoteAsset ? { quoteAsset } : {})}
      />
      <ReduceFundsDialog
        open={fundsDialogMode === 'reduce'}
        onOpenChange={handleReduceFundsDialogChange}
        onConfirm={handleFundsDialogConfirm}
        isProcessing={false}
        {...(fundsTargetName ? { targetName: fundsTargetName } : {})}
        {...(baseAsset ? { baseAsset } : {})}
        {...(quoteAsset ? { quoteAsset } : {})}
      />
      {!isTerminal && (
        <Celebration
          open={showCelebration}
          onClose={handleCelebrationClose}
          title="🎉 Bot Created Successfully!"
          description="Your new bot is ready to go."
          actions={[
            { label: 'To all bots', onClick: handleCelebrationAllBots },
            { label: 'New bot', onClick: handleCelebrationNewBot },
            {
              label: 'Start',
              onClick: handleCelebrationStartBot,
              variant: 'default',
            },
          ]}
        />
      )}
      {celebrationGridStartDialog}
    </>
  );

  // Mobile variant: full-screen layout with tight margins and sticky header/footer
  // When hideSectionNavigation is true, we're embedded in a parent layout that provides
  // its own container, so we use relative positioning instead of fixed
  const mobileContent = (
    <div
      className={cn(
        'flex flex-col bg-background',
        hideSectionNavigation ? 'h-full' : 'fixed inset-0 z-50'
      )}
    >
      {/* Sticky header with navigation - hidden when parent provides tabs */}
      {showStickyHeader && (
        <motion.div
          className={cn(
            'sticky top-2 z-10 mx-2 mt-2 rounded-lg bg-background/95 px-2 py-1.5 shadow-sm backdrop-blur safe-area-inset-top supports-[backdrop-filter]:bg-background/80'
          )}
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="flex items-center gap-2">
            <div className="flex flex-1 min-w-0 items-center gap-1">
              {showQuickHeader ? (
                <div className="flex items-center gap-xs px-1">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">Quick Setup</h2>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <ScrollableFormTabNavigation
                    tabs={navigationTabs}
                    activeTab={activeTab}
                    onTabChange={handleTabChangeWithScroll}
                  />
                </div>
              )}
              <BotFormAlertButton />
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {showModeToggle && <QuickModeToggle />}
              <BotFormAlertButton />
            </div>
          </div>
        </motion.div>
      )}

      {draftNotice && <div className="shrink-0 px-3 pt-3">{draftNotice}</div>}

      {/* Scrollable content area */}
      <div className="flex-1 overflow-hidden">
        <div
          ref={scrollContainerRef}
          className="custom-scrollbar h-full overflow-y-auto px-3 mobile-bottom-nav-padding"
        >
          {isContentReadOnly && (
            <div className="my-3 flex items-center gap-xs rounded-md border border-border/60 bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              <Lock className="h-4 w-4" />
              <span>Fields are locked. Press Edit to make changes.</span>
            </div>
          )}

          <fieldset
            disabled={isContentReadOnly}
            className="m-0 border-0 p-0 space-y-lg py-3"
            aria-disabled={isContentReadOnly}
          >
            {quickSetupMode === 'quick' &&
              (isGridBot ? (
                <QuickGridBotForm
                  currentExchange={currentExchange}
                  {...(exchanges !== undefined
                    ? { exchangesData: exchanges }
                    : {})}
                  {...(exchangesLoading !== undefined
                    ? { exchangesLoading }
                    : {})}
                />
              ) : (
                <QuickBotForm
                  currentExchange={currentExchange}
                  {...(exchanges !== undefined
                    ? { exchangesData: exchanges }
                    : {})}
                  {...(exchangesLoading !== undefined
                    ? { exchangesLoading }
                    : {})}
                  slice={isComboBot ? 'combo' : 'dca'}
                />
              ))}
            {visibleDescriptors.map((descriptor) => {
              const SectionComponent = descriptor.Component;

              const toggleField = sectionToggleMap[
                descriptor.id
              ] as keyof BotFormData['dca'];
              const hasToggle = toggleField !== undefined;
              const toggleEnabled = hasToggle
                ? isSectionToggleOn(toggleField)
                : false;
              return (
                <div
                  key={descriptor.id}
                  ref={(el) => {
                    sectionRefs.current[descriptor.id] = el;
                  }}
                  id={`section-${descriptor.id}`}
                  className={cn(
                    'transition-opacity scroll-mt-16',
                    isContentReadOnly ? 'opacity-75' : ''
                  )}
                  data-form-readonly={isContentReadOnly ? 'true' : 'false'}
                  data-section-id={descriptor.id}
                >
                  <BotFormSectionHeaderFrame
                    sectionId={descriptor.id}
                    className="mb-3 border-t-2 border-primary/60 pt-3 pb-2 bg-primary/10 rounded-lg px-3 -mx-2"
                  >
                    <div className="flex items-start justify-between gap-sm">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-xs">
                          <descriptor.icon className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-xs flex-wrap">
                              <h2 className="text-base font-semibold leading-tight">
                                {descriptor.label}
                              </h2>
                              <BotFieldExtensionSlot
                                path={`section:${descriptor.id}`}
                                kind="section"
                              />
                              {(descriptor.tooltipText ||
                                descriptor.description) && (
                                <Tooltip
                                  tooltip={
                                    descriptor.tooltipText ??
                                    descriptor.description ??
                                    ''
                                  }
                                  {...(descriptor.tooltipUrl
                                    ? {
                                        tooltipURL: descriptor.tooltipUrl,
                                      }
                                    : {})}
                                >
                                  <InfoIcon />
                                </Tooltip>
                              )}
                            </div>
                            {(descriptor.id === 'stop-loss' ||
                              descriptor.id === 'take-profit' ||
                              descriptor.id === 'dca') &&
                              useRiskReward && (
                                <SettingsAlert title="Disabled by Risk:Reward module" />
                              )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-xs self-start pt-0.5 shrink-0">
                        {descriptor.HeaderControls ? (
                          <descriptor.HeaderControls
                            readOnly={isContentReadOnly}
                            collapseControl={
                              <Button
                                variant="ghost"
                                size="icon"
                                type="button"
                                aria-expanded={!isSectionCollapsed(descriptor.id)}
                                aria-controls={`section-${descriptor.id}`}
                                onClick={() =>
                                  toggleSectionCollapsed(descriptor.id)
                                }
                                disabled={isContentReadOnly}
                                className={cn(
                                  'p-0',
                                  isContentReadOnly ? 'opacity-50' : 'opacity-100'
                                )}
                                title={
                                  isSectionCollapsed(descriptor.id)
                                    ? 'Expand section'
                                    : 'Collapse section'
                                }
                              >
                                <ChevronDown
                                  className={cn(
                                    'h-4 w-4 transition-transform',
                                    isSectionCollapsed(descriptor.id)
                                      ? 'rotate-0'
                                      : 'rotate-180'
                                  )}
                                />
                              </Button>
                            }
                          />
                        ) : null}
                        {!descriptor.HeaderControls &&
                          (hasToggle ? toggleEnabled : true) && (
                          <Button
                            variant="ghost"
                            size="icon"
                            type="button"
                            aria-expanded={!isSectionCollapsed(descriptor.id)}
                            aria-controls={`section-${descriptor.id}`}
                            onClick={() =>
                              toggleSectionCollapsed(descriptor.id)
                            }
                            disabled={isContentReadOnly}
                            className={cn(
                              'p-0',
                              isContentReadOnly ? 'opacity-50' : 'opacity-100'
                            )}
                            title={
                              isSectionCollapsed(descriptor.id)
                                ? 'Expand section'
                                : 'Collapse section'
                            }
                          >
                            <ChevronDown
                              className={cn(
                                'h-4 w-4 transition-transform',
                                isSectionCollapsed(descriptor.id)
                                  ? 'rotate-0'
                                  : 'rotate-180'
                              )}
                            />
                          </Button>
                        )}
                        {hasToggle && (
                          <div className="flex items-center gap-xs">
                            <BotFieldExtensionControl path={toggleField}>
                              <Switch
                                checked={toggleEnabled}
                                onCheckedChange={(checked: boolean) =>
                                  updateFormData(toggleField, checked)
                                }
                                disabled={isContentReadOnly}
                                id={`toggle-${descriptor.id}`}
                              />
                            </BotFieldExtensionControl>
                          </div>
                        )}
                      </div>
                    </div>
                  </BotFormSectionHeaderFrame>
                  {!isSectionCollapsed(descriptor.id) && (
                    <>
                      <BotFormSectionPanels
                        sectionId={descriptor.id}
                        toggleField={hasToggle ? toggleField : undefined}
                        className="mb-md"
                      />
                      <SectionComponent {...componentProps} />
                    </>
                  )}
                </div>
              );
            })}
          </fieldset>
        </div>
      </div>

      {/* Sticky footer */}
      {!hideFooter && (
        <motion.div
          className="sticky bottom-0 z-10 bg-background border-t border-border px-2 pb-2 safe-area-inset-bottom"
          initial={footerOverride ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.2 }}
        >
          {shouldWarnRestart && (
            <SettingsAlert
              className="mb-2 mx-1"
              variant="warning"
              title="Bot restart required"
              description={
                requiresActiveRestartConfirmation
                  ? 'You will be asked to confirm the restart before saving.'
                  : 'Save the changes, then restart the bot when ready.'
              }
            />
          )}
          <BotFormFooter
            currentExchange={currentExchange}
            botType={
              isGridBot
                ? BotTypesEnum.grid
                : isComboBot
                  ? BotTypesEnum.combo
                  : BotTypesEnum.dca
            }
            mode={mode}
            submitLabel={footerOverride?.submitLabel ?? submitLabel}
            submitDisabled={footerOverride?.submitDisabled ?? submitDisabled}
            submitIsPending={footerOverride?.submitIsPending ?? submitIsPending}
            onSubmit={footerOverride?.onSubmit ?? handleSubmit}
            backtestPending={footerOverride?.backtestPending ?? backtestPending}
            onBacktest={footerOverride?.onBacktest ?? onBacktestClick}
            onRunBacktestDirect={
              footerOverride?.onRunBacktestDirect ?? onRunBacktest
            }
            extraBacktestActions={
              footerOverride ? undefined : extraBacktestActions
            }
            getBacktestSnapshot={getBacktestSnapshot}
            backtestPeriodStart={
              footerOverride?.backtestPeriodStart ?? botBacktestStart
            }
            backtestProgress={
              footerOverride?.backtestProgress ?? backtestProgress
            }
            onCancelBacktest={
              footerOverride?.onCancelBacktest ?? cancelLocalBacktest
            }
            backtestSummary={
              footerOverride?.backtestSummary ?? backtestSummary
            }
            onViewResults={
              footerOverride?.onViewResults ?? (() => setResultsModalOpen(true))
            }
            onDismissResults={
              footerOverride?.onDismissResults ??
              (() => {
                setBacktestResult(null);
                setResultsModalOpen(false);
              })
            }
            onLoadTemplate={handleLoadTemplate}
            onToggleStatus={
              footerOverride?.onToggleStatus ??
              (mode === 'edit' ? handleStatusToggle : undefined)
            }
            toggleDisabled={
              footerOverride?.toggleDisabled ??
              (formActions.statusPending || !formBotSaved)
            }
            togglePending={
              footerOverride?.togglePending ?? formActions.statusPending
            }
            {...(footerOverride?.togglePending === undefined &&
            formActions.statusPendingLabel
              ? { togglePendingLabel: formActions.statusPendingLabel }
              : {})}
            botStatus={footerOverride?.botStatus ?? bot?.status ?? null}
            bot={botForOperations}
            menuConfig={
              footerOverride?.menuConfig !== undefined
                ? footerOverride.menuConfig
                : panelMenuConfig
            }
            showCredits={
              footerOverride?.showCredits ??
              (mode === 'create' && !(isTerminal && isTerminalSimpleSelected))
            }
            hideTemplates={footerOverride?.hideTemplates ?? false}
            creditsMultiplier={footerOverride?.creditsMultiplier ?? 1}
            {...(footerOverride?.activeDeals !== undefined
              ? { activeDealsOverride: footerOverride.activeDeals }
              : {})}
            compactThreshold={280}
          />
        </motion.div>
      )}

      {/* Dialogs - same as shellContent */}
      {singlePosition.dialog}
      <ConfirmationDialog
        open={showRestartDialog}
        onOpenChange={setShowRestartDialog}
        title="Confirm restart"
        description="These updates require restarting the bot. Do you want to proceed?"
        confirmText="Continue"
        cancelText="Cancel"
        onConfirm={resumeSaveAfterConfirmation}
      />
      {isGridBot && mode === 'edit' && (
        <GridStartBotDialog
          update
          open={showGridRebalanceDialog}
          onOpenChange={setShowGridRebalanceDialog}
          onConfirm={handleGridRebalanceConfirm}
          isProcessing={submitIsPending}
        />
      )}
      <ConfirmationDialog
        open={showResetConfirm}
        onOpenChange={setShowResetConfirm}
        title="Reset to defaults?"
        description="This resets all settings to their defaults and cannot be undone."
        confirmText="Reset"
        variant="destructive"
        onConfirm={() => {
          resetFormData();
          toast.success('Settings reset to defaults');
        }}
      />
      <ImportExportDialogHost
        open={showImportExportDialog}
        onOpenChange={setShowImportExportDialog}
        botTypeLabel={botExperience.label ?? 'Bot'}
        mode={mode}
        exportSettings={handleExportToDialog}
        onImport={handleImportFromDialog}
      />
      <ShareBotDialog
        open={showShareDialog}
        onOpenChange={setShowShareDialog}
        botId={botId}
        botName={botShareName ?? widgetValue.primary?.toString()}
        botType={botTypeEnum}
        initialShareEnabled={botShareEnabled}
        initialShareId={botShareId}
      />
      <BacktestSettingsDialog
        open={showBacktestDialog}
        initialData={backtestDialogInitial}
        onClose={() => setShowBacktestDialog(false)}
        formData={backtestDialogFormData}
        budgetTarget={backtestBudgetTarget}
        backtestProgress={backtestProgress}
        onCancelLocal={cancelLocalBacktest}
        onRun={onRunBacktest}
      />
      {backtestLimitations.dialog}
      {/* Host-provided backtest actions' own UI (e.g. their dialog). */}
      {extraBacktestActions.map((a) =>
        a.element ? <Fragment key={a.key}>{a.element}</Fragment> : null
      )}
      {backtestResult && (
        <BacktestResultsFullModal
          open={resultsModalOpen}
          onOpenChange={setResultsModalOpen}
          result={backtestResult.result}
          strategy={backtestResult.strategy}
          settings={backtestResult.settings}
          meta={backtestResult.meta}
          randomTest={backtestResult.randomTest}
        />
      )}
      {/* <SmartOrderMergeDialog
        open={showSmartOrderMergeDialog}
        onOpenChange={handleSmartOrderMergeDialogChange}
        onConfirm={handleSmartOrderMergeConfirm}
        deals={mergeEligibleDeals}
        isProcessing={smartOrderMergePending}
        {...(smartOrderMergeDefaults
          ? { defaultSelectedIds: smartOrderMergeDefaults }
          : {})}
        {...(mergeBotName ? { botName: mergeBotName } : {})}
        {...(mergeDialogMessage ? { extraMessage: mergeDialogMessage } : {})}
      /> */}
      <AddFundsDialog
        open={fundsDialogMode === 'add'}
        onOpenChange={handleAddFundsDialogChange}
        onConfirm={handleFundsDialogConfirm}
        isProcessing={false}
        {...(fundsTargetName ? { targetName: fundsTargetName } : {})}
        {...(baseAsset ? { baseAsset } : {})}
        {...(quoteAsset ? { quoteAsset } : {})}
      />
      <ReduceFundsDialog
        open={fundsDialogMode === 'reduce'}
        onOpenChange={handleReduceFundsDialogChange}
        onConfirm={handleFundsDialogConfirm}
        isProcessing={false}
        {...(fundsTargetName ? { targetName: fundsTargetName } : {})}
        {...(baseAsset ? { baseAsset } : {})}
        {...(quoteAsset ? { quoteAsset } : {})}
      />
      <Celebration
        open={showCelebration}
        onClose={handleCelebrationClose}
        title="🎉 Bot Created Successfully!"
        description="Your new bot is ready to go."
        actions={[
          { label: 'To all bots', onClick: handleCelebrationAllBots },
          { label: 'New bot', onClick: handleCelebrationNewBot },
          {
            label: 'Start',
            onClick: handleCelebrationStartBot,
            variant: 'default',
          },
        ]}
      />
      {celebrationGridStartDialog}
    </div>
  );

  if (isLoading) {
    if (variant === 'panel') {
      return <div className="flex h-full flex-col">{loadingContent}</div>;
    }

    if (variant === 'mobile') {
      return (
        <div className="fixed inset-0 z-50 flex flex-col bg-background">
          {loadingContent}
        </div>
      );
    }

    return (
      <WidgetWrapper
        metadata={{
          ...widgetMetadata,
          title: widgetTitle,
          value: widgetValue,
        }}
        isEditable={isEditable}
        onCollapse={onCollapse || (() => {})}
        onTabMove={onTabMove || (() => {})}
        menuActions={resolvedMenuActions}
        className="h-full"
      >
        {loadingContent}
      </WidgetWrapper>
    );
  }

  let rendered: React.ReactNode;
  if (variant === 'mobile') {
    rendered = mobileContent;
  } else if (variant === 'panel') {
    rendered = shellContent;
  } else {
    rendered = (
      <WidgetWrapper
        metadata={{
          ...widgetMetadata,
          title: widgetTitle,
          value: widgetValue,
        }}
        isEditable={isEditable}
        onCollapse={onCollapse || (() => {})}
        onTabMove={onTabMove || (() => {})}
        menuActions={resolvedMenuActions}
        className="h-full"
      >
        {shellContent}
      </WidgetWrapper>
    );
  }

  return (
    <AllStrategiesPanelContext.Provider value={allStrategiesCtxValue}>
      {rendered}
    </AllStrategiesPanelContext.Provider>
  );
};

BotForm.displayName = 'BotFormShell';

export default BotForm;
export { BotForm as BotFormShell };
export type { BotFormProps };
