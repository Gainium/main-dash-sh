/**
 * Signal Bot create/edit form (main-app spec 347 §Settings) — the form panel
 * of the standard bot page layout (see `SignalBotFormLayout`).
 *
 * Made only of the parts the DCA / Combo forms render, configured by props:
 * - the sticky section navigation (`ScrollableFormTabNavigation` + the shared
 *   scroll-spy rules) with the form's alert button (`BotFormAlertButton`);
 * - `SectionHeader` sections (TP / SL with their header switch) over the
 *   form's masonry grid of `SettingsRow`s, field errors as row alerts;
 * - the DCA `ExchangeSelector`, `CoinFilter` pair pickers, `BalanceInput`
 *   order size with its currency reference, `MarginTypeSelector` +
 *   `LeverageSlider`, `NumberInput` / `InputButtonsSlider` with the shared
 *   `unitAdornment`, `TerminalButtonStack`, `Switch` rows;
 * - the execution block (`OrderExecutionSettings`, spec 242) for the entry,
 *   the take profit, the stop loss and the close a signal asks for;
 * - the save footer: `FormFooterFrame` + `ResponsiveButtonRow` with the
 *   submit button, the credits chip and the capital chip (create), the
 *   start / stop button (edit), exactly as the bot form footer builds them.
 *
 * Not used, because a Signal Bot has no such thing: safety orders, deal
 * start conditions, indicators, timers, cooldowns, backtests, templates.
 * The model and its mapping to the GraphQL inputs live in `signalFormModel.ts`.
 */
import {
  AlertTriangle,
  Filter,
  Play,
  Settings,
  Square,
  Target,
  TrendingUp,
} from 'lucide-react';
import React from 'react';

import { mapWidgetMenuItemsToPanelMenu } from '@/components/bots/panels/menuUtils';
import { BalanceInput } from '@/components/ui/balance-input';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { FieldVariableBinding } from '@/components/ui/field-variable-binding';
import { InlineError } from '@/components/ui/inline-error';
import SettingsAlert from '@/components/ui/SettingsAlert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MasonryLayout } from '@/components/ui/MasonryLayout';
import { NumberInput } from '@/components/ui/number-input';
import {
  ResponsiveButtonRow,
  type OverflowMenuItem,
  type ResponsiveButtonConfig,
  type ResponsiveButtonRenderProps,
} from '@/components/ui/ResponsiveButtonRow';
import {
  ScrollableFormTabNavigation,
  type ScrollableTabItem,
} from '@/components/ui/ScrollableFormTabNavigation';
import { Switch } from '@/components/ui/switch';
import { TerminalButtonStack } from '@/components/ui/terminal-button-stack';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import MarginTypeSelector from '@/components/widgets/bots/MarginTypeSelector';
import CoinIcon from '@/components/widgets/shared/CoinIcon';
import { CoinFilter } from '@/components/widgets/shared/CoinSelect';
import LeverageSlider from '@/components/widgets/shared/LeverageSlider';
import SettingsRow from '@/components/widgets/shared/SettingsRow';
import {
  useExchangesFromContext,
  useTradingPairsFromContext,
} from '@/contexts/ExchangeDataContext';
import { BotVarBindingContext } from '@/contexts/bots/form/BotVarBindingContext';
import ExchangeSelector from '@/features/bots/bot-types/dca/form/components/exchangeSelector';
import { InputButtonsSlider } from '@/features/bots/shared/components/InputButtonsSlider';
import { OrderExecutionSettings } from '@/features/bots/shared/components/OrderExecutionSettings';
import { SectionHeader } from '@/features/bots/shared/components/SectionHeader';
import { unitAdornment } from '@/features/bots/shared/utils/unit-adornment';
import { BotFormAlertButton } from '@/features/bots/widgets/BotForm/components/BotFormAlertButton';
import {
  BUTTON_PRIORITIES,
  CreditsChip,
  FundsChip,
  type FundsInfo,
} from '@/features/bots/widgets/BotForm/components/BotFormFooter';
import {
  FormFooterFrame,
  FormSubmitButton,
  FormToggleButton,
} from '@/features/bots/widgets/BotForm/components/FormFooterParts';
import { buildExchangePairItems } from '@/features/bots/widgets/BotForm/providers/BotFormQueryProvider';
import {
  isScrolledToBottom,
  measureSectionTops,
  pickActiveSection,
} from '@/features/bots/widgets/BotForm/sectionScrollSpy';
import type { BotFormUpdateValue, Fields } from '@/features/bots';
import { useBotFormMutations } from '@/hooks/bots/base/useBotFormMutations';
import { useIsReadOnly } from '@/lib/demoMode';
import { toast } from '@/lib/toast';
import { useBalanceStore } from '@/stores/live/balanceStore';
import {
  type BotVars,
  BotMarginTypeEnum,
  BotTypesEnum,
  DCATypeEnum,
  OrderSizeTypeEnum,
} from '@/types';
import type { BotFormAlert, BotFormAlerts, BotFormData } from '@/types/bots/form';
import type { ExchangeInUser } from '@/types/exchange.types';
import type { GlobalVariable } from '@/types/globalVariables';
import { getBotTypeIcon } from '@/utils/botUtils';
import { calculateCost, signalCostPerDeal } from '@/utils/bots/credits';
import {
  isFuturesExchange,
  normalizeBalanceAsset,
} from '@/utils/exchangeUtils';
import { resolveStoredPairSymbol } from '@/utils/pairs';

