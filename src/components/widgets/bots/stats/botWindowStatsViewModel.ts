/**
 * Lifetime / Since-last-change views of the Statistics tab.
 *
 * A sizing or profit-currency change resets the engine's `bot.stats` and
 * stamps `resetStatsAfter`. main-app's `getBotWindowStats` folds the bot's
 * deals into the figures over its whole life and since that stamp; these
 * helpers lay those figures over the engine-built view models.
 *
 * - Since: every deal-derived field comes from the fold (it counts a deal
 *   opened before the change and closed after it, the engine does not); the
 *   rest — equity DD, run-up, ratios, buy-and-hold, DCA usage — is the
 *   engine's, which already covers exactly this window.
 * - Lifetime: the same deal-derived fields; the engine-only rows are hidden,
 *   since the engine no longer has them for the whole life, and the drawdown
 *   KPI shows the realized drawdown instead.
 *
 * Money is USD; percentages are over the peak capital the bot had committed
 * at once (`returnOnPeakCapital`), not the sizing-derived start balance.
 */

import { formatDuration } from '@/utils/formatters';
import { getReportingCurrency, usdToReporting } from '@/utils/reportingCurrency';
import { math } from '@/utils/math';

import {
  PERC,
  profitFactorOf,
  roundUsd,
  type BotStatsBreakdownVM,
  type BotStatsHeadlineVM,
} from './botStatsViewModel';

export interface BotWindowStatsDTO {
  from: number | null;
  closedDeals: number;
  wins: number;
  losses: number;
  winRate: number;
  realizedProfitUsd: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  profitFactor: number;
  peakCapitalUsd: number;
  returnOnPeakCapital: number;
  maxDrawdownUsd: number;
  maxDrawdownPerc: number;
  avgDealDuration: number;
  maxDealDuration: number;
  maxDealProfitUsd: number;
  maxDealLossUsd: number;
  avgDealProfitUsd: number;
  avgDealLossUsd: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  avgWinningDealDuration: number;
  maxWinningDealDuration: number;
  avgLosingDealDuration: number;
  maxLosingDealDuration: number;
  firstCloseTime: number | null;
}

export interface BotWindowStatsData {
  resetStatsAfter: number | null;
  lifetime: BotWindowStatsDTO | null;
  sinceChange: BotWindowStatsDTO | null;
  /** The requested period; left out by a server without period support. */
  range?: BotWindowStatsDTO | null;
}

export type StatsWindow = 'lifetime' | 'since';

/** A USD amount in the reporting currency, e.g. `-$40`. */
const usd = (v: number | undefined | null): string => {
  const { symbol } = getReportingCurrency();
  const r = roundUsd(usdToReporting(roundUsd(v)));
  return r < 0 ? `-${symbol}${Math.abs(r)}` : `${symbol}${r}`;
};

/** -1 = profits and no losses, as the stats documents encode it. */
const pf = (raw: number): number => profitFactorOf(raw);

const overCapital = (w: BotWindowStatsDTO, v: number): number =>
  w.peakCapitalUsd > 0 ? PERC(v / w.peakCapitalUsd) : 0;

/**
 * The engine's confidence grade (dcaHelper `botUpdateStats`): a function of
 * decided deals (wins + losses) only, so each window can grade its own deals
 * instead of showing the engine's, which restart at every reset.
 */
export const confidenceGradeFor = (decided: number): string =>
  decided < 107
    ? 'F'
    : decided < 133
      ? 'E'
      : decided < 164
        ? 'D'
        : decided < 208
          ? 'C'
          : decided < 273
            ? 'B'
            : decided < 385
              ? 'A'
              : 'A+';

export const windowHeadline = (
  base: BotStatsHeadlineVM,
  w: BotWindowStatsDTO,
  window: StatsWindow
): BotStatsHeadlineVM => ({
  ...base,
  confidenceGrade: confidenceGradeFor(w.wins + w.losses),
  closedDeals: w.wins + w.losses,
  netPerc: PERC(w.returnOnPeakCapital),
  netUsd: roundUsd(w.realizedProfitUsd),
  maxDealDuration: formatDuration(w.maxDealDuration),
  profitFactor: pf(w.profitFactor),
  wins: w.wins,
  losses: w.losses,
  ...(window === 'lifetime'
    ? {
        maxEquityDdPerc: -Math.abs(PERC(w.maxDrawdownPerc)),
        maxEquityDdUsd: roundUsd(w.maxDrawdownUsd),
        ddLabel: 'Max Realized DD',
      }
    : {}),
});

