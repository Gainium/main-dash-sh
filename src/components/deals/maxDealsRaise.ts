// Decisions behind "Open Deal" at a bot's deal limit (spec 179): which limits
// block, the values that unblock them, what a raise costs in credits and how
// many deals an ASAP bot may open on its own after it. Pure: no React, no I/O.
// The blocking rules mirror main-app's checkMaxDeals / checkMaxDealsPerPair.
import { calculateCost, billableIndicators } from '@/utils/bots/credits';
import {
  BotTypesEnum,
  DynamicPriceFilterDirectionEnum,
  type DCABotSettings,
  type DCATypeEnum,
} from '@/types';

/** Quick buttons, relative to the saved value. */
export const RAISE_STEPS = [1, 2, 5] as const;

type LimitSettings = Pick<
  DCABotSettings,
  | 'maxNumberOfOpenDeals'
  | 'maxDealsPerPair'
  | 'useMulti'
  | 'ignoreStartDeals'
  | 'singlePosition'
  | 'useDynamicPriceFilter'
  | 'dynamicPriceFilterDirection'
  | 'useSeparateMaxDealsOverAndUnder'
  | 'useSeparateMaxDealsOverAndUnderPerSymbol'
>;

/**
 * A limit main-app enforces, or null. main-app applies any number >= 0
 * (`'0'` blocks every deal); `''`, missing and negative values are no limit.
 * A non-number is refused by main-app itself; the client leaves it to it.
 */