import { SIGNAL_TOOLTIPS } from '../signalTooltips';
import {
  createDefaultSignalForm,
  defaultAllowShort,
  defaultProfitCurrency,
  MAX_SIGNAL_OPEN_DEALS,
  parseMaxOpenDeals,
  validateSignalForm,
  type SignalFormErrors,
  type SignalFormState,
} from './signalFormModel';

/** Start / stop of a saved bot (edit form), run by the shared bot actions. */
export interface SignalStatusControl {
  active: boolean;
  pending: boolean;
  pendingLabel?: string;
  onToggle: () => void;
}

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
  /** Edit: the bot's start / stop button in the footer. */
  statusControl?: SignalStatusControl;
  /**
   * The bot form's ⋮ menu items (the actions registry's `form` surface),
   * built by the layout; `resetDefaults` is handled here.
   */
  formMenuItems?: SignalFormMenuItem[];
}

/** One `form`-surface action for the footer's ⋮ menu. */
export interface SignalFormMenuItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  onSelect?: () => void;
}

type SectionId =
  | 'basic'
  | 'pairs'
  | 'strategy'
  | 'signal'
  | 'take-profit'
  | 'stop-loss';

interface SectionDef {
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tooltip?: string;
  /** The form switch the section header toggles (TP / SL). */
  toggle?: 'useTp' | 'useSl';
}

const SignalIcon = getBotTypeIcon('signal');

/** Same ids, labels and icons as the DCA form's sections where they exist. */
const SECTIONS: SectionDef[] = [
  {
    id: 'basic',
    label: 'Basic',
    icon: Settings,
    tooltip: SIGNAL_TOOLTIPS.sectionBasic,
  },
  { id: 'pairs', label: 'Pairs', icon: Filter, tooltip: SIGNAL_TOOLTIPS.pairs },
  {
    id: 'strategy',
    label: 'Strategy',
    icon: Target,
    tooltip: SIGNAL_TOOLTIPS.sectionStrategy,
  },
  {
    id: 'signal',
    label: 'Signal',
    icon: SignalIcon,
    tooltip: SIGNAL_TOOLTIPS.sectionSignal,
  },
  {
    id: 'take-profit',
    label: 'Take Profit',
    icon: TrendingUp,
    tooltip: SIGNAL_TOOLTIPS.takeProfit,
    toggle: 'useTp',
  },
  {
    id: 'stop-loss',
    label: 'Stop Loss',
    icon: AlertTriangle,
    tooltip: SIGNAL_TOOLTIPS.stopLoss,
    toggle: 'useSl',
  },
];

/** The bot form's section grid. */
const SECTION_GRID = { default: 1, 640: 2, 1024: 3 } as const;

/** Field errors as the bot form's row alerts. */
const rowAlerts = (
  message: string | undefined,
  navId: string
): BotFormAlert[] =>
  message ? [{ variant: 'error', message, title: message, navId }] : [];

/** The navId each field's row carries (alert button → row). */
const NAV_IDS: Partial<Record<keyof SignalFormState, string>> = {
  quoteFilter: 'quote-currency',
  exchangeUUID: 'exchange',
  maxNumberOfOpenDeals: 'max-open-deals',
  blockPairs: 'block-pairs',
  baseOrderSize: 'baseOrderSize',
  leverage: 'leverage',
  tpPerc: 'take-profit',
  slPerc: 'stop-loss',
  maxSignalAgeSec: 'max-signal-age',
};

