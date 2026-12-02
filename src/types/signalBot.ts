/**
 * Signal Bot (main-app spec 347).
 *
 * A Signal Bot is stored as a hedge DCA container (`kind: 'signal'`) with two
 * legs (long + short). It only acts on webhook signals: one uuid, both
 * directions, one deal per pair. These types cover the fields the dashboard
 * reads and writes; deals, orders, status and delete reuse the hedge DCA
 * operations with the container id.
 */
import type {
  BotMarginTypeEnum,
  BotVars,
  BotStatus,
  HedgeBot,
  DCATypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
  StrategyEnum,
} from './index';
import type { ExchangeEnum } from './exchange.types';
import type { OrderExecution } from './orderExecution';

export interface SignalSettings {
  /** Open short deals. Futures default on, spot default off. */
  allowShort: boolean;
  /** Open a deal when the strategy is already in a position the bot does not hold. */
  openOnReconcile: boolean;
  /** An enter on the opposite side closes the open deal and opens the new side. */
  reverseOnOpposite: boolean;
  /** Refuse signals older than this many seconds (0 = off). */
  maxSignalAgeSec: number;
  /** Manual actions: take the new deal's size from the signal's `size`. */
  sizeFromSignal: boolean;
  /** Quote assets a signal's pair may use (e.g. USDT); empty = any. */
  quoteFilter?: string[] | null;
  /** Only these exchange pair symbols; empty = any. */
  allowPairs?: string[] | null;
  /** Never these exchange pair symbols. */
  blockPairs?: string[] | null;
  /**
   * Output only. True: pairs come from the signals (added on first use).
   * False: a bot saved before that, whose pairs are its allow list.
   */
  pairsFromSignal?: boolean | null;
  /**
   * How a close the signal asks for (strategy flat, the close half of a
   * reversal, a full exit) is executed. Null = market.
   */
  closeExecution?: OrderExecution | null;
}

/** The DCA settings subset a Signal Bot uses (no safety orders, no indicators). */
export interface SignalLegSettings {
  name?: string;
  pair?: string[];
  strategy?: StrategyEnum;
  type?: DCATypeEnum | string;
  baseOrderSize?: string;
  orderSizeType?: OrderSizeTypeEnum;
  startOrderType?: OrderTypeEnum;
  leverage?: number;
  marginType?: BotMarginTypeEnum;
  useTp?: boolean;
  tpPerc?: string;
  useSl?: boolean;
  slPerc?: string;
  maxNumberOfOpenDeals?: string;
  futures?: boolean;
  coinm?: boolean;
  profitCurrency?: string;
  /** Spec 242 execution blocks (null = derived from the legacy fields). */
  entryExecution?: OrderExecution | null;
  tpExecution?: OrderExecution | null;
  slExecution?: OrderExecution | null;
  closeOrderType?: OrderTypeEnum | string | null;
  notUseLimitReposition?: boolean | null;
  useLimitTimeout?: boolean | null;
  limitTimeout?: string | null;
}

export interface SignalBotLeg {
  _id: string;
  /** Global-variable bindings (the same on both legs). */
  vars?: BotVars | null;
  uuid?: string;
  status?: BotStatus | string;
  exchange?: ExchangeEnum | string;
  exchangeUUID?: string;
  settings?: SignalLegSettings;
  profit?: { total?: number; totalUsd?: number };
  dealsInBot?: { active?: number; all?: number };
}

export interface SignalBot {
  _id: string;
  uuid?: string;
  kind?: 'hedge' | 'signal' | string;
  status: BotStatus | string;
  statusReason?: string;
  created?: string | number;
  paperContext?: boolean;
  signalSettings?: Partial<SignalSettings> | null;
  symbol?: {
    key?: string;
    value?: { symbol?: string; baseAsset?: string; quoteAsset?: string };
  }[];
  profit?: { total?: number; totalUsd?: number };
  dealsInBot?: { active?: number; all?: number };
  bots?: SignalBotLeg[];
  /** The newest signal-log entry (spec 347 §Reviewing signals). */
  lastSignal?: SignalLastSignal | null;
  /** Refused / failed / partial signals since the log was last opened. */
  unreadProblems?: number | null;
  /** A side that is not running while the bot is (null when both run). */
  legProblem?: SignalLegProblem | null;
  /**
   * The webhook secret every signal must carry. Only `getSignalBot` fills
   * it, for the owner; null otherwise (demo, someone else's bot).
   */
  signalSecret?: string | null;
}

