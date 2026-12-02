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
  BotStatus,
  DCATypeEnum,
  OrderSizeTypeEnum,
  OrderTypeEnum,
  StrategyEnum,
} from './index';
import type { ExchangeEnum } from './exchange.types';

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
}

export interface SignalBotLeg {
  _id: string;
  uuid?: string;
  status?: BotStatus | string;
  exchange?: ExchangeEnum | string;
  exchangeUUID?: string;
  settings?: SignalLegSettings;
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
}

export type SignalLogOutcome =
  | 'executed'
  | 'partial'
  | 'noop'
  | 'duplicate'
  | 'refused'
  | 'failed';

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
  pair: string[];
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
  };
  signalSettings: SignalSettings;
}

/** Payload of `changeSignalBot` (`changeSignalBotInput`): exchange and account never change. */
export type ChangeSignalBotInput = { id: string } & Omit<
  SignalBotInput,
  'exchange' | 'exchangeUUID'
>;
