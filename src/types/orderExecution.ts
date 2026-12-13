import { IS_CLOUD } from '@/config/mode';

/**
 * How an order is executed — one shape for the base order, DCA orders and
 * every place a position is closed (take profit, stop loss, manual close).
 *
 * Mirrors `OrderExecution` in main-app `core/types.ts`; keep the two identical.
 */

export type ExecutionMode = 'market' | 'limit' | 'chase' | 'split';

/** trailing: what happens when the wait runs out before price turns. */
export type ExecutionTrailExpire = 'cancel' | 'market';

/** iceberg: next slice goes up once the previous one fills. twap: on a timer. */
export type ExecutionSplitPace = 'iceberg' | 'twap';

/**
 * limit: each slice rests at the trigger price (level triggers only — the
 * first slice is in the order book before price gets there).
 */
export type ExecutionSliceMode = 'market' | 'chase' | 'limit';

/** What a split does when price moves past its floor. */
export type ExecutionFloorAction = 'pause' | 'market';

export type ExecutionStage =
  | 'entry'
  | 'dca'
  | 'tp'
  | 'sl'
  | 'close'
  /** A manual add to a running deal (Add funds dialog). */
  | 'addFunds'
  /** A manual withdrawal from a running deal: market or limit only. */
  | 'reduceFunds';

/**
 * What starts the order. `level`: a price the bot knows in advance
 * (percentage, ATR/ADR, scaled DCA levels) — a limit can rest in the order
 * book ahead of time. `indicator` / `webhook` / `start` / `manual`: an event at
 * an unknown time — nothing can rest beforehand.
 */
export type ExecutionTrigger =
  'level' | 'indicator' | 'webhook' | 'start' | 'manual';

export interface OrderExecution {
  mode: ExecutionMode;
  /** chase: seconds between re-prices. */
  repriceSec?: number;
  /** chase: never re-price further than this % from the trigger price. 0 = no cap. */
  maxChasePerc?: number;
  /** limit / chase ("Enter market timeout"): seconds unfilled before the rest fills at market. 0 = never. */
  timeoutSec?: number;
  /** split: number of slices. */
  slices?: number;
  pace?: ExecutionSplitPace;
  /** split: seconds between slices. */
  sliceIntervalSec?: number;
  sliceMode?: ExecutionSliceMode;
  /** split: stop placing slices when price moves this % against the trigger. 0 = no floor. */
  floorPerc?: number;
  onFloor?: ExecutionFloorAction;
  /**
   * Trailing: from its start point the bot tracks the best price and sends the
   * order (with `mode`) once price turns back by `trailPerc` from it.
   */
  trail?: boolean;
  /** trailing: % price must turn back from its best point. */
  trailPerc?: number;
  /** trailing (entry / add / reduce): minutes to wait before giving up. 0 = no limit. */
  trailExpireMin?: number;
  trailOnExpire?: ExecutionTrailExpire;
}

export const EXECUTION_LIMITS = {
  repriceSec: { min: 5, max: 600 },
  maxChasePerc: { min: 0, max: 20 },
  timeoutSec: { min: 0, max: 86_400 },
  slices: { min: 2, max: 50 },
  sliceIntervalSec: { min: 5, max: 3_600 },
  floorPerc: { min: 0, max: 50 },
  trailPerc: { min: 0.1, max: 10 },
  trailExpireMin: { min: 0, max: 10_080 },
} as const;

/**
 * A Combo take profit trails the deal's net profit in percentage points
 * (spec 408 §6.3), and that profit is on margin: at 20x leverage a 10-point
 * trail is only about 0.5% of price. Its trailing distance therefore goes up
 * to 250 points; every other trail keeps `EXECUTION_LIMITS.trailPerc`.
 */
export const COMBO_TP_TRAIL_PERC_MAX = 250;

/** The trailing-distance range for a stage: the Combo take profit's or the default. */
export const trailPercLimits = (
  comboTp: boolean
): { readonly min: number; readonly max: number } =>
  comboTp
    ? { min: EXECUTION_LIMITS.trailPerc.min, max: COMBO_TP_TRAIL_PERC_MAX }
    : EXECUTION_LIMITS.trailPerc;

