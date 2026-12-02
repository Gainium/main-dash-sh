/**
 * Signal Bot create/edit form (main-app spec 347 §Settings) — the form panel
 * of the standard bot page layout (see `SignalBotFormLayout`).
 *
 * Built from the bot form's shared parts: the standard section header
 * (`SectionHeader`, collapsible, with the TP/SL enable switch), `SettingsRow`
 * fields in the form's masonry grid, the DCA form's exchange selector, the
 * `CoinFilter` asset and pair pickers with CoinPair chips for the pair
 * filters (pairs come from the signals), the bot form's credits chip next to
 * Max open deals, and the form footer
 * (`FormFooterFrame` + `FormSubmitButton`). The DCA form provider itself is
 * not used: a Signal Bot has no safety orders, indicators, timers or
 * cooldowns. The model and its mapping to the GraphQL inputs live in
 * `signalFormModel.ts`.
 */
import {
  AlertTriangle,
  Filter,
  Play,
  Settings,
  TrendingUp,
} from 'lucide-react';
import React from 'react';

import { InlineError } from '@/components/ui/inline-error';
import { Input } from '@/components/ui/input';
import { MasonryLayout } from '@/components/ui/MasonryLayout';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip } from '@/components/ui/tooltip';
import { TerminalButtonStack } from '@/components/ui/terminal-button-stack';
import { CoinFilter } from '@/components/widgets/shared/CoinSelect';
import SettingsRow from '@/components/widgets/shared/SettingsRow';
import {
  useExchangesFromContext,
  useTradingPairsFromContext,
} from '@/contexts/ExchangeDataContext';
import ExchangeSelector from '@/features/bots/bot-types/dca/form/components/exchangeSelector';
import { SectionHeader } from '@/features/bots/shared/components/SectionHeader';
import {
  FormFooterFrame,
  FormSubmitButton,
} from '@/features/bots/widgets/BotForm/components/FormFooterParts';
import { buildExchangePairItems } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import { CreditsChip } from '@/features/bots/widgets/BotForm/components/BotFormFooter';
import type { BotFormUpdateValue, Fields } from '@/features/bots';
import { useIsReadOnly } from '@/lib/demoMode';
import {
  BotMarginTypeEnum,
  BotMarginTypeMap,
  BotTypesEnum,
  DCATypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
} from '@/types';
import type { BotFormData } from '@/types/bots/form';
import type { ExchangeInUser } from '@/types/exchange.types';
import { getBotTypeIcon } from '@/utils/botUtils';
import { calculateCost, signalCostPerDeal } from '@/utils/bots/credits';
import { isFuturesExchange } from '@/utils/exchangeUtils';
import { resolveStoredPairSymbol } from '@/utils/pairs';

import { SIGNAL_TOOLTIPS } from '../signalTooltips';
import {
  defaultAllowShort,
  defaultProfitCurrency,
  parseMaxOpenDeals,
  validateSignalForm,
  type SignalFormErrors,
  type SignalFormState,
} from './signalFormModel';

export interface SignalBotFormProps {
  mode: 'create' | 'edit';
  initial: SignalFormState;
  saving?: boolean;
  submitError?: string | null;
  onSubmit: (form: SignalFormState, futures: boolean) => void;
  /** Edit: the pairs the bot holds now (added by its signals), for the chart. */
  currentPairs?: string[];
  /** The pair (stored symbol) and exchange the chart should show. */
  onChartChange?: (chart: { pair?: string; exchange?: string }) => void;
}

const ORDER_SIZE_TYPE_LABELS: Record<OrderSizeTypeEnum, string> = {
  [OrderSizeTypeEnum.quote]: 'Quote',
  [OrderSizeTypeEnum.base]: 'Base',
  [OrderSizeTypeEnum.usd]: 'USD',
  [OrderSizeTypeEnum.percFree]: '% of free balance',
  [OrderSizeTypeEnum.percTotal]: '% of total balance',
};

/** The form's grid — the same masonry the bot form sections use. */
const SectionGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <MasonryLayout gap={8} containerBreakpoints={{ default: 1, 640: 2, 1024: 3 }}>
    {children}
  </MasonryLayout>
);

