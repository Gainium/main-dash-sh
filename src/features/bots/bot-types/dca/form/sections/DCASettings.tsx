import { ExitExecutionRow } from '@/features/bots/shared/components/OrderExecutionSettings';
import { QuickValueButtons } from '@/components/ui/quick-value-buttons';
import { DynamicArIndicatorConfig } from '@/components/indicators/DynamicArIndicatorConfig';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { IndicatorGroupsManager } from '@/features/bots/shared/components/IndicatorGroupsManager';
import { FieldVariableBinding } from '@/components/ui/field-variable-binding';
import { Label } from '@/components/ui/label';
import { MasonryLayout } from '@/components/ui/MasonryLayout';
import { NumberInput } from '@/components/ui/number-input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { StatsBoxes } from '@/components/ui/StatsBoxes';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TerminalButtonStack } from '@/components/ui/terminal-button-stack';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import SettingsRow, {
    SettingsRowSurface,
} from '@/components/widgets/shared/SettingsRow';
import {
    DealOverviewGraphTab,
    DealOverviewTableTab,
    useDealOverviewData,
} from '@/components/widgets/trading/DealOverview';
import { fundsTiles } from '@/utils/bots/dca/deal-summary';
import useLadderLiquidation from '@/hooks/bots/dca/useLadderLiquidation';
import {
  useBotFormSelector,
  useBotFormTopLevelSelector,
  useOptionalBotFormState,
  useTrackedBotFormState,
  type BotFormMode,
  type BotFormUpdateValue,
  type Fields,
} from '@/contexts/bots/form/BotFormProvider';
import { InputButtonsSlider } from '@/features/bots/shared/components/InputButtonsSlider';
import { unitAdornment } from '@/features/bots/shared/utils/unit-adornment';
import { useBotFormQuery } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import {
    useBotDcaProjection,
    type BotDcaProjection,
} from '@/hooks/bots/dca/useBotDcaProjection';
import {
    resolveBaseOrderContext,
    useDcaTradingContext,
    type DcaTradingContext,
} from '@/hooks/bots/dca/useDcaTradingContext';
import {
    useBotVarBinding,
    type DCACustomVarBindingPath,
    type IndicatorsVarBindingPath,
} from '@/hooks/bots/global-variables/useBotVarBinding';
import { useFavoriteIndicators } from '@/hooks/useFavoriteIndicators';
import {
    useIndicatorSelector,
    type OpenIndicatorSelectorOptions,
} from '@/hooks/useIndicatorSelector';
import type { DcaBot } from '@/types/dcaBot';
/* import { indicatorStore } from '@/stores/indicatorStore'; */
import { SettingsLoadMore } from '@/components/ui/SettingsLoadMore';
import { useTradingTerminalUtils } from '@/context/TradingTerminalUtilsContext';
import { logger } from '@/lib/loggerInstance';
import {
    BotTypesEnum,
    DCAConditionEnum,
    DCAVolumeType,
    DcaVolumeRequiredChangeRef,
    ExchangeIntervals,
    IndicatorAction,
    IndicatorEnum,
    IndicatorSection,
    indicatorsLimit,
    IndicatorsLogicEnum,
    OrderSizeTypeEnum,
    ScaleDcaTypeEnum,
    StrategyEnum,
    timeIntervalMap,
    type DCACustom,
    type ExchangeInUser,
    type SettingsIndicators,
} from '@/types';
import { CloseConditionEnum } from '@/types/bots/dealConditions';
import { resolveOrderSizeIconSymbol } from '@/utils/bots/dca/order-size-icon';
import type { BotFormData, BotFormErrors } from '@/types/bots/form';
import type { GlobalVariable } from '@/types/globalVariables';
import type { IndicatorConfig, IndicatorGroup } from '@/types/indicators';
import {
    getIndicatorDefaultParams,
    getIndicatorDefinition,
} from '@/types/indicators/indicatorLogic';
import type { IndicatorParamsState } from '@/types/indicators/indicatorParams';
import {
    describeStepCeiling,
    MAX_DCA_ORDER_STEP_PERCENT,
    resolveStepSliderMax,
} from '@/utils/bots/dca/ranges';
import {
    buildSmartOrdersHelperMessage,
    deriveSmartOrdersRange,
} from '@/utils/bots/dca/smart-orders';
import { mergeIndicatorParams } from '@/utils/indicators/indicatorConfigUtils';
import { withFieldDefaults } from '@/utils/indicators/indicatorFieldGating';
import {
    ChevronDown,
    Crosshair,
    DollarSign,
    Trash2,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import SettingsAlert from '../../../../../../components/ui/SettingsAlert';
import {
    formatNumericInput,
    formatRange,
    useTerminalControls,
} from '../hooks/useTerminalControls';
import type { TerminalControlsToolkit } from '../hooks/useTerminalControls.types';
import { DcaOrderSizingControl } from './DcaOrderSizingControl';
import { useBillableIndicatorCount } from '@/hooks/bots/useBillableIndicatorCount';
import {
  dcaLevelKey,
  startDcaLevels,
} from '@/utils/bots/dca/indicatorLevels';

const MINIMUM_DEVIATION_MIN = 0;

// Cloning a start-DCA indicator needs several distinct ids in one call, so the
// `dca-indicator-${Date.now()}` scheme would collide. Same shape as the helper
// in BotControllerSettings.tsx / DynamicArIndicatorPanel.tsx.
const createDcaIndicatorId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `dca-indicator-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// The guard is a FLOOR on ATR/ADR spacing, so it can never sensibly exceed the
// widest step the ladder itself allows — it rides the same dynamic ceiling
// rather than the flat 10% it used to carry.
const clampMinimumDeviation = (value: number, max: number) =>
  Math.min(max, Math.max(MINIMUM_DEVIATION_MIN, value));

const formatMinimumDeviation = (value: number, max: number) =>
  formatNumericInput(clampMinimumDeviation(value, max), 2);

/**
 * Custom DCA rows that place the same levels as a Scaled (percentage) ladder.
 *
 * Seeds the custom editor when a live deal switches from Scaled to Custom with
 * no rows of its own. The engine (main-app `dcaHelper`) prices custom level i
 * as `step_i` % beyond level i-1 and scaled level i as
 * `step × stepScale^(i-1)` % of the start price beyond level i-1, both counted
 * from the deal's start, so converting the deal's own ladder keeps every level
 * (the filled ones included) where it already is.
 */
// Exported for tests/dealEditDcaType.vitest.test.ts.
// eslint-disable-next-line react-refresh/only-export-components
export const buildCustomRowsFromScaledLadder = ({
  ordersCount,
  step,
  stepScale,
  volumeScale,
  orderSize,
  strategy,
}: {
  ordersCount: string | number | undefined;
  step: string | undefined;
  stepScale: string | undefined;
  volumeScale: string | undefined;
  orderSize: string | undefined;
  strategy: StrategyEnum | undefined;
}): DCACustom[] => {
  const count = Math.floor(Number(ordersCount));
  const stepFraction = Number(step) / 100;
  const scale = Number(stepScale) || 1;
  const volume = Number(volumeScale) || 1;
  const size = Number(orderSize);
  if (!(count > 0) || !(stepFraction > 0)) {
    return [];
  }
  const sign = strategy === StrategyEnum.short ? 1 : -1;
  const seed = Date.now();
  const rows: DCACustom[] = [];
  // Distance of the previous level from the start price, as a fraction of it.
  let offset = 0;
  for (let i = 1; i <= count; i++) {
    const delta = stepFraction * scale ** (i - 1);
    const previous = 1 + sign * offset;
    if (1 + sign * (offset + delta) <= 0) {
      break;
    }
    rows.push({
      uuid: `dca-custom-${seed}-${i}`,
      step: formatNumericInput((delta / previous) * 100, 2),
      size: Number.isFinite(size)
        ? formatNumericInput(size * volume ** (i - 1), 8)
        : '',
    });
    offset += delta;
  }
  return rows;
};

const normalizeCloseCondition = (
  value?: BotFormData['dca']['dealCloseCondition'] | string | null
): CloseConditionEnum => {
  if (!value) {
    return CloseConditionEnum.tp;
  }

  if (typeof value === 'string' && value === 'percentage') {
    return CloseConditionEnum.tp;
  }

  if (Object.values(CloseConditionEnum).includes(value as CloseConditionEnum)) {
    return value as CloseConditionEnum;
  }

  return CloseConditionEnum.tp;
};

const canDisplayRequiredChange = ({
  dealCloseCondition,
  useTp,
  useMultiTp,
  orderSizeType,
}: {
  dealCloseCondition: CloseConditionEnum | undefined;
  useTp: boolean;
  useMultiTp: boolean | undefined;
  orderSizeType: OrderSizeTypeEnum;
}) => {
  const closeCondition = normalizeCloseCondition(dealCloseCondition);
  return Boolean(
    useTp &&
    closeCondition === CloseConditionEnum.tp &&
    !useMultiTp &&
    !['percFree', 'percTotal'].includes(orderSizeType)
  );
};

/**
 * "Volume based on" (legacy DcaModeSettings `DCAVolumeBasedOn`): size each DCA
 * order either from the scale settings, or so that after it fills the deal
 * needs only a set price change to reach its target. DCA bots only, and only
 * with a single fixed-size take profit — the engine ignores it otherwise.
 * Switching to "Required change" seeds TP, the required change and the cap
 * (handle-settings), as legacy did.
 */
const DcaVolumeBasedOnSettings: React.FC<{
  updateFormData: DCASettingsProps['updateFormData'];
  tradingContext: DcaTradingContext;
  isDealEdit: boolean;
}> = ({ updateFormData, tradingContext, isDealEdit }) => {
  const dealCloseCondition = useBotFormSelector('dealCloseCondition');
  const useTp = useBotFormSelector('useTp');
  const useMultiTp = useBotFormSelector('useMultiTp');
  const orderSizeType = useBotFormSelector('orderSizeType');
  const tpPerc = useBotFormSelector('tpPerc');
  const dcaVolumeBaseOn = useBotFormSelector('dcaVolumeBaseOn');
  const dcaVolumeRequiredChangeRef = useBotFormSelector(
    'dcaVolumeRequiredChangeRef'
  );
  const dcaVolumeRequiredChange = useBotFormSelector('dcaVolumeRequiredChange');
  const dcaVolumeMaxValue = useBotFormSelector('dcaVolumeMaxValue');
  const { isBound: isRequiredChangeBound } = useBotVarBinding(
    'dcaVolumeRequiredChange'
  );
  const { isBound: isMaxValueBound } = useBotVarBinding('dcaVolumeMaxValue');

  if (
    !canDisplayRequiredChange({
      dealCloseCondition,
      useTp,
      useMultiTp,
      orderSizeType,
    })
  ) {
    return null;
  }

  const byChange = dcaVolumeBaseOn === DCAVolumeType.change;
  const sizeUnit = resolveOrderSizeIconSymbol(
    orderSizeType,
    tradingContext.baseAsset,
    tradingContext.quoteAsset
  );
  const applyVariable =
    (field: 'dcaVolumeRequiredChange' | 'dcaVolumeMaxValue') =>
    (variable: GlobalVariable | null) => {
      const next = `${variable?.value ?? ''}`.trim();
      if (next) {
        updateFormData(field, next);
      }
    };
  const requiredChangeInput = (
    <NumberInput
      id="dca-volume-required-change"
      value={dcaVolumeRequiredChange ?? tpPerc ?? ''}
      onChange={(value) =>
        updateFormData('dcaVolumeRequiredChange', String(value ?? ''))
      }
      step={0.1}
      showControls={false}
      endAdornment={unitAdornment('%', { size: 'sm' })}
      className="w-full"
      disabled={isRequiredChangeBound}
    />
  );
  const maxValueInput = (
    <NumberInput
      id="dca-volume-max-value"
      value={dcaVolumeMaxValue ?? '-1'}
      onChange={(value) =>
        updateFormData('dcaVolumeMaxValue', String(value ?? ''))
      }
      min={-1}
      showControls={false}
      endAdornment={unitAdornment(sizeUnit, { size: 'sm' })}
      className="w-full"
      disabled={isMaxValueBound}
    />
  );

  return (
    <>
      <SettingsRow
        name="Volume based on (beta)"
        tooltip="Scaled sizes each DCA order from the order size and volume scale. Required change sizes each DCA order so that, once it fills, the deal needs only the set price change to reach its target."
        tooltipURL={
          byChange ? '/help/dynamic-dca-volume-required-change' : undefined
        }
      >
        <TerminalButtonStack
          value={byChange ? DCAVolumeType.change : DCAVolumeType.scale}
          onValueChange={(value) => updateFormData('dcaVolumeBaseOn', value)}
          options={[
            { value: DCAVolumeType.scale, label: 'Scaled' },
            { value: DCAVolumeType.change, label: 'Required change' },
          ]}
        />
      </SettingsRow>
      {byChange && (
        <>
          <SettingsRow
            name="Required change based on (beta)"
            tooltip="Measure the required change from the take profit price, or from the deal's breakeven price."
          >
            <TerminalButtonStack
              value={
                dcaVolumeRequiredChangeRef === DcaVolumeRequiredChangeRef.avg
                  ? DcaVolumeRequiredChangeRef.avg
                  : DcaVolumeRequiredChangeRef.tp
              }
              onValueChange={(value) =>
                updateFormData('dcaVolumeRequiredChangeRef', value)
              }
              options={[
                { value: DcaVolumeRequiredChangeRef.tp, label: 'Take Profit' },
                { value: DcaVolumeRequiredChangeRef.avg, label: 'Breakeven' },
              ]}
            />
          </SettingsRow>
          <SettingsRow
            name="Required change"
            tooltip="Specifies the percentage profit target after a DCA order is executed. The bot adjusts the volume to achieve this profit level. Set carefully, as a higher value may reduce the likelihood of quick exits, while a lower value may require more capital for frequent adjustments."
          >
            {isDealEdit ? (
              requiredChangeInput
            ) : (
              <FieldVariableBinding
                path="dcaVolumeRequiredChange"
                varType="number"
                tooltip="Bind required change"
                variant="inline"
                onVariableResolved={applyVariable('dcaVolumeRequiredChange')}
                onVariableSelected={applyVariable('dcaVolumeRequiredChange')}
              >
                {requiredChangeInput}
              </FieldVariableBinding>
            )}
          </SettingsRow>
          <SettingsRow
            name="Max volume per DCA"
            tooltip="The largest size a single DCA order may reach while sizing for the required change, in the order size currency. Use -1 for no limit."
          >
            {isDealEdit ? (
              maxValueInput
            ) : (
              <FieldVariableBinding
                path="dcaVolumeMaxValue"
                varType="number"
                tooltip="Bind max volume per DCA"
                variant="inline"
                onVariableResolved={applyVariable('dcaVolumeMaxValue')}
                onVariableSelected={applyVariable('dcaVolumeMaxValue')}
              >
                {maxValueInput}
              </FieldVariableBinding>
            )}
          </SettingsRow>
        </>
      )}
    </>
  );
};

interface SmartOrdersControlProps {
  idPrefix: string;
  //formData: BotFormData;
  updateFormData: DCASettingsProps['updateFormData'];
  errors: Record<string, string>;
  tradingContext?: DcaTradingContext;
}

export const SmartOrdersControl: React.FC<SmartOrdersControlProps> = ({
  idPrefix,
  //formData,
  updateFormData,
  errors,
  tradingContext,
}) => {
  const useSmartOrders = useBotFormSelector('useSmartOrders');
  const useMulti = useBotFormSelector('useMulti');
  const ordersCount = useBotFormSelector('ordersCount');
  const dcaCondition = useBotFormSelector('dcaCondition');
  const dcaCustom = useBotFormSelector('dcaCustom');
  const maxDealsPerPair = useBotFormSelector('maxDealsPerPair');
  const maxNumberOfOpenDeals = useBotFormSelector('maxNumberOfOpenDeals');
  const activeOrdersCount = useBotFormSelector('activeOrdersCount');
  const smartOrdersEnabled = Boolean(useSmartOrders);

  const toggleId = `${idPrefix}-smart-orders-toggle`;
  const countId = `${idPrefix}-smart-orders-count`;

  const { isBound: isSmartOrdersVarBound } =
    useBotVarBinding('activeOrdersCount');

  const derivedSmartOrdersRange = useMemo(
    () =>
      deriveSmartOrdersRange({
        ordersCount: ordersCount,
        dcaCondition: dcaCondition || DCAConditionEnum.percentage,
        dcaCustom: dcaCustom || [],
        useMulti: !!useMulti,
        maxDealsPerPair: maxDealsPerPair || '1',
        maxNumberOfOpenDeals: maxNumberOfOpenDeals || '1',
      }),
    [
      dcaCustom,
      dcaCondition,
      maxDealsPerPair,
      maxNumberOfOpenDeals,
      ordersCount,
      useMulti,
    ]
  );

  const backendSmartOrdersRange = useMemo(
    () => tradingContext?.ranges.smartOrders ?? null,
    [tradingContext]
  );

  const combinedSmartOrdersRange = useMemo(() => {
    const backendMin = backendSmartOrdersRange?.min;
    const backendMax = backendSmartOrdersRange?.max;

    let min = derivedSmartOrdersRange.min;
    if (typeof backendMin === 'number' && Number.isFinite(backendMin)) {
      min = Math.max(min, backendMin);
    }

    let max = derivedSmartOrdersRange.max;
    if (typeof backendMax === 'number' && Number.isFinite(backendMax)) {
      max = Math.min(max, backendMax);
    }

    if (!Number.isFinite(max)) {
      max = derivedSmartOrdersRange.max;
    }

    if (max < min) {
      max = min;
    }

    return {
      ...derivedSmartOrdersRange,
      min,
      max,
    };
  }, [backendSmartOrdersRange, derivedSmartOrdersRange]);

  const clampSmartOrders = useCallback(
    (value: number) => {
      if (!Number.isFinite(value)) {
        return combinedSmartOrdersRange.min;
      }
      return Math.min(
        combinedSmartOrdersRange.max,
        Math.max(combinedSmartOrdersRange.min, value)
      );
    },
    [combinedSmartOrdersRange.max, combinedSmartOrdersRange.min]
  );

  // Show the stored value as-is: it is what gets saved. An out-of-range count
  // is reported by the form validator (`activeOrdersCount` error), never hidden
  // behind a clamped stand-in.
  const smartOrdersCount = useMemo(() => {
    const numeric = Number(activeOrdersCount);
    if (activeOrdersCount === '' || !Number.isFinite(numeric)) {
      return combinedSmartOrdersRange.min;
    }
    return numeric;
  }, [combinedSmartOrdersRange.min, activeOrdersCount]);
  const smartOrdersCountError = errors['activeOrdersCount'] ?? null;

  const helperMessage = useMemo(() => {
    const segments: string[] = [];

    if (backendSmartOrdersRange) {
      segments.push(formatRange(backendSmartOrdersRange));
    }

    const derivedMessage = buildSmartOrdersHelperMessage(
      combinedSmartOrdersRange
    );

    // The derived message opens with its own "From x to y", so an identical
    // backend segment would render the range twice ("From 1 to 40 • From 1 to
    // 40 (…)"). Compare on the prefix, not the whole string — the explanatory
    // tail makes an exact-equality check never match.
    if (!segments.some((segment) => derivedMessage.startsWith(segment))) {
      segments.push(derivedMessage);
    } else {
      segments.length = 0;
      segments.push(derivedMessage);
    }

    return segments.join(' • ');
  }, [backendSmartOrdersRange, combinedSmartOrdersRange]);

  const handleToggle = useCallback(
    (checked: boolean) => {
      updateFormData('useSmartOrders', checked);
      if (checked && !activeOrdersCount) {
        updateFormData('activeOrdersCount', combinedSmartOrdersRange.min);
      }
    },
    [combinedSmartOrdersRange.min, activeOrdersCount, updateFormData]
  );

  const handleCountChange = useCallback(
    (value: string | number) => {
      if (isSmartOrdersVarBound) {
        return;
      }
      const parsedValue =
        typeof value === 'string' ? Number.parseInt(value, 10) : value;
      const sanitized = clampSmartOrders(Number(parsedValue));
      updateFormData('activeOrdersCount', sanitized);
    },
    [clampSmartOrders, isSmartOrdersVarBound, updateFormData]
  );

  const applySmartOrdersVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = clampSmartOrders(
        parseInt(String(variable.value ?? ''), 10)
      );
      updateFormData('activeOrdersCount', numericValue);
    },
    [clampSmartOrders, updateFormData]
  );

  return (
    <div className="space-y-sm">
      <div className="flex items-center justify-between gap-md">
        <div className="flex-1">
          <div className="flex items-center gap-xs">
            <p className="text-sm font-medium">Smart orders</p>
            <Tooltip
              tooltip="This is the number of orders that will be sent to the exchange as active limit orders. The bot locks funds only for active orders; ensure you have enough balance for all planned orders."
              tooltipURL="/help/smart-orders"
            >
              <InfoIcon />
            </Tooltip>
          </div>
        </div>
        <Switch
          id={toggleId}
          checked={smartOrdersEnabled}
          onCheckedChange={handleToggle}
          aria-label="Toggle smart orders"
        />
      </div>
      {smartOrdersEnabled && (
        <SettingsRowSurface tone="faint" spacing="sm" className="space-y-xs">
          <Label htmlFor={countId}>Smart orders count</Label>
          <div className="max-w-xs">
            <FieldVariableBinding
              path="activeOrdersCount"
              varType="int"
              tooltip="Bind smart orders count"
              variant="inline"
              onVariableSelected={applySmartOrdersVariable}
              onVariableResolved={applySmartOrdersVariable}
            >
              <NumberInput
                id={countId}
                value={smartOrdersCount}
                onChange={handleCountChange}
                min={combinedSmartOrdersRange.min}
                max={combinedSmartOrdersRange.max}
                step={1}
                showControls={false}
                className={`w-full${smartOrdersCountError ? ' border-destructive' : ''}`}
                disabled={isSmartOrdersVarBound}
              />
            </FieldVariableBinding>
          </div>
          {smartOrdersCountError && (
            <p className="text-xs text-destructive">{smartOrdersCountError}</p>
          )}
          <p className="text-xs text-muted-foreground">{helperMessage}</p>
        </SettingsRowSurface>
      )}
    </div>
  );
};

interface DCASettingsProps {
  currentExchange: ExchangeInUser | null;
  formData: BotFormData;
  updateFormData: (field: Fields, value: BotFormUpdateValue) => void;
  errors: Partial<Record<Fields, string>>;
  onUpdateBalances?: () => unknown;
}

interface DCASectionProps {
  formData: BotFormData;
  updateFormData: (field: Fields, value: BotFormUpdateValue) => void;
  errors: Partial<Record<Fields, string>>;
  tradingContext: DcaTradingContext;
  terminalControls: TerminalControlsToolkit;
  updateFieldError: (field: keyof BotFormErrors, error?: string) => void;
  mode: BotFormMode;
  /** Read-only projection of the saved bot, used to render the DCA overview
   *  when there's no live form store to read (settings-readonly mode). */
  projection: BotDcaProjection;
}

// Picks the deal-overview source for the DCA overview stats / table / graph.
// In create/edit the live `exampleOrdersStore` (driven by the mounted form) is
// the source of truth. The read-only settings view has no form pipeline feeding
// that store, so it projects the saved bot directly (`projection`) and renders
// the stats / table / graph from those orders instead — matching the form's
// numbers without depending on the shared, form-owned store.
const useDcaOverviewSource = (
  mode: BotFormMode,
  projection: BotDcaProjection,
  tradingContext: Pick<DcaTradingContext, 'baseAsset' | 'quoteAsset'>
) => {
  const { summary: storeSummary } = useDealOverviewData();
  const isReadonly = mode === 'settings-readonly';
  const ordersOverride = isReadonly ? projection.orders : undefined;

  // Estimated liquidation projection across the ladder — drives the liq line on
  // the graph and the two liq columns on the table. Null (and therefore
  // invisible) for spot bots, leverage <= 1 and cross margin, where the free
  // wallet balance also backs the position and the figure is not the real one.
  const futures = useBotFormSelector('futures');
  const leverage = useBotFormSelector('leverage');
  const strategy = useBotFormSelector('strategy');
  const marginType = useBotFormSelector('marginType');
  const { liquidation, isCross } = useLadderLiquidation(
    {
      futures,
      leverage: Number(leverage) || 0,
      strategy: strategy as string | undefined,
      marginType: marginType as string | undefined,
    },
    ordersOverride
  );

  const coinm = useBotFormSelector('coinm');
  const summary = isReadonly ? projection.summary : storeSummary;
  const fundsBoxes = useMemo(
    () =>
      fundsTiles(summary, {
        strategy: strategy as string | undefined,
        futures,
        coinm,
        leverage: Number(leverage) || 0,
        marginType: marginType as string | undefined,
        baseAsset: tradingContext.baseAsset,
        quoteAsset: tradingContext.quoteAsset,
      }).map((tile) => ({
        ...tile,
        icon: <DollarSign className="w-4 h-4" />,
      })),
    [
      summary,
      strategy,
      futures,
      coinm,
      leverage,
      marginType,
      tradingContext.baseAsset,
      tradingContext.quoteAsset,
    ]
  );

  return {
    isReadonly,
    summary,
    fundsBoxes,
    // Passed to the table/graph as an override only in read-only mode; the live
    // form leaves it undefined so those components read the store.
    ordersOverride,
    liquidation: isCross ? null : liquidation,
  };
};

// Scaled DCA Component (percentage-based)
const ScaledDCA: React.FC<DCASectionProps> = ({
  formData,
  mode,
  updateFormData,
  errors,
  tradingContext,
  terminalControls,
  projection,
  //updateFieldError,
}) => {
  const isComboBot = useMemo(() => formData.type === 'combo', [formData.type]);
  const isDealEdit = useMemo(
    () => mode === 'deal-edit' || mode === 'deal-mass-edit',
    [mode]
  );
  const isDealMassEdit = useMemo(() => mode === 'deal-mass-edit', [mode]);
  const { alerts } = useTrackedBotFormState();
  const useTp = useBotFormSelector('useTp');
  const useMultiTp = useBotFormSelector('useMultiTp');
  const scaleDcaType = useBotFormSelector('scaleDcaType');
  const step = useBotFormSelector('step');
  const stepScale = useBotFormSelector('stepScale');
  const volumeScale = useBotFormSelector('volumeScale');
  const ordersCount = useBotFormSelector('ordersCount');
  const minimumDeviation = useBotFormSelector('minimumDeviation');
  const gridLevel = useBotFormSelector('gridLevel');
  const comboActiveMinigrids = useBotFormSelector('comboActiveMinigrids');
  const comboSmartGridsCount = useBotFormSelector('comboSmartGridsCount');
  const futures = useBotFormSelector('futures');
  const useActiveMinigrids = useBotFormSelector('useActiveMinigrids');
  const comboUseSmartGrids = useBotFormSelector('comboUseSmartGrids');
  const useDca = useBotFormSelector('useDca');
  const indicators = useBotFormSelector('indicators');
  const { currentExchange } = useBotFormQuery();
  const showMinimumDeviationGuard = useMemo(
    () => scaleDcaType === 'atr' || scaleDcaType === 'adr',
    [scaleDcaType]
  );
  // Dynamic ATR/ADR scaling: legacy renders ONE startDca indicator (the
  // `dynamicAr` mode in DcaModeSettings.tsx:940-970) when scaling on atr/adr
  // and DCA is enabled. The indicator is seeded by handleSettingsUpdate when
  // `scaleDcaType` switches to atr/adr.
  const isScalingOnAtrAdr = scaleDcaType === 'atr' || scaleDcaType === 'adr';
  const dynamicArIndicator = useMemo(
    () =>
      isScalingOnAtrAdr
        ? (indicators || []).find(
            (i) => i.indicatorAction === IndicatorAction.startDca
          )
        : undefined,
    [isScalingOnAtrAdr, indicators]
  );
  const updateDynamicArIndicator = useCallback(
    (field: keyof IndicatorConfig, value: string | number | boolean) => {
      if (!dynamicArIndicator) return;
      updateFormData(
        'indicators',
        (indicators || []).map((ind) =>
          ind.uuid === dynamicArIndicator.uuid
            ? { ...ind, [field]: value }
            : ind
        )
      );
    },
    [dynamicArIndicator, indicators, updateFormData]
  );
  const updateDynamicArIndicatorParams = useCallback(
    (newParams: IndicatorParamsState) => {
      if (!dynamicArIndicator) return;
      updateFormData(
        'indicators',
        (indicators || []).map((ind) =>
          ind.uuid === dynamicArIndicator.uuid
            ? mergeIndicatorParams(ind, newParams)
            : ind
        )
      );
    },
    [dynamicArIndicator, indicators, updateFormData]
  );
  const { isBound: isMinimumDeviationVarBound } =
    useBotVarBinding('minimumDeviation');
  const ordersRange = tradingContext.ranges.ordersCount;
  const ordersRangeMin = ordersRange.min;
  const ordersRangeMax = ordersRange.max;
  const stepRange = tradingContext.ranges.step;
  const stepRangeMin = stepRange.min;
  const stepRangeMax = stepRange.max;
  const stepSliderMax = useMemo(
    () => resolveStepSliderMax(stepRange, step),
    [stepRange, step]
  );
  const stepScaleRange = tradingContext.ranges.stepScale;
  const stepScaleRangeMin = stepScaleRange.min;
  const stepScaleRangeMax = stepScaleRange.max;
  const stepScaleSliderMax =
    typeof stepScaleRangeMax === 'number' && Number.isFinite(stepScaleRangeMax)
      ? stepScaleRangeMax
      : stepScaleRangeMin + 10;
  const volumeScaleRange = tradingContext.ranges.volumeScale;
  const volumeScaleRangeMin = volumeScaleRange.min;
  const volumeScaleRangeMax = volumeScaleRange.max;
  const volumeScaleSliderMax =
    typeof volumeScaleRangeMax === 'number' &&
    Number.isFinite(volumeScaleRangeMax)
      ? volumeScaleRangeMax
      : volumeScaleRangeMin + 10;

  const {
    summary: { refresh: balanceRefresh },
  } = terminalControls;

  const { canTriggerBalanceRefresh, handleRefreshBalances } = balanceRefresh;

  // Shared deal overview data and summary for the stats boxes
  const {
    summary: dealOverviewSummary,
    ordersOverride,
    liquidation: ladderLiquidation,
    fundsBoxes,
  } = useDcaOverviewSource(mode, projection, tradingContext);
  const showTpLines = useTp === true || useMultiTp === true;

  const clampOrdersCount = useCallback(
    (value: number | string): number => {
      // Coerce strings to numbers first — Number.isFinite is strict
      // and rejects string inputs, so the previous version silently
      // collapsed every preset-supplied string (e.g. '10') to
      // ordersRangeMin on first render.
      const numeric = typeof value === 'string' ? Number(value) : value;
      let normalized = Number.isFinite(numeric)
        ? Math.floor(numeric as number)
        : ordersRangeMin;
      if (normalized < ordersRangeMin) {
        normalized = ordersRangeMin;
      }
      if (
        typeof ordersRangeMax === 'number' &&
        Number.isFinite(ordersRangeMax)
      ) {
        normalized = Math.min(normalized, ordersRangeMax);
      }
      return normalized;
    },
    [ordersRangeMin, ordersRangeMax]
  );

  const clampStep = useCallback(
    (value: number): number => {
      const fallback = stepRangeMin;
      let normalized = Number.isFinite(value) ? value : fallback;
      if (normalized < stepRangeMin) {
        normalized = stepRangeMin;
      }
      if (typeof stepRangeMax === 'number' && Number.isFinite(stepRangeMax)) {
        normalized = Math.min(normalized, stepRangeMax);
      }
      return Math.round(normalized * 100) / 100;
    },
    [stepRangeMax, stepRangeMin]
  );

  const clampStepScale = useCallback(
    (value: number): number => {
      const fallback = stepScaleRangeMin;
      let normalized = Number.isFinite(value) ? value : fallback;
      if (normalized < stepScaleRangeMin) {
        normalized = stepScaleRangeMin;
      }
      if (
        typeof stepScaleRangeMax === 'number' &&
        Number.isFinite(stepScaleRangeMax)
      ) {
        normalized = Math.min(normalized, stepScaleRangeMax);
      }
      return Math.round(normalized * 100) / 100;
    },
    [stepScaleRangeMax, stepScaleRangeMin]
  );

  const clampVolumeScale = useCallback(
    (value: number): number => {
      const fallback = volumeScaleRangeMin;
      let normalized = Number.isFinite(value) ? value : fallback;
      if (normalized < volumeScaleRangeMin) {
        normalized = volumeScaleRangeMin;
      }
      if (
        typeof volumeScaleRangeMax === 'number' &&
        Number.isFinite(volumeScaleRangeMax)
      ) {
        normalized = Math.min(normalized, volumeScaleRangeMax);
      }
      return Math.round(normalized * 100) / 100;
    },
    [volumeScaleRangeMax, volumeScaleRangeMin]
  );

  const ordersHelperMessage = useMemo(
    () => formatRange(ordersRange),
    [ordersRange]
  );

  const stepHelperMessage = useMemo(() => {
    const base = formatRange(stepRange, { unit: '%', precision: 2 });
    const reason = describeStepCeiling(stepRange);
    return reason ? `${base}. ${reason}` : base;
  }, [stepRange]);

  const stepScaleHelperMessage = useMemo(
    () => formatRange(stepScaleRange),
    [stepScaleRange]
  );

  const volumeScaleHelperMessage = useMemo(
    () => formatRange(volumeScaleRange),
    [volumeScaleRange]
  );

  const stepError = errors['step'] ?? null;
  const stepScaleError = errors['stepScale'] ?? null;
  const volumeScaleError = errors['volumeScale'] ?? null;

  // Errors for `step` and `stepScale` are registered by the centralized
  // validator (`hotValidateDcaFormData`) and exposed through form state.
  // Avoid registering them here to keep a single source of truth.

  const stepSliderValue = useMemo(
    () => clampStep(Number.parseFloat(step)),
    [clampStep, step]
  );

  const stepScaleSliderValue = useMemo(
    () => clampStepScale(Number.parseFloat(stepScale)),
    [clampStepScale, stepScale]
  );

  const volumeScaleSliderValue = useMemo(
    () => clampVolumeScale(Number.parseFloat(volumeScale)),
    [clampVolumeScale, volumeScale]
  );

  useEffect(() => {
    const clamped = clampOrdersCount(ordersCount);
    if (clamped !== +ordersCount) {
      updateFormData('ordersCount', clamped);
    }
  }, [clampOrdersCount, ordersCount, updateFormData]);

  const { isBound: isOrdersCountVarBound } = useBotVarBinding('ordersCount');
  const applyOrdersCountVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseInt(String(variable.value ?? ''), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampOrdersCount(Number(numericValue));
      updateFormData('ordersCount', clamped);
    },
    [clampOrdersCount, updateFormData]
  );

  const handleOrdersCountChange = useCallback(
    (value: string | number) => {
      const parsedValue =
        typeof value === 'string'
          ? Number.parseInt(value, 10)
          : Number(value);
      const clamped = clampOrdersCount(parsedValue);
      updateFormData('ordersCount', clamped);
    },
    [clampOrdersCount, updateFormData]
  );

  const handleGridLevelChange = useCallback(
    (value: string | number) =>
      updateFormData(
        'gridLevel',
        typeof value === 'number' ? value.toString() : String(value ?? '1')
      ),
    [updateFormData]
  );

  const { isBound: isStepVarBound } = useBotVarBinding('step');
  const applyStepVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampStep(numericValue);
      updateFormData('step', formatNumericInput(clamped, 2));
    },
    [clampStep, updateFormData]
  );

  const { isBound: isStepScaleVarBound } = useBotVarBinding('stepScale');
  const applyStepScaleVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampStepScale(numericValue);
      updateFormData('stepScale', formatNumericInput(clamped, 2));
    },
    [clampStepScale, updateFormData]
  );

  const { isBound: isVolumeScaleVarBound } = useBotVarBinding('volumeScale');
  const applyVolumeScaleVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampVolumeScale(numericValue);
      updateFormData('volumeScale', formatNumericInput(clamped, 2));
    },
    [clampVolumeScale, updateFormData]
  );

  const { isBound: isGridLevelVarBound } = useBotVarBinding('gridLevel');
  const applyGridLevelVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseInt(String(variable.value ?? ''), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = Math.min(Math.max(numericValue, 1), 200);
      updateFormData('gridLevel', clamped.toString());
    },
    [updateFormData]
  );

  const { isBound: isComboActiveMinigridsVarBound } = useBotVarBinding(
    'comboActiveMinigrids'
  );
  const applyComboActiveMinigridsVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseInt(String(variable.value ?? ''), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const maxAllowed = Number.isFinite(Number(ordersCount))
        ? Number(ordersCount)
        : 1;
      const clamped = Math.min(Math.max(numericValue, 0), maxAllowed);
      updateFormData('comboActiveMinigrids', clamped.toString());
    },
    [ordersCount, updateFormData]
  );

  const { isBound: isComboSmartGridsVarBound } = useBotVarBinding(
    'comboSmartGridsCount'
  );
  const applyComboSmartGridsVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseInt(String(variable.value ?? ''), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = Math.min(Math.max(numericValue, 1), 200);
      updateFormData('comboSmartGridsCount', clamped.toString());
    },
    [updateFormData]
  );

  const minimumDeviationMax = useMemo(
    () =>
      typeof stepRangeMax === 'number' && Number.isFinite(stepRangeMax)
        ? stepRangeMax
        : MAX_DCA_ORDER_STEP_PERCENT,
    [stepRangeMax]
  );

  const minimumDeviationSliderMax = useMemo(
    () =>
      resolveStepSliderMax(
        { min: MINIMUM_DEVIATION_MIN, max: minimumDeviationMax },
        minimumDeviation
      ),
    [minimumDeviationMax, minimumDeviation]
  );

  const minimumDeviationNumeric = useMemo(() => {
    const parsed = Number.parseFloat(minimumDeviation ?? '');
    if (!Number.isFinite(parsed)) {
      return MINIMUM_DEVIATION_MIN;
    }
    return clampMinimumDeviation(parsed, minimumDeviationMax);
  }, [minimumDeviation, minimumDeviationMax]);

  const handleMinimumDeviationSliderChange = useCallback(
    (value: number) => {
      if (isMinimumDeviationVarBound) {
        return;
      }
      if (!Number.isFinite(value)) {
        return;
      }
      updateFormData(
        'minimumDeviation',
        formatMinimumDeviation(value, minimumDeviationMax)
      );
    },
    [isMinimumDeviationVarBound, minimumDeviationMax, updateFormData]
  );

  const handleMinimumDeviationInputChange = useCallback(
    (value: string | number) => {
      if (isMinimumDeviationVarBound) {
        return;
      }
      if (value === '' || value === null) {
        updateFormData('minimumDeviation', '');
        return;
      }
      const numericValue = Number.parseFloat(String(value));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      updateFormData(
        'minimumDeviation',
        formatMinimumDeviation(numericValue, minimumDeviationMax)
      );
    },
    [isMinimumDeviationVarBound, minimumDeviationMax, updateFormData]
  );

  const applyMinimumDeviationVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      updateFormData(
        'minimumDeviation',
        formatMinimumDeviation(numericValue, minimumDeviationMax)
      );
    },
    [minimumDeviationMax, updateFormData]
  );

  const comboSpacing = useMemo(() => {
    if (!isComboBot) {
      return { gridStep: null as number | null, display: '—', isLow: false };
    }

    const stepValue = Number.parseFloat(String(step ?? ''));
    const levelValue = Number.parseFloat(String(gridLevel ?? ''));

    if (
      !Number.isFinite(stepValue) ||
      !Number.isFinite(levelValue) ||
      levelValue <= 0
    ) {
      return { gridStep: null as number | null, display: '—', isLow: false };
    }

    const computed = Math.round((stepValue / levelValue) * 100) / 100;

    if (!Number.isFinite(computed)) {
      return { gridStep: null as number | null, display: '—', isLow: false };
    }

    return {
      gridStep: computed,
      display: computed.toFixed(2),
      isLow: computed < 1,
    };
  }, [gridLevel, step, isComboBot]);

  const totalOrdersCount = useMemo(() => {
    const parsed = Number.parseInt(String(ordersCount ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }
    return parsed;
  }, [ordersCount]);

  const comboActiveMinigridsNumeric = useMemo(() => {
    const parsed = Number.parseInt(String(comboActiveMinigrids ?? '0'), 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return 0;
    }
    return parsed;
  }, [comboActiveMinigrids]);

  const comboSmartGridsCountNumeric = useMemo(() => {
    const parsed = Number.parseInt(String(comboSmartGridsCount ?? '1'), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return 1;
    }
    return parsed;
  }, [comboSmartGridsCount]);

  const isActiveMinigridsOverLimit = useMemo(() => {
    if (totalOrdersCount === null) {
      return false;
    }
    return comboActiveMinigridsNumeric > totalOrdersCount;
  }, [comboActiveMinigridsNumeric, totalOrdersCount]);

  const isSmartGridsOverLimit = useMemo(() => {
    if (totalOrdersCount === null) {
      return false;
    }
    return comboSmartGridsCountNumeric > totalOrdersCount;
  }, [comboSmartGridsCountNumeric, totalOrdersCount]);

  const activeMinigridsPresets = useMemo(() => {
    const total = totalOrdersCount ?? 3;
    const values = [0, 1, Math.min(3, total)];
    if (total > 3) {
      values.push(total);
    }
    return Array.from(new Set(values))
      .filter((value) => value >= 0)
      .sort((a, b) => a - b)
      .map((value) => ({
        value: value.toString(),
        label: value.toString(),
      }));
  }, [totalOrdersCount]);

  const smartGridPresets = useMemo(() => {
    const total = totalOrdersCount ?? 3;
    const values = [1, Math.min(3, total)];
    if (total > 3) {
      values.push(total);
    }
    return Array.from(new Set(values))
      .filter((value) => value >= 1)
      .sort((a, b) => a - b)
      .map((value) => ({
        value: value.toString(),
        label: value.toString(),
      }));
  }, [totalOrdersCount]);

  const handleActiveMinigridsChange = useCallback(
    (value: string | number) => {
      if (isComboActiveMinigridsVarBound) {
        return;
      }
      const numericValue =
        typeof value === 'number'
          ? value
          : Number.parseInt(String(value ?? '0'), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const upperBound = totalOrdersCount ?? 200;
      const clamped = Math.max(0, Math.min(numericValue, upperBound));
      updateFormData('comboActiveMinigrids', clamped.toString());
    },
    [isComboActiveMinigridsVarBound, totalOrdersCount, updateFormData]
  );

  const handleSmartGridsCountChange = useCallback(
    (value: string | number) => {
      if (isComboSmartGridsVarBound) {
        return;
      }
      const numericValue =
        typeof value === 'number'
          ? value
          : Number.parseInt(String(value ?? '1'), 10);
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const upperBound = totalOrdersCount ?? 200;
      const clamped = Math.max(1, Math.min(numericValue, upperBound));
      updateFormData('comboSmartGridsCount', clamped.toString());
    },
    [isComboSmartGridsVarBound, totalOrdersCount, updateFormData]
  );

  const handleSliderChange = useCallback(
    (field: Fields, rawValue: number) => {
      if (!Number.isFinite(rawValue)) {
        return;
      }

      switch (field) {
        case 'step': {
          const clamped = clampStep(rawValue);
          updateFormData('step', formatNumericInput(clamped, 2));
          return;
        }
        case 'stepScale': {
          const clamped = clampStepScale(rawValue);
          updateFormData('stepScale', formatNumericInput(clamped, 2));
          return;
        }
        case 'volumeScale': {
          const clamped = clampVolumeScale(rawValue);
          updateFormData('volumeScale', formatNumericInput(clamped, 2));
          return;
        }
        default: {
          updateFormData(field, rawValue.toString());
        }
      }
    },
    [clampStep, clampStepScale, clampVolumeScale, updateFormData]
  );

  return (
    <>
      <MasonryLayout
        gap={16}
        containerBreakpoints={{
          default: 1,
          640: 2,
          1024: 3,
        }}
      >
        <SettingsRow
          name="DCA orders"
          description={ordersHelperMessage}
          tooltip="Number of averaging orders. The base order is not counted: DCA order 1 is the first order placed after the base order."
        >
          <div className="flex w-full max-w-xs flex-col gap-sm">
            <FieldVariableBinding
              path="ordersCount"
              varType="int"
              tooltip="Bind DCA orders"
              variant="inline"
              onVariableSelected={applyOrdersCountVariable}
              onVariableResolved={applyOrdersCountVariable}
            >
              <NumberInput
                id="dca-orders"
                value={ordersCount}
                onChange={handleOrdersCountChange}
                min={ordersRangeMin}
                {...(typeof ordersRangeMax === 'number' &&
                Number.isFinite(ordersRangeMax)
                  ? { max: ordersRangeMax }
                  : {})}
                step={1}
                className={`w-full ${errors['ordersCount'] ? 'border-destructive' : ''}`}
                disabled={isOrdersCountVarBound}
              />
            </FieldVariableBinding>
          </div>
        </SettingsRow>

        <SettingsRow
          colSpan="full"
          className="space-y-0!"
          contentClassName="gap-md"
        >
          <SmartOrdersControl
            idPrefix="scaled"
            //formData={formData}
            updateFormData={updateFormData}
            errors={errors}
            tradingContext={tradingContext}
          />
        </SettingsRow>

        {futures && (
          <SettingsRow
            name="Order size reference"
            tooltip="Switch between notional value and upfront cost for DCA sizing."
          >
            <TerminalButtonStack
              value={formData.orderSizeReference ?? 'notional'}
              onValueChange={(value) =>
                updateFormData(
                  'orderSizeReference',
                  value as 'notional' | 'cost'
                )
              }
              options={[
                { value: 'notional', label: 'Notional Value' },
                { value: 'cost', label: 'Cost' },
              ]}
            />
          </SettingsRow>
        )}

        {!isDealMassEdit && (
          <SettingsRow
            colSpan="full"
            className="space-y-0!"
            contentClassName="gap-md"
            alerts={alerts?.orderSize ?? []}
            navId="orderSize"
          >
            <DcaOrderSizingControl
              formData={formData}
              updateFormData={updateFormData}
              errors={errors}
              tradingContext={tradingContext}
              idPrefix="scaled"
              onRefreshBalance={handleRefreshBalances}
              showRefreshButton={canTriggerBalanceRefresh}
              mode={mode}
            />
          </SettingsRow>
        )}

        {!isComboBot && !isDealEdit && (
          <SettingsRow
            name="Base scaling on"
            tooltip="Choose the reference metric for spacing DCA orders."
          >
            <Select
              value={scaleDcaType || ScaleDcaTypeEnum.percentage}
              onValueChange={(value) => updateFormData('scaleDcaType', value)}
            >
              <SelectTrigger id="base-scaling-on">
                <SelectValue placeholder="Select scaling type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ScaleDcaTypeEnum.percentage}>
                  Percentage
                </SelectItem>
                <SelectItem value={ScaleDcaTypeEnum.atr}>ATR</SelectItem>
                <SelectItem value={ScaleDcaTypeEnum.adr}>ADR</SelectItem>
              </SelectContent>
            </Select>
          </SettingsRow>
        )}

        {isScalingOnAtrAdr && useDca && dynamicArIndicator ? (
          <SettingsRow
            name={`${scaleDcaType === 'adr' ? 'ADR' : 'ATR'} indicator`}
            tooltip={
              isDealEdit
                ? "DCA order spacing scales off this dynamic ATR/ADR value instead of a fixed percentage. A deal uses its bot's indicator; change it in the bot's settings."
                : 'DCA order spacing scales off this dynamic ATR/ADR value instead of a fixed percentage.'
            }
            colSpan="full"
          >
            <SettingsRowSurface tone="inner" spacing="md">
              {/* Read-only in deal edit: the deal update carries no
                  `indicators`, so an edit here would be dropped on save. */}
              <fieldset
                disabled={isDealEdit}
                aria-readonly={isDealEdit || undefined}
                className={
                  isDealEdit
                    ? 'min-w-0 pointer-events-none opacity-60'
                    : 'min-w-0'
                }
              >
                <DynamicArIndicatorConfig
                  indicator={dynamicArIndicator}
                  action={IndicatorAction.startDca}
                  exchange={currentExchange?.provider}
                  minIntervalMs={timeIntervalMap[ExchangeIntervals.oneH]}
                  onChangeParams={
                    isDealEdit
                      ? () => undefined
                      : updateDynamicArIndicatorParams
                  }
                  onChangeFactor={(value) => {
                    if (!isDealEdit) {
                      updateDynamicArIndicator('dynamicArFactor', value);
                    }
                  }}
                />
              </fieldset>
            </SettingsRowSurface>
          </SettingsRow>
        ) : null}

        {showMinimumDeviationGuard ? (
          <SettingsRow
            name="Minimum deviation guard"
            tooltip={`Prevents ATR/ADR-based scaling from stacking orders closer than ${MINIMUM_DEVIATION_MIN}%–${minimumDeviationMax}%.`}
          >
            <div className="flex w-full flex-col gap-sm">
              <div className="px-2">
                <Slider
                  value={minimumDeviationNumeric}
                  onChange={handleMinimumDeviationSliderChange}
                  min={MINIMUM_DEVIATION_MIN}
                  max={minimumDeviationSliderMax}
                  step={0.1}
                  className="w-full"
                  disabled={isMinimumDeviationVarBound}
                />
              </div>
              <FieldVariableBinding
                path="minimumDeviation"
                varType="number"
                tooltip="Bind minimum deviation guard"
                variant="inline"
                onVariableSelected={applyMinimumDeviationVariable}
                onVariableResolved={applyMinimumDeviationVariable}
              >
                <NumberInput
                  id="minimum-deviation"
                  value={minimumDeviation ?? ''}
                  onChange={handleMinimumDeviationInputChange}
                  min={MINIMUM_DEVIATION_MIN}
                  max={minimumDeviationMax}
                  step={0.1}
                  precision={2}
                  className="w-full"
                  disabled={isMinimumDeviationVarBound}
                  showControls={false}
                  endAdornment={unitAdornment('%')}
                />
              </FieldVariableBinding>
            </div>
          </SettingsRow>
        ) : null}

        {!isComboBot && (
          <SettingsRow
            name="Orders step"
            description={stepHelperMessage}
            navId="dca-step"
          >
            <InputButtonsSlider
              value={step}
              onChange={(value) => {
                if (typeof value === 'string') {
                  const trimmed = value.trim();
                  if (!trimmed) {
                    updateFormData('step', value);
                    return;
                  }
                  // Allow incomplete numeric input (e.g. '.', '1.', '.5')
                  const partialNumeric = /^-?\d*\.?\d*$/.test(trimmed);
                  const parsed = Number.parseFloat(trimmed);
                  if (!partialNumeric) {
                    updateFormData('step', trimmed);
                    return;
                  }
                  if (trimmed.endsWith('.')) {
                    // Preserve trailing dot so user can continue typing fraction
                    updateFormData('step', trimmed);
                    return;
                  }
                  if (!Number.isFinite(parsed)) {
                    updateFormData('step', trimmed);
                    return;
                  }
                  const clamped = clampStep(parsed);
                  updateFormData('step', formatNumericInput(clamped, 2));
                  return;
                }
                const clamped = clampStep(value);
                updateFormData('step', formatNumericInput(clamped, 2));
              }}
              min={stepRangeMin}
              max={
                typeof stepRangeMax === 'number' &&
                Number.isFinite(stepRangeMax)
                  ? stepRangeMax
                  : 999
              }
              step={0.01}
              precision={2}
              disabled={false}
              endAdornment={unitAdornment('%')}
              isInvalid={!!stepError}
              showSlider={!isStepVarBound}
              sliderValue={stepSliderValue}
              sliderMin={stepRangeMin}
              sliderMax={stepSliderMax}
              sliderStep={0.01}
              onSliderChange={(value) => handleSliderChange('step', value)}
              presetButtons={[
                { label: '0.5%', value: 0.5 },
                { label: '1%', value: 1.0 },
                { label: '2%', value: 2.0 },
                { label: '3%', value: 3.0 },
              ]}
              baseValue={0}
              varBindingPath="step"
              varType="number"
              varTooltip="Bind orders step"
              onVariableSelected={applyStepVariable}
              onVariableResolved={applyStepVariable}
              isVariableBound={isStepVarBound}
            />
          </SettingsRow>
        )}

        {isComboBot ? (
          <SettingsRow
            name="Combo grid strategy"
            tooltip="Control how the DCA order spreads across the underlying minigrid."
            colSpan="full"
          >
            <SettingsRowSurface
              tone="transparent"
              padding="none"
              spacing="sm"
              className="border-0"
            >
              <div className="space-y-sm">
                <div className="grid gap-sm sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="combo-base-grid-levels">
                      DCA grid levels
                    </Label>
                    <FieldVariableBinding
                      path="gridLevel"
                      varType="int"
                      tooltip="Bind DCA grid level"
                      variant="inline"
                      onVariableSelected={applyGridLevelVariable}
                      onVariableResolved={applyGridLevelVariable}
                    >
                      <NumberInput
                        id="combo-DCA-grid-levels"
                        value={
                          Number.parseInt(String(gridLevel ?? '1'), 10) || 1
                        }
                        onChange={handleGridLevelChange}
                        min={1}
                        max={200}
                        step={1}
                        className="w-full"
                        // Read-only when editing a deal, matching legacy
                        // main-dash: DcaModeSettings disables this input under
                        // `props.isDealEdit && combo`. The minigrid is laid out
                        // when the deal opens, so changing its level count
                        // mid-deal has no coherent meaning for the orders
                        // already placed.
                        disabled={isGridLevelVarBound || isDealEdit}
                      />
                    </FieldVariableBinding>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="combo-DCA-step">DCA grid range (%)</Label>
                    <FieldVariableBinding
                      path="step"
                      varType="number"
                      tooltip="Bind DCA grid range"
                      variant="inline"
                      onVariableSelected={applyStepVariable}
                      onVariableResolved={applyStepVariable}
                    >
                      <NumberInput
                        id="combo-DCA-step"
                        value={step ?? ''}
                        onChange={(value) => {
                          if (typeof value === 'string') {
                            const trimmed = value.trim();
                            if (!trimmed) {
                              updateFormData('step', trimmed);
                              return;
                            }
                            const parsed = Number.parseFloat(trimmed);
                            if (!Number.isFinite(parsed)) {
                              updateFormData('step', trimmed);
                              return;
                            }
                            const clamped = Math.min(
                              Math.max(parsed, 0.1),
                              500
                            );
                            updateFormData(
                              'step',
                              formatNumericInput(clamped, 2)
                            );
                            return;
                          }
                          const clamped = Math.min(Math.max(value, 0.1), 500);
                          updateFormData(
                            'step',
                            formatNumericInput(clamped, 2)
                          );
                        }}
                        min={0.1}
                        max={500}
                        step={0.1}
                        precision={2}
                        className="w-full"
                        // Read-only while editing a deal, same rule and same
                        // reason as the grid-level input above: legacy disables
                        // both under `props.isDealEdit && combo`. This block is
                        // combo-only, so `isDealEdit` alone is that condition.
                        disabled={isStepVarBound || isDealEdit}
                        endAdornment={unitAdornment('%')}
                      />
                    </FieldVariableBinding>
                  </div>
                </div>
              </div>

              {comboSpacing.isLow ? (
                <SettingsAlert
                  variant="warning"
                  title={`Low grid spacing · ${comboSpacing.display}%`}
                  description="Grid spacing below 1% increases the risk of orders being skipped during high volatility. Consider increasing either the order step or minigrid levels."
                />
              ) : (
                <SettingsAlert
                  variant="info"
                  title={`Grid spacing · ${comboSpacing.display}%`}
                />
              )}

              <div className="space-y-sm">
                <SettingsRow
                  name="Active minigrids on deal start"
                  tooltip="Automatically open minigrids beneath the base grid instead of placing a DCA order."
                  tooltipURL="/help/active-minigrids"
                  trailing={
                    <Switch
                      id="combo-active-minigrids"
                      checked={Boolean(useActiveMinigrids)}
                      onCheckedChange={(checked) =>
                        updateFormData('useActiveMinigrids', checked)
                      }
                      aria-label="Toggle active minigrids on deal start"
                    />
                  }
                  headerAlign="center"
                  className="space-y-sm!"
                  contentClassName="space-y-sm"
                >
                  {useActiveMinigrids ? (
                    <SettingsRowSurface
                      tone="faint"
                      spacing="sm"
                      className="space-y-sm"
                    >
                      <div className="space-y-1">
                        <Label
                          htmlFor="combo-active-minigrids-count"
                          className="text-sm font-medium"
                        >
                          Active minigrid count
                        </Label>
                        <QuickValueButtons
                          value={comboActiveMinigridsNumeric.toString()}
                          onValueChange={handleActiveMinigridsChange}
                          options={activeMinigridsPresets}
                        />
                      </div>
                      <div className="max-w-xs">
                        <FieldVariableBinding
                          path="comboActiveMinigrids"
                          varType="int"
                          tooltip="Bind active minigrids"
                          variant="inline"
                          onVariableSelected={applyComboActiveMinigridsVariable}
                          onVariableResolved={applyComboActiveMinigridsVariable}
                        >
                          <NumberInput
                            id="combo-active-minigrids-count"
                            value={comboActiveMinigridsNumeric}
                            onChange={handleActiveMinigridsChange}
                            min={0}
                            max={totalOrdersCount ?? 200}
                            step={1}
                            className={`w-full ${
                              isActiveMinigridsOverLimit
                                ? 'border-destructive'
                                : ''
                            }`}
                            disabled={isComboActiveMinigridsVarBound}
                          />
                        </FieldVariableBinding>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {totalOrdersCount
                          ? `Cannot exceed total DCA orders (${totalOrdersCount}).`
                          : 'Match the number of DCA orders you intend to preload.'}
                      </p>
                      {isActiveMinigridsOverLimit ? (
                        <SettingsAlert
                          variant="warning"
                          title={`Exceeds DCA orders (${totalOrdersCount ?? 0})`}
                          description="Reduce the minigrid count or increase DCA orders so every active minigrid has an order slot."
                        />
                      ) : null}
                    </SettingsRowSurface>
                  ) : null}
                </SettingsRow>

                <SettingsRow
                  name="Smart grid orders"
                  tooltip="Limit how many grid orders are live at once, so less capital is locked. The remaining grids wait as pending orders."
                  tooltipURL="/help/smart-orders"
                  trailing={
                    <Switch
                      id="combo-smart-grids"
                      checked={Boolean(comboUseSmartGrids)}
                      onCheckedChange={(checked) =>
                        updateFormData('comboUseSmartGrids', checked)
                      }
                      aria-label="Toggle smart grid orders"
                    />
                  }
                  headerAlign="center"
                  className="space-y-sm!"
                  contentClassName="space-y-sm"
                >
                  {comboUseSmartGrids ? (
                    <SettingsRowSurface
                      tone="faint"
                      spacing="sm"
                      className="space-y-sm"
                    >
                      <div className="space-y-1">
                        <Label
                          htmlFor="combo-smart-grids-count"
                          className="text-sm font-medium"
                        >
                          Smart grid order count
                        </Label>
                        <QuickValueButtons
                          value={comboSmartGridsCountNumeric.toString()}
                          onValueChange={handleSmartGridsCountChange}
                          options={smartGridPresets}
                        />
                      </div>
                      <div className="max-w-xs">
                        <FieldVariableBinding
                          path="comboSmartGridsCount"
                          varType="int"
                          tooltip="Bind smart grid count"
                          variant="inline"
                          onVariableSelected={applyComboSmartGridsVariable}
                          onVariableResolved={applyComboSmartGridsVariable}
                        >
                          <NumberInput
                            id="combo-smart-grids-count"
                            value={comboSmartGridsCountNumeric}
                            onChange={handleSmartGridsCountChange}
                            min={1}
                            max={totalOrdersCount ?? 200}
                            step={1}
                            className={`w-full ${
                              isSmartGridsOverLimit ? 'border-destructive' : ''
                            }`}
                            disabled={isComboSmartGridsVarBound}
                          />
                        </FieldVariableBinding>
                      </div>
                      {isSmartGridsOverLimit && (
                        <SettingsAlert
                          variant="warning"
                          title="Smart grid orders cap at total DCA orders"
                          description="Decrease the smart grid count or increase DCA orders; the exchange cannot place more live orders than configured grids."
                        />
                      )}
                    </SettingsRowSurface>
                  ) : null}
                </SettingsRow>
              </div>
            </SettingsRowSurface>
          </SettingsRow>
        ) : null}

        <SettingsRow
          name="Step scale"
          description={stepScaleHelperMessage}
          navId="dca-step-scale"
        >
          <InputButtonsSlider
            value={stepScale}
            onChange={(value) => {
              if (typeof value === 'string') {
                const trimmed = value.trim();
                if (!trimmed) {
                  updateFormData('stepScale', value);
                  return;
                }
                // Allow incomplete numeric input (e.g. '.', '1.', '.5')
                const partialNumeric = /^-?\d*\.?\d*$/.test(trimmed);
                const parsed = Number.parseFloat(trimmed);
                if (!partialNumeric) {
                  updateFormData('stepScale', trimmed);
                  return;
                }
                if (trimmed.endsWith('.')) {
                  updateFormData('stepScale', trimmed);
                  return;
                }
                if (!Number.isFinite(parsed)) {
                  updateFormData('stepScale', trimmed);
                  return;
                }
                const clamped = clampStepScale(parsed);
                updateFormData('stepScale', formatNumericInput(clamped, 2));
                return;
              }
              const clamped = clampStepScale(value);
              updateFormData('stepScale', formatNumericInput(clamped, 2));
            }}
            min={stepScaleRangeMin}
            max={
              typeof stepScaleRangeMax === 'number' &&
              Number.isFinite(stepScaleRangeMax)
                ? stepScaleRangeMax
                : 999
            }
            step={0.01}
            precision={2}
            disabled={false}
            isInvalid={!!stepScaleError}
            showSlider={!isStepScaleVarBound}
            sliderValue={stepScaleSliderValue}
            sliderMin={stepScaleRangeMin}
            sliderMax={stepScaleSliderMax}
            sliderStep={0.01}
            onSliderChange={(value) => handleSliderChange('stepScale', value)}
            presetButtons={[
              { label: '1.0', value: 1.0 },
              { label: '1.5', value: 1.5 },
              { label: '2.0', value: 2.0 },
            ]}
            baseValue={0}
            varBindingPath="stepScale"
            varType="number"
            varTooltip="Bind step scale"
            onVariableSelected={applyStepScaleVariable}
            onVariableResolved={applyStepScaleVariable}
            isVariableBound={isStepScaleVarBound}
          />
        </SettingsRow>

        <SettingsRow name="Volume scale" description={volumeScaleHelperMessage}>
          <InputButtonsSlider
            value={volumeScale}
            onChange={(value) => {
              if (typeof value === 'string') {
                const trimmed = value.trim();
                if (!trimmed) {
                  updateFormData('volumeScale', value);
                  return;
                }
                // Allow incomplete numeric input (e.g. '.', '1.', '.5')
                const partialNumeric = /^-?\d*\.?\d*$/.test(trimmed);
                const parsed = Number.parseFloat(trimmed);
                if (!partialNumeric) {
                  updateFormData('volumeScale', trimmed);
                  return;
                }
                if (trimmed.endsWith('.')) {
                  updateFormData('volumeScale', trimmed);
                  return;
                }
                if (!Number.isFinite(parsed)) {
                  updateFormData('volumeScale', trimmed);
                  return;
                }
                const clamped = clampVolumeScale(parsed);
                updateFormData('volumeScale', formatNumericInput(clamped, 2));
                return;
              }
              const clamped = clampVolumeScale(value);
              updateFormData('volumeScale', formatNumericInput(clamped, 2));
            }}
            min={volumeScaleRangeMin}
            max={
              typeof volumeScaleRangeMax === 'number' &&
              Number.isFinite(volumeScaleRangeMax)
                ? volumeScaleRangeMax
                : 999
            }
            step={0.01}
            precision={2}
            disabled={false}
            isInvalid={!!volumeScaleError}
            showSlider={!isVolumeScaleVarBound}
            sliderValue={volumeScaleSliderValue}
            sliderMin={volumeScaleRangeMin}
            sliderMax={volumeScaleSliderMax}
            sliderStep={0.01}
            onSliderChange={(value) => handleSliderChange('volumeScale', value)}
            presetButtons={[
              { label: '1.0', value: 1.0 },
              { label: '1.5', value: 1.5 },
              { label: '2.0', value: 2.0 },
            ]}
            baseValue={0}
            varBindingPath="volumeScale"
            varType="number"
            varTooltip="Bind volume scale"
            onVariableSelected={applyVolumeScaleVariable}
            onVariableResolved={applyVolumeScaleVariable}
            isVariableBound={isVolumeScaleVarBound}
          />
        </SettingsRow>
      </MasonryLayout>

      {/* Deal overview as a SettingsRow with tabs in trailing */}
      {!isDealEdit && (
        <Tabs
          defaultValue={isComboBot ? 'table' : 'graph'}
          className="h-full flex flex-col"
        >
          <SettingsRow
            name="DCA overview"
            colSpan="full"
            trailing={
              <TabsList>
                {!isComboBot && <TabsTrigger value="graph">Graph</TabsTrigger>}
                <TabsTrigger value="table">Table</TabsTrigger>
              </TabsList>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-[1fr,260px] gap-md items-start">
              <div className="rounded-md overflow-hidden min-h-80 sm:min-h-[420px]">
                {!isComboBot && (
                  <TabsContent value="graph">
                    <DealOverviewGraphTab
                      className="h-full w-full"
                      full
                      showTpLines={showTpLines}
                      orders={ordersOverride}
                      liquidation={ladderLiquidation}
                    />
                  </TabsContent>
                )}
                <TabsContent value="table" className="h-full">
                  <DealOverviewTableTab
                    className="h-full w-full"
                    widgetId="dca-settings-deal-overview-table"
                    orders={ordersOverride}
                    liquidation={ladderLiquidation}
                  />
                </TabsContent>
              </div>

              <div className="md:pt-0">
                <StatsBoxes
                  wrap
                  boxes={[
                    {
                      title: 'Coverage',
                      value: `${dealOverviewSummary.coverage}%`,
                      icon: <TrendingDown className="w-4 h-4" />,
                    },
                    {
                      title: 'Avg Down Power',
                      value: `${parseFloat(dealOverviewSummary.avgDownPower || '0').toFixed(1)}%`,
                      icon: <TrendingUp className="w-4 h-4" />,
                    },
                    ...fundsBoxes,
                  ]}
                />
              </div>
            </div>
          </SettingsRow>
        </Tabs>
      )}
    </>
  );
};

// Technical Indicators DCA Component
/**
 * DCA order execution, bound to the form. Sits at the end of the DCA section,
 * just before its More Settings when it has one.
 */
const DcaExecutionRow: React.FC = () => {
  const botType = useBotFormTopLevelSelector('type');
  const dcaCondition = useBotFormSelector('dcaCondition');
  return (
    <ExitExecutionRow
      stage="dca"
      isCombo={botType === BotTypesEnum.combo}
      trigger={
        dcaCondition === DCAConditionEnum.indicators ? 'indicator' : 'level'
      }
      colSpan="full"
    />
  );
};

const TechnicalIndicatorsDCA: React.FC<DCASectionProps> = ({
  formData,
  updateFormData,
  errors,
  tradingContext,
  terminalControls,
  updateFieldError,
  mode,
  projection,
}) => {
  const isComboBot = useMemo(() => formData.type === 'combo', [formData.type]);
  const indicatorGroups = useBotFormSelector('indicatorGroups');
  const { currentExchange } = useBotFormQuery();
  const { openSelector, selector } = useIndicatorSelector();
  const {
    favorites: favoriteIndicatorTypes,
    toggleFavorite,
    isMutating: favoritesMutating,
    isIndicatorMutating,
  } = useFavoriteIndicators();

  const handleToggleFavorite = useCallback(
    (type: IndicatorEnum, nextIsFavorite: boolean) => {
      toggleFavorite(type, nextIsFavorite);
    },
    [toggleFavorite]
  );

  const openDcaIndicatorSelector = useCallback(
    (options: OpenIndicatorSelectorOptions) => {
      openSelector({
        ...options,
        favorites: favoriteIndicatorTypes,
        onToggleFavorite: handleToggleFavorite,
        favoritesMutating,
        isFavoriteMutating: isIndicatorMutating,
      });
    },
    [
      favoriteIndicatorTypes,
      favoritesMutating,
      handleToggleFavorite,
      isIndicatorMutating,
      openSelector,
    ]
  );
  const dealCloseCondition = useBotFormSelector('dealCloseCondition');
  const useTp = useBotFormSelector('useTp');
  const useMultiTp = useBotFormSelector('useMultiTp');
  const orderSizeType = useBotFormSelector('orderSizeType');
  const dcaVolumeBaseOn = useBotFormSelector('dcaVolumeBaseOn');
  const indicators = useBotFormSelector('indicators');
  const orderSize = useBotFormSelector('orderSize');
  const dcaCustom = useBotFormSelector('dcaCustom');
  const strategy = useBotFormSelector('strategy');
  const showVolumeControls = canDisplayRequiredChange({
    dealCloseCondition,
    useTp,
    useMultiTp,
    orderSizeType,
  });
  // Legacy `showVolumeOption` (main-dash `DcaModeSettings.tsx`): a stored
  // `dcaVolumeBaseOn: 'change'` only hides the per-level order size while the
  // "Volume based on" control is reachable. When it is not, the setting is
  // inert for the engine too, so the size the bot actually trades stays
  // visible instead of being silently dropped from the card.
  const showVolumeOption =
    !showVolumeControls ||
    (dcaVolumeBaseOn ?? DCAVolumeType.scale) === DCAVolumeType.scale;

  // When any custom order has a fixed price set, compute its step % relative to previous
  // orders so that both manual edits and picker selections keep step in sync.
  useEffect(() => {
    if (!Array.isArray(dcaCustom) || dcaCustom.length === 0) return;
    if (
      !tradingContext.latestPrice ||
      !Number.isFinite(tradingContext.latestPrice)
    )
      return;

    const latestPrice = tradingContext.latestPrice || 0;
    if (latestPrice <= 0) return;

    const updated = [...dcaCustom];
    let changed = false;

    const getPrevPrice = (idx: number) => {
      let prev = latestPrice;
      for (let j = 0; j < idx; j++) {
        const prevEntry = updated[j] as DCACustom | undefined;
        if (!prevEntry) continue;
        const fixedRaw = prevEntry.fixed;
        if (fixedRaw !== undefined) {
          const parsed = Number.parseFloat(String(fixedRaw));
          if (Number.isFinite(parsed) && parsed > 0) {
            prev = parsed;
            continue;
          }
        }
        if (prevEntry.step) {
          const parsedStep = Number.parseFloat(String(prevEntry.step));
          if (Number.isFinite(parsedStep)) {
            const p = parsedStep / 100;
            prev =
              strategy === StrategyEnum.long ? prev * (1 - p) : prev * (1 + p);
          }
        }
      }
      return prev;
    };

    for (let i = 0; i < updated.length; i++) {
      const item = updated[i] as DCACustom | undefined;
      if (!item) continue;
      const fixedRaw = item.fixed;
      if (fixedRaw !== undefined && `${fixedRaw}` !== '') {
        const fixedPrice = Number.parseFloat(String(fixedRaw));
        if (!Number.isFinite(fixedPrice) || fixedPrice <= 0) continue;
        const prev = getPrevPrice(i);
        if (!Number.isFinite(prev) || prev <= 0) continue;
        const stepCalc =
          strategy === StrategyEnum.long
            ? Math.abs(((prev - fixedPrice) / prev) * 100)
            : Math.abs(((fixedPrice - prev) / prev) * 100);
        if (!Number.isFinite(stepCalc) || stepCalc <= 0) continue;
        const parsedStep = Number.parseFloat(String(item.step ?? ''));
        if (
          !Number.isFinite(parsedStep) ||
          Math.abs(parsedStep - stepCalc) > 0.01
        ) {
          updated[i] = {
            ...item,
            step: formatNumericInput(stepCalc, 2),
          } as DCACustom;
          changed = true;
        }
      }
    }

    if (changed) {
      updateFormData('dcaCustom', updated);
    }
  }, [dcaCustom, tradingContext.latestPrice, strategy, updateFormData]);

  // Sync indicators to global store for chart widgets
  /*   useEffect(() => {
    const indicators = (indicators || []).filter(
      (indicator) => indicator?.indicatorAction === IndicatorAction.startDca
    );

    if (useDca) {
      indicatorStore.setIndicators(indicators);
    } else {
      indicatorStore.setIndicators([]);
    }

    return () => {
      indicatorStore.setIndicators([]);
    };
  }, [indicators, useDca]); */

  // DCA levels. Each level is one DCA order (its own size and minimum % from
  // the last fill) placed when its conditions match: the same AND/OR groups
  // editor as Deal start, scoped by `dcaLevel` on the groups and indicators.
  // Bots saved before per-level groups have one indicator per level and no
  // `dcaLevel`: that indicator is the level (its uuid is the level id) and
  // is given a group of its own the first time its conditions are edited.
  // The level's size and minimum % live on its anchor: the indicator whose
  // uuid is the level id, else the level's first indicator.
  const levelGroupId = (levelId: string) => `dca-group-${levelId}`;
  const levelKeyOf = dcaLevelKey;

  const dcaLevels = useMemo(
    () =>
      startDcaLevels(
        (indicators || []).map((i) => ({ ...i, section: IndicatorSection.dca }))
      ).map(({ key: id, anchor, indicators: levelIndicators }) => {
        const groups = indicatorGroups.filter(
          (g) => g.action === IndicatorAction.startDca && g.dcaLevel === id
        );
        if (groups.length > 0) {
          return { id, anchor, indicators: levelIndicators, groups };
        }
        const group: IndicatorGroup = {
          id: levelGroupId(id),
          action: IndicatorAction.startDca,
          section: IndicatorSection.dca,
          logic: IndicatorsLogicEnum.and,
          dcaLevel: id,
        };
        return {
          id,
          anchor,
          indicators: levelIndicators.map((i) => ({ ...i, groupId: group.id })),
          groups: [group],
        };
      }),
    [indicators, indicatorGroups]
  );

  // The indicator cap counts the ladder as its largest level, as the other
  // sections do. The first level adds one; a copy of the last adds none.
  const billableIndicatorCount = useBillableIndicatorCount();
  const addLevelBlocked =
    billableIndicatorCount + (dcaLevels.length === 0 ? 1 : 0) > indicatorsLimit;

  /** Form state with `levelId` given its own group (no-op once it has one). */
  const materializeLevel = (levelId: string) => {
    const current = {
      indicators: indicators || [],
      groups: indicatorGroups || [],
    };
    if (
      current.groups.some(
        (g) => g.action === IndicatorAction.startDca && g.dcaLevel === levelId
      )
    ) {
      return current;
    }
    const groupId = levelGroupId(levelId);
    return {
      indicators: current.indicators.map((i) =>
        i.indicatorAction === IndicatorAction.startDca &&
        levelKeyOf(i) === levelId
          ? { ...i, groupId, dcaLevel: levelId, section: IndicatorSection.dca }
          : i
      ),
      groups: [
        ...current.groups,
        {
          id: groupId,
          action: IndicatorAction.startDca,
          section: IndicatorSection.dca,
          logic: IndicatorsLogicEnum.and,
          dcaLevel: levelId,
        },
      ],
    };
  };

  const commitLevels = (
    nextIndicators: IndicatorConfig[],
    nextGroups: IndicatorGroup[]
  ) => {
    // Start-DCA groups nothing points at any more (the pre-level shared group
    // once every level has its own) are dropped.
    const used = new Set(nextIndicators.map((i) => i.groupId));
    updateFormData('indicators', nextIndicators as SettingsIndicators[]);
    updateFormData(
      'indicatorGroups',
      nextGroups.filter(
        (g) => g.action !== IndicatorAction.startDca || used.has(g.id)
      )
    );
  };

  const buildLevelCondition = (
    groupId: string,
    levelId: string
  ): IndicatorConfig => ({
    ...getIndicatorDefaultParams(
      IndicatorEnum.rsi,
      IndicatorAction.startDca,
      IndicatorSection.dca
    ),
    indicatorAction: IndicatorAction.startDca,
    section: IndicatorSection.dca,
    uuid: createDcaIndicatorId(),
    groupId,
    dcaLevel: levelId,
  });

  // A new level clones the last one — its conditions too — with fresh ids:
  // ladders are usually the same signal repeated further away. The first
  // level starts from RSI (legacy V1 parity, useSettingsComponent.ts).
  const addIndicator = () => {
    if (addLevelBlocked) return;
    const last = dcaLevels[dcaLevels.length - 1];
    const levelId = createDcaIndicatorId();
    if (!last) {
      const groupId = levelGroupId(levelId);
      commitLevels(
        [
          ...(indicators || []),
          {
            ...buildLevelCondition(groupId, levelId),
            uuid: levelId,
            minPercFromLast: '1',
            orderSize: orderSize || '0',
          },
        ],
        [
          ...indicatorGroups,
          {
            id: groupId,
            action: IndicatorAction.startDca,
            section: IndicatorSection.dca,
            logic: IndicatorsLogicEnum.and,
            dcaLevel: levelId,
          },
        ]
      );
      return;
    }
    // A copy of the last level is never larger than the largest level, so it
    // adds nothing to the billable count (the ladder counts as its largest
    // level — see billableIndicators).
    const groupIds = new Map(
      last.groups.map((g) => [g.id, levelGroupId(createDcaIndicatorId())])
    );
    const clonedGroups = last.groups.map((g) => ({
      ...g,
      id: groupIds.get(g.id) ?? g.id,
      dcaLevel: levelId,
    }));
    const clonedIndicators = last.indicators.map((i) => ({
      ...i,
      uuid: i.uuid === last.anchor?.uuid ? levelId : createDcaIndicatorId(),
      ...(i.maUUID ? { maUUID: createDcaIndicatorId() } : {}),
      ...(i.xoUUID ? { xoUUID: createDcaIndicatorId() } : {}),
      groupId: groupIds.get(i.groupId) ?? i.groupId,
      dcaLevel: levelId,
    }));
    commitLevels(
      [...(indicators || []), ...clonedIndicators],
      [...indicatorGroups, ...clonedGroups]
    );
  };

  /** Remove a whole level. Called with the level's anchor uuid. */
  const removeIndicator = (id: string) => {
    const level = dcaLevels.find((l) => l.anchor?.uuid === id);
    if (!level) return;
    commitLevels(
      (indicators || []).filter(
        (i) =>
          i.indicatorAction !== IndicatorAction.startDca ||
          levelKeyOf(i) !== level.id
      ),
      indicatorGroups.filter((g) => g.dcaLevel !== level.id)
    );
  };

  const updateIndicator = (
    id: string,
    field: keyof IndicatorConfig,
    value: string | number | boolean
  ) => {
    const updatedIndicators = (indicators || []).map((ind) =>
      ind.uuid === id ? { ...ind, [field]: value } : ind
    );
    updateFormData('indicators', updatedIndicators);
  };

  // Swapping only `type` left the new type's own fields absent (a row born
  // as RSI switched to MAR kept no `mar2length`, which the engine's warm-up
  // reads as NaN). `withFieldDefaults` only FILLS gaps, so the level's size
  // and minimum % survive the swap.
  const retypeIndicator = (
    indicator: IndicatorConfig,
    type: IndicatorEnum
  ): IndicatorConfig =>
    (withFieldDefaults(getIndicatorDefinition(type), {
      ...indicator,
      type,
    } as IndicatorParamsState) ?? { ...indicator, type }) as IndicatorConfig;

  const levelHandlers = (levelId: string) => ({
    onAddGroup: (join?: IndicatorsLogicEnum) => {
      const m = materializeLevel(levelId);
      const groupId = levelGroupId(createDcaIndicatorId());
      commitLevels(
        [...m.indicators, buildLevelCondition(groupId, levelId)],
        [
          ...m.groups,
          {
            id: groupId,
            action: IndicatorAction.startDca,
            section: IndicatorSection.dca,
            logic: IndicatorsLogicEnum.and,
            dcaLevel: levelId,
            ...(join ? { join } : {}),
          },
        ]
      );
    },
    onRemoveGroup: (groupId: string) => {
      const m = materializeLevel(levelId);
      commitLevels(
        m.indicators.filter((i) => i.groupId !== groupId),
        m.groups.filter((g) => g.id !== groupId)
      );
    },
    onChangeGroupLogic: (groupId: string, logic: IndicatorGroup['logic']) => {
      const m = materializeLevel(levelId);
      commitLevels(
        m.indicators,
        m.groups.map((g) => (g.id === groupId ? { ...g, logic } : g))
      );
    },
    onChangeGroupJoins: (joins: Record<string, IndicatorsLogicEnum>) => {
      const m = materializeLevel(levelId);
      commitLevels(
        m.indicators,
        m.groups.map((g) => (joins[g.id] ? { ...g, join: joins[g.id] } : g))
      );
    },
    onAddIndicatorToGroup: (groupId: string) => {
      const m = materializeLevel(levelId);
      commitLevels(
        [...m.indicators, buildLevelCondition(groupId, levelId)],
        m.groups
      );
    },
    onRemoveIndicatorFromGroup: (_groupId: string, indicatorId: string) => {
      const m = materializeLevel(levelId);
      const levelRows = m.indicators.filter(
        (i) =>
          i.indicatorAction === IndicatorAction.startDca &&
          levelKeyOf(i) === levelId
      );
      const removed = levelRows.find((i) => i.uuid === indicatorId);
      const heir = levelRows.find((i) => i.uuid !== indicatorId);
      commitLevels(
        m.indicators
          .filter((i) => i.uuid !== indicatorId)
          .map((i) =>
            // The level's size and minimum % move with the anchor.
            heir && removed && i.uuid === heir.uuid
              ? {
                  ...i,
                  orderSize: removed.orderSize ?? i.orderSize,
                  minPercFromLast:
                    removed.minPercFromLast ?? i.minPercFromLast,
                }
              : i
          ),
        m.groups
      );
    },
    onSelectIndicatorType: (_groupId: string, indicator: IndicatorConfig) =>
      openDcaIndicatorSelector({
        allowedActions: [
          IndicatorAction.startDeal,
          IndicatorAction.startDca,
          IndicatorAction.closeDeal,
        ],
        title: 'Select indicator',
        onSelect: (type) => {
          const m = materializeLevel(levelId);
          commitLevels(
            m.indicators.map((i) =>
              i.uuid === indicator.uuid ? retypeIndicator(i, type) : i
            ),
            m.groups
          );
        },
      }),
    onChangeIndicatorParams: (
      _groupId: string,
      indicatorId: string,
      params: IndicatorParamsState
    ) => {
      const m = materializeLevel(levelId);
      commitLevels(
        m.indicators.map((i) =>
          i.uuid === indicatorId
            ? ({
                ...mergeIndicatorParams(i, params),
                // The editor works on the level view; keep the stored ids.
                groupId: i.groupId,
                dcaLevel: i.dcaLevel,
              } as IndicatorConfig)
            : i
        ),
        m.groups
      );
    },
  });

  const levelSummary = (level: (typeof dcaLevels)[number]) => {
    const parts: string[] = [];
    if (showVolumeOption && level.anchor?.orderSize) {
      parts.push(
        `${level.anchor.orderSize} ${tradingContext.quoteAsset ?? ''}`.trim()
      );
    }
    if (level.anchor?.minPercFromLast) {
      parts.push(`Min ${level.anchor.minPercFromLast}%`);
    }
    parts.push(
      level.indicators.length === 1
        ? '1 indicator'
        : `${level.indicators.length} indicators`
    );
    return parts.join(' · ');
  };

  const {
    summary: { refresh: balanceRefresh },
  } = terminalControls;

  const { canTriggerBalanceRefresh, handleRefreshBalances } = balanceRefresh;

  // Shared deal overview data and summary for the stats boxes
  const {
    summary: dealOverviewSummary,
    ordersOverride,
    liquidation: ladderLiquidation,
    fundsBoxes,
  } = useDcaOverviewSource(mode, projection, tradingContext);
  const showTpLines = useTp === true || useMultiTp === true;

  // Compute a fallback TP % for the graph when deal close is not fixed TP
  // (e.g. techInd mode). Use minTp if available, otherwise 1%.
  const fallbackTpPercent = useMemo(() => {
    if (dealCloseCondition === CloseConditionEnum.tp) return undefined;
    const minTpVal = parseFloat(formData.dca?.minTp || '0');
    if (formData.dca?.useMinTP && minTpVal > 0) return minTpVal;
    const tpPercVal = parseFloat(formData.dca?.tpPerc || '0');
    if (tpPercVal > 0) return tpPercVal;
    return 1;
  }, [
    dealCloseCondition,
    formData.dca?.minTp,
    formData.dca?.useMinTP,
    formData.dca?.tpPerc,
  ]);

  const stepRange = tradingContext.ranges.step;
  const stepRangeMin = stepRange.min;
  const stepRangeMax = stepRange.max;

  const clampIndicatorStep = useCallback(
    (value: number): number => {
      const fallback = stepRangeMin;
      let normalized = Number.isFinite(value) ? value : fallback;
      if (normalized < stepRangeMin) {
        normalized = stepRangeMin;
      }
      if (typeof stepRangeMax === 'number' && Number.isFinite(stepRangeMax)) {
        normalized = Math.min(normalized, stepRangeMax);
      }
      return Math.round(normalized * 100) / 100;
    },
    [stepRangeMax, stepRangeMin]
  );

  const stepHelperMessage = useMemo(() => {
    const base = formatRange(stepRange, { unit: '%', precision: 2 });
    const reason = describeStepCeiling(stepRange);
    return reason ? `${base}. ${reason}` : base;
  }, [stepRange]);

  const dcaIndicators = useMemo(
    () =>
      indicators.filter(
        (i) => i.indicatorAction === IndicatorAction.startDca
      ) || [],
    [indicators]
  );

  return (
    <>
      <SettingsRow colSpan="full" className="space-y-0!">
        {(dcaIndicators || []).length === 0 ? (
          <SettingsRowSurface
            tone="transparent"
            spacing="none"
            className="text-sm text-muted-foreground"
          >
            No indicators configured. Add technical indicators to trigger DCA
            orders.
          </SettingsRowSurface>
        ) : (
          <div className="flex flex-col gap-md">
            {dcaLevels.map((level, index) => {
              if (!level.anchor) return null;
              const handlers = levelHandlers(level.id);
              return (
                <TechnicalIndicatorCard
                  key={level.id}
                  indicator={level.anchor}
                  index={index}
                  formData={formData}
                  updateFormData={updateFormData}
                  errors={errors}
                  tradingContext={tradingContext}
                  summary={levelSummary(level)}
                  conditions={
                    <IndicatorGroupsManager
                      indicators={level.indicators}
                      indicatorGroups={level.groups}
                      globalLogic={IndicatorsLogicEnum.and}
                      totalIndicatorsAcrossBot={billableIndicatorCount}
                      indicatorAction={IndicatorAction.startDca}
                      indicatorSection={IndicatorSection.dca}
                      exchange={currentExchange?.provider}
                      botStrategy={strategy}
                      formulaLabel={`Place DCA ${index + 1} when`}
                      onAddGroup={handlers.onAddGroup}
                      onRemoveGroup={handlers.onRemoveGroup}
                      onChangeGroupLogic={handlers.onChangeGroupLogic}
                      onChangeGroupJoins={handlers.onChangeGroupJoins}
                      onAddIndicatorToGroup={handlers.onAddIndicatorToGroup}
                      onRemoveIndicatorFromGroup={
                        handlers.onRemoveIndicatorFromGroup
                      }
                      onSelectIndicatorType={handlers.onSelectIndicatorType}
                      onChangeIndicatorParams={handlers.onChangeIndicatorParams}
                      onChangeGlobalLogic={() => undefined}
                    />
                  }
                  onUpdateIndicator={updateIndicator}
                  stepRangeMin={stepRangeMin}
                  stepRangeMax={stepRangeMax}
                  stepHelperMessage={stepHelperMessage}
                  clampStep={clampIndicatorStep}
                  onRemove={removeIndicator}
                  canTriggerBalanceRefresh={canTriggerBalanceRefresh}
                  onRefreshBalances={handleRefreshBalances}
                  updateFieldError={updateFieldError}
                  mode={mode}
                  showVolumeOption={showVolumeOption}
                />
              );
            })}
          </div>
        )}
      </SettingsRow>

      <SettingsRow
        colSpan="full"
        className="space-y-0!"
        contentClassName="justify-center"
      >
        <Button
          variant="outline"
          onClick={addIndicator}
          disabled={addLevelBlocked}
        >
          <span className="mr-2">+</span>
          Add DCA
        </Button>
      </SettingsRow>

      {/* Deal overview as a SettingsRow with tabs in trailing */}
      <Tabs
        defaultValue={isComboBot ? 'table' : 'graph'}
        className="h-full flex flex-col"
      >
        <SettingsRow
          name="DCA overview"
          colSpan="full"
          trailing={
            <TabsList>
              {!isComboBot && <TabsTrigger value="graph">Graph</TabsTrigger>}
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-[1fr,260px] gap-md items-start">
            <div className="rounded-md overflow-hidden min-h-80 sm:min-h-[420px]">
              {!isComboBot && (
                <TabsContent value="graph">
                  <DealOverviewGraphTab
                    className="h-full w-full"
                    full
                    showTpLines={showTpLines}
                    orders={ordersOverride}
                    liquidation={ladderLiquidation}
                    indicatorMode
                    fallbackTpPercent={fallbackTpPercent}
                  />
                </TabsContent>
              )}
              <TabsContent value="table" className="h-full">
                <DealOverviewTableTab
                  className="h-full w-full"
                  widgetId="dca-settings-deal-overview-table"
                  orders={ordersOverride}
                  liquidation={ladderLiquidation}
                />
              </TabsContent>
            </div>

            <div className="md:pt-0">
              <StatsBoxes
                wrap
                boxes={[
                  {
                    title: 'Coverage',
                    value: `${dealOverviewSummary.coverage}%`,
                    icon: <TrendingDown className="w-4 h-4" />,
                  },
                  {
                    title: 'Avg Down Power',
                    value: `${parseFloat(dealOverviewSummary.avgDownPower || '0').toFixed(1)}%`,
                    icon: <TrendingUp className="w-4 h-4" />,
                  },
                  ...fundsBoxes,
                ]}
              />
            </div>
          </div>
        </SettingsRow>
      </Tabs>

      {selector}
    </>
  );
};

// Custom DCA Component
interface CustomDcaOrderRowProps {
  order: DCACustom;
  index: number;
  formData: BotFormData;
  updateFormData: DCASettingsProps['updateFormData'];
  errors: BotFormErrors;
  tradingContext: DcaTradingContext;
  availableBalance: number;
  currencyLabel: string;
  stepRangeMin: number;
  stepRangeMax: number | null;
  stepHelperMessage: string;
  clampStep: (value: number) => number;
  onRemove: (id: string) => void;
  onUpdateOrder: (id: string, field: keyof DCACustom, value: string) => void;
  canTriggerBalanceRefresh: boolean;
  onRefreshBalances: () => void;
  updateFieldError: (
    field: keyof BotFormErrors,
    message?: string | undefined
  ) => void;
  mode: BotFormMode;
}

const CustomDcaOrderRow = React.memo<CustomDcaOrderRowProps>(({
  order,
  index,
  formData,
  updateFormData,
  errors,
  tradingContext,
  stepRangeMin,
  stepRangeMax,
  stepHelperMessage,
  clampStep,
  onRemove,
  onUpdateOrder,
  canTriggerBalanceRefresh,
  onRefreshBalances,
  mode,
  //updateFieldError,
}) => {
  const { activePickerField, setActivePickerField, coordinates } =
    useTradingTerminalUtils();
  const isTerminal = formData.terminal;
  const currentPrice = tradingContext.latestPrice || 0;
  const strategy = useBotFormSelector('strategy');
  const dcaCustomList = useBotFormSelector('dcaCustom');

  const stepVariablePath = useMemo(
    () => `dcaCustom.${order.uuid}.step` as DCACustomVarBindingPath,
    [order.uuid]
  );
  const { isBound: isStepVarBound } = useBotVarBinding(stepVariablePath);

  const fixedPath = useMemo(
    () => `dcaCustom.${order.uuid}.fixed`,
    [order.uuid]
  );

  const sliderValue = useMemo(() => {
    const numericValue = Number.parseFloat(order.step ?? '');
    return clampStep(
      Number.isFinite(numericValue) ? numericValue : stepRangeMin
    );
  }, [clampStep, order.step, stepRangeMin]);

  // Per row: the slider only widens past the comfortable range when THIS
  // order's step needs the room, so a 40% level doesn't coarsen its siblings.
  const stepSliderMax = useMemo(
    () =>
      resolveStepSliderMax({ min: stepRangeMin, max: stepRangeMax }, order.step),
    [stepRangeMin, stepRangeMax, order.step]
  );

  const stepError = errors[`dcaCustom.${order.uuid}.step`] ?? null;

  const handleSliderChange = useCallback(
    (value: number | number[]) => {
      const numericValue = Array.isArray(value) ? value[0] : value;
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampStep(numericValue);
      onUpdateOrder(order.uuid, 'step', formatNumericInput(clamped, 2));
    },
    [clampStep, onUpdateOrder, order.uuid]
  );

  const handleNumberInputChange = useCallback(
    (value: string | number) => {
      if (isStepVarBound) {
        return;
      }

      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) {
          onUpdateOrder(order.uuid, 'step', value);
          return;
        }
        // Allow incomplete numeric input like '.' or '1.' or '.5'
        const partialNumeric = /^-?\d*\.?\d*$/.test(trimmed);
        const parsed = Number.parseFloat(trimmed);
        if (!partialNumeric) {
          onUpdateOrder(order.uuid, 'step', trimmed);
          return;
        }
        if (trimmed.endsWith('.')) {
          onUpdateOrder(order.uuid, 'step', trimmed);
          return;
        }
        if (!Number.isFinite(parsed)) {
          onUpdateOrder(order.uuid, 'step', trimmed);
          return;
        }
        const clamped = clampStep(parsed);
        onUpdateOrder(order.uuid, 'step', formatNumericInput(clamped, 2));
        return;
      }

      const clamped = clampStep(value);
      onUpdateOrder(order.uuid, 'step', formatNumericInput(clamped, 2));
    },
    [clampStep, isStepVarBound, onUpdateOrder, order.uuid]
  );

  const applyStepVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const clamped = clampStep(numericValue);
      onUpdateOrder(order.uuid, 'step', formatNumericInput(clamped, 2));
    },
    [clampStep, onUpdateOrder, order.uuid]
  );

  // When the user picks a price on the chart for this custom DCA order, set the fixed price
  // and compute the corresponding step% relative to the previous DCA order or current price.
  const lastProcessedPickRef = useRef<string | null>(null);
  useEffect(() => {
    if (!coordinates || !fixedPath) return;
    if (coordinates.pickerField !== fixedPath) return;

    const key = `${coordinates.pickerField}:${coordinates.price}`;
    if (lastProcessedPickRef.current === key) return;
    lastProcessedPickRef.current = key;

    const pickedPrice = Number(coordinates.price);
    if (!Number.isFinite(pickedPrice) || pickedPrice <= 0) return;

    // Update the explicit fixed price for this custom order
    onUpdateOrder(order.uuid, 'fixed', String(pickedPrice));

    // Compute step % relative to previous order (or latestPrice)
    const getPrevPrice = (idx: number) => {
      let prev = tradingContext.latestPrice || 0;
      for (let j = 0; j < idx; j++) {
        const prevEntry = dcaCustomList?.[j];
        if (!prevEntry) continue;
        const fixedRaw = prevEntry.fixed;
        if (fixedRaw !== undefined && `${fixedRaw}` !== '') {
          const parsed = Number.parseFloat(String(fixedRaw));
          if (Number.isFinite(parsed) && parsed > 0) {
            prev = parsed;
            continue;
          }
        }
        if (prevEntry.step) {
          const parsedStep = Number.parseFloat(String(prevEntry.step));
          if (Number.isFinite(parsedStep)) {
            const p = parsedStep / 100;
            prev =
              strategy === StrategyEnum.long ? prev * (1 - p) : prev * (1 + p);
          }
        }
      }
      return prev;
    };

    const prev = getPrevPrice(index);
    if (Number.isFinite(prev) && prev > 0) {
      const stepCalc =
        strategy === StrategyEnum.long
          ? Math.abs(((prev - pickedPrice) / prev) * 100)
          : Math.abs(((pickedPrice - prev) / prev) * 100);
      if (Number.isFinite(stepCalc) && stepCalc > 0 && !isStepVarBound) {
        onUpdateOrder(order.uuid, 'step', formatNumericInput(stepCalc, 2));
      }
    }
  }, [
    coordinates,
    fixedPath,
    onUpdateOrder,
    order.uuid,
    dcaCustomList,
    index,
    tradingContext.latestPrice,
    strategy,
    isStepVarBound,
  ]);

  return (
    <Card className="space-y-md" position={1}>
      <div className="flex items-center justify-between mb-2">
        <Label className="text-sm font-medium">DCA Order {index + 1}</Label>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => onRemove(order.uuid)}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            aria-label={`Remove DCA order ${index + 1}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Sized by the card, not the viewport: this card sits in a 1–3 column
          masonry, so a wide screen can still give it little room. The order
          size field overlays its coin label, balance and binding button on
          the input, and side by side in a narrow card those cover the whole
          input — so the columns only split once the card is wide enough. */}
      <div className="@container">
        <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-sm">
          <div className="space-y-xs">
            <Label htmlFor={`step-${order.uuid}`}>
              Step % from previous order
            </Label>
            <Slider
              value={sliderValue}
              onChange={handleSliderChange}
              min={stepRangeMin}
              max={stepSliderMax}
              step={0.01}
              disabled={isStepVarBound}
            />
            <FieldVariableBinding
              path={stepVariablePath}
              varType="number"
              tooltip="Bind step %"
              variant="inline"
              onVariableSelected={applyStepVariable}
              onVariableResolved={applyStepVariable}
            >
              <NumberInput
                id={`step-${order.uuid}`}
                value={order.step}
                onChange={handleNumberInputChange}
                min={stepRangeMin}
                {...(typeof stepRangeMax === 'number' &&
                Number.isFinite(stepRangeMax)
                  ? { max: stepRangeMax }
                  : {})}
                step={0.01}
                precision={2}
                disabled={isStepVarBound}
                className={`w-full${stepError ? ' border-destructive' : ''}`}
                showControls={false}
                endAdornment={unitAdornment('%')}
              />
            </FieldVariableBinding>
            <p className="text-xs text-muted-foreground">{stepHelperMessage}</p>
          </div>

          {isTerminal && (
            <div className="space-y-xs">
              <Label htmlFor={`fixed-${order.uuid}`}>Fixed Price</Label>
              <NumberInput
                id={`fixed-${order.uuid}`}
                value={order.fixed || ''}
                onChange={(value) =>
                  onUpdateOrder(order.uuid, 'fixed', String(value))
                }
                min={0}
                max={currentPrice * 10}
                step={0.01}
                precision={8}
                placeholder={currentPrice > 0 ? currentPrice.toFixed(2) : '0.00'}
                disabled={false}
                showControls={false}
                endAdornment={
                  <span className="inline-flex items-center gap-2">
                    {unitAdornment(
                      (() => {
                        const pairKey = Array.isArray(formData.pair)
                          ? formData.pair[0]
                          : formData.pair;
                        const pairMeta = pairKey
                          ? formData.pairMetadata?.[pairKey]
                          : undefined;
                        const base =
                          pairMeta?.baseAsset?.name ??
                          (typeof pairKey === 'string'
                            ? pairKey.split('/')[0]
                            : undefined);
                        const quote =
                          pairMeta?.quoteAsset?.name ??
                          (typeof pairKey === 'string'
                            ? pairKey.split('/')[1]
                            : undefined);
                        return strategy === StrategyEnum.short
                          ? (base ?? 'Price')
                          : (quote ?? 'Price');
                      })()
                    )}

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        // Toggle picker for this specific custom order fixed field
                        setActivePickerField?.((prev: string | false) =>
                          prev === `dcaCustom.${order.uuid}.fixed`
                            ? false
                            : `dcaCustom.${order.uuid}.fixed`
                        );
                      }}
                      className={
                        activePickerField === `dcaCustom.${order.uuid}.fixed`
                          ? 'bg-primary/10 text-primary h-6 w-6'
                          : 'h-6 w-6'
                      }
                      aria-label="Pick price from chart"
                      title="Pick price from chart"
                    >
                      <Crosshair className="h-4 w-4" />
                    </Button>
                  </span>
                }
              />
            </div>
          )}

          <DcaOrderSizingControl
            formData={formData}
            updateFormData={updateFormData}
            errors={errors}
            tradingContext={tradingContext}
            idPrefix={`custom-${order.uuid}`}
            label="Order size"
            variablePath={`dcaCustom.${order.uuid}.size`}
            value={order.size}
            onValueChange={(next: string) =>
              onUpdateOrder(order.uuid, 'size', next)
            }
            onRefreshBalance={onRefreshBalances}
            showRefreshButton={canTriggerBalanceRefresh}
            mode={mode}
          />
        </div>
      </div>
    </Card>
  );
});
CustomDcaOrderRow.displayName = 'CustomDcaOrderRow';