export const windowBreakdown = (
  base: BotStatsBreakdownVM,
  w: BotWindowStatsDTO,
  window: StatsWindow,
  open: number
): BotStatsBreakdownVM => {
  const lifetime = window === 'lifetime';
  return {
    ...base,
    hideEngineOnly: lifetime,
    showDca: base.showDca && !lifetime,
    general: {
      ...base.general,
      netPerc: PERC(w.returnOnPeakCapital),
      netText: usd(w.realizedProfitUsd),
      dealsText: `${w.closedDeals + open} (profit - ${w.wins}, loss - ${w.losses}, open - ${open})`,
      maxDealDuration: formatDuration(w.maxDealDuration),
    },
    winners: {
      ...base.winners,
      count: w.wins,
      // Over decided deals, as the engine and the Win Rate donut count it: a
      // break-even deal is neither a win nor a loss.
      winRate:
        w.wins + w.losses > 0
          ? math.round((w.wins / (w.wins + w.losses)) * 100)
          : 0,
      grossProfitPerc: overCapital(w, w.grossProfitUsd),
      grossProfitText: usd(w.grossProfitUsd),
      maxDealProfitPerc: overCapital(w, w.maxDealProfitUsd),
      maxDealProfitText: usd(w.maxDealProfitUsd),
      avgDealProfitPerc: overCapital(w, w.avgDealProfitUsd),
      avgDealProfitText: usd(w.avgDealProfitUsd),
      maxConsecutiveWins: w.maxConsecutiveWins,
      avgWinningTradeDuration: formatDuration(w.avgWinningDealDuration),
      maxWinningTradeDuration: formatDuration(w.maxWinningDealDuration),
    },
    losers: {
      ...base.losers,
      count: w.losses,
      grossLossPerc: overCapital(w, w.grossLossUsd),
      grossLossText: usd(w.grossLossUsd),
      maxDealLossPerc: overCapital(w, w.maxDealLossUsd),
      maxDealLossText: usd(w.maxDealLossUsd),
      avgDealLossPerc: overCapital(w, w.avgDealLossUsd),
      avgDealLossText: usd(w.avgDealLossUsd),
      maxRealizedDdPerc: -Math.abs(PERC(w.maxDrawdownPerc)),
      maxRealizedDdText: usd(-Math.abs(w.maxDrawdownUsd)),
      ...(lifetime ? { maxEquityDdPerc: null, maxEquityDdText: null } : {}),
      maxConsecutiveLosses: w.maxConsecutiveLosses,
      avgLosingTradeDuration: formatDuration(w.avgLosingDealDuration),
      maxLosingTradeDuration: formatDuration(w.maxLosingDealDuration),
    },
    ratios: {
      ...base.ratios,
      profitFactor: pf(w.profitFactor),
      ...(lifetime ? { sharpeRatio: null, sortinoRatio: null, cwr: null } : {}),
    },
  };
};

export interface RangeContext {
  /** Days of the period the bot existed for, up to now. */
  days: number;
  /** The period still runs, so the bot's open deals belong to its present. */
  current: boolean;
}

const perDay = (v: number, { days }: RangeContext): number =>
  days > 0 ? v / days : 0;

/** The deal-derived figures of a chosen period, as in the lifetime view. */
export const rangeHeadline = (
  base: BotStatsHeadlineVM,
  w: BotWindowStatsDTO,
  ctx: RangeContext
): BotStatsHeadlineVM => ({
  ...windowHeadline(base, w, 'lifetime'),
  period: ctx.current ? 'current' : 'past',
  avgDailyPerc: PERC(perDay(w.returnOnPeakCapital, ctx)),
  avgDailyUsd: roundUsd(perDay(w.realizedProfitUsd, ctx)),
  dealsPerDay: math.round(perDay(w.closedDeals, ctx), 2),
  annualizedPerc: null,
});

export const rangeBreakdown = (
  base: BotStatsBreakdownVM,
  w: BotWindowStatsDTO,
  ctx: RangeContext
): BotStatsBreakdownVM => {
  const vm = windowBreakdown(base, w, 'lifetime', 0);
  return {
    ...vm,
    period: ctx.current ? 'current' : 'past',
    general: {
      ...vm.general,
      avgDailyPerc: PERC(perDay(w.returnOnPeakCapital, ctx)),
      avgDailyText: usd(perDay(w.realizedProfitUsd, ctx)),
      annualizedPerc: null,
      dealsText: `${w.closedDeals} (profit - ${w.wins}, loss - ${w.losses})`,
      dealsPerDay: math.round(perDay(w.closedDeals, ctx), 2),
    },
  };
};

const day = (ms: number): string =>
  new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** Toggle label for the since view, e.g. "Since 2 Oct". */
export const sinceLabel = (resetStatsAfter: number): string =>
  `Since ${new Date(resetStatsAfter).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })}`;

/** The info-icon tooltip text of a chosen period. */
export const rangeTooltip = (timeZone: string): string =>
  `Deals closed in this period, by the days of your time zone (${timeZone}). Weeks start on Monday. Return and drawdown are over the peak capital the bot used at once during the period, and the drawdown starts again at its beginning.`;

/** The info-icon tooltip text for the active window. */
export const windowTooltip = (
  window: StatsWindow,
  resetStatsAfter: number | null
): string =>
  resetStatsAfter === null
    ? 'All deals since the bot started. Return is over the starting balance here, and over the peak capital the bot used at once in a shorter period.'
    : window === 'lifetime'
      ? `All deals since the bot started. Settings changed on ${day(resetStatsAfter)}; lifetime figures keep counting across changes. Return and drawdown are over the peak capital the bot used at once. Run-up, ratios, buy-and-hold and DCA usage are only available since the last change.`
      : `Deals closed since the settings change on ${day(resetStatsAfter)}. A deal opened before the change and closed after it counts here, with its old sizing.`;