/** Signal-only fields the Signal Bot list and drawer read on top of a hedge bot. */
export type SignalReviewFields = Pick<
  SignalBot,
  'kind' | 'signalSettings' | 'lastSignal' | 'unreadProblems' | 'legProblem'
>;

/**
 * A Signal Bot as the standard bot list holds it: the full hedge DCA container
 * (same fields as a hedge bot row) plus the Signal-only fields.
 */
export type SignalListBot = HedgeBot & SignalReviewFields;

/**
 * One side of a running Signal Bot is not running: it failed its start checks
 * (e.g. an existing position with other leverage) or stopped on an error.
 * Derived by the server; a side still starting is never reported.
 */
export interface SignalLegProblem {
  side?: 'long' | 'short' | 'both' | string | null;
  /** The side's own status (`closed` or `error`). */
  status?: string | null;
  /** Why, from the bot's messages; says what to do when nothing explains it. */
  reason?: string | null;
  at?: number | null;
}

export interface SignalLastSignal {
  at?: string | number | null;
  outcome?: SignalLogOutcome | string | null;
  reason?: string | null;
  symbol?: string | null;
}

export type SignalLogOutcome =
  | 'executed'
  | 'partial'
  | 'noop'
  | 'duplicate'
  | 'refused'
  | 'failed'
  | 'test';

/** Outcomes that count as problems ("Problems only", unread badge). */
export const SIGNAL_PROBLEM_OUTCOMES: readonly SignalLogOutcome[] = [
  'refused',
  'failed',
  'partial',
];

export interface SignalLogEntry {
  _id: string;
  botId?: string;
  symbol?: string;
  mode?: string;
  action?: string;
  signalId?: string;
  payloadSummary?: string | null;
  plan?: (string | null)[] | null;
  outcome?: SignalLogOutcome | string;
  reason?: string | null;
  receivedAt?: string | number;
  finishedAt?: string | number | null;
  /** The received body as sent (JSON string, capped at 4 KB). */
  rawPayload?: string | null;
  /** The signal's own `timestamp`, when it parsed. */
  signalAt?: string | number | null;
  /** receivedAt − signalAt, in ms. */
  lagMs?: number | null;
  /** Deals the signal opened, changed or closed. */
  dealIds?: string[] | null;
  /** A "Send test signal" run: planned only, nothing traded. */
  test?: boolean | null;
}

export interface SignalLogFilter {
  outcome?: string[];
  symbol?: string;
  problemsOnly?: boolean;
  /** Received from / to (epoch ms). */
  from?: number;
  to?: number;
  /** Text in the pair, action, reason or signal id. */
  search?: string;
}

/**
 * Payload of `createSignalBot` (GraphQL `signalBotInput`, spec 347 §API
 * contract). Paper vs live is not a field: the server reads it from the
 * `paper-context` request header.
 */
export interface SignalBotInput {
  name: string;
  exchange: ExchangeEnum | string;
  exchangeUUID: string;
  /** Optional: pairs come from the signals and are added on first use. */
  pair?: string[];
  baseAsset?: string[];
  quoteAsset?: string[];
  vars?: { list?: string[]; paths?: { path?: string; variable?: string }[] } | null;
  /** GraphQL `signalBotSettingsInput`, mirrored into both legs. */
  settings: {
    baseOrderSize: string;
    orderSizeType: OrderSizeTypeEnum;
    startOrderType: OrderTypeEnum;
    /** Must be true on a futures exchange: the server takes the market from it. */
    futures: boolean;
    coinm?: boolean;
    leverage?: number;
    marginType?: BotMarginTypeEnum;
    profitCurrency?: 'base' | 'quote';
    useTp: boolean;
    tpPerc?: string;
    useSl: boolean;
    slPerc?: string;
    maxNumberOfOpenDeals: string;
    /** Spec 242: entry / take profit / stop loss execution, mirrored into both legs. */
    entryExecution?: OrderExecution;
    tpExecution?: OrderExecution;
    slExecution?: OrderExecution;
  };
  signalSettings: Omit<SignalSettings, 'pairsFromSignal'>;
}

/** Payload of `changeSignalBot` (`changeSignalBotInput`): exchange and account never change. */
export type ChangeSignalBotInput = { id: string } & Omit<
  SignalBotInput,
  'exchange' | 'exchangeUUID'
>;