interface TechnicalIndicatorCardProps {
  indicator: IndicatorConfig;
  index: number;
  formData: BotFormData;
  updateFormData: DCASettingsProps['updateFormData'];
  errors: Record<string, string>;
  tradingContext: DcaTradingContext;
  /** One-line recap shown while the level is collapsed. */
  summary: string;
  /** The level's conditions: the shared indicator group editor. */
  conditions: React.ReactNode;
  onUpdateIndicator: (
    id: string,
    field: keyof IndicatorConfig,
    value: string | number | boolean
  ) => void;
  stepRangeMin: number;
  stepRangeMax: number | null;
  stepHelperMessage: string;
  clampStep: (value: number) => number;
  onRemove: (id: string) => void;
  canTriggerBalanceRefresh: boolean;
  onRefreshBalances: () => void;
  updateFieldError: (
    field: keyof BotFormErrors,
    message?: string | undefined
  ) => void;
  mode: BotFormMode;
  /**
   * Whether this DCA level's own order size is in play. Mirrors legacy
   * `showVolumeOption` (main-dash `components/DcaModeSettings.tsx`,
   * `DCATechnicalIndicators`): the per-level size is hidden only when the
   * "Volume based on" control is actually reachable AND set to `change`.
   * A stored `dcaVolumeBaseOn: 'change'` on a bot that cannot use it (e.g.
   * one that closes on indicators rather than a fixed TP) is inert — the
   * engine ignores it under the same condition (`useVolumeChange` in
   * main-app `core/src/bot/dcaHelper.ts`) and trades the per-level size —
   * so that size must still be shown.
   */
  showVolumeOption: boolean;
}

