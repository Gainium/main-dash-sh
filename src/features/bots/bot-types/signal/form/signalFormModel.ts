/**
 * Signal Bot form model (main-app spec 347 §Settings): defaults, the mapping
 * from a stored bot back into the form, validation, and the mapping from the
 * form to the `createSignalBot` / `changeSignalBot` inputs. Pure, so it is unit
 * tested on its own.
 */
import {
  BotMarginTypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
  StrategyEnum,
} from '@/types';
import type {
  ChangeSignalBotInput,
  SignalBot,
  SignalBotInput,
  SignalSettings,
} from '@/types/signalBot';
import { isCoinmExchange } from '@/utils/exchangeUtils';

export interface SignalFormState {
  name: string;
  exchangeUUID: string;
  exchange: string;
  pairs: string[];
  baseOrderSize: string;
  orderSizeType: OrderSizeTypeEnum;
  startOrderType: OrderTypeEnum;
  leverage: string;
  marginType: BotMarginTypeEnum;
  useTp: boolean;
  tpPerc: string;
  useSl: boolean;
  slPerc: string;
  maxNumberOfOpenDeals: string;
  allowShort: boolean;
  openOnReconcile: boolean;
  reverseOnOpposite: boolean;
  maxSignalAgeSec: string;
  sizeFromSignal: boolean;
  /** Currency the profit is kept in. Chosen on spot; fixed by the market on futures. */
  profitCurrency: 'base' | 'quote';
}

/**
 * Profit-currency default, as the DCA form seeds it: base on COIN-M (the
 * margin asset), quote everywhere else.
 */
export const defaultProfitCurrency = (exchange: string): 'base' | 'quote' =>
  isCoinmExchange(exchange) ? 'base' : 'quote';

export const DEFAULT_MAX_SIGNAL_AGE_SEC = 120;

/** `allowShort` default: on for futures, off for spot (spec 347). */
export const defaultAllowShort = (futures: boolean): boolean => futures;

export const createDefaultSignalForm = (
  futures = false
): SignalFormState => ({
  name: '',
  exchangeUUID: '',
  exchange: '',
  pairs: [],
  baseOrderSize: '',
  orderSizeType: OrderSizeTypeEnum.quote,
  startOrderType: OrderTypeEnum.market,
  leverage: '1',
  marginType: BotMarginTypeEnum.inherit,
  useTp: false,
  tpPerc: '',
  useSl: false,
  slPerc: '',
  maxNumberOfOpenDeals: '',
  allowShort: defaultAllowShort(futures),
  openOnReconcile: false,
  reverseOnOpposite: true,
  maxSignalAgeSec: String(DEFAULT_MAX_SIGNAL_AGE_SEC),
  sizeFromSignal: false,
  profitCurrency: 'quote',
});

const str = (value: unknown): string =>
  value === undefined || value === null ? '' : String(value);

/** The leg whose settings the form edits (both legs share them; long first). */
export const primaryLeg = (bot: SignalBot) =>
  bot.bots?.find((b) => b.settings?.strategy === StrategyEnum.long) ??
  bot.bots?.[0];

export const signalBotName = (bot: SignalBot): string =>
  primaryLeg(bot)?.settings?.name || 'Signal bot';

export const signalBotPairs = (bot: SignalBot): string[] => {
  const fromLeg = primaryLeg(bot)?.settings?.pair;
  if (fromLeg?.length) return fromLeg;
  return (bot.symbol ?? [])
    .map((s) => s.value?.symbol ?? s.key ?? '')
    .filter(Boolean);
};

export const formFromSignalBot = (bot: SignalBot): SignalFormState => {
  const leg = primaryLeg(bot);
  const s = leg?.settings ?? {};
  const futures = !!s.futures;
  const signal: Partial<SignalSettings> = bot.signalSettings ?? {};
  const defaults = createDefaultSignalForm(futures);
  return {
    ...defaults,
    name: s.name ?? '',
    exchangeUUID: leg?.exchangeUUID ?? '',
    exchange: str(leg?.exchange),
    pairs: signalBotPairs(bot),
    baseOrderSize: str(s.baseOrderSize),
    orderSizeType: s.orderSizeType ?? defaults.orderSizeType,
    startOrderType: s.startOrderType ?? defaults.startOrderType,
    leverage: s.leverage ? String(s.leverage) : defaults.leverage,
    marginType: s.marginType ?? defaults.marginType,
    useTp: !!s.useTp,
    tpPerc: s.useTp ? str(s.tpPerc) : '',
    useSl: !!s.useSl,
    // Stored negative (below entry for a long); the form edits the distance.
    slPerc: s.useSl ? str(s.slPerc).replace(/^-/, '') : '',
    maxNumberOfOpenDeals: str(s.maxNumberOfOpenDeals),
    allowShort: signal.allowShort ?? defaults.allowShort,
    openOnReconcile: signal.openOnReconcile ?? defaults.openOnReconcile,
    reverseOnOpposite: signal.reverseOnOpposite ?? defaults.reverseOnOpposite,
    maxSignalAgeSec:
      signal.maxSignalAgeSec === undefined || signal.maxSignalAgeSec === null
        ? defaults.maxSignalAgeSec
        : String(signal.maxSignalAgeSec),
    sizeFromSignal: signal.sizeFromSignal ?? defaults.sizeFromSignal,
    profitCurrency:
      s.profitCurrency === 'base' || s.profitCurrency === 'quote'
        ? s.profitCurrency
        : defaultProfitCurrency(str(leg?.exchange)),
  };
};

