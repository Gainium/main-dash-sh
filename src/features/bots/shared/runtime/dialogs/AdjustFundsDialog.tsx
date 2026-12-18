import React, { useMemo } from 'react';
import { Plus, Minus, Wallet } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { InlineError } from '@/components/ui/inline-error';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { NumberInput } from '@/components/ui/number-input';
import { BalanceInput } from '@/components/ui/balance-input';
import CoinIcon from '@/components/widgets/shared/CoinIcon';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import SettingsAlert from '@/components/ui/SettingsAlert';
import { InfoIcon, Tooltip } from '@/components/ui/tooltip';
import getLatestPrices, { getLocalPrices } from '@/helper/price';
import {
  ADD_AMOUNT_MODE_ORDER,
  AMOUNT_MODE_ORDER,
  MAX_PERCENT,
  resolvePercentOfAvailable,
  amountModeLabel,
  fromAmountMode,
  toAmountMode,
  type AmountMode,
  type PercentBasis,
} from './adjustFundsAmount';
import { useDealFreeBalance } from './useDealFreeBalance';
import { LimitPriceField } from './LimitPriceField';
import { useLimitPriceInput } from './useLimitPriceInput';
import { OrderExecutionSettings } from '@/features/bots/shared/components/OrderExecutionSettings';
import {
  EXECUTION_MODE_DEFAULTS,
  type OrderExecution,
} from '@/types/orderExecution';
import {
  comboFundsOutcome,
  dcaFundsOutcome,
  percentHint,
  type FundsOutcome,
  type PairLimits,
  type PendingLevels,
} from './fundsOutcome';
import { useTradingPairsFromContext } from '@/contexts/ExchangeDataContext';
import { isCoinmExchange, removePaperPrefix } from '@/utils/exchangeUtils';
import {
  AddFundsTypeEnum,
  ExchangeEnum,
  OrderSizeTypeEnum,
  StatusEnum,
  type AddFundsSettings,
  type Prices,
} from '@/types';

/* export type FundsScopeOptionValue = 'bot' | 'deal' | string; */

/* export interface FundsScopeOption {
  value: FundsScopeOptionValue;
  label: string;
  description?: string;
} */

export interface FundsBalanceSnapshot {
  label: string;
  value: string;
  emphasis?: boolean;
}

interface AdjustFundsDialogBaseProps {
  /** Dialog visibility flag controlled by the parent */
  open: boolean;
  /** Update handler when dialog visibility changes */
  onOpenChange: (open: boolean) => void;
  /** Handler invoked when the user confirms the adjustment */
  onConfirm: (settings: AddFundsSettings) => void;
  /** Optional defaults when the dialog opens */
  defaultSettings?: Partial<AddFundsSettings>;
  /** Provide custom scope options (bot/deal). Defaults to bot-only */
  /* scopeOptions?: FundsScopeOption[]; */
  /** Controls loading state when confirm action is busy */
  isProcessing?: boolean;
  /** Human-friendly target (e.g. "BTC/USDT bot") */
  targetName?: string;
  /** Base asset string shown in selectors */
  baseAsset?: string;
  /** Quote asset string shown in selectors */
  quoteAsset?: string;
  /**
   * Symbol and exchange of the deal being adjusted. Supplied together they let
   * the dialog resolve a live market price and seed the limit-price box with
   * it. Both are optional because the bulk mount adjusts a selection that can
   * span several symbols, where no single price is meaningful.
   */
  symbol?: string;
  exchange?: string;
  /**
   * What a percentage resolves to for this deal, so the dialog can show the
   * base amount behind the percentage instead of leaving the user to work it
   * out. Absent for a multi-deal selection, where each deal resolves
   * differently and one number would be wrong for the rest.
   */
  percentBasis?: PercentBasis | undefined;
  /** Optional balance snapshot for quick reference */
  balances?: FundsBalanceSnapshot[];
  /**
   * The exchange account the deal trades on. Supplied for a single deal, it
   * lets an ADD resolve the free balance that caps it. Omitted for a bulk
   * selection spanning several accounts, where one balance would be wrong for
   * the rest — the same reason `percentBasis` is omitted there.
   */
  exchangeUUID?: string | undefined;
  /**
   * Futures deal. The free spot-wallet balance is not a valid ceiling for one:
   * the funds sit in margin, so `free` reads 0 on a running bot and every
   * positive size would look like it exceeds the balance (forum #4921 /
   * bug #94, the same reason `BalanceInput` carries
   * `disableBalanceValidation`). An add on a futures deal therefore shows no
   * ceiling rather than a confident wrong one.
   */
  futures?: boolean | undefined;
  /**
   * Long deal. Decides which asset an ADD actually spends, which is not the
   * asset the amount happens to be typed in: a long buys base with quote, a
   * short sells base for quote. Spot shorts are a real case here, so this
   * cannot be inferred from `futures`.
   */
  long?: boolean | undefined;
  /**
   * How many deals this adjustment will be applied to. Anything above 1
   * switches the copy to the bulk wording, so it is explicit that the amount
   * entered here is applied to EACH selected deal, not split between them.
   */
  targetCount?: number;
  /**
   * Combo deals scale every DCA level by one factor instead of placing a
   * single order: market only, and the preview explains the scaling.
   */
  dealKind?: 'dca' | 'combo' | undefined;
  /** Combo: the deal's DCA levels still resting, which the scaling resizes. */
  pendingLevels?: PendingLevels | undefined;
}