/** Defaults a field takes when the user first switches into a mode. */
export const EXECUTION_MODE_DEFAULTS: Record<ExecutionMode, OrderExecution> = {
  market: { mode: 'market' },
  limit: { mode: 'limit', timeoutSec: 0 },
  chase: {
    mode: 'chase',
    repriceSec: 10,
    maxChasePerc: 1,
    timeoutSec: 35,
  },
  split: {
    mode: 'split',
    slices: 5,
    pace: 'iceberg',
    sliceIntervalSec: 30,
    sliceMode: 'chase',
    repriceSec: 10,
    maxChasePerc: 1,
    floorPerc: 2,
    onFloor: 'pause',
  },
};

/**
 * Modes offered for a stage and trigger.
 *
 * - A known price level already gets the best limit price by resting in the
 *   book, so chasing adds nothing there.
 * - A stop loss never waits at a fixed price.
 */
export interface ExecutionModeContext {
  /** Combo / hedge-combo bots: no partial close, signal-like exits. */
  isCombo?: boolean;
  /** Take profit with several targets: no split, no resting timeout. */
  multiTarget?: boolean;
  /**
   * The base order's size is owned by another mechanism (risk/reward sizing,
   * short spot base funding): no split.
   */
  entrySplitBlocked?: boolean;
}

/**
 * Modes offered for a stage and trigger — only what the engine executes.
 *
 * - A known price level already gets the best limit price by resting in the
 *   book, so chasing adds nothing there.
 * - A stop loss never waits at a fixed price.
 * - Split order exists for the base order, take profit and stop loss on DCA
 *   bots (a single take-profit target); not for DCA orders or combo bots.
 * - Indicator DCA orders are always sent at market.
 */
export const availableExecutionModes = (
  stage: ExecutionStage,
  trigger: ExecutionTrigger,
  ctx: ExecutionModeContext = {}
): ExecutionMode[] => {
  const isLevel = trigger === 'level';
  if (stage === 'addFunds') {
    return ctx.isCombo ? ['market'] : ['market', 'limit', 'chase', 'split'];
  }
  if (stage === 'reduceFunds') {
    return ctx.isCombo ? ['market'] : ['market', 'limit'];
  }
  if (stage === 'dca') {
    return isLevel ? ['market', 'limit'] : ['market'];
  }
  if (stage === 'entry') {
    return ctx.entrySplitBlocked || ctx.isCombo
      ? ['market', 'limit', 'chase']
      : ['market', 'limit', 'chase', 'split'];
  }
  if (ctx.isCombo) {
    return ['market', 'chase'];
  }
  const split: ExecutionMode[] =
    stage === 'tp' && ctx.multiTarget ? [] : ['split'];
  if (stage === 'sl') {
    // A stop sits on the wrong side of the price, so nothing can rest in
    // advance: every option starts once the stop is reached.
    return ['market', 'chase', ...split];
  }
  return isLevel
    ? ['market', 'limit', ...split]
    : ['market', 'limit', 'chase', ...split];
};

/**
 * Spec 408: the backend runs trailing for the base order, DCA orders, add /
 * reduce funds and combo take profit. Cloud only until the self-hosted backend
 * pins a version that has it (it rejects the fields, and the whole bot query).
 */
export const TRAILING_EXECUTION_BACKEND = IS_CLOUD;

/**
 * Spec 408 §12: the trailing parts behind the trailing beta. The DCA bot's
 * trailing take profit and stop loss are not: every user has had them.
 */
export const trailingBetaGated = (stage: ExecutionStage, isCombo = false): boolean =>
  isCombo ? stage === 'tp' : stage !== 'tp' && stage !== 'sl';

/**
 * Whether trailing can be switched on for a stage. Trailing follows a price,
 * so it needs one: an indicator or webhook stop loss has none.
 * Combo bots: take profit only (the minigrids already do the averaging).
 * Several take-profit targets: each is its own partial close at its price.
 */
export const trailingAvailable = (
  stage: ExecutionStage,
  trigger: ExecutionTrigger,
  ctx: ExecutionModeContext = {}
): boolean => {
  if (stage === 'close') {
    return false;
  }
  // DCA-bot take profit / stop loss trailing is the legacy trailingTp /
  // trailingSl every backend runs. Everything else needs spec 408's engine.
  if (!TRAILING_EXECUTION_BACKEND && (ctx.isCombo || (stage !== 'tp' && stage !== 'sl'))) {
    return false;
  }
  if (ctx.isCombo) {
    return stage === 'tp' && !ctx.multiTarget;
  }
  if (stage === 'tp') {
    return !ctx.multiTarget;
  }
  if (stage === 'sl') {
    return trigger === 'level';
  }
  return true;
};

