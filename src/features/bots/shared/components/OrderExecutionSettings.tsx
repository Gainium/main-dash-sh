import { Badge } from '@/components/ui/badge';
import { FieldVariableBinding } from '@/components/ui/field-variable-binding';
import { Label } from '@/components/ui/label';
import { NumberInput } from '@/components/ui/number-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import SettingsRow, {
  SettingsRowSurface,
} from '@/components/widgets/shared/SettingsRow';
import { useExitExecution } from '@/features/bots/shared/hooks/useExitExecution';
import { useTrailingBeta } from '@/features/bots/shared/hooks/useTrailingBeta';
import { useHedgeBotFormOptional } from '@/contexts/bots/form/HedgeBotFormProvider';
import useBotVarBinding from '@/hooks/bots/global-variables/useBotVarBinding';
import type { GlobalVariable } from '@/types/globalVariables';
import { unitAdornment } from '@/features/bots/shared/utils/unit-adornment';
import {
  EXECUTION_LIMITS,
  trailPercLimits,
  availableExecutionModes,
  availableSliceModes,
  limitTimeoutSupported,
  type ExecutionModeContext,
  fitSliceMode,
  EXECUTION_MODE_DEFAULTS,
  EXECUTION_MODE_LABELS,
  fitExecutionToModes,
  normalizeExecution,
  summarizeExecution,
  describeFunds,
  pickTrail,
  TRAIL_DEFAULTS,
  trailingAvailable,
  trailingBetaGated,
  trailingExecutionModes,
  triggerFromCloseCondition,
  type ExecutionMode,
  type ExecutionTrigger,
  type ExecutionStage,
  type OrderExecution,
} from '@/types/orderExecution';
import {
  useBotFormSelector,
  useBotFormTopLevelSelector,
} from '@/contexts/bots/form/BotFormProvider';
import { ChevronDown, Info } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import React from 'react';

export const ORDER_EXECUTION_HELP_URL = '/help/order-execution';

/** Trailing take profit / stop loss are set in the execution block, not in More settings. */
export const TRAILING_IN_EXECUTION_BLOCK = true;

const STAGE_NAMES: Record<ExecutionStage, string> = {
  entry: 'Base order execution',
  dca: 'DCA order execution',
  tp: 'Take profit execution',
  sl: 'Stop loss execution',
  close: 'Close execution',
  addFunds: 'Order type',
  reduceFunds: 'Order type',
};

const STAGE_TOOLTIPS: Record<ExecutionStage, string> = {
  entry:
    'How the base order is placed when a deal starts. Market fills immediately. Limit waits at the price when the deal started. Chasing limit follows the price until it fills. Split order places a large base order in several smaller orders.',
  dca: 'How DCA orders are placed. Market fills when price reaches the DCA level. Limit rests in the order book at the DCA level.',
  tp: 'How the order that closes the deal is placed once take profit triggers. Market fills immediately. Limit waits at the take profit price. Chasing limit follows the price until it fills. Split order closes a large position in several smaller orders.',
  sl: 'How the order that closes the deal is placed once stop loss triggers. Market fills immediately. Chasing limit places a limit at the current price and follows the price until it fills. Split order closes a large position in several smaller orders.',
  close:
    'How the order that closes the deal is placed. Market fills immediately. Chasing limit follows the price until it fills. Split order closes a large position in several smaller orders.',
  addFunds:
    'How the funds are added. Market fills immediately. Limit waits at your price until it fills. Chasing limit follows the price until it fills. Split order adds a large amount in several smaller orders.',
  reduceFunds:
    'How the funds are withdrawn. Market fills immediately. Limit waits at your price until it fills.',
};

const SLICE_MODE_LABELS = {
  limit: 'Limit at the trigger price',
  chase: 'Chasing limit',
  market: 'Market',
} as const;

/** First sentence of the Trailing tooltip: what trailing does at this stage. */
const TRAILING_SUBTITLE: Record<ExecutionStage, (low: boolean) => string> = {
  entry: (low) =>
    `When a deal is due to start, follow price ${low ? 'down and buy when it turns back up' : 'up and sell when it turns back down'}.`,
  dca: (low) =>
    `When a DCA level is reached, follow price ${low ? 'down and buy when it turns back up' : 'up and sell when it turns back down'}.`,
  addFunds: (low) =>
    `Follow price ${low ? 'down and add when it turns back up' : 'up and add when it turns back down'}.`,
  reduceFunds: (low) =>
    `Follow price ${low ? 'down and withdraw when it turns back up' : 'up and withdraw when it turns back down'}.`,
  tp: (low) =>
    `Once the take profit is reached, follow price ${low ? 'down and close when it turns back up' : 'up and close when it turns back down'}.`,
  sl: (low) =>
    `The stop follows price ${low ? 'down' : 'up'} at your stop loss distance and never moves back.`,
  close: () => '',
};