const TechnicalIndicatorCard: React.FC<TechnicalIndicatorCardProps> = ({
  indicator,
  index,
  formData,
  updateFormData,
  errors,
  tradingContext,
  summary,
  conditions,
  onUpdateIndicator,
  stepRangeMin,
  stepRangeMax,
  stepHelperMessage,
  clampStep,
  onRemove,
  canTriggerBalanceRefresh,
  onRefreshBalances,
  mode,
  showVolumeOption,
  //updateFieldError,
}) => {
  const orderSizeReference = formData.orderSizeReference || 'notional';
  const futures = useBotFormSelector('futures');
  const [isOpen, setIsOpen] = React.useState(true);
  const minPercError =
    errors[`dcaIndicators.${indicator.uuid}.minPercFromLast`] ?? null;

  const sliderValue = useMemo(() => {
    const numericValue = Number.parseFloat(
      String(indicator.minPercFromLast ?? '')
    );
    if (!Number.isFinite(numericValue)) {
      return clampStep(stepRangeMin);
    }
    return clampStep(numericValue);
  }, [clampStep, indicator.minPercFromLast, stepRangeMin]);

  // Per indicator level: widen the slider only as far as this level's own value
  // needs, so one deep level doesn't make the shallow ones undraggable.
  const stepSliderMax = useMemo(
    () =>
      resolveStepSliderMax(
        { min: stepRangeMin, max: stepRangeMax },
        indicator.minPercFromLast
      ),
    [stepRangeMin, stepRangeMax, indicator.minPercFromLast]
  );

  const minPercVariablePath = useMemo(
    () =>
      `indicators.${indicator.uuid}.minPercFromLast` as IndicatorsVarBindingPath,
    [indicator.uuid]
  );
  const { isBound: isMinPercVarBound } = useBotVarBinding(minPercVariablePath);

  const handleSliderChange = useCallback(
    (value: number | number[]) => {
      if (isMinPercVarBound) {
        return;
      }
      const numericValue = Array.isArray(value) ? value[0] : value;
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const normalized = clampStep(numericValue);
      onUpdateIndicator(
        indicator.uuid,
        'minPercFromLast',
        formatNumericInput(normalized, 2)
      );
    },
    [clampStep, indicator.uuid, isMinPercVarBound, onUpdateIndicator]
  );

  const handleNumberInputChange = useCallback(
    (value: string | number) => {
      if (isMinPercVarBound) {
        return;
      }

      if (value === '' || value === null) {
        onUpdateIndicator(indicator.uuid, 'minPercFromLast', '');
        return;
      }

      const trimmed = String(value).trim();
      // Allow incomplete numeric input like '.' or '1.' or '.5'
      const partialNumeric = /^-?\d*\.?\d*$/.test(trimmed);
      const parsed = Number.parseFloat(trimmed);
      if (!partialNumeric) {
        onUpdateIndicator(indicator.uuid, 'minPercFromLast', trimmed);
        return;
      }
      if (trimmed.endsWith('.')) {
        onUpdateIndicator(indicator.uuid, 'minPercFromLast', trimmed);
        return;
      }
      if (!Number.isFinite(parsed)) {
        onUpdateIndicator(indicator.uuid, 'minPercFromLast', trimmed);
        return;
      }
      const normalized = clampStep(parsed);
      onUpdateIndicator(
        indicator.uuid,
        'minPercFromLast',
        formatNumericInput(normalized, 2)
      );
    },
    [clampStep, indicator.uuid, isMinPercVarBound, onUpdateIndicator]
  );

  const applyMinPercVariable = useCallback(
    (variable: GlobalVariable | null) => {
      if (!variable) {
        return;
      }
      const numericValue = Number.parseFloat(String(variable.value ?? ''));
      if (!Number.isFinite(numericValue)) {
        return;
      }
      const normalized = clampStep(numericValue);
      onUpdateIndicator(
        indicator.uuid,
        'minPercFromLast',
        formatNumericInput(normalized, 2)
      );
    },
    [clampStep, indicator.uuid, onUpdateIndicator]
  );

  // Levels sit straight on the section's card surface, split by a hairline,
  // so the shared group editor renders exactly as it does in Deal start
  // (groups as muted fills). A filled level box would be a third nested
  // surface and hide the groups' fill (DESIGN_SYSTEM §2).
  return (
    <div className={index > 0 ? 'border-t border-border/60 pt-md' : undefined}>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <div className="flex items-center justify-between gap-sm">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-sm text-left"
              aria-label={`${isOpen ? 'Collapse' : 'Expand'} DCA ${index + 1}`}
            >
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform${isOpen ? '' : ' -rotate-90'}`}
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">
                  DCA {index + 1}
                </span>
                {!isOpen && summary ? (
                  <span className="block truncate text-xs text-muted-foreground">
                    {summary}
                  </span>
                ) : null}
              </span>
            </button>
          </CollapsibleTrigger>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onRemove(indicator.uuid)}
            aria-label={`Remove DCA ${index + 1}`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        <CollapsibleContent className="space-y-md pt-md">
      <div className="space-y-sm">
        <div className="grid gap-md md:grid-cols-[minmax(0,1fr)_220px] md:items-end">
          <div className="space-y-xs">
            <Label htmlFor={`min-perc-${indicator.uuid}`}>
              Minimum % from last filled order
            </Label>
            <Slider
              value={sliderValue}
              onChange={handleSliderChange}
              min={stepRangeMin}
              max={stepSliderMax}
              step={0.01}
              className="w-full"
              disabled={isMinPercVarBound}
            />
          </div>
          <FieldVariableBinding
            path={minPercVariablePath}
            varType="number"
            tooltip="Bind minimum %"
            variant="inline"
            className="w-full"
            contentClassName="w-full"
            onVariableSelected={applyMinPercVariable}
            onVariableResolved={applyMinPercVariable}
          >
            <NumberInput
              id={`min-perc-${indicator.uuid}`}
              value={indicator.minPercFromLast ?? ''}
              onChange={handleNumberInputChange}
              min={stepRangeMin}
              {...(typeof stepRangeMax === 'number' &&
              Number.isFinite(stepRangeMax)
                ? { max: stepRangeMax }
                : {})}
              step={0.01}
              precision={2}
              endAdornment={unitAdornment('%')}
              disabled={isMinPercVarBound}
              className={`w-full${minPercError ? ' border-destructive' : ''}`}
              showControls={false}
            />
          </FieldVariableBinding>
        </div>
        <p className="text-xs text-muted-foreground">{stepHelperMessage}</p>
      </div>

      {showVolumeOption && (
        <div className="space-y-sm">
          {futures && (
            <div className="space-y-xs">
              <Label>Order size reference</Label>
              <TerminalButtonStack
                value={orderSizeReference}
                onValueChange={(value) =>
                  updateFormData(
                    'orderSizeReference',
                    value as 'notional' | 'cost'
                  )
                }
                options={[
                  { value: 'notional', label: 'Notional Value' },
                  { value: 'cost', label: 'Cost' },
                ]}
              />
            </div>
          )}
          <DcaOrderSizingControl
            formData={formData}
            updateFormData={updateFormData}
            errors={errors}
            tradingContext={tradingContext}
            idPrefix={`technical-${indicator.uuid}`}
            label="DCA order amount"
            variablePath={`indicators.${indicator.uuid}.orderSize`}
            value={indicator.orderSize ?? ''}
            onValueChange={(next) =>
              onUpdateIndicator(indicator.uuid, 'orderSize', next)
            }
            onRefreshBalance={onRefreshBalances}
            showRefreshButton={canTriggerBalanceRefresh}
            mode={mode}
          />
        </div>
      )}

      {conditions}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
};

const CustomDCA: React.FC<DCASectionProps & { hideLevels?: boolean }> = ({
  formData,
  updateFormData,
  errors,
  tradingContext,
  terminalControls,
  updateFieldError,
  mode,
  projection,
  hideLevels = false,
}) => {
  const isComboBot = useMemo(() => formData.type === 'combo', [formData.type]);
  const { coordinates, setCoordinates } = useTradingTerminalUtils();
  const useTp = useBotFormSelector('useTp');
  const useMultiTp = useBotFormSelector('useMultiTp');
  const orderSizeType = useBotFormSelector('orderSizeType');
  const dcaCustom = useBotFormSelector('dcaCustom');
  const strategy = useBotFormSelector('strategy');
  const futures = useBotFormSelector('futures');
  const coinm = useBotFormSelector('coinm');
  const stepRange = tradingContext.ranges.step;
  const stepRangeMin = stepRange.min;
  const stepRangeMax = stepRange.max;

  const clampCustomStep = useCallback(
    (value: number): number => {
      const fallback = stepRangeMin;
      let normalized = Number.isFinite(value) ? value : fallback;
      if (normalized < stepRangeMin) {
        normalized = stepRangeMin;
      }
      if (typeof stepRangeMax === 'number' && Number.isFinite(stepRangeMax)) {
        normalized = Math.min(normalized, stepRangeMax);
      }
      return Math.round(normalized * 100) / 100;
    },
    [stepRangeMax, stepRangeMin]
  );

  const stepHelperMessage = useMemo(() => {
    const base = formatRange(stepRange, { unit: '%', precision: 2 });
    const reason = describeStepCeiling(stepRange);
    return reason ? `${base}. ${reason}` : base;
  }, [stepRange]);

  // Track last processed coordinates to prevent duplicate processing
  const lastProcessedCoordinatesRef = useRef<string | null>(null);
  const maybeContext = useOptionalBotFormState();
  const botVars = maybeContext?.botVars ?? null;
  const updateCustomOrder = useCallback(
    (id: string, field: keyof DCACustom, value: string) => {
      const d = dcaCustom || [];
      const orderIndex = d.findIndex((o) => o.uuid === id);
      if (orderIndex === -1) {
        updateFormData('dcaCustom', dcaCustom);
        return;
      }

      const updatedOrders = [...d];

      // Update the field
      updatedOrders[orderIndex] = {
        ...updatedOrders[orderIndex],
        [field]: value,
      };

      // If fixed price changed, try to compute the percent step from previous order
      if (field === 'fixed') {
        // Check if the step is bound to a variable; if so, don't override it
        const stepPath = `dcaCustom.${id}.step` as DCACustomVarBindingPath;
        const isStepVarBound = Boolean(
          botVars?.paths?.some((p: { path: string }) => p.path === stepPath)
        );

        if (!isStepVarBound) {
          const s = strategy;
          const prevOrder = d[orderIndex - 1];
          const prevPriceRaw = prevOrder?.fixed ?? tradingContext.latestPrice;
          const prevPrice = Number(prevPriceRaw ?? NaN);
          const newFixed = Number(value);

          if (
            Number.isFinite(prevPrice) &&
            Number.isFinite(newFixed) &&
            prevPrice !== 0
          ) {
            // For long: step = (prev - curr) / prev * 100
            // For short: step = (curr - prev) / prev * 100
            const rawStep =
              s === StrategyEnum.long
                ? (prevPrice - newFixed) / prevPrice
                : (newFixed - prevPrice) / prevPrice;
            const stepPerc = Math.abs(rawStep * 100);
            const clamped = clampCustomStep(stepPerc);
            updatedOrders[orderIndex].step = formatNumericInput(clamped, 2);
          }

          // Also consider whether we should update the next order's step if it already
          // has a fixed price. That ensures sliders update for orders below the one
          // we just updated when users set a nice price on an earlier order.
          const nextOrder = d[orderIndex + 1];
          if (nextOrder && nextOrder.fixed) {
            const nextStepPath =
              `dcaCustom.${nextOrder.uuid}.step` as DCACustomVarBindingPath;
            const isNextStepVarBound = Boolean(
              botVars?.paths?.some(
                (p: { path: string }) => p.path === nextStepPath
              )
            );

            if (!isNextStepVarBound) {
              const prevPriceForNext = newFixed;
              const nextFixed = Number(nextOrder.fixed);
              if (
                Number.isFinite(prevPriceForNext) &&
                Number.isFinite(nextFixed) &&
                prevPriceForNext !== 0
              ) {
                const rawStepNext =
                  s === StrategyEnum.long
                    ? (prevPriceForNext - nextFixed) / prevPriceForNext
                    : (nextFixed - prevPriceForNext) / prevPriceForNext;
                const nextStepPerc = Math.abs(rawStepNext * 100);
                const nextClamped = clampCustomStep(nextStepPerc);
                updatedOrders[orderIndex + 1] = {
                  ...updatedOrders[orderIndex + 1],
                  step: formatNumericInput(nextClamped, 2),
                };
              }
            }
          }
        }
      } else if (field === 'step') {
        // If the step changed, compute the fixed price for this order relative to previous order
        const fixedPath = `dcaDca.${id}.fixed` as DCACustomVarBindingPath;
        const isFixedVarBound = Boolean(
          botVars?.paths?.some((p: { path: string }) => p.path === fixedPath)
        );

        if (!isFixedVarBound) {
          const s = strategy;
          const prevOrder = d[orderIndex - 1];
          const prevPriceRaw = prevOrder?.fixed ?? tradingContext.latestPrice;
          const prevPrice = Number(prevPriceRaw ?? NaN);
          const stepPerc = Number(value);
          if (Number.isFinite(prevPrice) && Number.isFinite(stepPerc)) {
            const stepRatio = stepPerc / 100;
            const newFixed =
              s === StrategyEnum.long
                ? prevPrice * (1 - stepRatio)
                : prevPrice * (1 + stepRatio);
            if (Number.isFinite(newFixed) && newFixed > 0) {
              updatedOrders[orderIndex] = {
                ...updatedOrders[orderIndex],
                fixed: formatNumericInput(newFixed, 8),
              };
            }
          }
        }
      }

      updateFormData('dcaCustom', updatedOrders);
    },
    [
      strategy,
      dcaCustom,
      tradingContext.latestPrice,
      updateFormData,
      clampCustomStep,
      botVars,
    ]
  );

  // Handle chart picker coordinates for DCA orders
  useEffect(() => {
    if (!coordinates || !coordinates.pickerField) {
      return;
    }

    // Check if this is a DCA custom fixed field using the pickerField from coordinates
    const dcaMatch = coordinates.pickerField.match(/^dcaDca\.([^.]+)\.fixed$/);
    if (!dcaMatch) {
      return;
    }

    // Create a unique key for these coordinates to prevent duplicate processing
    const coordinatesKey = `${coordinates.pickerField}-${coordinates.time}-${coordinates.price}`;
    if (lastProcessedCoordinatesRef.current === coordinatesKey) {
      return; // Already processed these coordinates
    }

    const targetUuid = dcaMatch[1];
    const pickedPrice = coordinates.price;

    logger.infoCategory('DCA-ChartPicker', 'Applying picked price', {
      targetUuid,
      pickedPrice,
      pickerField: coordinates.pickerField,
    });

    // Find the order with this UUID
    const d = dcaCustom || [];
    const orderIndex = d.findIndex((o) => o.uuid === targetUuid);
    if (orderIndex === -1) {
      logger.warnCategory('DCA-ChartPicker', 'Order not found', { targetUuid });
      if (setCoordinates) {
        setCoordinates(null);
      }
      lastProcessedCoordinatesRef.current = null;
      return;
    }

    // Mark as processed BEFORE applying changes to prevent re-processing during render
    lastProcessedCoordinatesRef.current = coordinatesKey;

    // Update the order's fixed price (this also triggers step recomputation)
    updateCustomOrder(targetUuid, 'fixed', pickedPrice.toString());

    // Clear coordinates after processing (this will trigger effect again but will be blocked by ref check)
    if (setCoordinates) {
      setCoordinates(null);
    }
  }, [
    coordinates,
    setCoordinates,
    dcaCustom,
    updateFormData,
    updateCustomOrder,
  ]);

  const { currencyLabel, availableBalance } = useMemo(
    () =>
      resolveBaseOrderContext({
        currencyReference: orderSizeType ?? 'quote',
        strategy: strategy,
        futures: !!futures,
        coinm: !!coinm,
        aggregatedBalances: tradingContext.aggregatedBalances,
        ...(tradingContext.baseAsset
          ? { baseAsset: tradingContext.baseAsset }
          : {}),
        ...(tradingContext.quoteAsset
          ? { quoteAsset: tradingContext.quoteAsset }
          : {}),
        ...(typeof tradingContext.latestPrice === 'number'
          ? { latestPrice: tradingContext.latestPrice }
          : {}),
      }),
    [
      strategy,
      orderSizeType,
      tradingContext.aggregatedBalances,
      tradingContext.baseAsset,
      tradingContext.quoteAsset,
      tradingContext.latestPrice,
      futures,
      coinm,
    ]
  );

  const {
    summary: { refresh: balanceRefresh },
  } = terminalControls;

  const { canTriggerBalanceRefresh, handleRefreshBalances } = balanceRefresh;

  // Shared deal overview data and summary for the stats boxes
  const {
    summary: dealOverviewSummary,
    ordersOverride,
    liquidation: ladderLiquidation,
    fundsBoxes,
  } = useDcaOverviewSource(mode, projection, tradingContext);
  const showTpLines = useTp === true || useMultiTp === true;

  const addCustomOrder = () => {
    const newOrder: DCACustom = {
      uuid: `dca-custom-${Date.now()}`,
      step: '1',
      size: '10',
    };
    const updatedCustom = [...(dcaCustom || []), newOrder];
    updateFormData('dcaCustom', updatedCustom);
  };

  const removeCustomOrder = useCallback(
    (id: string) => {
      const updatedCustom = (dcaCustom || []).filter(
        (order) => order.uuid !== id
      );
      updateFormData('dcaCustom', updatedCustom);
    },
    [dcaCustom, updateFormData]
  );

  return (
    <>
      {!hideLevels && (
        <SettingsRow name="DCA targets" colSpan="full" className="space-y-0!">
          {(dcaCustom || []).length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No custom DCA orders
            </div>
          ) : (
            <MasonryLayout
              gap={16}
              containerBreakpoints={{
                default: 1,
                640: 2,
                1024: 3,
              }}
            >
              {(dcaCustom || []).map((order, index) => (
                <CustomDcaOrderRow
                  key={order.uuid}
                  order={order}
                  index={index}
                  formData={formData}
                  updateFormData={updateFormData}
                  errors={errors}
                  tradingContext={tradingContext}
                  availableBalance={availableBalance}
                  currencyLabel={currencyLabel}
                  stepRangeMin={stepRangeMin}
                  stepRangeMax={stepRangeMax}
                  stepHelperMessage={stepHelperMessage}
                  clampStep={clampCustomStep}
                  onRemove={removeCustomOrder}
                  onUpdateOrder={updateCustomOrder}
                  canTriggerBalanceRefresh={canTriggerBalanceRefresh}
                  onRefreshBalances={handleRefreshBalances}
                  updateFieldError={updateFieldError}
                  mode={mode}
                />
              ))}
            </MasonryLayout>
          )}
          <div className="flex items-center justify-between mb-3">
            <Button
              variant="outline"
              size="sm"
              onClick={addCustomOrder}
              className="w-full"
            >
              Add DCA Order
            </Button>
          </div>
        </SettingsRow>
      )}

      <DcaExecutionRow />

      <SettingsLoadMore id="dca-custom-volume-advanced" title="More Settings">
        <SettingsRow
          colSpan="full"
          className="space-y-0!"
          contentClassName="gap-md"
        >
          <SmartOrdersControl
            idPrefix="custom"
            updateFormData={updateFormData}
            errors={errors}
            tradingContext={tradingContext}
          />
        </SettingsRow>
      </SettingsLoadMore>

      {/* Deal overview as a SettingsRow with tabs in trailing */}
      <Tabs
        defaultValue={isComboBot ? 'table' : 'graph'}
        className="h-full flex flex-col"
      >
        <SettingsRow
          name="DCA overview"
          colSpan="full"
          trailing={
            <TabsList>
              {!isComboBot && <TabsTrigger value="graph">Graph</TabsTrigger>}
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-[1fr,260px] gap-md items-start">
            <div className="rounded-md overflow-hidden min-h-80 sm:min-h-[420px]">
              {!isComboBot && (
                <TabsContent value="graph">
                  <DealOverviewGraphTab
                    className="h-full w-full"
                    full
                    showTpLines={showTpLines}
                    orders={ordersOverride}
                    liquidation={ladderLiquidation}
                  />
                </TabsContent>
              )}
              <TabsContent value="table" className="h-full">
                <DealOverviewTableTab
                  className="h-full w-full"
                  widgetId="dca-settings-deal-overview-table"
                  orders={ordersOverride}
                  liquidation={ladderLiquidation}
                />
              </TabsContent>
            </div>

            <div className="md:pt-0">
              <StatsBoxes
                wrap
                boxes={[
                  {
                    title: 'Coverage',
                    value: `${dealOverviewSummary.coverage}%`,
                    icon: <TrendingDown className="w-4 h-4" />,
                  },
                  {
                    title: 'Avg Down Power',
                    value: `${parseFloat(dealOverviewSummary.avgDownPower || '0').toFixed(1)}%`,
                    icon: <TrendingUp className="w-4 h-4" />,
                  },
                  ...fundsBoxes,
                ]}
              />
            </div>
          </div>
        </SettingsRow>
      </Tabs>
    </>
  );
};

// The section reads the form from the store; hosts may still pass the rest.
export const DCASettings: React.FC<Partial<DCASettingsProps>> = ({
  onUpdateBalances,
}) => {
  const {
    formData,
    updateFormData,
    errors,
    setErrors: setFormErrors,
    mode,
  } = useTrackedBotFormState();
  const useDca = useBotFormSelector('useDca');
  const dcaCondition = useBotFormSelector('dcaCondition');
  // Pass `bot` so the trading context falls back to the bot's saved symbol
  // when `formData.pairMetadata` is empty — happens in the readonly bot-view
  // dialog where ReadOnlyBotForm seeds an empty `pairMetadata` (no exchange
  // query runs). Without this fallback, `tradingContext.quoteAsset` is
  // undefined and every DCA order amount field's coin icon defaults to USDT
  // even on bots whose pair is e.g. BTC-USDC. Strategy Settings already does
  // this — DCA Settings needs the same treatment. The hook only reads
  // `bot.symbol[0].value.{baseAsset, quoteAsset}`, which exists on all bot
  // variants — the cast just satisfies the hook's narrower DcaBot type.
  const { bot: queryBot } = useBotFormQuery();
  const tradingContext = useDcaTradingContext(formData, {
    bot: (queryBot ?? null) as DcaBot | null,
  });

  // In the read-only settings view there's no live form store feeding the DCA
  // overview, so project the saved bot directly and render the stats / table /
  // graph from it. Disabled (null) in create/edit, where the store is the
  // source of truth.
  const projection = useBotDcaProjection(
    mode === 'settings-readonly'
      ? (queryBot as unknown as Parameters<typeof useBotDcaProjection>[0])
      : null
  );

  const terminalControls = useTerminalControls({
    formData,
    tradingContext,
    updateFormData,
    ...(typeof onUpdateBalances === 'function' ? { onUpdateBalances } : {}),
  });

  const updateFieldError = useCallback(
    (field: keyof BotFormErrors, message?: string) => {
      setFormErrors((previous) => {
        if (!message) {
          if (!(field in previous)) {
            return previous;
          }
          const { [field]: _removed, ...rest } = previous;
          return rest;
        }

        if (previous[field] === message) {
          return previous;
        }

        return {
          ...previous,
          [field]: message,
        };
      });
    },
    [setFormErrors]
  );

  const renderDCATypeContent = () => {
    const sharedProps: DCASectionProps = {
      formData,
      updateFormData,
      errors,
      tradingContext,
      terminalControls,
      updateFieldError,
      mode,
      projection,
    };
    switch (dcaCondition) {
      case DCAConditionEnum.indicators:
        // A deal has no indicators of its own (the deal update carries no
        // `indicators`), so there is nothing to edit; the selector says so.
        return isDealEdit ? null : <TechnicalIndicatorsDCA {...sharedProps} />;
      case DCAConditionEnum.custom:
        // Bulk edit: one ladder would overwrite every selected deal's own,
        // across pairs with different prices and quote coins.
        return <CustomDCA {...sharedProps} hideLevels={isDealMassEdit} />;
      case DCAConditionEnum.percentage:
      default:
        return <ScaledDCA {...sharedProps} />;
    }
  };

  const isComboBot = useMemo(
    () => formData.type === BotTypesEnum.combo,
    [formData.type]
  );

  const isDealEdit = useMemo(
    () => mode === 'deal-edit' || mode === 'deal-mass-edit',
    [mode]
  );
  const isDealMassEdit = mode === 'deal-mass-edit';

  // Deal edit: Scaled and Custom are deal settings (dcaCondition + dcaCustom);
  // indicator DCA is not (a deal has no indicators of its own), so Indicators
  // is a tab only while it is the deal's type. A type the deal opened with
  // stays a tab after switching away, so the user can switch back.
  const [dealTypesSeen, setDealTypesSeen] = React.useState<DCAConditionEnum[]>(
    []
  );
  useEffect(() => {
    if (isDealEdit && dcaCondition && !dealTypesSeen.includes(dcaCondition)) {
      setDealTypesSeen((prev) => [...prev, dcaCondition]);
    }
  }, [isDealEdit, dcaCondition, dealTypesSeen]);
  // The engine applies a bot's ATR/ADR spacing to all its deals' levels
  // (`scaleAr` is a bot flag), so a Custom ladder on such a deal would be
  // re-priced off ATR/ADR. Read the seed too: the form resets `scaleDcaType`
  // to percentage on edits while the type isn't Scaled.
  const scaleDcaType = useBotFormSelector('scaleDcaType');
  const seedScaleDcaType =
    formData.originalBot?.type === BotTypesEnum.dca
      ? formData.originalBot.settings.scaleDcaType
      : undefined;
  const isArSpaced = [scaleDcaType, seedScaleDcaType].some(
    (t) => t === ScaleDcaTypeEnum.atr || t === ScaleDcaTypeEnum.adr
  );
  const dcaTypeTabs = useMemo(() => {
    if (!isDealEdit) {
      return [
        DCAConditionEnum.percentage,
        DCAConditionEnum.indicators,
        DCAConditionEnum.custom,
      ];
    }
    const canPickCustom = !isDealMassEdit && !isArSpaced;
    return [
      DCAConditionEnum.percentage,
      ...(dealTypesSeen.includes(DCAConditionEnum.indicators)
        ? [DCAConditionEnum.indicators]
        : []),
      ...(canPickCustom || dealTypesSeen.includes(DCAConditionEnum.custom)
        ? [DCAConditionEnum.custom]
        : []),
    ];
  }, [isDealEdit, isDealMassEdit, isArSpaced, dealTypesSeen]);
  const dcaTypeTooltip = isDealEdit
    ? [
        "How this deal places its DCA orders. Indicator DCA can't be set per deal; change it in the bot's settings.",
        isArSpaced
          ? "Custom isn't available while the bot spaces DCA orders by ATR/ADR."
          : null,
        isDealMassEdit ? 'Custom levels are edited one deal at a time.' : null,
      ]
        .filter(Boolean)
        .join(' ')
    : 'Choose how the bot generates and manages DCA orders.';

  // Rows for a deal switching to Custom with none: the ladder it last had in
  // this drawer, else its Scaled ladder converted so no level moves.
  const dcaCustom = useBotFormSelector('dcaCustom');
  const ordersCount = useBotFormSelector('ordersCount');
  const step = useBotFormSelector('step');
  const stepScale = useBotFormSelector('stepScale');
  const volumeScale = useBotFormSelector('volumeScale');
  const orderSize = useBotFormSelector('orderSize');
  const strategy = useBotFormSelector('strategy');
  const lastCustomRowsRef = useRef<DCACustom[] | null>(null);
  useEffect(() => {
    if (dcaCondition === DCAConditionEnum.custom && dcaCustom?.length) {
      lastCustomRowsRef.current = dcaCustom;
    }
  }, [dcaCondition, dcaCustom]);
  const handleDcaTypeChange = useCallback(
    (value: string) => {
      updateFormData('dcaCondition', value);
      if (
        mode !== 'deal-edit' ||
        value !== DCAConditionEnum.custom ||
        (dcaCustom?.length ?? 0) > 0
      ) {
        return;
      }
      const rows =
        lastCustomRowsRef.current ??
        buildCustomRowsFromScaledLadder({
          ordersCount,
          step,
          stepScale,
          volumeScale,
          orderSize,
          strategy,
        });
      if (rows.length > 0) {
        updateFormData('dcaCustom', rows);
      }
    },
    [
      updateFormData,
      mode,
      dcaCustom,
      ordersCount,
      step,
      stepScale,
      volumeScale,
      orderSize,
      strategy,
    ]
  );

  if (!useDca) {
    return null;
  }

  const dcaTypeLabels: Partial<Record<DCAConditionEnum, string>> = {
    [DCAConditionEnum.percentage]: 'Scaled',
    [DCAConditionEnum.indicators]: 'Indicators',
    [DCAConditionEnum.custom]: 'Custom',
  };

  return (
    <>
      {!isComboBot && !(isDealEdit && formData.terminal) && (
        <SettingsRow
          name="DCA type"
          tooltip={dcaTypeTooltip}
          tooltipURL="/help/dca-mode"
        >
          <Tabs
            // A bulk edit of deals with different types selects no tab.
            value={
              dcaCondition ||
              (isDealMassEdit ? '' : DCAConditionEnum.percentage)
            }
            onValueChange={handleDcaTypeChange}
            className="w-full"
          >
            <TabsList className="w-full">
              {dcaTypeTabs.map((type) => (
                <TabsTrigger key={type} value={type} className="flex-1">
                  {dcaTypeLabels[type]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </SettingsRow>
      )}

      {!isComboBot && (
        <DcaVolumeBasedOnSettings
          updateFormData={updateFormData}
          tradingContext={tradingContext}
          isDealEdit={isDealEdit}
        />
      )}

      <div className="col-span-full space-y-md">{renderDCATypeContent()}</div>

      {dcaCondition !== DCAConditionEnum.custom && <DcaExecutionRow />}
    </>
  );
};