export type AdjustFundsDialogMode = 'add' | 'reduce';

export interface AdjustFundsDialogProps extends AdjustFundsDialogBaseProps {
  mode: AdjustFundsDialogMode;
}

/* const DEFAULT_SCOPE: FundsScopeOption = {
  value: 'bot',
  label: 'This bot',
}; */

const ICONS: Record<
  AdjustFundsDialogMode,
  React.ComponentType<{ className?: string }>
> = {
  add: Plus,
  reduce: Minus,
};

const TITLES: Record<AdjustFundsDialogMode, string> = {
  add: 'Add funds',
  reduce: 'Reduce funds',
};

const DESCRIPTIONS: Record<AdjustFundsDialogMode, string> = {
  add: 'Inject additional capital into the deal.' /* 'Inject additional capital into the running bot or a specific deal.' */,
  reduce:
    'Withdraw capital from the running deal.' /* 'Withdraw capital from the running bot or a specific deal.' */,
};

const SECONDARY_ACTION_TEXT: Record<AdjustFundsDialogMode, string> = {
  add: 'Add funds',
  reduce: 'Reduce funds',
};

const BULK_FOOTNOTES: Record<AdjustFundsDialogMode, (count: number) => string> = {
  add: (count) =>
    `The selected amount is appended to each of the ${count} deals — it is not split between them.`,
  reduce: (count) =>
    `The selected amount is withdrawn from each of the ${count} deals — it is not split between them.`,
};

const COMBO_SCALE_TOOLTIP =
  'Every DCA level of the deal is scaled by this factor. Filled levels are topped up at market now and their minigrid orders grow with them; levels still pending are resized. No new level is added.';

const COMBO_REDUCE_SCALE_TOOLTIP =
  'Every DCA level of the deal is scaled by this factor. Part of the filled position is sold at market now and its minigrid orders shrink with it; levels still pending are resized.';

const COMBO_AMOUNT_TOOLTIP =
  'An amount is spread over every DCA level: what the filled levels cost at today’s price plus what the pending levels will spend.';

const WAIT_FOR_PRICE_TOOLTIPS_NOTE =
  'Nothing is placed on the exchange and no balance is reserved until then, so your funds stay free. It may fill past the price in a fast move, and fails if the balance was used meanwhile.';
const WAIT_FOR_PRICE_TOOLTIP: Record<'add' | 'reduce', string> = {
  add: `The bot waits until price reaches your trigger, then adds the funds with the order type above. ${WAIT_FOR_PRICE_TOOLTIPS_NOTE}`,
  reduce: `The bot waits until price reaches your trigger, then reduces the funds with the order type above. Nothing is placed on the exchange until then. It may fill past the price in a fast move.`,
};

const ORDER_TYPE_TOOLTIPS: Record<AdjustFundsDialogMode, string> = {
  add: 'Market fills immediately. Limit waits at your price until it fills. Chasing limit follows the price until it fills. Split order adds a large amount in several smaller orders.',
  reduce:
    'Market fills immediately. Limit waits at your price until it fills.',
};

const RAISED_TO_MINIMUM_TOOLTIP =
  'Below the exchange minimum order size, so the order is raised to it.';

const formatPrice = (value: number) =>
  value.toLocaleString(undefined, {
    maximumFractionDigits: value >= 100 ? 2 : value >= 1 ? 4 : 8,
  });

const OutcomeRow: React.FC<{
  label: string;
  tooltip?: string;
  children: React.ReactNode;
}> = ({ label, tooltip, children }) => (
  <div className="flex items-center justify-between gap-sm">
    <span className="flex items-center gap-xs text-muted-foreground">
      {label}
      {tooltip ? (
        <Tooltip tooltip={tooltip}>
          <InfoIcon />
        </Tooltip>
      ) : null}
    </span>
    <span className="font-medium tabular-nums text-right">{children}</span>
  </div>
);

const RESET_PAYLOAD = {
  qty: '',
  useLimitPrice: false,
  limitPrice: '',
  asset: OrderSizeTypeEnum.quote,
  type: AddFundsTypeEnum.fixed,
} satisfies Partial<AddFundsSettings> & { limitPrice: string };

const sanitizeQuantity = (value: string) => value.replace(/[^0-9.,]/g, '');

const toNumber = (value: string): number | null => {
  if (!value.trim()) {
    return null;
  }
  const normalized = value.replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeNumberString = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) {
    return trimmed;
  }

  const normalized = trimmed.replace(/,/g, '.');
  return normalized;
};

/**
 * Enough digits to be useful for both a ~1900-XPL position and a 0.0024-BTC
 * one. The order itself is rounded to the pair's lot step when the pair's
 * filters are known (`usePairLimits`); the price it fills at is not, so every
 * number built from this is prefixed with "≈".
 */
const formatQty = (value: number) =>
  value
    .toFixed(value >= 1 ? 4 : 8)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');

/**
 * Live market price for one symbol, or null when the caller did not say which
 * symbol this is for, or prices have not arrived yet.
 *
 * The dialog resolves this itself rather than taking a price prop: every mount
 * has the symbol to hand, but only some already hold a price, and seeding a
 * limit order from a stale one is worse than leaving the box empty.
 */