/**
 * Modes offered while trailing. The order is sent by the bot when price turns,
 * so there is no price to rest at in advance: no limit. Chasing works
 * everywhere, DCA orders included; split where it exists today.
 */
export const trailingExecutionModes = (
  stage: ExecutionStage,
  ctx: ExecutionModeContext = {}
): ExecutionMode[] => {
  if (ctx.isCombo || stage === 'dca' || stage === 'reduceFunds') {
    return ['market', 'chase'];
  }
  if (stage === 'entry' && ctx.entrySplitBlocked) {
    return ['market', 'chase'];
  }
  return ['market', 'chase', 'split'];
};

/** Trailing settings carried across a change of mode. */
export const TRAIL_DEFAULTS = {
  trailPerc: 1,
  trailExpireMin: 0,
  trailOnExpire: 'cancel' as ExecutionTrailExpire,
};

export const pickTrail = (
  value: OrderExecution
): Pick<
  OrderExecution,
  'trail' | 'trailPerc' | 'trailExpireMin' | 'trailOnExpire'
> => ({
  ...(value.trail ? { trail: true } : {}),
  ...(value.trailPerc !== undefined ? { trailPerc: value.trailPerc } : {}),
  ...(value.trailExpireMin !== undefined
    ? { trailExpireMin: value.trailExpireMin }
    : {}),
  ...(value.trailOnExpire ? { trailOnExpire: value.trailOnExpire } : {}),
});

/** Whether the "Enter market timeout" applies to this stage's limit. */
export const limitTimeoutSupported = (
  stage: ExecutionStage,
  trigger: ExecutionTrigger,
  ctx: ExecutionModeContext = {}
): boolean => {
  // A manual add/reduce limit rests until it fills or is cancelled.
  if (stage === 'dca' || stage === 'addFunds' || stage === 'reduceFunds') {
    return false;
  }
  if (stage === 'tp' && trigger === 'level' && ctx.multiTarget) {
    return false;
  }
  return true;
};

/** Slice modes offered for a trigger: a known level can rest, a signal cannot. */
export const availableSliceModes = (
  trigger: ExecutionTrigger,
  stage: ExecutionStage
): ExecutionSliceMode[] =>
  // A stop loss sits on the wrong side of the price: a limit there fills
  // immediately, so its slices can only start once the stop is reached.
  trigger === 'level' && stage !== 'sl'
    ? ['limit', 'market']
    : ['chase', 'market'];

/** Keep a split's slice mode valid for the trigger. */
export const fitSliceMode = (
  value: OrderExecution,
  trigger: ExecutionTrigger,
  stage: ExecutionStage
): OrderExecution => {
  if (value.mode !== 'split') {
    return value;
  }
  const allowed = availableSliceModes(trigger, stage);
  const sliceMode = value.sliceMode ?? 'chase';
  if (allowed.includes(sliceMode)) {
    return value;
  }
  return {
    ...value,
    sliceMode: sliceMode === 'market' ? 'market' : allowed[0],
  };
};

export const EXECUTION_MODE_LABELS: Record<ExecutionMode, string> = {
  market: 'Market',
  limit: 'Limit',
  chase: 'Chasing limit',
  split: 'Split order',
};

/** Fill every field the mode needs, keeping what the user already set. */
export const normalizeExecution = (value: OrderExecution): OrderExecution => ({
  ...EXECUTION_MODE_DEFAULTS[value.mode],
  ...value,
});

/**
 * The closest mode offered when the stored one is not available for the
 * trigger (e.g. a chasing limit on a percentage take profit → limit).
 */
export const fitExecutionToModes = (
  value: OrderExecution,
  modes: ExecutionMode[]
): OrderExecution => {
  if (modes.includes(value.mode)) {
    return value;
  }
  if (value.mode === 'chase' && modes.includes('limit')) {
    return normalizeExecution({ mode: 'limit', timeoutSec: value.timeoutSec });
  }
  if (value.mode === 'limit' && modes.includes('chase')) {
    return normalizeExecution({ mode: 'chase', timeoutSec: value.timeoutSec });
  }
  return EXECUTION_MODE_DEFAULTS.market;
};

