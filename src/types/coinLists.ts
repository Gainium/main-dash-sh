/** Spec 404 — coin lists (base assets) and the blacklist. */
export type CoinListRole = 'blacklist';
export type CoinListSource = 'manual' | 'screener' | 'builtin';

export interface CoinListCoin {
  asset: string;
  addedAt: string;
}

export interface CoinList {
  id: string;
  name: string;
  role: CoinListRole | null;
  source: CoinListSource | null;
  /** Quote "Add from list" pairs the coins with; null = the bot decides. */
  quote: string | null;
  coins: CoinListCoin[];
  updated: string | null;
  /** Spec 406: committed version (bumps on every saved coin/quote change). */
  version?: number;
  /** Spec 406: an edit waiting for "Save changes" (lists bots follow). */
  pending?: CoinListPending | null;
  /** Spec 406: the bots that follow this list. */
  followers?: CoinListFollower[];
}

export interface CoinListPending {
  coins: string[];
  quote: string | null;
  at: string | null;
}

export interface CoinListFollower {
  id: string;
  name: string | null;
  type: 'dca' | 'combo' | string;
}

/** Spec 406: a bot that follows a coin list (pairs come from the list). */
export interface BotPairSource {
  listId: string;
  syncedVersion?: number | null;
  skipped?: string[] | null;
}

export const BUILTIN_LIST_PREFIX = 'builtin:';

export interface BuiltInCoinList {
  key: string;
  name: string;
  description: string;
  coins: string[];
}

export interface CreateCoinListInput {
  name: string;
  coins?: string[];
  role?: CoinListRole | null;
  source?: CoinListSource;
  quote?: string | null;
}

export interface UpdateCoinListInput {
  id: string;
  name?: string;
  coins?: string[];
  role?: CoinListRole;
  clearRole?: boolean;
  /** '' clears it. */
  quote?: string;
}

/**
 * Spec 406: the list as the user last edited it: a pending (unsaved) edit
 * replaces the committed coins and quote. What the page and editors show.
 */
export const withPending = (list: CoinList): CoinList =>
  list.pending
    ? {
        ...list,
        quote: list.pending.quote,
        coins: list.pending.coins.map(
          (asset) =>
            list.coins.find((c) => c.asset === asset) ?? {
              asset,
              addedAt: list.pending?.at ?? '',
            }
        ),
      }
    : list;