const TOOLTIPS = {
  enterMarketTimeout:
    'If the limit order is still not filled after this many seconds, it is cancelled and the rest is executed at market. For an order resting at a price level, the count starts at its first partial fill, so a partly filled order does not stay open forever. 0 keeps the order open until it fills.',
  repriceSec:
    'A chasing limit is cancelled and placed again at the current price at this interval, so it follows the market instead of being left behind.',
  maxChasePerc:
    'The furthest a chasing limit is moved from the price at which the exit triggered. It never follows the price beyond this. 0 means no cap.',
  slices:
    'The order is sent in this many equal parts. Split order is slower than a single order: use it only for large orders on low-liquidity pairs, where one order would fill far from the trigger price.',
  pace: 'One at a time keeps a single slice on the order book and places the next one after it fills (iceberg). On a timer places a new slice at a fixed interval, whether or not the previous one filled (TWAP).',
  sliceInterval:
    'Time between slices. It gives the order book time to refill before the next slice is placed.',
  sliceMode:
    'How each slice is placed. Nothing rests in the order book before the trigger. With a price-level trigger, limit slices are placed at the trigger price once price reaches it. With a signal trigger or a stop loss, slices start when the trigger fires, as a chasing limit or at market.',
  floorPerc:
    'How far price may move against the exit trigger while slices are still being placed. 0 means no floor.',
  onFloor:
    'What split order does when price moves past the price floor: pause until price comes back, or execute the rest at market.',
  trailing:
    'Trailing follows the price instead of acting at once. From its start point the bot tracks the best price reached; a trigger price follows it at the trailing distance and never moves back. When price turns back to the trigger price, the order is sent the way chosen below.',
  trailPerc: (low: boolean) =>
    low
      ? 'How far above the lowest price the trigger price follows. Smaller follows the bottom more closely but can fire on a small bounce.'
      : 'How far below the highest price the trigger price follows. Smaller keeps more of the move but can fire on a small dip.',
  slTrailPerc:
    'A trailing stop follows the best price at your stop loss distance. Change it in the stop loss % above.',
  trailExpire:
    'How long the bot keeps trailing before giving up. 0 means no time limit.',
  trailBreakEven:
    'It never closes below break-even: if profit falls back to break-even before the trail fires, the trail resets and waits for the take profit again.',
  trailNoLimit:
    'Limit is not offered while trailing: the order is sent when price turns, so there is no price to rest at in advance.',
  comboTrailing:
    "Trailing follows the deal's net profit instead of closing at once. Once the take profit is reached, the grid keeps trading and the bot tracks the highest net profit reached. When profit falls back by the trailing distance, the grid is cancelled and the deal closes the way chosen below.",
  comboTrailPerc:
    "How far the deal's net profit may fall from its highest point, in percentage points, before the deal closes. With a peak of 4.5% and 1%, it closes at 3.5%. Smaller keeps more of the profit but can close on a small dip.",
};

/** Combo take profit trails the deal's net profit (spec 408 §6.3). */
const COMBO_TP_SUBTITLE =
  "Once the take profit is reached, keep the grid trading, follow the deal's profit up and close when it falls back.";

interface FieldProps {
  label: string;
  tooltip?: string;
  children: React.ReactNode;
}

const Field: React.FC<FieldProps> = ({ label, tooltip, children }) => (
  <div className="flex flex-col gap-1 @[420px]:flex-row @[420px]:items-center @[420px]:justify-between @[420px]:gap-sm">
    <div className="flex items-center gap-xs">
      <Label className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      {tooltip ? (
        <Tooltip tooltip={tooltip} side="right">
          <InfoIcon />
        </Tooltip>
      ) : null}
    </div>
    <div className="w-full @[420px]:w-44">{children}</div>
  </div>
);

interface NumFieldProps {
  value: number | undefined;
  onChange: (value: number) => void;
  unit: string;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
}