export interface LegacyExecutionFields {
  closeOrderType?: string | null;
  comboTpLimit?: boolean | null;
  comboSlLimit?: boolean | null;
  closeDealType?: string | null;
  limitTimeout?: string | null;
  useLimitTimeout?: boolean | null;
  startOrderType?: string | null;
  notUseLimitReposition?: boolean | null;
  dcaByMarket?: boolean | null;
}

const legacyTimeout = (legacy: LegacyExecutionFields, fallback: number) => {
  const timeout = Number(legacy.limitTimeout);
  return legacy.useLimitTimeout && Number.isFinite(timeout) && timeout > 0
    ? timeout
    : fallback;
};

/**
 * What a bot saved before the execution fields existed actually does,
 * expressed as an OrderExecution. Used to show existing bots faithfully.
 */
export const resolveLegacyExecution = (
  stage: ExecutionStage,
  legacy: LegacyExecutionFields,
  isCombo: boolean
): OrderExecution => {
  const isMarket = (v: string | null | undefined, fallback: string) =>
    String(v ?? fallback).toUpperCase() === 'MARKET';
  const closeChase = () =>
    normalizeExecution({
      mode: 'chase',
      timeoutSec: legacyTimeout(legacy, 35),
    });

  switch (stage) {
    case 'entry':
      if (isMarket(legacy.startOrderType, isCombo ? 'MARKET' : 'LIMIT')) {
        return EXECUTION_MODE_DEFAULTS.market;
      }
      // A limit entry re-prices every 10 s with no distance cap, and only
      // goes to market when "Enter market timeout" is on.
      return legacy.notUseLimitReposition
        ? normalizeExecution({
            mode: 'limit',
            timeoutSec: legacyTimeout(legacy, 0),
          })
        : normalizeExecution({
            mode: 'chase',
            repriceSec: 10,
            maxChasePerc: 0,
            timeoutSec: legacyTimeout(legacy, 0),
          });
    case 'dca':
      return legacy.dcaByMarket
        ? EXECUTION_MODE_DEFAULTS.market
        : normalizeExecution({ mode: 'limit', timeoutSec: 0 });
    case 'tp':
      if (isCombo) {
        return legacy.comboTpLimit
          ? closeChase()
          : EXECUTION_MODE_DEFAULTS.market;
      }
      // DCA: a LIMIT take profit rests on the exchange at its price.
      return isMarket(legacy.closeOrderType, 'LIMIT')
        ? EXECUTION_MODE_DEFAULTS.market
        : normalizeExecution({ mode: 'limit', timeoutSec: 0 });
    case 'sl':
      return isCombo && legacy.comboSlLimit
        ? closeChase()
        : EXECUTION_MODE_DEFAULTS.market;
    default:
      return legacy.closeDealType === 'closeByLimit'
        ? closeChase()
        : EXECUTION_MODE_DEFAULTS.market;
  }
};

export const triggerFromCloseCondition = (
  condition: string | null | undefined
): ExecutionTrigger => {
  switch (condition) {
    case 'techInd':
      return 'indicator';
    case 'webhook':
      return 'webhook';
    case 'manual':
      return 'manual';
    default:
      return 'level';
  }
};

const secs = (n: number) => `${n} second${n === 1 ? '' : 's'}`;

interface StageWords {
  /** "the take profit price" */
  levelName: string;
  /** "When price reaches the take profit price" etc. */
  when: (trigger: ExecutionTrigger) => string;
  /** "the position closes" */
  fills: string;
  /** what is split: "the position is closed" */
  splitWhat: string;
  /** "the rest closes at market" */
  restAtMarket: string;
}