export const parseDealLimit = (raw: unknown): number | null => {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export interface OpenDealLike {
  status?: string | null;
  symbol?: string | null;
}

export interface OpenDealCounts {
  /** Deals the bot-wide limit counts (open + start, or open only). */
  bot: number;
  /** Deals per pair the per-pair limit counts (open + start). */
  perPair: Record<string, number>;
}

/** Count a bot's deals the way main-app's getOpenDeals does. */
export const countOpenDeals = (
  deals: OpenDealLike[],
  ignoreStartDeals: boolean | undefined
): OpenDealCounts => {
  let bot = 0;
  const perPair: Record<string, number> = {};
  for (const d of deals) {
    const open = d.status === 'open';
    const start = d.status === 'start';
    if (!open && !start) continue;
    if (open || !ignoreStartDeals) bot += 1;
    const sym = d.symbol ?? '';
    if (sym) perPair[sym] = (perPair[sym] ?? 0) + 1;
  }
  return { bot, perPair };
};

const overUnder = (s: LimitSettings) =>
  !!s.useDynamicPriceFilter &&
  s.dynamicPriceFilterDirection === DynamicPriceFilterDirectionEnum.overAndUnder;

export interface BlockingLimit {
  kind: 'bot' | 'pair';
  /** Deals counted against the limit now. */
  count: number;
  /** The saved limit. */
  saved: number;
  /** The smallest value that lets one more deal open. */
  min: number;
  symbol?: string;
}

/** The limits that refuse a manual deal on `symbol` right now. */
export const blockingLimits = (
  settings: LimitSettings | undefined,
  counts: OpenDealCounts,
  symbol: string | undefined
): BlockingLimit[] => {
  if (!settings) return [];
  const out: BlockingLimit[] = [];
  const useMulti = settings.useMulti === true;
  const botMax = parseDealLimit(settings.maxNumberOfOpenDeals);
  const botSplit =
    !useMulti && overUnder(settings) && !!settings.useSeparateMaxDealsOverAndUnder;
  if (!botSplit && botMax !== null && counts.bot >= botMax) {
    out.push({ kind: 'bot', count: counts.bot, saved: botMax, min: counts.bot + 1 });
  }
  const pairMax = parseDealLimit(settings.maxDealsPerPair);
  const pairSplit =
    overUnder(settings) && !!settings.useSeparateMaxDealsOverAndUnderPerSymbol;
  if (
    useMulti &&
    symbol &&
    !settings.singlePosition &&
    !pairSplit &&
    pairMax !== null
  ) {
    const count = counts.perPair[symbol] ?? 0;
    if (count >= pairMax) {
      out.push({ kind: 'pair', count, saved: pairMax, min: count + 1, symbol });
    }
  }
  return out;
};

/** The quick-button values for a limit: saved + 1/2/5. */
export const quickRaiseValues = (saved: number): number[] =>
  RAISE_STEPS.map((step) => Math.floor(saved) + step);

export interface RaiseTarget {
  /** New bot-wide limit to save, if it changes. */
  maxNumberOfOpenDeals?: string;
  /** New per-pair limit to save, if it changes. */
  maxDealsPerPair?: string;
  /** Bot-wide was raised only to stay >= the new per-pair limit. */
  botRaisedForPair: boolean;
}

/**
 * The settings to save. A per-pair limit above the bot-wide one raises the
 * bot-wide one with it: the per-pair value could never be reached otherwise.
 */
export const resolveRaise = (
  settings: Pick<LimitSettings, 'maxNumberOfOpenDeals'>,
  values: { bot?: number; pair?: number }
): RaiseTarget => {
  const out: RaiseTarget = { botRaisedForPair: false };
  let bot = values.bot;
  if (values.pair !== undefined) {
    out.maxDealsPerPair = String(values.pair);
    const botLimit = bot ?? parseDealLimit(settings.maxNumberOfOpenDeals);
    if (botLimit !== null && values.pair > botLimit) {
      out.botRaisedForPair = bot === undefined;
      bot = values.pair;
    }
  }
  if (bot !== undefined) out.maxNumberOfOpenDeals = String(bot);
  return out;
};

/** Whether every typed value unblocks its limit (whole numbers only). */
export const raiseValuesValid = (
  limits: BlockingLimit[],
  values: { bot?: number; pair?: number }
): boolean =>
  limits.every((l) => {
    const v = values[l.kind];
    return v !== undefined && Number.isInteger(v) && v >= l.min;
  });

/** The deals figure main-app prices a bot on (`resolveEffectiveDeals`). */
export const pricedDeals = (raw: unknown): number =>
  +((raw as string) || 200) || 200;

export interface CreditsImpact {
  before: number;
  after: number;
  delta: number;
}

/** The bot's credit cost before and after the raise. */
export const raiseCreditsImpact = ({
  botType,
  type,
  pairs,
  indicators,
  dcaCondition,
  affiliate,
  oldDeals,
  newDeals,
}: {
  botType: BotTypesEnum;
  type?: DCATypeEnum | undefined;
  pairs: number;
  indicators: Parameters<typeof billableIndicators>[0];
  dcaCondition: Parameters<typeof billableIndicators>[1];
  affiliate: boolean;
  oldDeals: unknown;
  newDeals: unknown;
}): CreditsImpact => {
  const cost = (deals: unknown) =>
    calculateCost({
      botType,
      pairs: Math.max(pairs, 1),
      indicators: billableIndicators(indicators, dcaCondition),
      deals: pricedDeals(deals),
      type,
      affiliate,
    }).total;
  const before = cost(oldDeals);
  const after = cost(newDeals);
  return { before, after, delta: after - before };
};

/**
 * How many more deals an ASAP bot may open on its own once the manual deal is
 * in: the free bot-wide slots, capped by the free per-pair slots summed over
 * the bot's pairs. null = no limit left to cap it.
 */
export const asapExtraDeals = ({
  botLimit,
  pairLimit,
  counts,
  pairs,
  symbol,
  useMulti,
}: {
  botLimit: number | null;
  pairLimit: number | null;
  counts: OpenDealCounts;
  pairs: string[];
  symbol: string | undefined;
  useMulti: boolean;
}): number | null => {
  const botFree = botLimit === null ? Infinity : botLimit - (counts.bot + 1);
  let pairFree = Infinity;
  if (useMulti && pairLimit !== null) {
    pairFree = 0;
    for (const p of pairs) {
      const held = (counts.perPair[p] ?? 0) + (p === symbol ? 1 : 0);
      pairFree += Math.max(0, pairLimit - held);
    }
  }
  const k = Math.min(botFree, pairFree);
  return k === Infinity ? null : Math.max(0, Math.floor(k));
};
