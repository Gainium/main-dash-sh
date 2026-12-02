/**
 * Signal Bot create/edit form (main-app spec 347 §Settings).
 *
 * Self-contained on purpose: a Signal Bot has no safety orders, indicators,
 * timers or cooldowns, so the DCA form provider and its sections (which carry
 * all of those) are not used. Exchange/pairs, entry size + type, entry order
 * type, futures leverage/margin, optional TP/SL, max open deals and the
 * "Signal behaviour" section are edited here; the model and its mapping to the
 * GraphQL inputs live in `signalFormModel.ts`.
 */
import React from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InlineError } from '@/components/ui/inline-error';
import { Input } from '@/components/ui/input';
import { MultiSelect } from '@/components/ui/multi-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import ExchangeIcon from '@/components/widgets/shared/ExchangeIcon';
import SettingsRow from '@/components/widgets/shared/SettingsRow';
import {
  useExchangesFromContext,
  useTradingPairsFromContext,
} from '@/contexts/ExchangeDataContext';
import {
  BotMarginTypeEnum,
  BotMarginTypeMap,
  OrderSizeTypeEnum,
  OrderTypeEnum,
} from '@/types';
import type { ExchangeInUser } from '@/types/exchange.types';
import { getProviderIcon, isFuturesExchange } from '@/utils/exchangeUtils';
import { pairContractSymbol } from '@/utils/pairPicker';
import { resolveStoredPairSymbol } from '@/utils/pairs';

import { Tooltip } from '@/components/ui/tooltip';
import { TerminalButtonStack } from '@/components/ui/terminal-button-stack';
import { SIGNAL_TOOLTIPS } from '../signalTooltips';
import {
  defaultAllowShort,
  defaultProfitCurrency,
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
  onCancel?: () => void;
}

const ORDER_SIZE_TYPE_LABELS: Record<OrderSizeTypeEnum, string> = {
  [OrderSizeTypeEnum.quote]: 'Quote',
  [OrderSizeTypeEnum.base]: 'Base',
  [OrderSizeTypeEnum.usd]: 'USD',
  [OrderSizeTypeEnum.percFree]: '% of free balance',
  [OrderSizeTypeEnum.percTotal]: '% of total balance',
};

const SectionGrid: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="@container">
    <div className="grid grid-cols-1 @[500px]:grid-cols-2 gap-xs">
      {children}
    </div>
  </div>
);

const FieldError: React.FC<{ message?: string | undefined }> = ({
  message,
}) =>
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
  disabled?: boolean;
}> = ({ name, tooltip, checked, onChange, testId, disabled }) => (
  <SettingsRow
    name={name}
    tooltip={tooltip}
    headerAlign="center"
    trailing={
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled ?? false}
        aria-label={name}
        data-testid={testId}
      />
    }
  />
);