const STAGE_WORDS: Record<ExecutionStage, StageWords> = {
  entry: {
    levelName: 'the entry price',
    when: (t) =>
      t === 'indicator'
        ? 'When the deal start indicator condition is met'
        : t === 'webhook'
          ? 'When a signal opens a deal'
          : 'When a deal starts',
    fills: 'the base order is executed',
    splitWhat: 'the base order is placed',
    restAtMarket: 'the rest is executed at market',
  },
  dca: {
    levelName: 'its DCA level',
    when: (t) =>
      t === 'level'
        ? 'When price reaches a DCA level'
        : 'When the DCA indicator condition is met',
    fills: 'the DCA order is executed',
    splitWhat: 'each DCA order is placed',
    restAtMarket: 'the rest is executed at market',
  },
  tp: {
    levelName: 'the take profit price',
    when: (t) =>
      t === 'indicator'
        ? 'When the take profit indicator condition is met'
        : t === 'webhook'
          ? 'When the take profit webhook signal arrives'
          : 'When price reaches the take profit price',
    fills: 'the position is closed',
    splitWhat: 'the position is closed',
    restAtMarket: 'the rest is executed at market',
  },
  sl: {
    levelName: 'the stop loss price',
    when: (t) =>
      t === 'indicator'
        ? 'When the stop loss indicator condition is met'
        : t === 'webhook'
          ? 'When the stop loss webhook signal arrives'
          : 'When price reaches the stop loss price',
    fills: 'the position is closed',
    splitWhat: 'the position is closed',
    restAtMarket: 'the rest is executed at market',
  },
  addFunds: {
    levelName: 'the limit price',
    when: () => 'When you confirm',
    fills: 'the funds are added',
    splitWhat: 'the funds are added',
    restAtMarket: 'the rest is added at market',
  },
  reduceFunds: {
    levelName: 'the limit price',
    when: () => 'When you confirm',
    fills: 'the funds are withdrawn',
    splitWhat: 'the funds are withdrawn',
    restAtMarket: 'the rest is withdrawn at market',
  },
  close: {
    levelName: 'the close price',
    when: (t) =>
      t === 'webhook'
        ? 'When a signal closes the deal'
        : 'When you confirm the close',
    fills: 'the position is closed',
    splitWhat: 'the position is closed',
    restAtMarket: 'the rest is executed at market',
  },
};

/**
 * Plain-language summary of what the chosen execution does for this stage and
 * trigger. Shown in the summary panel under the options.
 */
export const summarizeExecution = (
  stage: ExecutionStage,
  value: OrderExecution,
  trigger: ExecutionTrigger,
  /** A limit at a chosen price instead of the current one (manual close). */
  limitPrice?: number,
  /**
   * Add / reduce funds held by the bot until price reaches this. Nothing is
   * on the exchange or reserved before then, so the order starts there.
   */
  triggerPrice?: number,
  /** Short bot: entries trail up, exits trail down. */
  short?: boolean,
  /** Combo bot: take profit trails the deal's net profit, not the price. */
  combo?: boolean
): string[] => {
  const e = normalizeExecution(value);
  if (combo && stage === 'tp' && e.trail) {
    return summarizeComboTrailing(e);
  }
  const w = STAGE_WORDS[stage];
  const when = triggerPrice
    ? `When price reaches ${triggerPrice}`
    : w.when(trigger);
  const lines =
    e.trail
      ? summarizeTrailing(e, w, when, stage, !!short)
      : summarizeExecutionLines(e, w, when, trigger, stage, limitPrice);
  // Trailing already explains that nothing is placed until price turns.
  return triggerPrice && !e.trail
    ? [
        ...lines,
        'Until then nothing is placed on the exchange and no balance is reserved, so it may fill past this price, and it fails if the balance has been used meanwhile.',
      ]
    : lines;
};