export const useMarketPrice = (symbol?: string, exchange?: string) => {
  const [price, setPrice] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!symbol) {
      setPrice(null);
      return;
    }

    // Prefer the exact venue, but fall back to the symbol on any venue: the
    // feed labels some entries 'all', and a price from a sibling venue is a
    // better starting point than none.
    const pick = (prices: Prices) =>
      (exchange
        ? prices.find((p) => p.symbol === symbol && p.exchange === exchange)
        : undefined) ?? prices.find((p) => p.symbol === symbol);

    const cached = pick(getLocalPrices());
    setPrice(cached ? cached.price : null);

    const unsubscribe = getLatestPrices((result) => {
      if (result.status !== StatusEnum.ok || !result.data) {
        return;
      }
      const match = pick(result.data);
      if (match) {
        setPrice(match.price);
      }
    }, exchange === ExchangeEnum.binanceUS);

    return () => unsubscribe();
  }, [symbol, exchange]);

  return price;
};

/**
 * The pair's lot step and exchange minimums, which the engine rounds and
 * checks the order against. Null when the pair is not in the loaded list, or
 * on a coin-margined deal, whose orders the engine sizes in contracts.
 */
export const usePairLimits = (
  symbol?: string,
  exchange?: string,
  baseAsset?: string,
  quoteAsset?: string
): PairLimits | null => {
  const { pairsByExchange } = useTradingPairsFromContext();
  return React.useMemo(() => {
    if (!symbol || !exchange || !pairsByExchange || isCoinmExchange(exchange)) {
      return null;
    }
    const base = (baseAsset ?? '').toUpperCase();
    const quote = (quoteAsset ?? '').toUpperCase();
    const venues = [
      exchange,
      removePaperPrefix(exchange as ExchangeEnum),
    ].map((e) => e.toUpperCase());
    for (const venue of venues) {
      const entry = Object.entries(pairsByExchange).find(
        ([name]) => name.toUpperCase() === venue
      );
      const match = entry?.[1].find((p) =>
        base && quote
          ? (p.baseAsset?.name ?? '').toUpperCase() === base &&
            (p.quoteAsset?.name ?? '').toUpperCase() === quote
          : p.pair === symbol
      );
      if (match && match.baseAsset.step > 0) {
        return {
          step: match.baseAsset.step,
          minBase: match.baseAsset.minAmount ?? 0,
          minQuote: match.quoteAsset.minAmount ?? 0,
        };
      }
    }
    return null;
  }, [symbol, exchange, baseAsset, quoteAsset, pairsByExchange]);
};