/** One form section: the standard collapsible header, then its fields. */
const FormSection: React.FC<{
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  tooltip?: string;
  /** An enable switch in the header (TP / SL); the body shows while on. */
  toggle?: { checked: boolean; onChange: (v: boolean) => void; testId: string };
  children?: React.ReactNode;
}> = ({ id, icon, label, tooltip, toggle, children }) => {
  const [collapsed, setCollapsed] = React.useState(false);
  const open = toggle ? toggle.checked : !collapsed;
  return (
    <div id={`section-${id}`} data-section-id={id} className="scroll-mt-4">
      <SectionHeader
        icon={icon}
        label={label}
        {...(tooltip ? { tooltip } : {})}
        ariaControlsId={`section-${id}`}
        showCollapse={toggle ? toggle.checked : true}
        collapsed={toggle ? false : collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
        hasToggle={!!toggle}
        toggleChecked={toggle?.checked ?? false}
        onToggleChange={(v) => toggle?.onChange(v)}
        toggleId={toggle?.testId ?? `toggle-${id}`}
      />
      {open && children ? <div className="mb-md">{children}</div> : null}
    </div>
  );
};

const FieldError: React.FC<{ message?: string | undefined }> = ({ message }) =>
  message ? (
    <p className="text-xs text-loss" role="alert">
      {message}
    </p>
  ) : null;

const ToggleRow: React.FC<{
  name: string;
  tooltip: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  testId: string;
}> = ({ name, tooltip, checked, onChange, testId }) => (
  <SettingsRow
    name={name}
    tooltip={tooltip}
    headerAlign="center"
    trailing={
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        aria-label={name}
        data-testid={testId}
      />
    }
  />
);

const SignalIcon = getBotTypeIcon('signal');

/** The form's three pair lists (exchange symbols / quote assets). */
type PairListKey = 'allowPairs' | 'blockPairs';

export const SignalBotForm: React.FC<SignalBotFormProps> = ({
  mode,
  initial,
  saving = false,
  submitError,
  onSubmit,
  onChartChange,
  currentPairs = [],
}) => {
  const readOnly = useIsReadOnly();
  const [form, setForm] = React.useState<SignalFormState>(initial);
  const [showErrors, setShowErrors] = React.useState(false);
  // Whether the user touched "Allow short"; until then it follows the
  // exchange's market (futures on, spot off).
  const allowShortTouched = React.useRef(mode === 'edit');

  const { data: exchangesData, isLoading: exchangesLoading } =
    useExchangesFromContext();
  const exchanges: ExchangeInUser[] = React.useMemo(
    () => exchangesData?.data?.exchanges ?? [],
    [exchangesData]
  );
  const { pairsByExchange } = useTradingPairsFromContext();

  const currentExchange =
    exchanges.find((e) => e.uuid === form.exchangeUUID) ?? null;
  const provider = currentExchange?.provider ?? form.exchange;
  const futures = isFuturesExchange(provider);

  const update = React.useCallback(
    <K extends keyof SignalFormState>(key: K, value: SignalFormState[K]) =>
      setForm((prev) => ({ ...prev, [key]: value })),
    []
  );

  const selectExchange = React.useCallback(
    (uuid: string) => {
      const next = exchanges.find((e) => e.uuid === uuid);
      if (!next) return;
      setForm((prev) => {
        if (prev.exchangeUUID === next.uuid) return prev;
        const nextFutures = isFuturesExchange(next.provider);
        const sameProvider = prev.exchange === next.provider;
        return {
          ...prev,
          exchangeUUID: next.uuid,
          exchange: next.provider,
          // Pairs and quotes are exchange-specific; keep them only on the
          // same venue.
          quoteFilter: sameProvider ? prev.quoteFilter : [],
          allowPairs: sameProvider ? prev.allowPairs : [],
          blockPairs: sameProvider ? prev.blockPairs : [],
          allowShort: allowShortTouched.current
            ? prev.allowShort
            : defaultAllowShort(nextFutures),
          // Seeded per venue as in the DCA form (base on COIN-M).
          profitCurrency: sameProvider
            ? prev.profitCurrency
            : defaultProfitCurrency(next.provider),
        };
      });
    },
    [exchanges]
  );

  // The DCA exchange selector writes through the bot form's update function;
  // it only ever sets `exchangeUUID`.
  const exchangeFormData = React.useMemo(
    () => ({ exchangeUUID: form.exchangeUUID }) as unknown as BotFormData,
    [form.exchangeUUID]
  );
  const updateExchange = React.useCallback(
    (field: Fields, value: BotFormUpdateValue) => {
      if (field === 'exchangeUUID' && typeof value === 'string') {
        selectExchange(value);
      }
    },
    [selectExchange]
  );

  // Pair picker: the exchange's pairs keyed by the picker's selection symbol;
  // the form stores the exchange symbol (as the DCA form saves it).
  const { items: pairItems, metadata: pairMeta } = React.useMemo(
    () => buildExchangePairItems(pairsByExchange, currentExchange),
    [pairsByExchange, currentExchange]
  );
  const toStored = React.useCallback(
    (selection: string) => {
      const tp = pairMeta.bySelectionSymbol[selection];
      return tp ? resolveStoredPairSymbol(tp.pair, tp) : selection;
    },
    [pairMeta]
  );
  const selectionByStored = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const [selection, tp] of Object.entries(pairMeta.bySelectionSymbol)) {
      map.set(resolveStoredPairSymbol(tp.pair, tp), selection);
    }
    return map;
  }, [pairMeta]);
  const selectionsOf = React.useCallback(
    (stored: string[]) => stored.map((p) => selectionByStored.get(p) ?? p),
    [selectionByStored]
  );
  const allowSelections = React.useMemo(
    () => selectionsOf(form.allowPairs),
    [selectionsOf, form.allowPairs]
  );
  const blockSelections = React.useMemo(
    () => selectionsOf(form.blockPairs),
    [selectionsOf, form.blockPairs]
  );

  // Add / remove / replace for one pair list, in stored (exchange) symbols.
  const listHandlers = React.useCallback(
    (key: PairListKey) => ({
      onCoinToggle: (selection: string) => {
        const stored = toStored(selection);
        setForm((prev) => ({
          ...prev,
          [key]: prev[key].includes(stored)
            ? prev[key].filter((p) => p !== stored)
            : [...prev[key], stored],
        }));
      },
      onRemoveCoin: (selection: string) => {
        const stored = toStored(selection);
        setForm((prev) => ({
          ...prev,
          [key]: prev[key].filter((p) => p !== stored && p !== selection),
        }));
      },
      onReplaceCoin: (previous: string, next: string) => {
        const prevStored = toStored(previous);
        const nextStored = toStored(next);
        setForm((prev) => ({
          ...prev,
          [key]: prev[key].map((p) =>
            p === prevStored || p === previous ? nextStored : p
          ),
        }));
      },
      onAddPairs: (selections: string[]) => {
        const stored = selections.map(toStored);
        setForm((prev) => ({
          ...prev,
          [key]: [
            ...prev[key],
            ...stored.filter((x) => !prev[key].includes(x)),
          ],
        }));
        return undefined;
      },
      onRemovePairs: (selections: string[]) => {
        const stored = new Set(selections.map(toStored));
        setForm((prev) => ({
          ...prev,
          [key]: prev[key].filter((p) => !stored.has(p)),
        }));
      },
    }),
    [toStored]
  );
  const allowHandlers = React.useMemo(
    () => listHandlers('allowPairs'),
    [listHandlers]
  );
  const blockHandlers = React.useMemo(
    () => listHandlers('blockPairs'),
    [listHandlers]
  );

  // Quote currency picker: the exchange's quote assets only.
  const quoteAssets = React.useMemo(() => {
    const quotes = new Set<string>();
    for (const item of pairItems) {
      if (item.quoteAsset) quotes.add(item.quoteAsset.toUpperCase());
    }
    return [...quotes].sort();
  }, [pairItems]);
  const toggleQuote = React.useCallback(
    (asset: string) =>
      setForm((prev) => ({
        ...prev,
        quoteFilter: prev.quoteFilter.includes(asset)
          ? prev.quoteFilter.filter((q) => q !== asset)
          : [...prev.quoteFilter, asset],
      })),
    []
  );
  const removeQuote = React.useCallback(
    (asset: string) =>
      setForm((prev) => ({
        ...prev,
        quoteFilter: prev.quoteFilter.filter((q) => q !== asset),
      })),
    []
  );
  // The pair lists offer only pairs in the chosen quote currencies.
  const filteredPairItems = React.useMemo(() => {
    if (!form.quoteFilter.length) return pairItems;
    const quotes = new Set(form.quoteFilter.map((q) => q.toUpperCase()));
    return pairItems.filter(
      (item) => !item.quoteAsset || quotes.has(item.quoteAsset.toUpperCase())
    );
  }, [pairItems, form.quoteFilter]);

  // Credits: 10 per open deal the bot may hold; free on affiliate exchanges.
  const maxDeals = parseMaxOpenDeals(form.maxNumberOfOpenDeals);
  const credits = React.useMemo(
    () =>
      calculateCost({
        botType: BotTypesEnum.hedgeDca,
        type: DCATypeEnum.signal,
        pairs: 0,
        indicators: 0,
        deals: maxDeals ?? 1,
        affiliate: !!currentExchange?.affiliate,
      }),
    [maxDeals, currentExchange?.affiliate]
  );

  // The chart follows the first allowed pair (else the bot's first pair), or
  // the pair clicked in the allow list.
  const chartCandidates = React.useMemo(
    () => (form.allowPairs.length ? form.allowPairs : currentPairs),
    [form.allowPairs, currentPairs]
  );
  const [chartPair, setChartPair] = React.useState<string | undefined>(
    chartCandidates[0]
  );
  React.useEffect(() => {
    if (!chartPair || !chartCandidates.includes(chartPair)) {
      setChartPair(chartCandidates[0]);
    }
  }, [chartCandidates, chartPair]);
  React.useEffect(() => {
    onChartChange?.({
      ...(chartPair ? { pair: chartPair } : {}),
      ...(provider ? { exchange: provider } : {}),
    });
  }, [chartPair, provider, onChartChange]);

  const errors: SignalFormErrors = React.useMemo(
    () => validateSignalForm(form, futures),
    [form, futures]
  );
  const visibleErrors = showErrors ? errors : {};
  const hasErrors = Object.keys(errors).length > 0;

  const submit = () => {
    setShowErrors(true);
    if (hasErrors) return;
    onSubmit(form, futures);
  };

  const isPercSize =
    form.orderSizeType === OrderSizeTypeEnum.percFree ||
    form.orderSizeType === OrderSizeTypeEnum.percTotal;

  return (
    // Not a <form>: the pair picker's dialog renders through a portal, and a
    // button in it would otherwise submit this form (React events bubble
    // through portals). Saving is the footer button only, as in the bot form.
    <div className="flex h-full min-h-0 flex-col" data-testid="signal-bot-form">
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pt-2">
        <fieldset className="m-0 min-w-0 space-y-md border-0 p-0 pb-2">
          <FormSection id="basic" icon={Settings} label="Basic">
            <SectionGrid>
              <SettingsRow name="Bot Name" tooltip={SIGNAL_TOOLTIPS.name}>
                <Input
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="Signal bot"
                  maxLength={100}
                  data-testid="signal-name"
                />
              </SettingsRow>
              <div data-testid="signal-exchange">
                <ExchangeSelector
                  isExchangeLocked={mode === 'edit'}
                  currentExchange={currentExchange}
                  formData={exchangeFormData}
                  updateFormData={updateExchange}
                  exchangesLoading={exchangesLoading}
                  exchangesData={exchanges}
                  tooltip={SIGNAL_TOOLTIPS.exchange}
                  mode={mode}
                />
                <FieldError message={visibleErrors.exchangeUUID} />
              </div>
              <SettingsRow
                name="Max open deals"
                tooltip={SIGNAL_TOOLTIPS.maxDeals}
                trailing={
                  <span data-testid="signal-credits">
                    <CreditsChip
                      isCompact={false}
                      credits={credits}
                      affiliate={!!currentExchange?.affiliate}
                      rows={[
                        {
                          label: `${maxDeals ?? 1} × ${signalCostPerDeal} per open deal`,
                          value: credits.deals,
                        },
                      ]}
                    />
                  </span>
                }
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={form.maxNumberOfOpenDeals}
                  onChange={(e) =>
                    update('maxNumberOfOpenDeals', e.target.value)
                  }
                  data-testid="signal-max-deals"
                />
                <FieldError message={visibleErrors.maxNumberOfOpenDeals} />
              </SettingsRow>
            </SectionGrid>
          </FormSection>

          <FormSection
            id="pairs"
            icon={Filter}
            label="Pairs"
            tooltip={SIGNAL_TOOLTIPS.pairs}
          >
            <SectionGrid>
              <SettingsRow
                name="Quote currency"
                tooltip={SIGNAL_TOOLTIPS.quoteFilter}
              >
                <div data-testid="signal-quote-filter">
                  <CoinFilter
                    mode="coins"
                    selectedCoins={form.quoteFilter}
                    onCoinToggle={toggleQuote}
                    onRemoveCoin={removeQuote}
                    coinSymbols={quoteAssets}
                    showAllOption={false}
                  />
                </div>
              </SettingsRow>
              <SettingsRow
                name="Allow list"
                tooltip={SIGNAL_TOOLTIPS.allowPairs}
                navId="pair"
              >
                <div data-testid="signal-allow-pairs">
                  <CoinFilter
                    mode="pairs"
                    selectedCoins={allowSelections}
                    {...allowHandlers}
                    pairItems={filteredPairItems}
                    showAllOption={false}
                    onPairClick={(selection) => setChartPair(toStored(selection))}
                  />
                </div>
              </SettingsRow>
              <SettingsRow
                name="Block list"
                tooltip={SIGNAL_TOOLTIPS.blockPairs}
              >
                <div data-testid="signal-block-pairs">
                  <CoinFilter
                    mode="pairs"
                    selectedCoins={blockSelections}
                    {...blockHandlers}
                    pairItems={filteredPairItems}
                    showAllOption={false}
                  />
                </div>
                <FieldError message={visibleErrors.blockPairs} />
              </SettingsRow>
            </SectionGrid>
          </FormSection>

          <FormSection id="entry" icon={Play} label="Entry">
            <SectionGrid>
              <SettingsRow name="Order size" tooltip={SIGNAL_TOOLTIPS.orderSize}>
                <div className="flex gap-xs">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={form.baseOrderSize}
                    onChange={(e) => update('baseOrderSize', e.target.value)}
                    placeholder={isPercSize ? '10' : '100'}
                    className="flex-1"
                    data-testid="signal-order-size"
                  />
                  <Select
                    value={form.orderSizeType}
                    onValueChange={(v) =>
                      update('orderSizeType', v as OrderSizeTypeEnum)
                    }
                  >
                    <Tooltip tooltip={SIGNAL_TOOLTIPS.orderSizeType}>
                      <SelectTrigger
                        className="w-40"
                        data-testid="signal-order-size-type"
                      >
                        <SelectValue />
                      </SelectTrigger>
                    </Tooltip>
                    <SelectContent>
                      {Object.values(OrderSizeTypeEnum).map((t) => (
                        <SelectItem key={t} value={t}>
                          {ORDER_SIZE_TYPE_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <FieldError message={visibleErrors.baseOrderSize} />
              </SettingsRow>
              <SettingsRow
                name="Entry order type"
                tooltip={SIGNAL_TOOLTIPS.entryOrderType}
              >
                <div data-testid="signal-entry-type">
                  <TerminalButtonStack
                    value={form.startOrderType}
                    onValueChange={(v) =>
                      update(
                        'startOrderType',
                        v === OrderTypeEnum.limit
                          ? OrderTypeEnum.limit
                          : OrderTypeEnum.market
                      )
                    }
                    options={[
                      { value: OrderTypeEnum.market, label: 'Market' },
                      { value: OrderTypeEnum.limit, label: 'Limit' },
                    ]}
                    className="w-full"
                  />
                </div>
              </SettingsRow>
              {futures ? (
                <SettingsRow
                  name="Margin type"
                  tooltip={SIGNAL_TOOLTIPS.marginType}
                >
                  <Select
                    value={form.marginType}
                    onValueChange={(v) =>
                      update('marginType', v as BotMarginTypeEnum)
                    }
                  >
                    <SelectTrigger data-testid="signal-margin-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(BotMarginTypeEnum).map((m) => (
                        <SelectItem key={m} value={m}>
                          {BotMarginTypeMap[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingsRow>
              ) : null}
              {futures && form.marginType !== BotMarginTypeEnum.inherit ? (
                <SettingsRow name="Leverage" tooltip={SIGNAL_TOOLTIPS.leverage}>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    value={form.leverage}
                    onChange={(e) => update('leverage', e.target.value)}
                    endAdornment={<span className="text-xs">x</span>}
                    data-testid="signal-leverage"
                  />
                  <FieldError message={visibleErrors.leverage} />
                </SettingsRow>
              ) : null}
              {!futures ? (
                <SettingsRow
                  name="Profit currency"
                  tooltip={SIGNAL_TOOLTIPS.profitCurrency}
                  tooltipURL="/help/profit-in-base-and-quote"
                >
                  <TerminalButtonStack
                    value={form.profitCurrency}
                    onValueChange={(v) =>
                      update('profitCurrency', v === 'base' ? 'base' : 'quote')
                    }
                    options={[
                      { value: 'base', label: 'Base' },
                      { value: 'quote', label: 'Quote' },
                    ]}
                    className="w-full"
                  />
                </SettingsRow>
              ) : null}
            </SectionGrid>
          </FormSection>

          <FormSection
            id="take-profit"
            icon={TrendingUp}
            label="Take Profit"
            tooltip={SIGNAL_TOOLTIPS.takeProfit}
            toggle={{
              checked: form.useTp,
              onChange: (v) => update('useTp', v),
              testId: 'signal-use-tp',
            }}
          >
            <SectionGrid>
              <SettingsRow name="Take profit" tooltip={SIGNAL_TOOLTIPS.takeProfit}>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.tpPerc}
                  onChange={(e) => update('tpPerc', e.target.value)}
                  endAdornment={<span className="text-xs">%</span>}
                  data-testid="signal-tp"
                />
                <FieldError message={visibleErrors.tpPerc} />
              </SettingsRow>
            </SectionGrid>
          </FormSection>

          <FormSection
            id="stop-loss"
            icon={AlertTriangle}
            label="Stop Loss"
            tooltip={SIGNAL_TOOLTIPS.stopLoss}
            toggle={{
              checked: form.useSl,
              onChange: (v) => update('useSl', v),
              testId: 'signal-use-sl',
            }}
          >
            <SectionGrid>
              <SettingsRow name="Stop loss" tooltip={SIGNAL_TOOLTIPS.stopLoss}>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={form.slPerc}
                  onChange={(e) => update('slPerc', e.target.value)}
                  endAdornment={<span className="text-xs">%</span>}
                  data-testid="signal-sl"
                />
                <FieldError message={visibleErrors.slPerc} />
              </SettingsRow>
            </SectionGrid>
          </FormSection>

          <FormSection id="signal" icon={SignalIcon} label="Signal behaviour">
            <SectionGrid>
              <ToggleRow
                name="Allow short"
                tooltip={SIGNAL_TOOLTIPS.allowShort}
                checked={form.allowShort}
                onChange={(v) => {
                  allowShortTouched.current = true;
                  update('allowShort', v);
                }}
                testId="signal-allow-short"
              />
              <ToggleRow
                name="Reverse on opposite enter"
                tooltip={SIGNAL_TOOLTIPS.reverseOnOpposite}
                checked={form.reverseOnOpposite}
                onChange={(v) => update('reverseOnOpposite', v)}
                testId="signal-reverse"
              />
              <ToggleRow
                name="Open when strategy already in a position"
                tooltip={SIGNAL_TOOLTIPS.openOnReconcile}
                checked={form.openOnReconcile}
                onChange={(v) => update('openOnReconcile', v)}
                testId="signal-open-on-reconcile"
              />
              <ToggleRow
                name="Size from signal"
                tooltip={SIGNAL_TOOLTIPS.sizeFromSignal}
                checked={form.sizeFromSignal}
                onChange={(v) => update('sizeFromSignal', v)}
                testId="signal-size-from-signal"
              />
              <SettingsRow
                name="Max signal age"
                tooltip={SIGNAL_TOOLTIPS.maxSignalAge}
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.maxSignalAgeSec}
                  onChange={(e) => update('maxSignalAgeSec', e.target.value)}
                  endAdornment={<span className="text-xs">sec</span>}
                  data-testid="signal-max-age"
                />
                <FieldError message={visibleErrors.maxSignalAgeSec} />
              </SettingsRow>
            </SectionGrid>
          </FormSection>
        </fieldset>
      </div>

      <div className="shrink-0 bg-background px-2 pb-2">
        {submitError ? (
          <InlineError
            title="Could not save"
            message={submitError}
            className="mb-2"
          />
        ) : null}
        <FormFooterFrame>
          <Tooltip
            tooltip={
              mode === 'create' ? SIGNAL_TOOLTIPS.create : SIGNAL_TOOLTIPS.save
            }
          >
            <span className="block w-full">
              <FormSubmitButton
                mode={mode}
                label={mode === 'create' ? 'Create Bot' : 'Save Settings'}
                onClick={submit}
                pending={saving}
                disabled={saving || readOnly}
                demo={readOnly}
                className="w-full"
                data-testid="signal-save"
              />
            </span>
          </Tooltip>
        </FormFooterFrame>
      </div>
    </div>
  );
};

export default SignalBotForm;