const summarizeExecutionLines = (
  e: OrderExecution,
  w: StageWords,
  when: string,
  trigger: ExecutionTrigger,
  stage: ExecutionStage,
  limitPrice?: number
): string[] => {
  const nothingRests =
    trigger === 'level' ? 'Nothing rests in the order book beforehand. ' : '';
  const timeout = (from: string) =>
    e.timeoutSec && e.timeoutSec > 0
      ? `If it is still not filled ${secs(e.timeoutSec)} ${from}, it is cancelled and ${w.restAtMarket}.`
      : 'It stays open until it fills.';
  const chaseCap = e.maxChasePerc
    ? `, never more than ${e.maxChasePerc}% from the price at which it was triggered`
    : '';

  switch (e.mode) {
    case 'market':
      return [`${when}, ${w.fills} immediately at market.`];
    case 'limit':
      if (trigger === 'level') {
        const what =
          stage === 'dca' ? 'Each DCA limit order' : 'The limit order';
        return [
          `${what} is placed on the exchange in advance, at ${w.levelName}, and rests in the order book until price reaches it.`,
          timeout('after it first fills partly'),
        ];
      }
      return [
        limitPrice && limitPrice > 0
          ? `${when}, a limit order is placed at ${limitPrice} and stays at that price.`
          : `${when}, a limit order is placed at the current price and stays at that price.`,
        timeout('after it is placed'),
      ];
    case 'chase':
      return [
        `${when}, a limit order is placed at the current price and moved to the new price every ${secs(e.repriceSec ?? 10)}${chaseCap}.`,
        timeout('after it is first placed'),
      ];
    case 'split': {
      const slices = e.slices ?? 5;
      const share = `about ${Math.round(100 / slices)}% each`;
      const interval = secs(e.sliceIntervalSec ?? 30);
      const floor = e.floorPerc
        ? e.onFloor === 'market'
          ? `If price moves more than ${e.floorPerc}% against the trigger price, ${w.restAtMarket}.`
          : `If price moves more than ${e.floorPerc}% against the trigger price, no new slices are placed until it comes back.`
        : null;
      if (trigger === 'level' && e.sliceMode === 'limit') {
        return [
          `Nothing rests in the order book beforehand. ${when}, the position is closed in ${slices} slices (${share}), each placed at ${w.levelName}.`,
          e.pace === 'twap'
            ? `A new slice is placed at that price every ${interval}.`
            : `Only one slice is in the order book at a time; the next is placed at that price ${interval} after the previous one fills.`,
          ...(floor ? [floor] : []),
        ];
      }
      const pace =
        e.pace === 'twap'
          ? `A new slice is placed every ${interval}.`
          : `Only one slice is in the order book at a time; the next is placed ${interval} after the previous one fills.`;
      const each =
        e.sliceMode === 'market'
          ? 'Each slice fills at market.'
          : `Each slice is a chasing limit, moved every ${secs(e.repriceSec ?? 10)}${chaseCap}.`;
      return [
        `${nothingRests}${when}, ${w.splitWhat} in ${slices} slices of ${share}.`,
        pace,
        each,
        ...(floor ? [floor] : []),
      ];
    }
    default:
      return [];
  }
};

const EXECUTION_KEYS = [
  'mode',
  'repriceSec',
  'maxChasePerc',
  'timeoutSec',
  'slices',
  'pace',
  'sliceIntervalSec',
  'sliceMode',
  'floorPerc',
  'onFloor',
  'trail',
  'trailPerc',
  'trailExpireMin',
  'trailOnExpire',
] as const;

const EXECUTION_MODES: ExecutionMode[] = [
  'market',
  'limit',
  'chase',
  'split',
];

/**
 * Normalise an execution object coming from the API (or any untyped source):
 * keeps only known keys, drops nulls and `__typename`, and returns null when
 * there is no valid mode — null means "derive from the legacy fields".
 */
export const sanitizeExecution = (raw: unknown): OrderExecution | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const source = raw as Record<string, unknown>;
  if (!EXECUTION_MODES.includes(source['mode'] as ExecutionMode)) {
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const key of EXECUTION_KEYS) {
    const v = source[key];
    if (v !== null && v !== undefined) {
      out[key] = v;
    }
  }
  return out as unknown as OrderExecution;
};


/**
 * Combo take profit is a target on the deal's net profit (grid profit, fees
 * and funding included), so its trailing follows that profit, not the price:
 * the grid keeps trading, and the deal closes when profit falls back by the
 * trailing distance in percentage points (spec 408 §6.3).
 */
const summarizeComboTrailing = (e: OrderExecution): string[] => {
  const d = e.trailPerc ?? 1;
  const how = e.mode === 'chase' ? 'with a chasing limit' : 'at market';
  return [
    "When the deal's net profit reaches the take profit, the bot starts trailing instead of closing: the grid keeps trading as normal, and the bot tracks the highest net profit reached.",
    `If net profit falls ${d}% below that peak (for example from ${fmtPct(4.5)} to ${fmtPct(4.5 - d)}), the bot cancels the grid and closes the deal ${how}.`,
    'It never closes below break-even: if net profit falls to 0, trailing stops and the take profit waits to be reached again.',
  ];
};

