/**
 * Signal Bot form model (main-app spec 347 §Settings): defaults, the mapping
 * from a stored bot back into the form, validation, and the mapping from the
 * form to the `createSignalBot` / `changeSignalBot` inputs. Pure, so it is unit
 * tested on its own.
 */
import {
  type BotVars,
  BotMarginTypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
  StrategyEnum,
} from '@/types';
import {
  EXECUTION_MODE_DEFAULTS,
  normalizeExecution,
  resolveLegacyExecution,
  sanitizeExecution,
  type OrderExecution,
} from '@/types/orderExecution';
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
  /**
   * Pair filters (pairs come from the signals and are added to the bot on
   * first use). Quote assets (e.g. USDT), allow list and block list of
   * exchange pair symbols; empty = no filter.
   */
  quoteFilter: string[];
  allowPairs: string[];
  blockPairs: string[];
  baseOrderSize: string;
  orderSizeType: OrderSizeTypeEnum;
  /**
   * Spec 242 execution blocks, as the DCA form has them: the entry, the bot's
   * own take profit and stop loss, and the close a signal asks for.
   */
  entryExecution: OrderExecution;
  tpExecution: OrderExecution;
  slExecution: OrderExecution;
  closeExecution: OrderExecution;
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
  /**
   * Global-variable bindings (name, max open deals, order size, TP, SL), as
   * the bot form keeps them; mirrored into both sides by the server.
   */
  vars: BotVars | null;
}

/**
 * Profit-currency default, as the DCA form seeds it: base on COIN-M (the
 * margin asset), quote everywhere else.
 */
export const defaultProfitCurrency = (exchange: string): 'base' | 'quote' =>
  isCoinmExchange(exchange) ? 'base' : 'quote';

export const DEFAULT_MAX_SIGNAL_AGE_SEC = 120;

/** Max open deals is required (spec 347): a whole number >= 1, default 1. */
export const DEFAULT_MAX_OPEN_DEALS = '1';

/** The max open deals the form's value stands for, or null when invalid. */
export const parseMaxOpenDeals = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
};

/** `allowShort` default: on for futures, off for spot (spec 347). */
export const defaultAllowShort = (futures: boolean): boolean => futures;

/**
 * What a Signal Bot did before its executions were settable: entry at
 * market, the take profit resting as a limit at its price, stop loss and
 * signal closes at market.
 */
export const DEFAULT_SIGNAL_EXECUTIONS: Pick<
  SignalFormState,
  'entryExecution' | 'tpExecution' | 'slExecution' | 'closeExecution'
> = {
  entryExecution: EXECUTION_MODE_DEFAULTS.market,
  tpExecution: normalizeExecution({ mode: 'limit', timeoutSec: 0 }),
  slExecution: EXECUTION_MODE_DEFAULTS.market,
  closeExecution: EXECUTION_MODE_DEFAULTS.market,
};

/**
 * The bot form's margin types are isolated and cross; a bot saved with
 * "keep the exchange's" opens as isolated, as in the DCA form.
 */
const formMarginType = (m: BotMarginTypeEnum | undefined) =>
  m === BotMarginTypeEnum.cross
    ? BotMarginTypeEnum.cross
    : BotMarginTypeEnum.isolated;

export const createDefaultSignalForm = (
  futures = false
): SignalFormState => ({
  name: '',
  exchangeUUID: '',
  exchange: '',
  quoteFilter: [],
  allowPairs: [],
  blockPairs: [],
  baseOrderSize: '',
  orderSizeType: OrderSizeTypeEnum.quote,
  ...DEFAULT_SIGNAL_EXECUTIONS,
  leverage: '1',
  marginType: BotMarginTypeEnum.isolated,
  useTp: false,
  tpPerc: '',
  useSl: false,
  slPerc: '',
  maxNumberOfOpenDeals: DEFAULT_MAX_OPEN_DEALS,
  allowShort: defaultAllowShort(futures),
  openOnReconcile: false,
  reverseOnOpposite: true,
  maxSignalAgeSec: String(DEFAULT_MAX_SIGNAL_AGE_SEC),
  sizeFromSignal: false,
  profitCurrency: 'quote',
  vars: null,
});

const str = (value: unknown): string =>
  value === undefined || value === null ? '' : String(value);

const list = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v !== '')
    : [];

/** The leg whose settings the form edits (both legs share them; long first). */
export const primaryLeg = (bot: SignalBot) =>
  bot.bots?.find((b) => b.settings?.strategy === StrategyEnum.long) ??
  bot.bots?.[0];

export const signalBotName = (bot: SignalBot): string =>
  primaryLeg(bot)?.settings?.name || 'Signal bot';