export const SignalBotForm: React.FC<SignalBotFormProps> = ({
  mode,
  initial,
  saving = false,
  submitError,
  onSubmit,
  onCancel,
}) => {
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

  const currentExchange = exchanges.find((e) => e.uuid === form.exchangeUUID);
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
        const nextFutures = isFuturesExchange(next.provider);
        const sameProvider = prev.exchange === next.provider;
        return {
          ...prev,
          exchangeUUID: next.uuid,
          exchange: next.provider,
          // Pairs are exchange-specific; keep them only on the same venue.
          pairs: sameProvider ? prev.pairs : [],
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

  // Create mode: preselect the first exchange so the pair list fills in.
  React.useEffect(() => {
    if (mode !== 'create' || form.exchangeUUID || !exchanges.length) return;
    selectExchange(exchanges[0].uuid);
  }, [mode, form.exchangeUUID, exchanges, selectExchange]);

  const pairOptions = React.useMemo(() => {
    if (!provider) return [];
    const wanted = provider.toUpperCase();
    const entry = Object.entries(pairsByExchange ?? {}).find(
      ([name]) => name.toUpperCase() === wanted
    );
    const seen = new Set<string>();
    const options: { label: string; value: string }[] = [];
    for (const pair of entry?.[1] ?? []) {
      const value = resolveStoredPairSymbol(pair.pair, pair);
      if (seen.has(value)) continue;
      seen.add(value);
      const base = pair.baseAsset?.name ?? '';
      const quote = pair.quoteAsset?.name ?? '';
      // Dated contracts share BASE/QUOTE with the perpetual: name them.
      const contract = pairContractSymbol(value, base, quote);
      options.push({
        value,
        label: contract ? `${base}/${quote} (${contract})` : `${base}/${quote}`,
      });
    }
    options.sort((a, b) => a.label.localeCompare(b.label));
    // Keep pairs already on the bot visible even if the list lacks them.
    for (const p of form.pairs) {
      if (!seen.has(p)) options.push({ value: p, label: p });
    }
    return options;
  }, [provider, pairsByExchange, form.pairs]);

  const errors: SignalFormErrors = React.useMemo(
    () => validateSignalForm(form, futures),
    [form, futures]
  );
  const visibleErrors = showErrors ? errors : {};
  const hasErrors = Object.keys(errors).length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (hasErrors) return;
    onSubmit(form, futures);
  };

  const isPercSize =
    form.orderSizeType === OrderSizeTypeEnum.percFree ||
    form.orderSizeType === OrderSizeTypeEnum.percTotal;

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-md"
      data-testid="signal-bot-form"
      noValidate
    >
      <Card className="space-y-sm">
        <CardHeader className="p-0">
          <CardTitle className="text-base">Main</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <SectionGrid>
            <SettingsRow name="Name" tooltip={SIGNAL_TOOLTIPS.name}>
              <Input
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
                placeholder="Signal bot"
                maxLength={100}
                data-testid="signal-name"
              />
            </SettingsRow>
            <SettingsRow
              name="Exchange"
              tooltip={SIGNAL_TOOLTIPS.exchange}
            >
              <Select
                value={form.exchangeUUID}
                onValueChange={selectExchange}
                disabled={mode === 'edit' || exchangesLoading}
              >
                <SelectTrigger data-testid="signal-exchange">
                  <SelectValue placeholder="Pick an exchange" />
                </SelectTrigger>
                <SelectContent>
                  {exchanges.map((ex) => (
                    <SelectItem key={ex.uuid} value={ex.uuid}>
                      <span className="flex items-center gap-xs">
                        <ExchangeIcon
                          icon={getProviderIcon(ex.provider)}
                          size="w-4 h-4"
                        />
                        {ex.name || ex.provider}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={visibleErrors.exchangeUUID} />
            </SettingsRow>
            <SettingsRow
              name="Pairs"
              tooltip={SIGNAL_TOOLTIPS.pairs}
              colSpan={2}
            >
              <MultiSelect
                options={pairOptions}
                selected={form.pairs}
                onChange={(pairs) => update('pairs', pairs)}
                placeholder="Pick pairs"
                maxDisplay={6}
              />
              <FieldError message={visibleErrors.pairs} />
            </SettingsRow>
            <SettingsRow
              name="Max open deals"
              tooltip={SIGNAL_TOOLTIPS.maxDeals}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={form.maxNumberOfOpenDeals}
                onChange={(e) => update('maxNumberOfOpenDeals', e.target.value)}
                placeholder="No limit"
                data-testid="signal-max-deals"
              />
              <FieldError message={visibleErrors.maxNumberOfOpenDeals} />
            </SettingsRow>
          </SectionGrid>
        </CardContent>
      </Card>

      <Card className="space-y-sm">
        <CardHeader className="p-0">
          <CardTitle className="text-base">Entry</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <SectionGrid>
            <SettingsRow
              name="Order size"
              tooltip={SIGNAL_TOOLTIPS.orderSize}
            >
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
                      className="w-44"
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
              <Select
                value={form.startOrderType}
                onValueChange={(v) => update('startOrderType', v as OrderTypeEnum)}
              >
                <SelectTrigger data-testid="signal-entry-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={OrderTypeEnum.market}>Market</SelectItem>
                  <SelectItem value={OrderTypeEnum.limit}>Limit</SelectItem>
                </SelectContent>
              </Select>
            </SettingsRow>
            {futures ? (
              <>
                <SettingsRow name="Margin type" tooltip={SIGNAL_TOOLTIPS.marginType}>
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
                {form.marginType !== BotMarginTypeEnum.inherit ? (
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
              </>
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
        </CardContent>
      </Card>

      <Card className="space-y-sm">
        <CardHeader className="p-0">
          <CardTitle className="text-base">Exit</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <SectionGrid>
            <SettingsRow
              name="Take profit"
              tooltip={SIGNAL_TOOLTIPS.takeProfit}
              headerAlign="center"
              trailing={
                <Switch
                  checked={form.useTp}
                  onCheckedChange={(v) => update('useTp', v)}
                  aria-label="Take profit"
                  data-testid="signal-use-tp"
                />
              }
            >
              {form.useTp ? (
                <>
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
                </>
              ) : null}
            </SettingsRow>
            <SettingsRow
              name="Stop loss"
              tooltip={SIGNAL_TOOLTIPS.stopLoss}
              headerAlign="center"
              trailing={
                <Switch
                  checked={form.useSl}
                  onCheckedChange={(v) => update('useSl', v)}
                  aria-label="Stop loss"
                  data-testid="signal-use-sl"
                />
              }
            >
              {form.useSl ? (
                <>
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
                </>
              ) : null}
            </SettingsRow>
          </SectionGrid>
        </CardContent>
      </Card>

      <Card className="space-y-sm">
        <CardHeader className="p-0">
          <CardTitle className="text-base">Signal behaviour</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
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
        </CardContent>
      </Card>

      {submitError ? (
        <InlineError title="Could not save" message={submitError} />
      ) : null}

      <div className="flex flex-wrap justify-end gap-xs">
        {onCancel ? (
          <Tooltip tooltip={SIGNAL_TOOLTIPS.cancel}>
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip
          tooltip={
            mode === 'create' ? SIGNAL_TOOLTIPS.create : SIGNAL_TOOLTIPS.save
          }
        >
          <Button type="submit" disabled={saving} data-testid="signal-save">
            {saving ? 'Saving…' : mode === 'create' ? 'Create bot' : 'Save'}
          </Button>
        </Tooltip>
      </div>
    </form>
  );
};

export default SignalBotForm;