const positive = (value: string): boolean => {
  const n = Number(value);
  return value.trim() !== '' && Number.isFinite(n) && n > 0;
};

export type SignalFormErrors = Partial<Record<keyof SignalFormState, string>>;

export const validateSignalForm = (
  form: SignalFormState,
  futures: boolean
): SignalFormErrors => {
  const errors: SignalFormErrors = {};
  if (!form.exchangeUUID) errors.exchangeUUID = 'Pick an exchange';
  if (!form.pairs.length) errors.pairs = 'Pick at least one pair';
  if (!positive(form.baseOrderSize)) {
    errors.baseOrderSize = 'Enter an order size above 0';
  } else if (
    (form.orderSizeType === OrderSizeTypeEnum.percFree ||
      form.orderSizeType === OrderSizeTypeEnum.percTotal) &&
    Number(form.baseOrderSize) > 100
  ) {
    errors.baseOrderSize = 'Use 100% or less';
  }
  if (form.useTp && !positive(form.tpPerc)) {
    errors.tpPerc = 'Enter a take profit above 0';
  }
  if (form.useSl && !positive(form.slPerc)) {
    errors.slPerc = 'Enter a stop loss above 0';
  } else if (form.useSl && Number(form.slPerc) >= 100) {
    errors.slPerc = 'Use less than 100%';
  }
  if (
    form.maxNumberOfOpenDeals.trim() !== '' &&
    (!Number.isInteger(Number(form.maxNumberOfOpenDeals)) ||
      Number(form.maxNumberOfOpenDeals) < 1)
  ) {
    errors.maxNumberOfOpenDeals = 'Use a whole number of 1 or more';
  }
  if (
    futures &&
    form.marginType !== BotMarginTypeEnum.inherit &&
    !positive(form.leverage)
  ) {
    errors.leverage = 'Enter a leverage of 1 or more';
  }
  const age = Number(form.maxSignalAgeSec);
  if (
    form.maxSignalAgeSec.trim() === '' ||
    !Number.isInteger(age) ||
    age < 0
  ) {
    errors.maxSignalAgeSec = 'Use 0 or more whole seconds';
  }
  return errors;
};

const signalSettingsOf = (form: SignalFormState): SignalSettings => ({
  allowShort: form.allowShort,
  openOnReconcile: form.openOnReconcile,
  reverseOnOpposite: form.reverseOnOpposite,
  maxSignalAgeSec: Math.max(0, Math.floor(Number(form.maxSignalAgeSec) || 0)),
  sizeFromSignal: form.sizeFromSignal,
});

const settingsOf = (
  form: SignalFormState,
  futures: boolean
): SignalBotInput['settings'] => ({
  baseOrderSize: form.baseOrderSize.trim(),
  orderSizeType: form.orderSizeType,
  startOrderType: form.startOrderType,
  // The server takes the market from `futures` (it is not derived from the
  // exchange), so a futures bot must say so.
  futures,
  ...(futures
    ? {
        coinm: isCoinmExchange(form.exchange),
        leverage: Math.max(1, Number(form.leverage) || 1),
        marginType: form.marginType,
      }
    : {}),
  useTp: form.useTp,
  ...(form.useTp ? { tpPerc: form.tpPerc.trim() } : {}),
  useSl: form.useSl,
  ...(form.useSl ? { slPerc: form.slPerc.trim() } : {}),
  maxNumberOfOpenDeals: form.maxNumberOfOpenDeals.trim(),
  // Futures profit lands in the margin asset (base on COIN-M, quote on
  // USDⓈ-M), as in the DCA form; only spot offers the choice.
  profitCurrency: futures
    ? defaultProfitCurrency(form.exchange)
    : form.profitCurrency,
});

export const defaultSignalBotName = (form: SignalFormState): string => {
  const first = form.pairs[0];
  if (!first) return 'Signal bot';
  return form.pairs.length > 1
    ? `Signal ${first} +${form.pairs.length - 1}`
    : `Signal ${first}`;
};

/** Paper vs live is not part of the input: it rides the `paper-context` header. */
export const toCreateSignalBotInput = (
  form: SignalFormState,
  futures: boolean
): SignalBotInput => ({
  name: form.name.trim() || defaultSignalBotName(form),
  exchange: form.exchange,
  exchangeUUID: form.exchangeUUID,
  pair: form.pairs,
  settings: settingsOf(form, futures),
  signalSettings: signalSettingsOf(form),
});

export const toChangeSignalBotInput = (
  id: string,
  form: SignalFormState,
  futures: boolean
): ChangeSignalBotInput => ({
  id,
  name: form.name.trim() || defaultSignalBotName(form),
  pair: form.pairs,
  settings: settingsOf(form, futures),
  signalSettings: signalSettingsOf(form),
});