const fmtPct = (v: number) => `${Number(v.toFixed(2))}%`;

/**
 * What trailing does, per stage, in the words a user reads under the block.
 * One model everywhere: from its start point the bot tracks the best price,
 * a trigger price follows it at the trailing distance and never moves back,
 * and the order is sent (with the chosen mode) when price reaches the trigger.
 */
const summarizeTrailing = (
  e: OrderExecution,
  w: StageWords,
  when: string,
  stage: ExecutionStage,
  short: boolean
): string[] => {
  const d = e.trailPerc ?? 1;
  // Buying (entry, DCA, add on a long; exits on a short) trails a low.
  const buys = stage === 'entry' || stage === 'dca' || stage === 'addFunds';
  const low = buys !== short;
  const best = low ? 'lowest' : 'highest';
  const side = low ? 'above' : 'below';
  const moves = low ? 'down' : 'up';
  const back = low ? 'up' : 'down';
  const turn = low ? 'rises back' : 'falls back';
  const send =
    e.mode === 'chase'
      ? `as a chasing limit, re-priced every ${secs(e.repriceSec ?? 10)}${e.maxChasePerc ? ` and never more than ${e.maxChasePerc}% from the trigger price` : ''}`
      : e.mode === 'split'
        ? `as a split order in ${e.slices ?? 5} slices`
        : 'at market';
  const follows = `A trigger price follows ${d}% ${side} that ${best} price. It moves ${moves} with price and never moves ${back}.`;
  const expiry = (cancelled: string) => {
    const m = e.trailExpireMin ?? 0;
    if (!m) {
      return 'There is no time limit: it keeps trailing until price turns back.';
    }
    const t = m % 60 === 0 ? `${m / 60} h` : `${m} min`;
    return e.trailOnExpire === 'market'
      ? `If price has not reached the trigger price after ${t}, the order is sent at market anyway.`
      : `If price has not reached the trigger price after ${t}, ${cancelled}.`;
  };
  switch (stage) {
    case 'entry':
      return [
        `${when === 'When a deal starts' ? 'When a deal is due to start' : when}, the bot starts trailing instead of ${short ? 'selling' : 'buying'}: it tracks the ${best} price reached.`,
        follows,
        `When price ${turn} to the trigger price, the base order is sent ${send}.`,
        expiry('the deal is cancelled and the bot looks for the next one'),
        'Balance, max deals and filters are checked again when the order is sent.',
      ];
    case 'dca':
      return [
        `${when}, the bot starts trailing instead of ${short ? 'selling' : 'buying'}: it tracks the ${best} price reached.`,
        follows,
        'Any further DCA level price passes while the bot trails joins the same wait.',
        `When price ${turn} to the trigger price, every DCA order waiting is sent ${send}, one per level, so the number of DCA orders stays as planned. The fill can be past a level's own price.`,
      ];
    case 'addFunds':
      return [
        `${when}, the bot starts trailing instead of adding: it tracks the ${best} price reached.`,
        follows,
        `When price ${turn} to the trigger price, the funds are added ${send}.`,
        expiry('the add is cancelled'),
      ];
    case 'reduceFunds':
      return [
        `${when}, the bot starts trailing instead of withdrawing: it tracks the ${best} price reached.`,
        follows,
        `When price ${turn} to the trigger price, the funds are withdrawn ${send}.`,
        expiry('the reduce is cancelled'),
      ];
    case 'tp':
      return [
        `${when}, the bot starts trailing instead of closing: it tracks the ${best} price reached.`,
        follows,
        `When price ${turn} to the trigger price, the position is closed ${send}.`,
        'It never closes below break-even: if price falls back that far, trailing stops and the take profit waits to be reached again.',
      ];
    case 'sl':
      return [
        `When the deal opens, the bot starts trailing: it tracks the ${best} price reached, starting from the entry price.`,
        `The stop follows ${d}% ${side} that ${best} price, your stop loss distance. It moves ${moves} with price and never moves ${back}.`,
        `When price ${turn} to the stop, the position is closed ${send}.`,
      ];
    default:
      return [`${when}, ${w.fills} once price turns back by ${d}%.`];
  }
};

/**
 * When, where and how much balance the chosen execution locks, in plain words.
 * Shown under "Funds" in the block's "How will it work?".
 */