const TP_PRESETS = [
  { label: '1%', value: 1 },
  { label: '5%', value: 5 },
  { label: '10%', value: 10 },
];
const SL_PRESETS = [
  { label: '-1%', value: -1 },
  { label: '-5%', value: -5 },
  { label: '-10%', value: -10 },
];

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** The bot form's toggle row: a SettingsRow with its Switch on the right. */
const SwitchRow: React.FC<{
  name: string;
  tooltip: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  testId: string;
}> = ({ name, tooltip, checked, onChange, testId }) => (
  <SettingsRow
    name={name}
    tooltip={tooltip}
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

type PairListKey = 'allowPairs' | 'blockPairs';

export const SignalBotForm: React.FC<SignalBotFormProps> = ({
  mode,
  initial,
  saving = false,
  submitError,
  onSubmit,
  onChartChange,
  currentPairs = [],
  statusControl,
  formMenuItems = [],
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
  const isPaper = `${provider}`.toLowerCase().startsWith('paper');

  const update = React.useCallback(
    <K extends keyof SignalFormState>(key: K, value: SignalFormState[K]) =>
      setForm((prev) => ({ ...prev, [key]: value })),
    []
  );

  // Global-variable bindings, kept the way the bot form keeps them so the
  // shared binding controls work here unchanged.
  const setBotVars = React.useCallback(
    (next: React.SetStateAction<BotVars | null>) =>
      setForm((prev) => ({
        ...prev,
        vars: typeof next === 'function' ? next(prev.vars) : next,
      })),
    []
  );
  const bindingContext = React.useMemo(
    () => ({ mode, botVars: form.vars, setBotVars }),
    [mode, form.vars, setBotVars]
  );
  /** A bound value lands in the field it drives, as in the bot form. */
  const applyVariable = React.useCallback(
    (
      key: 'name' | 'maxNumberOfOpenDeals' | 'baseOrderSize' | 'tpPerc' | 'slPerc',
      variable: GlobalVariable | null
    ) => {
      if (!variable || variable.value === undefined || variable.value === null) {
        return;
      }
      const raw = String(variable.value).trim();
      if (!raw) return;
      const value =
        key === 'maxNumberOfOpenDeals'
          ? String(Number.parseInt(raw, 10) || '')
          : key === 'slPerc'
            ? String(Math.abs(Number(raw)) || '')
            : raw;
      if (value) update(key, value);
    },
    [update]
  );
  const isBound = (path: string) =>
    !!form.vars?.paths?.some((p) => p.path === path);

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
  // One quote currency per bot (spec 347): picking one replaces the other.
  const toggleQuote = React.useCallback(
    (asset: string) =>
      setForm((prev) => ({
        ...prev,
        quoteFilter: prev.quoteFilter.includes(asset) ? [] : [asset],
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

  // The bot's quote currency: the one quote filter (required).
  const knownQuote: string | undefined = form.quoteFilter[0];

  // A form with no quote yet takes the bot's own (edit: the quote of the
  // pairs it holds), else the exchange's main one: USDT, USDC, USD, …
  React.useEffect(() => {
    if (form.quoteFilter.length || !quoteAssets.length) return;
    const held = new Set(
      currentPairs
        .map((p) => pairMeta.bySelectionSymbol[selectionByStored.get(p) ?? p])
        .map((tp) => tp?.quoteAsset?.name?.toUpperCase())
        .filter((q): q is string => !!q)
    );
    const pick =
      (held.size === 1 ? [...held][0] : undefined) ??
      ['USDT', 'USDC', 'USD', 'FDUSD', 'EUR'].find((q) =>
        quoteAssets.includes(q)
      ) ??
      quoteAssets[0];
    if (pick) update('quoteFilter', [pick]);
  }, [
    form.quoteFilter.length,
    quoteAssets,
    currentPairs,
    pairMeta,
    selectionByStored,
    update,
  ]);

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
  const creditRows = React.useMemo(
    () => [
      {
        label: `${maxDeals ?? 1} × ${signalCostPerDeal} per open deal`,
        value: credits.deals,
      },
    ],
    [maxDeals, credits.deals]
  );

  // Balances of the bot's account, loaded and refreshed the way the bot
  // form does (`useBotFormMutations`), read for the quote currency.
  const { getBalances, updateBalances } = useBotFormMutations({
    mode,
    ...(form.exchangeUUID ? { exchangeUUID: form.exchangeUUID } : {}),
    botType: BotTypesEnum.hedgeDca,
  });
  React.useEffect(() => {
    if (!form.exchangeUUID) return;
    getBalances(form.exchangeUUID).catch(() => undefined);
  }, [form.exchangeUUID, getBalances]);
  const refreshBalances = React.useCallback(async () => {
    if (!form.exchangeUUID) return;
    const outcome = await updateBalances(form.exchangeUUID);
    if (outcome.status === 'ok') {
      toast.success(outcome.message?.trim() || 'Balances refreshed successfully.');
    } else if (outcome.status === 'error') {
      toast.error(`Failed to refresh balances: ${outcome.reason}`);
    } else if (outcome.reason) {
      toast.warning(outcome.reason);
    }
  }, [form.exchangeUUID, updateBalances]);
  const balances = useBalanceStore((st) => st.balances);
  const balanceLoading = useBalanceStore((st) => st.loading);
  // Free balance of the quote currency (what a quote / % size is paid from).
  const quoteBalance = React.useMemo(() => {
    if (!knownQuote || !form.exchangeUUID) return undefined;
    const rows = balances.filter(
      (b) =>
        b.exchangeUUID === form.exchangeUUID &&
        normalizeBalanceAsset(b.asset) === knownQuote.toUpperCase()
    );
    return rows.reduce((sum, b) => sum + (Number(b.free) || 0), 0);
  }, [balances, form.exchangeUUID, knownQuote]);
  const sizeBalance =
    form.orderSizeType === OrderSizeTypeEnum.base ||
    form.orderSizeType === OrderSizeTypeEnum.usd
      ? undefined
      : quoteBalance;

  // "Minimum order", as the bot form shows it: the exchange's minimum order
  // value in the quote currency — of the allowed pairs (the largest), else of
  // BTC/<quote>, else the most common minimum among the quote's pairs.
  const minimumOrder = React.useMemo(() => {
    if (!knownQuote) return undefined;
    const q = knownQuote.toUpperCase();
    const pairsOfQuote = Object.values(pairMeta.bySelectionSymbol).filter(
      (tp) => tp?.quoteAsset?.name?.toUpperCase() === q
    );
    const minOf = (tp?: (typeof pairsOfQuote)[number]) =>
      Number(tp?.quoteAsset?.minAmount) || 0;
    const allowed = form.allowPairs
      .map((p) => pairMeta.bySelectionSymbol[selectionByStored.get(p) ?? p])
      .filter(Boolean);
    if (allowed.length) return Math.max(...allowed.map(minOf)) || undefined;
    const btc = pairsOfQuote.find(
      (tp) => tp?.baseAsset?.name?.toUpperCase() === 'BTC'
    );
    if (btc && minOf(btc) > 0) return minOf(btc);
    const counts = new Map<number, number>();
    for (const tp of pairsOfQuote) {
      const m = minOf(tp);
      if (m > 0) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [knownQuote, pairMeta, form.allowPairs, selectionByStored]);
  // Capital chip, as the bot form's: every allowed deal at the order size,
  // in the deposit currency. A % of balance has no fixed amount (hidden, as
  // in the bot form). Before the first signal the quote may be unknown: the
  // amount is then shown in the size's own unit ("Quote").
  const fundsInfo = React.useMemo<FundsInfo | null>(() => {
    if (
      form.orderSizeType === OrderSizeTypeEnum.percFree ||
      form.orderSizeType === OrderSizeTypeEnum.percTotal
    ) {
      return null;
    }
    const size = Number(form.baseOrderSize);
    const deals = maxDeals ?? 1;
    const total = Number.isFinite(size) && size > 0 ? size * deals : 0;
    const currency =
      form.orderSizeType === OrderSizeTypeEnum.usd
        ? 'USD'
        : form.orderSizeType === OrderSizeTypeEnum.base
          ? 'Base'
          : (knownQuote ?? 'Quote');
    const available =
      form.orderSizeType === OrderSizeTypeEnum.quote ? quoteBalance : undefined;
    const pct =
      available !== undefined && available > 0 ? (total / available) * 100 : null;
    return {
      title: 'Capital required',
      symbol:
        form.orderSizeType === OrderSizeTypeEnum.usd ? 'USD' : (knownQuote ?? currency),
      amountLabel: fmt(total),
      totalLabel: `${fmt(total)} ${currency}`,
      rows: [
        {
          label: `Base orders (×${deals} deals)`,
          value: `${fmt(total)} ${currency}`,
        },
      ],
      dca: null,
      availableLabel:
        available !== undefined ? `${fmt(available)} ${currency}` : null,
      pctRequired: pct,
      overspend: pct !== null && pct > 100,
    };
  }, [
    form.baseOrderSize,
    form.orderSizeType,
    maxDeals,
    knownQuote,
    quoteBalance,
  ]);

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
  const visibleErrors: SignalFormErrors = React.useMemo(
    () => (showErrors ? errors : {}),
    [showErrors, errors]
  );
  const hasErrors = Object.keys(errors).length > 0;
  const alerts = React.useMemo<BotFormAlerts>(() => {
    const out: Record<string, BotFormAlert[]> = {};
    for (const [field, message] of Object.entries(visibleErrors)) {
      if (!message) continue;
      out[field] = rowAlerts(
        message,
        NAV_IDS[field as keyof SignalFormState] ?? field
      );
    }
    return out as BotFormAlerts;
  }, [visibleErrors]);
  const alertsOf = (field: keyof SignalFormState) =>
    rowAlerts(visibleErrors[field], NAV_IDS[field] ?? field);

  const submit = React.useCallback(() => {
    setShowErrors(true);
    if (hasErrors) return;
    onSubmit(form, futures);
  }, [hasErrors, onSubmit, form, futures]);

  // ── Sections + navigation (the bot form's sticky tabs and scroll-spy) ──
  const sectionOn = React.useCallback(
    (s: SectionDef) => (s.toggle ? form[s.toggle] : true),
    [form]
  );
  const navTabs = React.useMemo<ScrollableTabItem[]>(
    () =>
      SECTIONS.filter(sectionOn).map(({ id, label, icon }) => ({
        id,
        label,
        icon,
      })),
    [sectionOn]
  );
  const [collapsed, setCollapsed] = React.useState<Set<SectionId>>(
    () => new Set()
  );
  const [activeTab, setActiveTab] = React.useState<string>('basic');
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const sectionRefs = React.useRef<Partial<Record<string, HTMLElement | null>>>(
    {}
  );
  const clickedTab = React.useRef<string | null>(null);
  const handleTabChange = React.useCallback((tabId: string) => {
    setActiveTab(tabId);
    const el = sectionRefs.current[tabId];
    const container = scrollRef.current;
    if (!el || !container) return;
    clickedTab.current = tabId;
    const offset =
      el.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop -
      16;
    container.scrollTo({ top: offset, behavior: 'smooth' });
  }, []);
  React.useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const ids = navTabs.map((t) => t.id);
    const onScroll = () => {
      if (clickedTab.current) return;
      const active = pickActiveSection(
        measureSectionTops(container, ids, (id) => sectionRefs.current[id]),
        isScrolledToBottom(container)
      );
      if (active) setActiveTab(active);
    };
    const release = () => {
      clickedTab.current = null;
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      container.addEventListener(e, release, { passive: true });
    }
    return () => {
      container.removeEventListener('scroll', onScroll);
      for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
        container.removeEventListener(e, release);
      }
    };
  }, [navTabs]);

  // ── Fields ───────────────────────────────────────────────────────────
  const isPercSize =
    form.orderSizeType === OrderSizeTypeEnum.percFree ||
    form.orderSizeType === OrderSizeTypeEnum.percTotal;
  const quoteLabel = knownQuote ?? 'Quote';
  const currencyReferenceOptions = React.useMemo(
    () => [
      { value: 'base' as const, label: 'Base' },
      { value: 'quote' as const, label: quoteLabel },
      { value: 'percFree' as const, label: `% Free ${quoteLabel}` },
      { value: 'percTotal' as const, label: `% Total ${quoteLabel}` },
      { value: 'usd' as const, label: 'USD' },
    ],
    [quoteLabel]
  );
  const sizeUnit =
    form.orderSizeType === OrderSizeTypeEnum.usd
      ? 'USD'
      : form.orderSizeType === OrderSizeTypeEnum.base
        ? 'Base'
        : quoteLabel;
  // The icon is the unit's own (a base size has no coin before a signal: the
  // label's letter tile, never another coin).
  const sizeIcon = <CoinIcon symbol={sizeUnit} size="md" />;
  const leverage = Math.max(1, Math.round(Number(form.leverage) || 1));
  const setLeverage = (value: number | string) => {
    const n = Number(value);
    update(
      'leverage',
      Number.isFinite(n) && n > 0 ? String(Math.min(125, Math.round(n))) : ''
    );
  };

  const fieldsOf = (id: SectionId): React.ReactNode => {
    switch (id) {
      case 'basic':
        return (
          <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
            <SettingsRow
              name="Bot Name"
              tooltip={SIGNAL_TOOLTIPS.name}
              navId="name"
            >
              <FieldVariableBinding
                path="name"
                varType="text"
                tooltip="Bind bot name"
                variant="inline"
                onVariableSelected={(v) => applyVariable('name', v)}
                onVariableResolved={(v) => applyVariable('name', v)}
              >
                <Input
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="Enter a descriptive bot name"
                  maxLength={100}
                  data-testid="signal-name"
                />
              </FieldVariableBinding>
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
            </div>
            <SettingsRow
              name="Max open deals"
              tooltip={SIGNAL_TOOLTIPS.maxDeals}
              navId="max-open-deals"
              alerts={alertsOf('maxNumberOfOpenDeals')}
            >
              <div className="space-y-xs">
                <FieldVariableBinding
                  path="maxNumberOfOpenDeals"
                  varType="int"
                  tooltip="Bind max open deals"
                  variant="inline"
                  onVariableSelected={(v) =>
                    applyVariable('maxNumberOfOpenDeals', v)
                  }
                  onVariableResolved={(v) =>
                    applyVariable('maxNumberOfOpenDeals', v)
                  }
                >
                  <NumberInput
                    value={form.maxNumberOfOpenDeals}
                    onChange={(v) =>
                      update('maxNumberOfOpenDeals', String(v ?? ''))
                    }
                    min={1}
                    step={1}
                    showControls={false}
                    endAdornment={unitAdornment('deals', { size: 'sm' })}
                    className="w-full"
                    disabled={isBound('maxNumberOfOpenDeals')}
                    data-testid="signal-max-deals"
                  />
                </FieldVariableBinding>
                <p className="text-xs text-muted-foreground">
                  Max opened deals {MAX_SIGNAL_OPEN_DEALS}
                </p>
              </div>
            </SettingsRow>
          </MasonryLayout>
        );
      case 'pairs':
        return (
          <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
            <SettingsRow
              name="Quote currency"
              tooltip={SIGNAL_TOOLTIPS.quoteFilter}
              navId="quote-currency"
              alerts={alertsOf('quoteFilter')}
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
              navId="block-pairs"
              alerts={alertsOf('blockPairs')}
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
            </SettingsRow>
          </MasonryLayout>
        );
      case 'strategy':
        return (
          <>
            <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
              {!futures ? (
                <SettingsRow
                  name="Profit Currency"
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
                      { value: 'quote', label: quoteLabel },
                    ]}
                    className="w-full"
                  />
                </SettingsRow>
              ) : null}
              {futures ? (
                <SettingsRow
                  name="Margin & Leverage"
                  tooltip={SIGNAL_TOOLTIPS.marginLeverage}
                  colSpan="full"
                  navId="leverage"
                  alerts={alertsOf('leverage')}
                >
                  <div className="space-y-md rounded-lg bg-muted p-md">
                    <div className="space-y-xs">
                      <div className="flex items-center gap-xs">
                        <Label>Margin Type</Label>
                        <Tooltip tooltip={SIGNAL_TOOLTIPS.marginType}>
                          <InfoIcon />
                        </Tooltip>
                      </div>
                      <div data-testid="signal-margin-type">
                        <MarginTypeSelector
                          marginType={form.marginType}
                          onMarginTypeChange={(m) => update('marginType', m)}
                          availableTypes={
                            isPaper
                              ? [BotMarginTypeEnum.isolated]
                              : [
                                  BotMarginTypeEnum.isolated,
                                  BotMarginTypeEnum.cross,
                                ]
                          }
                        />
                      </div>
                    </div>
                    <div className="space-y-xs" data-testid="signal-leverage">
                      <div className="flex items-center gap-xs">
                        <Label>Leverage</Label>
                        <Tooltip tooltip={SIGNAL_TOOLTIPS.leverage}>
                          <InfoIcon />
                        </Tooltip>
                      </div>
                      <LeverageSlider
                        value={leverage}
                        onChange={setLeverage}
                        inputValue={form.leverage}
                        onInputChange={setLeverage}
                        min={1}
                        max={125}
                      />
                      <p className="text-xs text-muted-foreground">
                        Max available leverage: 125×
                      </p>
                    </div>
                  </div>
                </SettingsRow>
              ) : null}
              <SettingsRow
                name="Base Order Size"
                tooltip={SIGNAL_TOOLTIPS.orderSize}
                navId="baseOrderSize"
                alerts={alertsOf('baseOrderSize')}
              >
                <div data-testid="signal-order-size">
                  <FieldVariableBinding
                    path="baseOrderSize"
                    varType="number"
                    tooltip="Bind base order size"
                    variant="inline"
                    onVariableSelected={(v) => applyVariable('baseOrderSize', v)}
                    onVariableResolved={(v) => applyVariable('baseOrderSize', v)}
                  >
                  <BalanceInput
                    value={
                      form.baseOrderSize === ''
                        ? (undefined as unknown as number)
                        : Number(form.baseOrderSize)
                    }
                    onChange={(v) =>
                      update(
                        'baseOrderSize',
                        Number.isFinite(v) && v > 0 ? String(v) : ''
                      )
                    }
                    currency={sizeUnit}
                    unitLabel={sizeUnit}
                    coinIcon={sizeIcon}
                    placeholder={isPercSize ? '10' : '100'}
                    currencyReference={form.orderSizeType}
                    onCurrencyReferenceChange={(v) =>
                      update('orderSizeType', v)
                    }
                    currencyReferenceOptions={currencyReferenceOptions}
                    currencyReferenceTooltip={SIGNAL_TOOLTIPS.orderSizeType}
                    disableBalanceValidation
                    showBalance={sizeBalance !== undefined}
                    {...(sizeBalance !== undefined
                      ? {
                          availableBalance: sizeBalance,
                          balanceCurrency: quoteLabel,
                          balanceAmount: sizeBalance,
                        }
                      : {})}
                    onRefreshBalance={refreshBalances}
                    showRefreshButton={!!form.exchangeUUID}
                    isBalanceLoading={balanceLoading}
                    showPercentageButtons={
                      form.orderSizeType === OrderSizeTypeEnum.quote &&
                      sizeBalance !== undefined
                    }
                    disabled={isBound('baseOrderSize')}
                    min={0}
                    {...(isPercSize ? { max: 100 } : {})}
                    errorField="signalBaseOrderSize"
                    navId="baseOrderSize"
                    endAdornment={
                      isPercSize
                        ? unitAdornment('%', { tone: 'muted', size: 'xs' })
                        : undefined
                    }
                  />
                  </FieldVariableBinding>
                  {minimumOrder &&
                  form.orderSizeType === OrderSizeTypeEnum.quote ? (
                    <SettingsAlert
                      variant="info"
                      title={`Minimum order: ${fmt(minimumOrder)} ${quoteLabel}.`}
                      className="mt-xs"
                    />
                  ) : null}
                </div>
              </SettingsRow>
            </MasonryLayout>
            <OrderExecutionSettings
              stage="entry"
              trigger="webhook"
              modeContext={{
                // A spot short is funded from the base balance: its entry
                // is one order (the engine does not split it).
                entrySplitBlocked: !futures && form.allowShort,
              }}
              value={form.entryExecution}
              onChange={(v) => update('entryExecution', v)}
            />
          </>
        );
      case 'signal':
        return (
          <>
            <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
              <SwitchRow
                name="Allow short"
                tooltip={SIGNAL_TOOLTIPS.allowShort}
                checked={form.allowShort}
                onChange={(v) => {
                  allowShortTouched.current = true;
                  update('allowShort', v);
                }}
                testId="signal-allow-short"
              />
              <SwitchRow
                name="Reverse on opposite enter"
                tooltip={SIGNAL_TOOLTIPS.reverseOnOpposite}
                checked={form.reverseOnOpposite}
                onChange={(v) => update('reverseOnOpposite', v)}
                testId="signal-reverse"
              />
              <SwitchRow
                name="Open when strategy already in a position"
                tooltip={SIGNAL_TOOLTIPS.openOnReconcile}
                checked={form.openOnReconcile}
                onChange={(v) => update('openOnReconcile', v)}
                testId="signal-open-on-reconcile"
              />
              <SwitchRow
                name="Size from signal"
                tooltip={SIGNAL_TOOLTIPS.sizeFromSignal}
                checked={form.sizeFromSignal}
                onChange={(v) => update('sizeFromSignal', v)}
                testId="signal-size-from-signal"
              />
              <SettingsRow
                name="Max signal age"
                tooltip={SIGNAL_TOOLTIPS.maxSignalAge}
                navId="max-signal-age"
                alerts={alertsOf('maxSignalAgeSec')}
              >
                <NumberInput
                  value={form.maxSignalAgeSec}
                  onChange={(v) => update('maxSignalAgeSec', String(v ?? ''))}
                  min={0}
                  step={1}
                  showControls={false}
                  endAdornment={unitAdornment('sec', { size: 'sm' })}
                  className="w-full"
                  data-testid="signal-max-age"
                />
              </SettingsRow>
            </MasonryLayout>
            <OrderExecutionSettings
              stage="close"
              trigger="webhook"
              name="Signal close execution"
              tooltip={SIGNAL_TOOLTIPS.closeExecution}
              value={form.closeExecution}
              onChange={(v) => update('closeExecution', v)}
            />
          </>
        );
      case 'take-profit':
        return (
          <>
            <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
              <SettingsRow
                name="Take Profit"
                tooltip={SIGNAL_TOOLTIPS.takeProfit}
                navId="take-profit"
                alerts={alertsOf('tpPerc')}
              >
                <div data-testid="signal-tp">
                  <InputButtonsSlider
                    value={form.tpPerc}
                    onChange={(v) => update('tpPerc', String(v ?? ''))}
                    min={0}
                    max={250}
                    step={0.1}
                    precision={3}
                    placeholder="1.0"
                    endAdornment={unitAdornment('%')}
                    isInvalid={!!visibleErrors.tpPerc}
                    sliderMin={0.1}
                    sliderMax={250}
                    sliderValue={Math.abs(Number(form.tpPerc) || 0)}
                    presetButtons={TP_PRESETS}
                    varBindingPath="tpPerc"
                    varType="number"
                    varTooltip="Bind take profit %"
                    onVariableSelected={(v) => applyVariable('tpPerc', v)}
                    onVariableResolved={(v) => applyVariable('tpPerc', v)}
                    isVariableBound={isBound('tpPerc')}
                  />
                </div>
              </SettingsRow>
            </MasonryLayout>
            <OrderExecutionSettings
              stage="tp"
              trigger="level"
              value={form.tpExecution}
              onChange={(v) => update('tpExecution', v)}
            />
          </>
        );
      case 'stop-loss':
        return (
          <>
            <MasonryLayout gap={16} containerBreakpoints={SECTION_GRID}>
              <SettingsRow
                name="Stop Loss"
                tooltip={SIGNAL_TOOLTIPS.stopLoss}
                navId="stop-loss"
                alerts={alertsOf('slPerc')}
              >
                <div data-testid="signal-sl">
                  {/* Shown below the entry as in the bot form (-2%); the
                      form keeps the distance, the server stores it signed. */}
                  <InputButtonsSlider
                    value={form.slPerc === '' ? '' : `-${form.slPerc}`}
                    onChange={(v) =>
                      update(
                        'slPerc',
                        v === '' || v === undefined
                          ? ''
                          : String(Math.abs(Number(v)))
                      )
                    }
                    min={-99.9}
                    max={0}
                    step={0.1}
                    precision={3}
                    placeholder="-1.0"
                    endAdornment={unitAdornment('%')}
                    isInvalid={!!visibleErrors.slPerc}
                    sliderMin={0.1}
                    sliderMax={99}
                    sliderValue={Math.abs(Number(form.slPerc) || 0)}
                    onSliderChange={(v) => update('slPerc', String(v))}
                    presetButtons={SL_PRESETS}
                    varBindingPath="slPerc"
                    varType="number"
                    varTooltip="Bind stop loss %"
                    onVariableSelected={(v) => applyVariable('slPerc', v)}
                    onVariableResolved={(v) => applyVariable('slPerc', v)}
                    isVariableBound={isBound('slPerc')}
                  />
                </div>
              </SettingsRow>
            </MasonryLayout>
            <OrderExecutionSettings
              stage="sl"
              trigger="level"
              value={form.slExecution}
              onChange={(v) => update('slExecution', v)}
            />
          </>
        );
      default:
        return null;
    }
  };

  // ── Footer (the bot form's save row) ─────────────────────────────────
  const submitLabel = saving
    ? mode === 'create'
      ? 'CREATING...'
      : 'SAVING...'
    : mode === 'create'
      ? 'CREATE BOT'
      : 'SAVE SETTINGS';
  const submitDisabled = saving || readOnly || (showErrors && hasErrors);
  const submitTitle =
    mode === 'create' ? SIGNAL_TOOLTIPS.create : SIGNAL_TOOLTIPS.save;
  const affiliate = !!currentExchange?.affiliate;
  // The bot form's ⋮ menu: the actions registry's form items for this bot.
  const [showResetConfirm, setShowResetConfirm] = React.useState(false);
  const overflowMenuItems = React.useMemo(
    (): OverflowMenuItem[] =>
      (mapWidgetMenuItemsToPanelMenu(
        formMenuItems.map((item) => ({
          label: item.label,
          ...(item.icon ? { icon: item.icon } : {}),
          ...(item.disabled ? { disabled: true } : {}),
          onSelect:
            item.id === 'resetDefaults'
              ? () => setShowResetConfirm(true)
              : (item.onSelect ?? (() => undefined)),
        })),
        { triggerAriaLabel: 'Open form options', idPrefix: 'signal-form-menu' }
      )?.items ?? []) as OverflowMenuItem[],
    [formMenuItems]
  );
  const resetToDefaults = React.useCallback(() => {
    setForm((prev) => ({
      ...createDefaultSignalForm(futures),
      // The account stays: Reset changes the settings, not where they trade.
      exchangeUUID: prev.exchangeUUID,
      exchange: prev.exchange,
      profitCurrency: defaultProfitCurrency(prev.exchange),
    }));
    allowShortTouched.current = false;
    setShowErrors(false);
    toast.success('Settings reset to defaults');
  }, [futures]);
  const buttonConfigs = React.useMemo((): ResponsiveButtonConfig[] => {
    const configs: ResponsiveButtonConfig[] = [
      {
        id: 'submit',
        priority: BUTTON_PRIORITIES.SUBMIT,
        fullContent: () => (
          <FormSubmitButton
            mode={mode}
            label={submitLabel}
            onClick={submit}
            pending={saving}
            disabled={submitDisabled}
            title={submitTitle}
            demo={readOnly}
            data-testid="signal-save"
          />
        ),
        compactContent: (
          <FormSubmitButton
            compact
            mode={mode}
            label={submitLabel}
            onClick={submit}
            pending={saving}
            disabled={submitDisabled}
            title={submitTitle}
          />
        ),
        neverOverflow: true,
      },
      // The cost is shown when creating and when editing: a save that
      // changes Max open deals re-locks the credits (spec 347).
      {
        id: 'credits',
        priority: BUTTON_PRIORITIES.CREDITS,
        fullContent: ({ isCompact }: ResponsiveButtonRenderProps) => (
          <span data-testid="signal-credits">
            <CreditsChip
              isCompact={isCompact}
              credits={credits}
              affiliate={affiliate}
              rows={creditRows}
            />
          </span>
        ),
        compactContent: (
          <CreditsChip
            isCompact
            credits={credits}
            affiliate={affiliate}
            rows={creditRows}
          />
        ),
      },
    ];
    if (mode === 'create' && fundsInfo) {
      configs.push({
        id: 'funds',
        priority: BUTTON_PRIORITIES.FUNDS,
        fullContent: ({ isCompact }: ResponsiveButtonRenderProps) => (
          <FundsChip isCompact={isCompact} info={fundsInfo} />
        ),
        compactContent: <FundsChip isCompact info={fundsInfo} />,
      });
    }
    if (mode === 'edit' && statusControl) {
      const label = statusControl.active ? 'STOP' : 'START';
      const icon = statusControl.active ? Square : Play;
      const toggle = (compact: boolean) => (
        <FormToggleButton
          compact={compact}
          icon={icon}
          label={label}
          onClick={statusControl.onToggle}
          active={statusControl.active}
          pending={statusControl.pending}
          {...(statusControl.pendingLabel
            ? { pendingLabel: statusControl.pendingLabel }
            : {})}
          disabled={statusControl.pending || readOnly}
        />
      );
      configs.push({
        id: 'toggle',
        priority: BUTTON_PRIORITIES.TOGGLE,
        fullContent: toggle(false),
        compactContent: toggle(true),
        menuLabel: label,
        menuIcon: icon,
        onMenuClick: statusControl.onToggle,
        disabled: statusControl.pending || readOnly,
      });
    }
    return configs;
  }, [
    mode,
    submitLabel,
    submit,
    saving,
    submitDisabled,
    submitTitle,
    readOnly,
    credits,
    affiliate,
    creditRows,
    fundsInfo,
    statusControl,
  ]);

  return (
    // Not a <form>: the pair picker's dialog renders through a portal, and a
    // button in it would otherwise submit this form (React events bubble
    // through portals). Saving is the footer button only, as in the bot form.
    <BotVarBindingContext.Provider value={bindingContext}>
    <div className="flex h-full min-h-0 flex-col" data-testid="signal-bot-form">
      <div className="sticky top-2 z-30 mx-1 mb-3 rounded-lg bg-background/95 px-2 py-1.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <div className="min-w-0 flex-1">
              <ScrollableFormTabNavigation
                tabs={navTabs}
                activeTab={activeTab}
                onTabChange={handleTabChange}
              />
            </div>
            <BotFormAlertButton alerts={alerts} />
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <div
          ref={scrollRef}
          className="custom-scrollbar h-full overflow-y-auto px-2"
        >
          <fieldset className="m-0 min-w-0 space-y-md border-0 p-0 pb-2">
            {SECTIONS.map((section) => {
              const on = sectionOn(section);
              const isCollapsed = section.toggle
                ? !on
                : collapsed.has(section.id);
              return (
                <div
                  key={section.id}
                  ref={(el) => {
                    sectionRefs.current[section.id] = el;
                  }}
                  id={`section-${section.id}`}
                  data-section-id={section.id}
                  className="scroll-mt-4 transition-opacity"
                >
                  <SectionHeader
                    icon={section.icon}
                    label={section.label}
                    {...(section.tooltip ? { tooltip: section.tooltip } : {})}
                    ariaControlsId={`section-${section.id}`}
                    showCollapse={section.toggle ? on : true}
                    collapsed={section.toggle ? false : isCollapsed}
                    onToggleCollapse={() =>
                      setCollapsed((prev) => {
                        const next = new Set(prev);
                        if (next.has(section.id)) next.delete(section.id);
                        else next.add(section.id);
                        return next;
                      })
                    }
                    hasToggle={!!section.toggle}
                    toggleChecked={on}
                    onToggleChange={(v) => {
                      if (section.toggle) update(section.toggle, v);
                    }}
                    toggleId={
                      section.toggle === 'useTp'
                        ? 'signal-use-tp'
                        : section.toggle === 'useSl'
                          ? 'signal-use-sl'
                          : `toggle-${section.id}`
                    }
                    sectionId={section.id}
                  />
                  {!isCollapsed ? (
                    <div className="mb-md space-y-md">
                      {fieldsOf(section.id)}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        </div>
      </div>
      <div className="shrink-0">
        {submitError ? (
          <InlineError
            title="Could not save"
            message={submitError}
            className="mb-2"
          />
        ) : null}
        <FormFooterFrame>
          <ResponsiveButtonRow
            buttons={buttonConfigs}
            gap={8}
            buffer={16}
            alignment="left"
            highestPriorityFullWidth
            compactThreshold={280}
            enableOverflowMenu={overflowMenuItems.length > 0}
            overflowMenuItems={overflowMenuItems}
            overflowMenuTriggerClassName="rounded-lg"
          />
          <ConfirmationDialog
            open={showResetConfirm}
            onOpenChange={setShowResetConfirm}
            title="Reset to defaults?"
            description="This resets all settings to their defaults and cannot be undone."
            confirmText="Reset"
            variant="destructive"
            onConfirm={resetToDefaults}
          />
        </FormFooterFrame>
      </div>
    </div>
    </BotVarBindingContext.Provider>
  );
};

export default SignalBotForm;