const NumField: React.FC<NumFieldProps> = ({
  value,
  onChange,
  unit,
  min,
  max,
  step = 1,
  disabled,
}) => (
  <NumberInput
    value={value ?? ''}
    onChange={(raw) => {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        onChange(Math.min(max, Math.max(min, n)));
      }
    }}
    min={min}
    max={max}
    step={step}
    showControls={false}
    disabled={disabled}
    className="w-full"
    endAdornment={unitAdornment(unit)}
  />
);

interface ChoiceProps<T extends string> {
  value: T | undefined;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

const Choice = <T extends string>({
  value,
  options,
  onChange,
  disabled,
}: ChoiceProps<T>) => (
  <Select
    value={value}
    onValueChange={(v) => onChange(v as T)}
    disabled={disabled}
  >
    <SelectTrigger className="w-full">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {options.map((o) => (
        <SelectItem key={o.value} value={o.value}>
          {o.label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

export interface OrderExecutionSettingsProps {
  stage: ExecutionStage;
  value: OrderExecution;
  onChange: (value: OrderExecution) => void;
  /** Overrides the row title (e.g. inside a dialog). */
  name?: string;
  /** Overrides the row tooltip (a stage used for another trigger). */
  tooltip?: string;
  disabled?: boolean;
  className?: string;
  colSpan?: 1 | 2 | 3 | 'full';
  /** What starts the exit; changes when a limit order is placed. */
  trigger?: ExecutionTrigger;
  /** Bot facts that narrow the offered modes to what the engine executes. */
  modeContext?: ExecutionModeContext;
  /** Render without the SettingsRow wrapper (dialogs supply their own). */
  bare?: boolean;
  /** A limit placed at this price instead of the current one (manual close). */
  limitPrice?: number;
  /** Extra fields shown right under the mode tabs, above the mode's own fields (manual close). */
  beforeFields?: React.ReactNode;
  /**
   * The order waits in the bot until price reaches this, then runs with the
   * chosen mode (add / reduce funds). Changes the summary's "when".
   */
  triggerPrice?: number;
  /** Short bot: trailing entries follow price up, exits follow it down. */
  short?: boolean;
  /** Stop loss distance in %, shown as the trailing stop's distance. */
  slPerc?: number;
  /** Offer the Trailing switch (bot form and add / reduce funds). */
  offerTrailing?: boolean;
  /**
   * Bot form only: wraps the trailing distance input (take profit: the global
   * variable binding of `trailingTpPerc`); `bound` locks the input.
   */
  trailPercBinding?: {
    wrap: (input: React.ReactNode) => React.ReactNode;
    bound: boolean;
  };
  /** Trailing is offered but cannot be switched on now; shown under the switch. */
  trailingLockedReason?: string;
}

/**
 * The one control for how an exit order executes. Used by take profit,
 * stop loss, manual close and bot stop so all of them behave and read the same.
 */
export const OrderExecutionSettings: React.FC<OrderExecutionSettingsProps> = ({
  stage,
  value,
  onChange,
  name,
  tooltip,
  disabled,
  className,
  colSpan,
  trigger = 'level',
  modeContext = {},
  bare,
  limitPrice,
  beforeFields,
  triggerPrice,
  short,
  slPerc,
  offerTrailing,
  trailingLockedReason,
  trailPercBinding,
}) => {
  const trailBeta = useTrailingBeta();
  const betaGated = trailingBetaGated(stage, !!modeContext.isCombo);
  // A gated part already on stays visible so it can be switched off.
  const canTrail =
    !!offerTrailing &&
    trailingAvailable(stage, trigger, modeContext) &&
    (!betaGated || trailBeta.allowed || !!value.trail);
  // Combo take profit trails the deal's net profit, not the price.
  const comboTp = !!modeContext.isCombo && stage === 'tp';
  const trailing = canTrail && !!value.trail && !trailingLockedReason;
  const modes = trailing
    ? trailingExecutionModes(stage, modeContext)
    : availableExecutionModes(stage, trigger, modeContext);
  // While trailing nothing rests before the trigger: slices start when it fires.
  const sliceTrigger: ExecutionTrigger = trailing ? 'start' : trigger;
  const showTimeout = limitTimeoutSupported(stage, trigger, modeContext);
  const fitted = {
    ...fitSliceMode(
      normalizeExecution(fitExecutionToModes(value, modes)),
      sliceTrigger,
      stage
    ),
    ...pickTrail(value),
    ...(trailing ? {} : { trail: false }),
  };
  // A chasing stop loss must end at market: without a timeout, a fast drop past
  // the max chase would leave the position open.
  const current =
    stage === 'sl' && fitted.mode === 'chase' && !(fitted.timeoutSec ?? 0)
      ? {
          ...fitted,
          timeoutSec: EXECUTION_MODE_DEFAULTS.chase.timeoutSec ?? 35,
        }
      : fitted;
  const timeoutMin = stage === 'sl' ? 1 : EXECUTION_LIMITS.timeoutSec.min;
  const set = (patch: Partial<OrderExecution>) =>
    onChange({ ...current, ...patch });

  const setMode = (mode: ExecutionMode) => {
    if (mode === current.mode) {
      return;
    }
    // Keep chase parameters when moving between chase and split.
    const carry =
      current.mode === 'chase' || current.mode === 'split'
        ? {
            repriceSec: current.repriceSec,
            maxChasePerc: current.maxChasePerc,
          }
        : {};
    // A stop loss must not stall in a falling market: finish at market by default.
    const stageDefaults = {
      ...(stage === 'sl' && mode === 'split'
        ? { onFloor: 'market' as const }
        : {}),
      ...(mode === 'split'
        ? { sliceMode: availableSliceModes(sliceTrigger, stage)[0] }
        : {}),
    };
    onChange(
      normalizeExecution({
        ...EXECUTION_MODE_DEFAULTS[mode],
        ...stageDefaults,
        ...carry,
        ...pickTrail(current),
        mode,
      })
    );
  };

  const enterMarketTimeoutField = (
    <Field label="Enter market timeout" tooltip={TOOLTIPS.enterMarketTimeout}>
      <NumField
        value={current.timeoutSec}
        onChange={(v) => set({ timeoutSec: v })}
        unit="sec"
        {...EXECUTION_LIMITS.timeoutSec}
        min={timeoutMin}
        disabled={disabled}
      />
    </Field>
  );

  const chaseFields = (
    <>
      <Field label="Re-price every" tooltip={TOOLTIPS.repriceSec}>
        <NumField
          value={current.repriceSec}
          onChange={(v) => set({ repriceSec: v })}
          unit="sec"
          {...EXECUTION_LIMITS.repriceSec}
          disabled={disabled}
        />
      </Field>
      <Field label="Max chase" tooltip={TOOLTIPS.maxChasePerc}>
        <NumField
          value={current.maxChasePerc}
          onChange={(v) => set({ maxChasePerc: v })}
          unit="%"
          step={0.05}
          {...EXECUTION_LIMITS.maxChasePerc}
          disabled={disabled}
        />
      </Field>
    </>
  );

  const low =
    (stage === 'entry' || stage === 'dca' || stage === 'addFunds') !== !!short;
  const canExpire =
    stage === 'entry' || stage === 'addFunds' || stage === 'reduceFunds';
  const expireHours = (current.trailExpireMin ?? 0) / 60;
  const setTrail = (on: boolean) => {
    const next: OrderExecution = on
      ? { ...TRAIL_DEFAULTS, ...current, trail: true }
      : { ...current, trail: false };
    const allowed = on
      ? trailingExecutionModes(stage, modeContext)
      : availableExecutionModes(stage, trigger, modeContext);
    onChange(
      allowed.includes(next.mode)
        ? next
        : { ...EXECUTION_MODE_DEFAULTS.market, ...pickTrail(next) }
    );
  };
  // Trailing and "How will it work?" sit one and two steps above whatever
  // surface holds the block (bot form panel or a dialog), so in dark mode they
  // use a white tint rather than a fixed surface colour.
  const trailingSwitch = canTrail ? (
    <div
      data-slot="execution-trailing"
      className="rounded-lg border border-border/60 bg-card p-sm shadow-md dark:bg-white/[0.04] dark:shadow-black/30"
    >
      <div className="flex items-start justify-between gap-sm">
        <div className="space-y-0.5">
          <div className="flex items-center gap-xs">
            <Label
              htmlFor={`trailing-${stage}`}
              className="text-sm font-medium"
            >
              Trailing
            </Label>
            {betaGated && trailBeta.beta && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                Beta
              </Badge>
            )}
            <Tooltip
              tooltip={[
                comboTp ? COMBO_TP_SUBTITLE : TRAILING_SUBTITLE[stage](low),
                comboTp ? TOOLTIPS.comboTrailing : TOOLTIPS.trailing,
                stage === 'tp' ? TOOLTIPS.trailBreakEven : '',
                availableExecutionModes(stage, trigger, modeContext).includes(
                  'limit'
                )
                  ? TOOLTIPS.trailNoLimit
                  : '',
              ]
                .filter(Boolean)
                .join(' ')}
              side="right"
            >
              <InfoIcon />
            </Tooltip>
          </div>
        </div>
        {trailingLockedReason ? (
          <Tooltip tooltip={trailingLockedReason} side="left">
            <span className="inline-flex" data-slot="execution-trailing-locked">
              <Switch
                id={`trailing-${stage}`}
                size="sm"
                checked={false}
                disabled
              />
            </span>
          </Tooltip>
        ) : (
          <Switch
            id={`trailing-${stage}`}
            size="sm"
            checked={trailing}
            onCheckedChange={setTrail}
            disabled={disabled}
          />
        )}
      </div>
      {trailing ? (
        <div className="mt-sm space-y-sm">
          {stage === 'sl' ? (
            slPerc ? (
              <Field label="Trailing distance" tooltip={TOOLTIPS.slTrailPerc}>
                <div className="flex h-9 items-center text-sm text-muted-foreground">
                  {`${slPerc}%`}
                </div>
              </Field>
            ) : null
          ) : (
            <Field
              label="Trailing distance"
              tooltip={
                comboTp ? TOOLTIPS.comboTrailPerc : TOOLTIPS.trailPerc(low)
              }
            >
              {(trailPercBinding?.wrap ?? ((n: React.ReactNode) => n))(
                <NumField
                  value={current.trailPerc}
                  onChange={(v) => set({ trailPerc: v })}
                  unit="%"
                  step={0.1}
                  {...trailPercLimits(comboTp)}
                  disabled={disabled || !!trailPercBinding?.bound}
                />
              )}
            </Field>
          )}
          {canExpire ? (
            <Field label="Give up after" tooltip={TOOLTIPS.trailExpire}>
              <NumField
                value={expireHours}
                onChange={(v) => set({ trailExpireMin: Math.round(v * 60) })}
                unit="hours"
                min={0}
                max={168}
                step={1}
                disabled={disabled}
              />
            </Field>
          ) : null}
          {canExpire && (current.trailExpireMin ?? 0) > 0 ? (
            <Field label="When time runs out">
              <Choice
                value={current.trailOnExpire}
                options={[
                  {
                    value: 'cancel',
                    label: stage === 'entry' ? 'Cancel the deal' : 'Cancel',
                  },
                  { value: 'market', label: 'Send at market' },
                ]}
                onChange={(v) => set({ trailOnExpire: v })}
                disabled={disabled}
              />
            </Field>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : null;

  const splitFields = (
    <>
      <Field label="Slices" tooltip={TOOLTIPS.slices}>
        <NumField
          value={current.slices}
          onChange={(v) => set({ slices: Math.round(v) })}
          unit="slices"
          {...EXECUTION_LIMITS.slices}
          disabled={disabled}
        />
      </Field>
      <Field label="Pace" tooltip={TOOLTIPS.pace}>
        <Choice
          value={current.pace}
          options={[
            { value: 'iceberg', label: 'One at a time' },
            { value: 'twap', label: 'On a timer' },
          ]}
          onChange={(v) => set({ pace: v })}
          disabled={disabled}
        />
      </Field>
      <Field
        label={current.pace === 'twap' ? 'Interval' : 'Pause between slices'}
        tooltip={TOOLTIPS.sliceInterval}
      >
        <NumField
          value={current.sliceIntervalSec}
          onChange={(v) => set({ sliceIntervalSec: v })}
          unit="sec"
          {...EXECUTION_LIMITS.sliceIntervalSec}
          disabled={disabled}
        />
      </Field>
      <Field label="Each slice" tooltip={TOOLTIPS.sliceMode}>
        <Choice
          value={current.sliceMode}
          options={availableSliceModes(trigger, stage).map((m) => ({
            value: m,
            label: SLICE_MODE_LABELS[m],
          }))}
          onChange={(v) => set({ sliceMode: v })}
          disabled={disabled}
        />
      </Field>
      {current.sliceMode === 'chase' ? chaseFields : null}
      <Field label="Price floor" tooltip={TOOLTIPS.floorPerc}>
        <NumField
          value={current.floorPerc}
          onChange={(v) => set({ floorPerc: v })}
          unit="%"
          step={0.1}
          {...EXECUTION_LIMITS.floorPerc}
          disabled={disabled}
        />
      </Field>
      {(current.floorPerc ?? 0) > 0 ? (
        <Field label="Past the floor" tooltip={TOOLTIPS.onFloor}>
          <Choice
            value={current.onFloor}
            options={[
              { value: 'pause', label: 'Pause and wait' },
              { value: 'market', label: 'Execute the rest at market' },
            ]}
            onChange={(v) => set({ onFloor: v })}
            disabled={disabled}
          />
        </Field>
      ) : null}
    </>
  );

  // Wide containers (bot form at full width) lay the block out in columns
  // like the rest of the form: modes | trailing | How will it work?, and
  // modes | trailing + summary in between. Each column is its own container so
  // its fields stack when the column is narrow.
  const body = (
    <div className="@container">
      <div
        data-slot="execution-layout"
        className="grid items-start gap-sm @[720px]:grid-cols-2 @[1100px]:grid-cols-3"
      >
        <div
          data-slot="execution-modes"
          className="@container min-w-0 space-y-sm"
        >
          <Tabs
            // Trailing changes which modes are offered: remount so the active-tab
            // indicator is measured against the new set of tabs.
            key={modes.join('-')}
            value={current.mode}
            onValueChange={(v) => {
              if (!disabled) {
                setMode(v as ExecutionMode);
              }
            }}
          >
            <TabsList className="w-full" fullWidth>
              {modes.map((m) => (
                <TabsTrigger key={m} value={m} disabled={disabled}>
                  {EXECUTION_MODE_LABELS[m]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {beforeFields}
          {current.mode !== 'market' &&
          !(current.mode === 'limit' && !showTimeout) ? (
            <SettingsRowSurface tone="faint" spacing="sm" padding="sm">
              {current.mode === 'limit' && showTimeout
                ? enterMarketTimeoutField
                : null}
              {current.mode === 'chase' ? (
                <>
                  {chaseFields}
                  {enterMarketTimeoutField}
                </>
              ) : null}
              {current.mode === 'split' ? splitFields : null}
            </SettingsRowSurface>
          ) : null}
        </div>
        <div className="min-w-0 space-y-sm @[1100px]:contents">
          {trailingSwitch ? (
            <div className="@container min-w-0">{trailingSwitch}</div>
          ) : null}
          <Collapsible
            data-slot="execution-summary"
            className="rounded-lg border border-border/70 bg-card text-xs text-muted-foreground shadow-lg dark:bg-white/[0.08] dark:shadow-black/40"
          >
            <CollapsibleTrigger className="group flex w-full items-center gap-xs p-sm text-left font-medium text-foreground">
              <Info
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1">How will it work?</span>
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180"
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-sm px-sm pb-sm pl-[calc(var(--spacing-sm)+1.25rem)]">
              <div className="space-y-1">
                {summarizeExecution(
                  stage,
                  // A trailing stop trails at the stop loss distance.
                  stage === 'sl' && trailing && slPerc
                    ? { ...current, trailPerc: slPerc }
                    : current,
                  trigger,
                  limitPrice,
                  triggerPrice,
                  short,
                  comboTp
                ).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <div className="space-y-1">
                <p className="font-medium text-foreground">Funds</p>
                <p>
                  {describeFunds(
                    stage,
                    current,
                    trigger,
                    triggerPrice,
                    comboTp
                  )}
                </p>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </div>
  );

  if (bare) {
    return body;
  }

  return (
    <SettingsRow
      name={name ?? STAGE_NAMES[stage]}
      tooltip={tooltip ?? STAGE_TOOLTIPS[stage]}
      tooltipURL={ORDER_EXECUTION_HELP_URL}
      {...(colSpan ? { colSpan } : {})}
      className={className}
      contentClassName="space-y-xs"
    >
      {body}
    </SettingsRow>
  );
};

export default OrderExecutionSettings;

interface ExitExecutionRowProps {
  stage: 'entry' | 'dca' | 'tp' | 'sl';
  isCombo: boolean;
  /** Overrides the trigger read from the form (entry / dca pass their own). */
  trigger?: ExecutionTrigger;
  disabled?: boolean;
  className?: string;
  colSpan?: 1 | 2 | 3 | 'full';
}

/** OrderExecutionSettings bound to the bot form's execution for a stage. */
export const ExitExecutionRow: React.FC<ExitExecutionRowProps> = ({
  stage,
  isCombo,
  trigger: triggerOverride,
  disabled,
  className,
  colSpan,
}) => {
  const [value, setValue] = useExitExecution(stage, isCombo);
  const tpCondition = useBotFormSelector('dealCloseCondition');
  const slCondition = useBotFormSelector('dealCloseConditionSL');
  const useMultiTp = useBotFormSelector('useMultiTp');
  const useRiskReward = useBotFormSelector('useRiskReward');
  const strategy = useBotFormSelector('strategy');
  const futures = useBotFormSelector('futures');
  const slPerc = useBotFormSelector('slPerc');
  const moveSL = useBotFormSelector('moveSL');
  const useMultiSl = useBotFormSelector('useMultiSl');
  const multiSl = useBotFormSelector('multiSl');
  const formType = useBotFormTopLevelSelector('type');
  // Same rule the take profit / stop loss sections enforce on trailingTp /
  // trailingSl: only a percentage target trails, and hedge bots never do.
  // Spec 408 §11: no base order / DCA trailing on hedge bots. Inside a hedge
  // leg the form type reads as a plain DCA bot, so ask the hedge form itself.
  const inHedgeForm = useHedgeBotFormOptional() !== undefined;
  const exitTrailOk =
    stage === 'tp'
      ? (tpCondition ?? 'tp') === 'tp' &&
        formType !== 'hedgeCombo' &&
        formType !== 'hedgeDca'
      : stage === 'sl'
        ? (slCondition ?? 'tp') === 'tp'
        : !inHedgeForm;
  // The take profit's trailing distance is `trailingTpPerc`, which a global
  // variable can drive (as the old Trailing take profit row allowed).
  const { isBound: trailTpBound } = useBotVarBinding('trailingTpPerc');
  const applyTrailVar = (variable: GlobalVariable | null) => {
    const n = Number(variable?.value);
    if (!variable || !Number.isFinite(n)) return;
    const { min, max } = trailPercLimits(isCombo && stage === 'tp');
    setValue({
      ...value,
      trail: true,
      trailPerc: Math.min(max, Math.max(min, n)),
    });
  };
  const trailPercBinding =
    stage === 'tp'
      ? {
          bound: trailTpBound,
          wrap: (input: React.ReactNode) => (
            <FieldVariableBinding
              path="trailingTpPerc"
              varType="float"
              tooltip="Bind trailing distance"
              disabled={disabled}
              contentClassName="w-full"
              onVariableSelected={applyTrailVar}
              onVariableResolved={applyTrailVar}
            >
              {input}
            </FieldVariableBinding>
          ),
        }
      : undefined;
  const trailingLockedReason =
    stage === 'sl' && useMultiSl && (multiSl?.length ?? 0) > 1
      ? 'Trailing is not available with several stop loss targets.'
      : stage === 'sl' && moveSL
        ? 'Turn off Move stop loss to use trailing.'
        : undefined;
  const trigger =
    triggerOverride ??
    (stage === 'tp'
      ? triggerFromCloseCondition(tpCondition)
      : stage === 'sl'
        ? triggerFromCloseCondition(slCondition)
        : stage === 'dca'
          ? 'level'
          : 'start');
  return (
    <OrderExecutionSettings
      stage={stage}
      trigger={trigger}
      modeContext={{
        isCombo,
        multiTarget: stage === 'tp' && !!useMultiTp,
        entrySplitBlocked:
          !!useRiskReward || (`${strategy}` === 'SHORT' && !futures),
      }}
      value={value}
      onChange={setValue}
      disabled={disabled}
      className={className}
      short={`${strategy}` === 'SHORT'}
      slPerc={slPerc ? Math.abs(Number(slPerc)) : undefined}
      offerTrailing={exitTrailOk}
      {...(trailPercBinding ? { trailPercBinding } : {})}
      {...(trailingLockedReason ? { trailingLockedReason } : {})}
      {...(colSpan ? { colSpan } : {})}
    />
  );
};