export const describeFunds = (
  stage: ExecutionStage,
  value: OrderExecution,
  trigger: ExecutionTrigger,
  triggerPrice?: number,
  combo?: boolean
): string => {
  const e = normalizeExecution(value);
  if (combo && stage === 'tp' && e.trail) {
    return `The grid keeps its orders and keeps trading while the deal trails; nothing extra is locked. ${
      e.mode === 'chase'
        ? 'When it fires, the grid orders are cancelled and the chasing limit holds the coins until it fills.'
        : 'When it fires, the grid orders are cancelled and the market order fills at once.'
    } On futures, closing orders are reduce-only and use no extra margin.`;
  }
  const buys = stage === 'entry' || stage === 'dca' || stage === 'addFunds';
  const waitFirst = triggerPrice
    ? `Nothing is locked until price reaches ${triggerPrice}. `
    : '';
  const cap = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;
  if (!buys) {
    if (e.trail) {
      return `No order holds the position while the bot trails: the ${stage === 'sl' ? 'stop' : 'trigger price'} is watched by the bot, not placed on the exchange. ${
        e.mode === 'split'
          ? 'When it fires, only the slice in the order book holds coins.'
          : e.mode === 'chase'
            ? 'When it fires, the chasing limit holds the coins until it fills.'
            : 'When it fires, the market order fills at once.'
      } On futures, closing orders are reduce-only and use no extra margin.`;
    }
    if (e.mode === 'limit' && trigger === 'level' && stage === 'tp') {
      return "The take profit order rests on the exchange from when it is placed (after the base order fills, and again after each DCA order), so on spot the position's coins are held by that order the whole time. On futures it is reduce-only and uses no extra margin.";
    }
    if (e.mode === 'limit') {
      return `${waitFirst}On spot, the position's coins are held by the limit order from when it is placed until it fills or is cancelled. On futures it is reduce-only and uses no extra margin.`;
    }
    if (e.mode === 'split') {
      return `${waitFirst}Only the slice in the order book holds coins; the rest of the position stays free until its slice is placed. On futures slices are reduce-only and use no extra margin.`;
    }
    return `${waitFirst}The position is not held by any order beforehand: the bot watches the price and sends the close when it triggers.`;
  }
  const amount =
    stage === 'dca'
      ? "each DCA order's amount"
      : stage === 'entry'
        ? 'the base order amount'
        : 'the amount';
  if (e.trail) {
    const head =
      stage === 'entry'
        ? 'Nothing is locked while the bot trails, and the deal does not count towards max deals until the order is sent. '
        : stage === 'dca'
          ? 'Nothing is locked while the bot trails: DCA orders are not on the exchange. '
          : triggerPrice
            ? `Nothing is locked while the bot waits for ${triggerPrice} or while it trails. `
            : 'Nothing is locked while the bot trails. ';
    const after =
      e.mode === 'chase'
        ? ', then stays locked until the chasing limit fills'
        : e.mode === 'split'
          ? ', one slice at a time'
          : '';
    return `${head}${cap(amount)} is taken from your balance only when price turns and the order is sent${after}, so it fails if that balance has been used in the meantime.`;
  }
  switch (e.mode) {
    case 'market':
      return stage === 'dca'
        ? 'Nothing is locked for DCA orders in advance. Each amount is taken from your balance when its level is reached and the market order fills, so a DCA order fails if that balance has been used in the meantime.'
        : `${waitFirst}Nothing is locked in advance: ${amount} is taken from your balance at the moment the market order fills.`;
    case 'limit':
      return stage === 'dca'
        ? 'Each DCA limit order locks its amount on the exchange as soon as it is placed, and keeps it locked until it fills or is cancelled. That balance cannot be used by other bots in the meantime.'
        : `${waitFirst}${cap(amount)} is locked on the exchange from when the limit order is placed until it fills or is cancelled.`;
    case 'chase':
      return `${waitFirst}${cap(amount)} is locked on the exchange from when the first order is placed. Each re-price moves the same order, so it stays locked until it fills (or goes to market at the timeout).`;
    case 'split':
      return `${waitFirst}Only the slice in the order book is locked. The rest of ${amount} stays free in your balance until its slice is placed, so a later slice can fail if that balance is used meanwhile.`;
    default:
      return '';
  }
};