/** The pairs the bot holds now (added by its signals). */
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
    // A bot saved before pairs came from signals reads its pairs back as its
    // allow list (the server returns them there).
    quoteFilter: list(signal.quoteFilter),
    allowPairs: list(signal.allowPairs),
    blockPairs: list(signal.blockPairs),
    baseOrderSize: str(s.baseOrderSize),
    orderSizeType: s.orderSizeType ?? defaults.orderSizeType,
    // A bot saved before the execution blocks shows what its legacy fields
    // do (a Signal Bot entry defaults to market, its take profit rests).
    entryExecution:
      sanitizeExecution(s.entryExecution) ??
      resolveLegacyExecution(
        'entry',
        {
          startOrderType: s.startOrderType ?? OrderTypeEnum.market,
          notUseLimitReposition: s.notUseLimitReposition ?? null,
          useLimitTimeout: s.useLimitTimeout ?? null,
          limitTimeout: s.limitTimeout ?? null,
        },
        false
      ),
    tpExecution:
      sanitizeExecution(s.tpExecution) ??
      resolveLegacyExecution(
        'tp',
        { closeOrderType: s.closeOrderType ?? OrderTypeEnum.limit },
        false
      ),
    slExecution:
      sanitizeExecution(s.slExecution) ?? defaults.slExecution,
    closeExecution:
      sanitizeExecution(signal.closeExecution) ?? defaults.closeExecution,
    leverage: s.leverage ? String(s.leverage) : defaults.leverage,
    marginType: formMarginType(s.marginType),
    useTp: !!s.useTp,
    tpPerc: s.useTp ? str(s.tpPerc) : '',
    useSl: !!s.useSl,
    // Stored negative (below entry for a long); the form edits the distance.
    slPerc: s.useSl ? str(s.slPerc).replace(/^-/, '') : '',
    maxNumberOfOpenDeals:
      str(s.maxNumberOfOpenDeals).trim() || DEFAULT_MAX_OPEN_DEALS,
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
    vars: cleanVars(leg?.vars),
  };
};

/** Stored bindings without GraphQL nulls; null when nothing is bound. */
export const cleanVars = (vars: BotVars | null | undefined): BotVars | null => {
  const paths = (vars?.paths ?? [])
    .filter((p) => p?.path && p?.variable)
    .map((p) => ({ path: p.path, variable: p.variable }));
  if (!paths.length) return null;
  return {
    list: [...new Set(paths.map((p) => p.variable))],
    paths,
  };
};

/** The highest Max open deals the form takes, as in the bot form. */
export const MAX_SIGNAL_OPEN_DEALS = 200;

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
  // One quote currency per bot (spec 347): required, a single asset.
  if (form.quoteFilter.length !== 1) {
    errors.quoteFilter = 'Pick the quote currency';
  }
  if (form.blockPairs.some((p) => form.allowPairs.includes(p))) {
    errors.blockPairs = 'A pair cannot be both allowed and blocked';
  }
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
  const maxDeals = parseMaxOpenDeals(form.maxNumberOfOpenDeals);
  if (maxDeals === null) {
    errors.maxNumberOfOpenDeals = 'Use a whole number of 1 or more';
  } else if (maxDeals > MAX_SIGNAL_OPEN_DEALS) {
    errors.maxNumberOfOpenDeals = `Use ${MAX_SIGNAL_OPEN_DEALS} or less`;
  }
  if (futures && !positive(form.leverage)) {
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

const signalSettingsOf = (
  form: SignalFormState
): SignalBotInput['signalSettings'] => ({
  allowShort: form.allowShort,
  openOnReconcile: form.openOnReconcile,
  reverseOnOpposite: form.reverseOnOpposite,
  maxSignalAgeSec: Math.max(0, Math.floor(Number(form.maxSignalAgeSec) || 0)),
  sizeFromSignal: form.sizeFromSignal,
  // Always sent: an empty list clears the filter.
  quoteFilter: [...form.quoteFilter],
  allowPairs: [...form.allowPairs],
  blockPairs: [...form.blockPairs],
  closeExecution: normalizeExecution(form.closeExecution),
});

/** The legacy order type that stands for an entry execution. */
export const entryStartOrderType = (e: OrderExecution): OrderTypeEnum =>
  e.mode === 'market' || (e.mode === 'split' && e.sliceMode === 'market')
    ? OrderTypeEnum.market
    : OrderTypeEnum.limit;

const settingsOf = (
  form: SignalFormState,
  futures: boolean
): SignalBotInput['settings'] => ({
  baseOrderSize: form.baseOrderSize.trim(),
  orderSizeType: form.orderSizeType,
  startOrderType: entryStartOrderType(form.entryExecution),
  entryExecution: normalizeExecution(form.entryExecution),
  tpExecution: normalizeExecution(form.tpExecution),
  slExecution: normalizeExecution(form.slExecution),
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
  maxNumberOfOpenDeals: String(
    parseMaxOpenDeals(form.maxNumberOfOpenDeals) ?? DEFAULT_MAX_OPEN_DEALS
  ),
  // Futures profit lands in the margin asset (base on COIN-M, quote on
  // USDⓈ-M), as in the DCA form; only spot offers the choice.
  profitCurrency: futures
    ? defaultProfitCurrency(form.exchange)
    : form.profitCurrency,
});

/** Name for a bot saved without one: after its only allowed pair or quote. */
export const defaultSignalBotName = (form: SignalFormState): string => {
  if (form.allowPairs.length === 1) return `Signal ${form.allowPairs[0]}`;
  if (form.quoteFilter.length === 1) return `Signal ${form.quoteFilter[0]}`;
  return 'Signal bot';
};

/**
 * No `pair`: pairs come from the signals. Paper vs live is not part of the
 * input: it rides the `paper-context` header.
 */
export const toCreateSignalBotInput = (
  form: SignalFormState,
  futures: boolean
): SignalBotInput => ({
  name: form.name.trim() || defaultSignalBotName(form),
  exchange: form.exchange,
  exchangeUUID: form.exchangeUUID,
  vars: cleanVars(form.vars),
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
  vars: cleanVars(form.vars),
  settings: settingsOf(form, futures),
  signalSettings: signalSettingsOf(form),
});