export const AdjustFundsDialog: React.FC<AdjustFundsDialogProps> = ({
  mode,
  open,
  onOpenChange,
  onConfirm,
  defaultSettings,
  /* scopeOptions = [DEFAULT_SCOPE], */
  isProcessing = false,
  targetName,
  baseAsset,
  quoteAsset,
  symbol,
  exchange,
  percentBasis,
  balances,
  exchangeUUID,
  futures = false,
  long = true,
  targetCount = 1,
  dealKind = 'dca',
  pendingLevels,
}) => {
  const isBulk = targetCount > 1;
  const isCombo = dealKind === 'combo';
  const [quantity, setQuantity] = React.useState<string>(RESET_PAYLOAD.qty);
  const [asset, setAsset] = React.useState<OrderSizeTypeEnum>(
    defaultSettings?.asset ?? RESET_PAYLOAD.asset
  );
  const [type, setType] = React.useState<AddFundsTypeEnum>(
    defaultSettings?.type ?? RESET_PAYLOAD.type
  );
  // The same execution block as the Close dialog. Combo deals scale every
  // level at market, so they have none.
  const initialExecution: OrderExecution = defaultSettings?.useLimitPrice
    ? EXECUTION_MODE_DEFAULTS.limit
    : EXECUTION_MODE_DEFAULTS.market;
  const [execution, setExecution] =
    React.useState<OrderExecution>(initialExecution);
  const useLimitPrice = !isCombo && execution.mode === 'limit';
  /* const [scope, setScope] = React.useState<FundsScopeOptionValue>(
    scopeOptions[0]?.value ?? DEFAULT_SCOPE.value
  ); */
  const [formError, setFormError] = React.useState<string | null>(null);
  // Purely a UI mode. It submits as a fixed quote order, so it is
  // indistinguishable from plain `quote` in the payload and cannot be
  // recovered from (asset, type) the way the other three can.
  const [percentOfAvailable, setPercentOfAvailable] = React.useState(false);

  const amountMode: AmountMode = percentOfAvailable
    ? 'percAvailable'
    : toAmountMode(asset, type);
  const isPercentOfPosition = type === AddFundsTypeEnum.perc;
  // Both percentage modes type a 0-100 figure rather than an asset amount.
  const isPercent = isPercentOfPosition || percentOfAvailable;

  const handleAmountModeChange = (mode: AmountMode) => {
    setPercentOfAvailable(mode === 'percAvailable');
    const next = fromAmountMode(mode);
    // "% of available" submits a fixed amount of the asset it was a
    // percentage OF — quote for a long, base for a short. `fromAmountMode`
    // cannot know the direction, so correct it here.
    setAsset(
      mode === 'percAvailable'
        ? long
          ? OrderSizeTypeEnum.quote
          : OrderSizeTypeEnum.base
        : next.asset
    );
    setType(next.type);
  };

  const marketPrice = useMarketPrice(symbol, exchange);
  const limit = useLimitPriceInput(
    open,
    marketPrice,
    defaultSettings?.limitPrice ?? RESET_PAYLOAD.limitPrice
  );
  const limitPrice = limit.limitPrice;
  // "Wait for a price": the request waits in the bot until price reaches the
  // trigger, then runs with the chosen order type. Nothing is reserved until
  // then. Not with a limit (it already waits at its own price), not for
  // several deals at once (one price cannot fit them), not on Combo deals.
  const [waitForPrice, setWaitForPrice] = React.useState(false);
  // No market fallback: an empty trigger is "not set", never "now".
  const trigger = useLimitPriceInput(open, null, '');
  const triggerAllowed = !isCombo && !isBulk && execution.mode !== 'limit';
  const useTrigger = triggerAllowed && waitForPrice;
  const pairLimits = usePairLimits(symbol, exchange, baseAsset, quoteAsset);

  // What caps this adjustment, in the unit the user is currently typing in.
  //
  // The two directions are capped by different things, and conflating them
  // would put a confident wrong number in front of the user:
  //   • ADD is capped by the exchange balance the funds come OUT of.
  //   • REDUCE is capped by the position the funds come out of — the deal's
  //     own holdings. The exchange balance is irrelevant to it.
  // A percentage is capped at 100 in both directions and needs no figure.
  //
  // Only fetch balances when an add is actually open and denominated in an
  // asset, so opening a reduce (or a percentage add) costs no request.
  const needsExchangeBalance =
    open &&
    !isBulk &&
    mode === 'add' &&
    !isPercentOfPosition &&
    !futures &&
    !!exchangeUUID;
  const {
    free: freeBalances,
    loading: balanceLoading,
    known: balanceKnown,
    refresh: refreshBalances,
  } = useDealFreeBalance(exchangeUUID, needsExchangeBalance);

  // The unit the amount is typed in — what the ceiling is displayed as.
  const ceilingAsset = amountMode === 'base' ? baseAsset : quoteAsset;

  // The asset an ADD actually spends. A long buys base with quote; a short
  // (including a spot short) sells base for quote. This is the balance that
  // runs out, and it is NOT always the asset the amount is denominated in.
  const fundingAsset = long ? quoteAsset : baseAsset;
  const fundingFree =
    balanceKnown && fundingAsset
      ? (freeBalances[fundingAsset.toUpperCase()] ?? 0)
      : null;

  // A limit order spends at its own price, so prefer it over the market feed.
  const conversionPrice =
    useLimitPrice && Number(limitPrice) > 0
      ? Number(limitPrice)
      : useTrigger && trigger.value
        ? trigger.value
        : marketPrice;

  /**
   * `fundingFree` expressed in the unit currently being typed in. Same unit,
   * no conversion; different unit, convert through the price — and if there is
   * no usable price, return null rather than a figure that pretends to one.
   */
  const addCeiling = React.useMemo<number | null>(() => {
    if (fundingFree === null) return null;
    const typingBase = amountMode === 'base';
    const fundingIsBase = !long;
    if (typingBase === fundingIsBase) return fundingFree;
    if (!conversionPrice || conversionPrice <= 0) return null;
    return fundingIsBase
      ? fundingFree * conversionPrice
      : fundingFree / conversionPrice;
  }, [fundingFree, amountMode, long, conversionPrice]);

  /** Free balance of the funding asset, which "% of available" multiplies. */
  const availableFunding = fundingFree;
  const resolvedFromAvailable = percentOfAvailable
    ? resolvePercentOfAvailable(availableFunding, quantity)
    : null;

  const ceiling = React.useMemo<number | null>(() => {
    if (isPercent || isBulk) return null;
    if (mode === 'add') return addCeiling;
    if (!percentBasis) return null;
    return amountMode === 'base'
      ? percentBasis.remainingBase
      : percentBasis.perHundredQuote;
  }, [
    isPercent,
    isBulk,
    mode,
    addCeiling,
    percentBasis,
    amountMode,
  ]);

  // A reduce reads its ceiling straight off `percentBasis`, so it is either
  // known immediately or not coming at all — only the add has a fetch to wait
  // on.
  const ceilingLoading =
    mode === 'add' &&
    needsExchangeBalance &&
    (balanceLoading || !balanceKnown);

  const showBalanceField =
    !isPercent && !isBulk && (ceiling !== null || ceilingLoading);

  // Surfaced as a warning, never as a block.
  //
  // An add over the wallet balance is a genuine mistake, but the balance here
  // is a snapshot and futures margin is not spot free balance, so refusing the
  // order on it would sometimes be refusing a valid one. A reduce over the
  // position is not a mistake at all — the engine closes the deal, which is a
  // thing users deliberately do. Both get told what will happen and keep the
  // button.
  const exceedsCeiling = React.useMemo(() => {
    if (ceiling === null || ceilingLoading) return false;
    const qty = Number(quantity);
    return Number.isFinite(qty) && qty > 0 && qty > ceiling;
  }, [ceiling, ceilingLoading, quantity]);

  React.useEffect(() => {
    if (open) {
      setQuantity(defaultSettings?.qty ?? RESET_PAYLOAD.qty);
      setAsset(defaultSettings?.asset ?? RESET_PAYLOAD.asset);
      setType(defaultSettings?.type ?? RESET_PAYLOAD.type);
      // UI-only, so it has no counterpart in defaultSettings to restore from;
      // a reopened dialog starts on a concrete amount.
      setPercentOfAvailable(false);
      setWaitForPrice(false);
      setExecution(
        defaultSettings?.useLimitPrice
          ? EXECUTION_MODE_DEFAULTS.limit
          : EXECUTION_MODE_DEFAULTS.market
      );
      /* setScope(scopeOptions[0]?.value ?? DEFAULT_SCOPE.value); */
      /* setFormError(null); */
    }
  }, [open, defaultSettings /* , scopeOptions */]);

  const Icon = ICONS[mode];

  const handleConfirm = () => {
    const normalizedQty = sanitizeQuantity(quantity);
    const numericQty = toNumber(normalizedQty);

    if (!numericQty || numericQty <= 0) {
      setFormError('Enter an amount greater than zero.');
      return;
    }

    // Confirm and the live validator below used to disagree — 1000 here, 100
    // there — so the ceiling the button enforced was not the one this branch
    // checked. One constant now, checked identically in both places.
    if (
      (type === AddFundsTypeEnum.perc || percentOfAvailable) &&
      (numericQty <= 0 || numericQty > MAX_PERCENT)
    ) {
      setFormError(`Enter a percentage between 0 and ${MAX_PERCENT}.`);
      return;
    }

    // "% of available" is resolved here, not by the engine — it has no
    // percent-of-balance path. Refuse rather than guess if the balance never
    // arrived, otherwise the percentage would fall through as a raw quote
    // amount (a "40" meaning 40 USDT instead of 40%).
    if (percentOfAvailable && resolvedFromAvailable === null) {
      setFormError(
        'Your available balance could not be read, so a percentage of it cannot be calculated. Enter an amount instead.'
      );
      return;
    }

    if (useTrigger && !trigger.value) {
      setFormError('Enter a trigger price greater than zero.');
      return;
    }

    if (useLimitPrice) {
      const normalizedLimit = sanitizeQuantity(limitPrice);
      const limitNumber = toNumber(normalizedLimit);
      if (!limitNumber || limitNumber <= 0) {
        setFormError('Provide a valid limit price greater than zero.');
        return;
      }
    }

    if (minimumError) {
      setFormError(minimumError);
      return;
    }

    const settings: AddFundsSettings = {
      qty:
        percentOfAvailable && resolvedFromAvailable !== null
          ? normalizeNumberString(String(resolvedFromAvailable))
          : normalizeNumberString(normalizedQty),
      useLimitPrice,
      asset,
      type,
      ...(useLimitPrice
        ? { limitPrice: normalizeNumberString(limitPrice) }
        : {}),
      // Chasing limit, split and trailing (spec 408) run in the engine; market
      // and limit are the plain order above, so older servers keep accepting
      // the request.
      ...(!isCombo &&
      (execution.mode === 'chase' ||
        execution.mode === 'split' ||
        execution.trail)
        ? { execution }
        : {}),
      ...(useTrigger && trigger.value
        ? { triggerPrice: normalizeNumberString(trigger.limitPrice) }
        : {}),
    };

    onConfirm(settings /* { settings, scope } */);
  };

  const error = useMemo(() => {
    const qty = sanitizeQuantity(quantity);
    const numericQty = toNumber(qty);
    if (!numericQty || numericQty <= 0) {
      return 'Enter an amount greater than zero.';
    }

    if (
      (type === AddFundsTypeEnum.perc || percentOfAvailable) &&
      (numericQty <= 0 || numericQty > MAX_PERCENT)
    ) {
      return `Enter a percentage between 0 and ${MAX_PERCENT}.`;
    }

    if (useLimitPrice) {
      const limit = sanitizeQuantity(limitPrice);
      const limitNumber = toNumber(limit);
      if (!limitNumber || limitNumber <= 0) {
        return 'Provide a valid limit price greater than zero.';
      }
    }
    if (useTrigger && !trigger.value) {
      return 'Enter a trigger price greater than zero.';
    }
    return null;
  }, [
    limitPrice,
    quantity,
    type,
    useLimitPrice,
    percentOfAvailable,
    useTrigger,
    trigger.value,
  ]);

  const outcome = React.useMemo<FundsOutcome | null>(() => {
    if (isBulk || !percentBasis || !conversionPrice || percentOfAvailable) {
      return null;
    }
    const qty = toNumber(sanitizeQuantity(quantity));
    if (!qty) return null;
    const req = {
      qty,
      asset: asset === OrderSizeTypeEnum.base ? ('base' as const) : ('quote' as const),
      perc: isPercentOfPosition,
      price: conversionPrice,
    };
    return isCombo
      ? comboFundsOutcome(
          mode,
          percentBasis,
          req,
          pendingLevels ?? { base: 0, quote: 0 },
          long,
          pairLimits
        )
      : dcaFundsOutcome(mode, percentBasis, req, long, pairLimits);
  }, [
    isBulk,
    percentBasis,
    conversionPrice,
    percentOfAvailable,
    quantity,
    asset,
    isPercentOfPosition,
    isCombo,
    mode,
    pendingLevels,
    long,
    pairLimits,
  ]);

  // The base amount behind the percentage, as the engine will send it — see
  // `percentHint`. DCA: the engine's percent basis rounded to the lot step;
  // Combo: the order the outcome describes (k = 1 ± p/100 of the position).
  // Rendered only when every input was available; a confident "0" would read
  // as "this order does nothing".
  const hint = isPercentOfPosition
    ? percentHint(
        isCombo ? 'combo' : 'dca',
        mode,
        percentBasis,
        quantity,
        outcome,
        pairLimits
      )
    : null;
  const resolvedQty = hint?.qty ?? null;
  const willCloseDeal = !!hint?.closesDeal;
  const buysNow = (mode === 'add') === long;

  // The engine would refuse this request outright, so it is not sent.
  const minimumError = React.useMemo(() => {
    if (!outcome?.belowMinimum || !pairLimits) return null;
    if (outcome.belowMinimum === 'level') {
      return outcome.maxReducePerc
        ? `A resting order would fall below the exchange minimum — at most ${outcome.maxReducePerc}%.`
        : 'Resting orders are already at the exchange minimum.';
    }
    const parts = [
      pairLimits.minBase > 0
        ? `${formatQty(pairLimits.minBase)} ${baseAsset ?? ''}`.trim()
        : null,
      pairLimits.minQuote > 0
        ? `${formatPrice(pairLimits.minQuote)} ${quoteAsset ?? ''}`.trim()
        : null,
    ].filter(Boolean);
    return parts.length
      ? `Below the exchange minimum order (${parts.join(' / ')}).`
      : 'Below the exchange minimum order.';
  }, [outcome, pairLimits, baseAsset, quoteAsset]);
  const blockingError = error ?? minimumError;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-w-[95vw]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-xs text-base sm:text-lg">
            <Icon className="h-5 w-5" />
            {TITLES[mode]}
          </DialogTitle>
          <DialogDescription
            className={
              isBulk || targetName
                ? 'text-sm text-muted-foreground'
                : 'sr-only text-sm text-muted-foreground'
            }
          >
            {isBulk
              ? `${targetCount} selected deals`
              : (targetName ?? DESCRIPTIONS[mode])}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {balances && balances.length > 0 ? (
            <Alert className="bg-muted/20 border-border/50">
              <AlertTitle className="flex items-center gap-xs text-sm font-medium">
                <Wallet className="h-4 w-4" />
                Available balances
              </AlertTitle>
              <AlertDescription>
                <div className="mt-2 grid gap-1 text-xs sm:text-sm">
                  {balances.map((entry) => (
                    <div
                      key={`${entry.label}-${entry.value}`}
                      className={
                        entry.emphasis ? 'font-medium text-foreground' : ''
                      }
                    >
                      {entry.label}: {entry.value}
                    </div>
                  ))}
                </div>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-md">
            {/* Top-aligned, like the order-type row below: the amount column
                grows a line taller whenever the resolved-quantity preview is
                showing, and bottom alignment pushed "Amount in" and its select
                down out of line with the field beside them. */}
            <div className="grid gap-md sm:grid-cols-[2fr_1fr] sm:items-start">
              <div className="space-y-xs">
                <Label htmlFor="adjust-funds-amount">
                  {isPercent ? 'Percentage' : 'Quantity'}
                </Label>
                {showBalanceField ? (
                  <BalanceInput
                    // Tighter than the bot form's default rhythm: in a dialog
                    // the percentage shortcuts read as a detached row at
                    // `space-y-3`, rather than as part of the field.
                    className="space-y-1.5"
                    value={Number(quantity) || 0}
                    onChange={(value) => setQuantity(String(value))}
                    availableBalance={ceiling ?? 0}
                    currency={ceilingAsset || ''}
                    unitLabel={ceilingAsset || undefined}
                    {...(ceilingAsset
                      ? {
                          coinIcon: (
                            <CoinIcon symbol={ceilingAsset} size="w-6 h-6" />
                          ),
                        }
                      : {})}
                    isBalanceLoading={ceilingLoading}
                    precision={8}
                    // The refresh button only has something to re-read for an
                    // add; a reduce's ceiling comes from the deal, which this
                    // dialog does not own and cannot refetch.
                    showRefreshButton={mode === 'add'}
                    {...(mode === 'add'
                      ? { onRefreshBalance: refreshBalances }
                      : {})}
                    // A reduce is bounded by the position, not by a wallet, so
                    // the "exceeds available balance" copy would name the wrong
                    // thing. It gets its own message below.
                    disableBalanceValidation={mode === 'reduce'}
                  />
                ) : (
                  <NumberInput
                    id="adjust-funds-amount"
                    value={quantity}
                    onChange={(value) =>
                      setQuantity(
                        typeof value === 'number'
                          ? value.toString()
                          : (value ?? '')
                      )
                    }
                    placeholder={isPercent ? '0' : '0.00'}
                    showControls={false}
                    {...(isPercent ? { endAdornment: '%' } : {})}
                  />
                )}
                {resolvedQty !== null ? (
                  <p className="text-xs text-muted-foreground">
                    ≈ {formatQty(resolvedQty)}
                    {baseAsset ? ` ${baseAsset}` : ''}
                  </p>
                ) : null}
                {percentOfAvailable ? (
                  <p className="text-xs text-muted-foreground">
                    {ceilingLoading
                      ? 'Reading your available balance…'
                      : availableFunding === null
                        ? 'Available balance unavailable — enter an amount instead.'
                        : resolvedFromAvailable !== null
                          ? `≈ ${formatQty(resolvedFromAvailable)} ${fundingAsset ?? ''} of ${formatQty(availableFunding)} ${fundingAsset ?? ''} available`
                          : `${formatQty(availableFunding)} ${fundingAsset ?? ''} available`}
                  </p>
                ) : null}
                {exceedsCeiling ? (
                  <p className="text-xs text-destructive">
                    {mode === 'add'
                      ? // Name the asset that actually runs out. When the two
                        // differ the ceiling is a conversion, and calling it
                        // "your SOL balance" while it is really your USDT
                        // would send the user to check the wrong number.
                        fundingAsset && fundingAsset !== ceilingAsset
                        ? `More than your ${fundingAsset} balance covers — at most ${formatQty(ceiling ?? 0)} ${ceilingAsset}.`
                        : `Exceeds your available ${ceilingAsset} balance (${formatQty(ceiling ?? 0)}).`
                      : `The deal only holds ${formatQty(ceiling ?? 0)} ${ceilingAsset}.`}
                  </p>
                ) : null}
              </div>

              <div className="space-y-xs">
                <Label htmlFor="adjust-funds-asset">Amount in</Label>
                <Select
                  value={amountMode}
                  onValueChange={(value) =>
                    handleAmountModeChange(value as AmountMode)
                  }
                >
                  <SelectTrigger id="adjust-funds-asset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(mode === 'add' && !futures && !isCombo
                      ? ADD_AMOUNT_MODE_ORDER
                      : AMOUNT_MODE_ORDER
                    ).map((option) => (
                      <SelectItem key={option} value={option}>
                        {amountModeLabel(
                          option,
                          baseAsset,
                          quoteAsset,
                          fundingAsset
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {isCombo ? null : (
              <div className="space-y-xs" data-testid="adjust-funds-execution">
                <div className="flex items-center gap-xs">
                  <Label>Order type</Label>
                  <Tooltip tooltip={ORDER_TYPE_TOOLTIPS[mode]} side="right">
                    <InfoIcon />
                  </Tooltip>
                </div>
                <OrderExecutionSettings
                  bare
                  stage={mode === 'add' ? 'addFunds' : 'reduceFunds'}
                  trigger="manual"
                  offerTrailing
                  short={!long}
                  value={execution}
                  onChange={setExecution}
                  disabled={isProcessing}
                  limitPrice={useLimitPrice ? limit.value : undefined}
                  {...(useTrigger && trigger.value
                    ? { triggerPrice: trigger.value }
                    : {})}
                  beforeFields={
                    useLimitPrice ? (
                      <LimitPriceField
                        id="adjust-funds-limit-price"
                        input={limit}
                        marketPrice={marketPrice}
                        quoteAsset={quoteAsset}
                        disabled={isProcessing}
                        chartLabel={mode === 'reduce' ? 'Reduce funds' : 'Add funds'}
                        // Adding to a long buys; reducing it sells.
                        chartSide={(mode === 'reduce') === long ? 'sell' : 'buy'}
                      />
                    ) : triggerAllowed ? (
                      <div
                        className="space-y-xs"
                        data-testid="adjust-funds-trigger"
                      >
                        <div className="flex items-center gap-xs">
                          <Switch
                            id="adjust-funds-wait-for-price"
                            size="sm"
                            checked={waitForPrice}
                            onCheckedChange={setWaitForPrice}
                            disabled={isProcessing}
                          />
                          <Label htmlFor="adjust-funds-wait-for-price">
                            Wait for a price
                          </Label>
                          <Tooltip
                            tooltip={WAIT_FOR_PRICE_TOOLTIP[mode]}
                            side="right"
                          >
                            <InfoIcon />
                          </Tooltip>
                        </div>
                        {waitForPrice ? (
                          <LimitPriceField
                            id="adjust-funds-trigger-price"
                            label="Trigger price"
                            placeholder="Trigger price"
                            marketPreset={false}
                            input={trigger}
                            marketPrice={marketPrice}
                            quoteAsset={quoteAsset}
                            disabled={isProcessing}
                            chartLabel={
                              mode === 'reduce'
                                ? 'Reduce funds trigger'
                                : 'Add funds trigger'
                            }
                            chartSide={
                              (mode === 'reduce') === long ? 'sell' : 'buy'
                            }
                            hint={
                              trigger.value && marketPrice
                                ? trigger.value < marketPrice
                                  ? 'Starts when price falls to this.'
                                  : trigger.value > marketPrice
                                    ? 'Starts when price rises to this.'
                                    : 'This is the current price: it starts at once.'
                                : undefined
                            }
                          />
                        ) : null}
                      </div>
                    ) : undefined
                  }
                />
              </div>
            )}

            {outcome && !outcome.belowMinimum ? (
              <div
                className="space-y-xs rounded-lg bg-muted/20 p-sm text-sm"
                data-testid="adjust-funds-outcome"
              >
                {outcome.scale !== null && !outcome.closesDeal ? (
                  <OutcomeRow
                    label="Every DCA level"
                    tooltip={
                      mode === 'add'
                        ? COMBO_SCALE_TOOLTIP
                        : COMBO_REDUCE_SCALE_TOOLTIP
                    }
                  >
                    ×{outcome.scale.toFixed(outcome.scale < 10 ? 3 : 1).replace(/0+$/, '').replace(/\.$/, '')}
                  </OutcomeRow>
                ) : null}
                <OutcomeRow
                  label={
                    useTrigger
                      ? buysNow
                        ? 'Buys at trigger'
                        : 'Sells at trigger'
                      : buysNow
                        ? 'Buys now'
                        : 'Sells now'
                  }
                  {...(outcome.raisedToMinimum
                    ? { tooltip: RAISED_TO_MINIMUM_TOOLTIP }
                    : isCombo && !isPercent
                      ? { tooltip: COMBO_AMOUNT_TOOLTIP }
                      : {})}
                >
                  ≈ {formatQty(outcome.orderBase)} {baseAsset ?? ''} (
                  {formatPrice(outcome.orderQuote)} {quoteAsset ?? ''})
                </OutcomeRow>
                {outcome.pendingQuoteDelta ? (
                  <OutcomeRow label="Pending levels">
                    {outcome.pendingQuoteDelta > 0 ? '+' : '−'}
                    {formatPrice(Math.abs(outcome.pendingQuoteDelta))}{' '}
                    {quoteAsset ?? ''}
                  </OutcomeRow>
                ) : null}
                <OutcomeRow label="Position">
                  {formatQty(outcome.positionBefore)} →{' '}
                  {formatQty(outcome.positionAfter)} {baseAsset ?? ''}
                </OutcomeRow>
                {!outcome.closesDeal ? (
                  <OutcomeRow label="Average price">
                    {formatPrice(outcome.avgBefore)}
                    {outcome.avgAfter !== outcome.avgBefore
                      ? ` → ${formatPrice(outcome.avgAfter)}`
                      : ''}
                  </OutcomeRow>
                ) : null}
                {outcome.realized !== null ? (
                  <OutcomeRow label="Realized P&L">
                    <span
                      className={
                        outcome.realized >= 0 ? 'text-success' : 'text-destructive'
                      }
                    >
                      {outcome.realized >= 0 ? '+' : '−'}
                      {formatPrice(Math.abs(outcome.realized))} {quoteAsset ?? ''}
                    </span>
                  </OutcomeRow>
                ) : null}
                {outcome.closesDeal ? (
                  <div className="text-warning">Closes the deal</div>
                ) : null}
              </div>
            ) : null}

            {/* {scopeOptions.length > 1 ? (
              <div className="space-y-xs">
                <Label htmlFor="adjust-funds-scope">Apply to</Label>
                <Select
                  value={scope}
                  onValueChange={(value) =>
                    setScope(value as FundsScopeOptionValue)
                  }
                >
                  <SelectTrigger id="adjust-funds-scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {scopeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        <div className="flex flex-col">
                          <span>{option.label}</span>
                          {option.description ? (
                            <span className="text-xs text-muted-foreground">
                              {option.description}
                            </span>
                          ) : null}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null} */}

            {isBulk ||
            isPercentOfPosition ||
            percentOfAvailable ||
            (willCloseDeal && percentBasis) ? (
              <div className="flex flex-col gap-1">
                {isBulk ? (
                  <SettingsAlert
                    variant="info"
                    title="Applied to each deal, not split"
                    description={BULK_FOOTNOTES[mode](targetCount)}
                  />
                ) : null}
                {isPercentOfPosition ? (
                  <SettingsAlert
                    variant="info"
                    title="% of the deal's position"
                    description="The percentage is taken from the position this deal currently holds — not from your exchange balance."
                  />
                ) : null}
                {percentOfAvailable ? (
                  <SettingsAlert
                    variant="info"
                    title="% of free balance, fixed on confirm"
                    description="The percentage is taken from your free exchange balance, and is converted to a fixed amount when you confirm — not re-read when the order is placed."
                  />
                ) : null}
                {willCloseDeal && percentBasis ? (
                  <SettingsAlert
                    variant="warning"
                    title="This closes the deal"
                    description={`That is at or above the whole remaining position (${formatQty(percentBasis.remainingBase)}${baseAsset ? ` ${baseAsset}` : ''}), so this will close the deal rather than reduce it.`}
                  />
                ) : null}
              </div>
            ) : null}
            {!!blockingError && (
              <InlineError message={blockingError} />
            )}
          </div>

          {formError ? (
            <SettingsAlert variant="error" title={formError} />
          ) : null}
        </div>

        <DialogFooter className="flex-col gap-sm sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isProcessing}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={isProcessing || !!blockingError}
            className="w-full sm:w-auto"
          >
            {isProcessing
              ? 'Processing…'
              : isBulk
                ? `${SECONDARY_ACTION_TEXT[mode]} (${targetCount})`
                : SECONDARY_ACTION_TEXT[mode]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
export type AddFundsDialogProps = Omit<AdjustFundsDialogProps, 'mode'>;

export const AddFundsDialog: React.FC<AddFundsDialogProps> = (props) => (
  <AdjustFundsDialog mode="add" {...props} />
);

export const ReduceFundsDialog: React.FC<AddFundsDialogProps> = (props) => (
  <AdjustFundsDialog mode="reduce" {...props} />
);
